import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { componentType, portionType } from "./schema";
import { requireAdmin, requireUser } from "./auth";
import { porcionDeMezcla, portionLabel } from "./formato";
import type { Elemento } from "./formato";
import type { Id } from "./_generated/dataModel";

export const list = query({
  args: { token: v.string(), includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, { token, includeArchived }) => {
    await requireUser(ctx, token);

    const products = includeArchived
      ? await ctx.db.query("products").collect()
      : await ctx.db.query("products").withIndex("by_active", (q) => q.eq("active", true)).collect();

    const conCosto = await Promise.all(
      products.map(async (p) => ({
        ...p,
        portionLabel: portionLabel(p),
        // Lo que costó cada porción la última vez que entró una tanda: al sumar
        // stock el formulario lo propone, porque el precio rara vez cambia.
        lastUnitCost: await ultimoCostoPorPorcion(ctx, p._id),
      })),
    );

    return conCosto.sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

export const create = mutation({
  args: {
    token: v.string(),
    name: v.string(),
    portionType,
    portionSize: v.number(),
    price: v.number(),
    stock: v.number(),
    minStock: v.number(),
    cost: v.optional(v.number()),
    components: v.optional(v.array(componentType)),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, args.token);

    const name = args.name.trim();
    if (!name) throw new ConvexError("El producto necesita un nombre.");
    // En una mezcla la porción de la bolsa sale de sus elementos, no de lo que venga suelto.
    const mezcla = revisarMezcla(args.components);
    const porcion = mezcla ? porcionDeMezcla(mezcla) : args;
    if (porcion.portionSize <= 0) throw new ConvexError("La porción debe ser mayor que cero.");
    if (args.price < 0) throw new ConvexError("El precio no puede ser negativo.");
    if (args.stock < 0 || args.minStock < 0) throw new ConvexError("El stock no puede ser negativo.");
    exigirCosto(args.cost);

    const now = Date.now();
    const productId = await ctx.db.insert("products", {
      name,
      portionType: porcion.portionType,
      portionSize: porcion.portionSize,
      components: mezcla,
      price: args.price,
      stock: args.stock,
      minStock: args.minStock,
      active: true,
      createdAt: now,
    });

    if (args.stock > 0) {
      await ctx.db.insert("stockMoves", {
        productId,
        kind: "entrada",
        quantity: args.stock,
        stockAfter: args.stock,
        cost: args.cost,
        note: "Stock inicial",
        createdAt: now,
      });
    }

    return productId;
  },
});

export const update = mutation({
  args: {
    token: v.string(),
    productId: v.id("products"),
    name: v.string(),
    portionType,
    portionSize: v.number(),
    price: v.number(),
    minStock: v.number(),
    components: v.optional(v.array(componentType)),
  },
  handler: async (ctx, { token, productId, ...fields }) => {
    await requireAdmin(ctx, token);

    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");
    const name = fields.name.trim();
    if (!name) throw new ConvexError("El producto necesita un nombre.");
    const mezcla = revisarMezcla(fields.components);
    const porcion = mezcla ? porcionDeMezcla(mezcla) : fields;
    if (porcion.portionSize <= 0) throw new ConvexError("La porción debe ser mayor que cero.");
    if (fields.price < 0) throw new ConvexError("El precio no puede ser negativo.");
    // Dejar de ser mezcla borra los elementos: components en undefined quita el campo.
    await ctx.db.patch(productId, {
      name,
      portionType: porcion.portionType,
      portionSize: porcion.portionSize,
      components: mezcla,
      price: fields.price,
      minStock: fields.minStock,
    });
  },
});

// Suma porciones al inventario: una tanda nueva que llegó al depósito.
export const addStock = mutation({
  args: {
    token: v.string(),
    productId: v.id("products"),
    quantity: v.number(),
    cost: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { token, productId, quantity, cost, note }) => {
    await requireAdmin(ctx, token);

    if (quantity <= 0) throw new ConvexError("Ingresa una cantidad mayor que cero.");
    exigirCosto(cost);
    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");

    const stockAfter = product.stock + quantity;
    await ctx.db.patch(productId, { stock: stockAfter });
    await ctx.db.insert("stockMoves", {
      productId,
      kind: "entrada",
      quantity,
      stockAfter,
      cost,
      note,
      createdAt: Date.now(),
    });
    return stockAfter;
  },
});

// Deja el stock en el número contado a mano: corrige mermas y errores.
export const setStock = mutation({
  args: {
    token: v.string(),
    productId: v.id("products"),
    stock: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { token, productId, stock, note }) => {
    await requireAdmin(ctx, token);

    if (stock < 0) throw new ConvexError("El stock no puede ser negativo.");
    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");

    const delta = stock - product.stock;
    await ctx.db.patch(productId, { stock });
    if (delta !== 0) {
      await ctx.db.insert("stockMoves", {
        productId,
        kind: "ajuste",
        quantity: delta,
        stockAfter: stock,
        note,
        createdAt: Date.now(),
      });
    }
    return stock;
  },
});

export const setActive = mutation({
  args: { token: v.string(), productId: v.id("products"), active: v.boolean() },
  handler: async (ctx, { token, productId, active }) => {
    await requireAdmin(ctx, token);

    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");
    await ctx.db.patch(productId, { active });
  },
});

/**
 * Revisa los elementos de una mezcla y los deja limpios. Devuelve undefined cuando el
 * producto no es una mezcla: así no queda un arreglo vacío dando vueltas y la sola
 * presencia de `components` distingue un caso del otro.
 */
function revisarMezcla(components: Elemento[] | undefined) {
  if (!components?.length) return undefined;

  const elementos = components.map((c) => ({ ...c, name: c.name.trim() }));
  if (elementos.length < 2) {
    throw new ConvexError(
      "Una mezcla lleva al menos dos elementos. Si es uno solo, es un producto normal.",
    );
  }
  for (const elemento of elementos) {
    if (!elemento.name) throw new ConvexError("Cada elemento de la mezcla necesita un nombre.");
    if (elemento.portionSize <= 0) {
      throw new ConvexError(`La medida de ${elemento.name} debe ser mayor que cero.`);
    }
  }
  return elementos;
}

/** Lo que se pagó por una tanda: opcional, pero si viene tiene que ser plata de verdad. */
/** La última entrada con precio anotado, repartida entre las porciones que trajo. */
async function ultimoCostoPorPorcion(ctx: QueryCtx, productId: Id<"products">) {
  const ultima = await ctx.db
    .query("stockMoves")
    .withIndex("by_product", (q) => q.eq("productId", productId))
    .order("desc")
    .filter((q) => q.and(q.eq(q.field("kind"), "entrada"), q.neq(q.field("cost"), undefined)))
    .first();

  if (!ultima || ultima.cost === undefined || ultima.quantity <= 0) return undefined;
  return Math.round(ultima.cost / ultima.quantity);
}

function exigirCosto(cost: number | undefined) {
  if (cost === undefined) return;
  if (!Number.isInteger(cost) || cost < 0) {
    throw new ConvexError("Lo que pagaste tiene que ser un monto entero, sin centavos.");
  }
}

/** La historia de un producto en la bodega: qué entró, qué se ajustó y a quién se entregó. */
export const moves = query({
  args: { token: v.string(), productId: v.id("products"), limit: v.optional(v.number()) },
  handler: async (ctx, { token, productId, limit }) => {
    await requireUser(ctx, token);
    const cuantos = Math.min(Math.max(Math.round(limit ?? 20), 1), 200);

    // Uno de más para saber si queda historia hacia atrás.
    const traidos = await ctx.db
      .query("stockMoves")
      .withIndex("by_product", (q) => q.eq("productId", productId))
      .order("desc")
      .take(cuantos + 1);

    const hayMas = traidos.length > cuantos;
    const moves = hayMas ? traidos.slice(0, cuantos) : traidos;

    const users = await ctx.db.query("users").collect();
    const nombres = new Map(users.map((u) => [u._id as string, u.name]));

    return {
      hayMas,
      movimientos: moves.map((m) => ({
        _id: m._id,
        kind: m.kind,
        quantity: m.quantity,
        stockAfter: m.stockAfter,
        cost: m.cost,
        // Las entregas, las devoluciones y los conteos de una carga tienen a alguien detrás.
        userName: m.userId ? (nombres.get(m.userId) ?? "Cuenta eliminada") : null,
        note: m.note,
        createdAt: m.createdAt,
      })),
    };
  },
});
