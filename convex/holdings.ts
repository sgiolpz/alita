import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireAdmin, requireUser } from "./auth";
import { portionLabel } from "./formato";

/** Lo que lleva quien está conectado: es lo único que puede vender. */
export const mine = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const user = await requireUser(ctx, token);
    return await cargaDe(ctx, user._id);
  },
});

/** El reparto completo, para ver quién lleva qué desde el inventario. */
export const list = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);

    const [holdings, users] = await Promise.all([
      ctx.db.query("holdings").collect(),
      ctx.db.query("users").collect(),
    ]);
    const nombres = new Map(users.map((u) => [u._id, u.name]));

    return holdings
      .filter((h) => h.stock > 0)
      .map((h) => ({
        productId: h.productId,
        userId: h.userId,
        userName: nombres.get(h.userId) ?? "Cuenta eliminada",
        stock: h.stock,
      }))
      .sort((a, b) => a.userName.localeCompare(b.userName, "es"));
  },
});

/** Sacar de la bodega y ponerlo en manos de alguien. */
export const entregar = mutation({
  args: {
    token: v.string(),
    productId: v.id("products"),
    userId: v.id("users"),
    quantity: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { token, productId, userId, quantity, note }) => {
    await requireAdmin(ctx, token);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new ConvexError("Ingresa una cantidad entera mayor que cero.");
    }

    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");
    const quien = await ctx.db.get(userId);
    if (!quien) throw new ConvexError("Esa cuenta ya no existe.");

    if (product.stock < quantity) {
      throw new ConvexError(
        `En bodega quedan ${product.stock} de ${product.name} y estás entregando ${quantity}.`,
      );
    }

    const enBodega = product.stock - quantity;
    await ctx.db.patch(productId, { stock: enBodega });
    const lleva = await sumarCarga(ctx, userId, productId, quantity);

    await ctx.db.insert("stockMoves", {
      productId,
      kind: "entrega",
      quantity: -quantity,
      stockAfter: enBodega,
      userId,
      note,
      createdAt: Date.now(),
    });

    return { enBodega, lleva };
  },
});

/** Lo que no se vendió vuelve a la bodega. */
export const devolver = mutation({
  args: {
    token: v.string(),
    productId: v.id("products"),
    userId: v.id("users"),
    quantity: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { token, productId, userId, quantity, note }) => {
    const quien = await requireUser(ctx, token);
    // Cada quien devuelve lo suyo; quien administra puede devolver lo de cualquiera.
    if (quien._id !== userId && quien.admin !== true) {
      throw new ConvexError("Solo puedes devolver lo que tienes tú.");
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new ConvexError("Ingresa una cantidad entera mayor que cero.");
    }

    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");

    const holding = await buscarCarga(ctx, userId, productId);
    const lleva = holding?.stock ?? 0;
    if (lleva < quantity) {
      throw new ConvexError(`Solo tiene ${lleva} de ${product.name} y está devolviendo ${quantity}.`);
    }

    const enBodega = product.stock + quantity;
    await ctx.db.patch(productId, { stock: enBodega });
    await sumarCarga(ctx, userId, productId, -quantity);

    await ctx.db.insert("stockMoves", {
      productId,
      kind: "devolucion",
      quantity,
      stockAfter: enBodega,
      userId,
      note,
      createdAt: Date.now(),
    });

    return { enBodega, lleva: lleva - quantity };
  },
});

/**
 * Contar lo que alguien lleva encima y dejarlo en ese número, cuando no cuadra con lo
 * que dice la app. La bodega no se toca: es un ajuste de su carga, no una devolución.
 */
export const ajustar = mutation({
  args: {
    token: v.string(),
    productId: v.id("products"),
    userId: v.id("users"),
    stock: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { token, productId, userId, stock, note }) => {
    await requireAdmin(ctx, token);
    if (!Number.isInteger(stock) || stock < 0) {
      throw new ConvexError("El conteo tiene que ser un número entero, cero o más.");
    }

    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");
    const quien = await ctx.db.get(userId);
    if (!quien) throw new ConvexError("Esa cuenta ya no existe.");

    const lleva = (await buscarCarga(ctx, userId, productId))?.stock ?? 0;
    const delta = stock - lleva;
    if (delta !== 0) {
      await sumarCarga(ctx, userId, productId, delta);
      await ctx.db.insert("stockMoves", {
        productId,
        kind: "ajusteCarga",
        quantity: delta,
        stockAfter: stock,
        userId,
        note,
        createdAt: Date.now(),
      });
    }
    return stock;
  },
});

/** Los productos que esa persona lleva, con lo que hace falta para venderlos. */
export async function cargaDe(ctx: QueryCtx, userId: Id<"users">) {
  const holdings = await ctx.db
    .query("holdings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();

  const productos = await Promise.all(holdings.map((h) => ctx.db.get(h.productId)));

  return holdings
    .map((h, i) => ({ holding: h, product: productos[i] }))
    .filter(
      (fila): fila is { holding: Doc<"holdings">; product: Doc<"products"> } =>
        fila.product !== null && fila.product.active,
    )
    .map(({ holding, product }) => ({
      _id: product._id,
      name: product.name,
      portionLabel: portionLabel(product),
      price: product.price,
      stock: holding.stock,
      minStock: product.minStock,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function buscarCarga(
  ctx: QueryCtx,
  userId: Id<"users">,
  productId: Id<"products">,
) {
  return await ctx.db
    .query("holdings")
    .withIndex("by_user_product", (q) => q.eq("userId", userId).eq("productId", productId))
    .unique();
}

/** Suma (o resta, con negativo) porciones a lo que lleva alguien. */
export async function sumarCarga(
  ctx: MutationCtx,
  userId: Id<"users">,
  productId: Id<"products">,
  delta: number,
) {
  const holding = await buscarCarga(ctx, userId, productId);
  const stock = (holding?.stock ?? 0) + delta;

  if (holding) await ctx.db.patch(holding._id, { stock });
  else await ctx.db.insert("holdings", { userId, productId, stock });

  return stock;
}
