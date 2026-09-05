import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireUser } from "./auth";
import { anotar, detalleVenta, porcionesDe } from "./cash";
import { claveDeCliente, nombreDeCliente, portionLabel } from "./formato";
import { buscarCarga, sumarCarga } from "./holdings";

export const create = mutation({
  args: {
    token: v.string(),
    items: v.array(v.object({ productId: v.id("products"), quantity: v.number() })),
    customer: v.optional(v.string()),
  },
  handler: async (ctx, { token, items, customer }) => {
    const vendedor = await requireUser(ctx, token);

    if (items.length === 0) throw new ConvexError("Agrega al menos un producto a la venta.");

    // Junta las cantidades repetidas para no descontar el mismo producto dos veces.
    const wanted = new Map<string, number>();
    for (const item of items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new ConvexError("Las cantidades deben ser números enteros mayores que cero.");
      }
      wanted.set(item.productId, (wanted.get(item.productId) ?? 0) + item.quantity);
    }

    const lines = [];
    for (const [id, quantity] of wanted) {
      const productId = ctx.db.normalizeId("products", id);
      const product = productId && (await ctx.db.get(productId));
      if (!productId || !product) throw new ConvexError("Un producto de la venta ya no existe.");

      // Se vende lo que uno lleva encima, no lo que hay en bodega.
      const holding = await buscarCarga(ctx, vendedor._id, productId);
      const lleva = holding?.stock ?? 0;
      if (lleva < quantity) {
        throw new ConvexError(
          `Tienes ${lleva} de ${product.name} y estás vendiendo ${quantity}.`,
        );
      }
      lines.push({
        productId,
        product,
        line: {
          productId,
          name: product.name,
          portionLabel: portionLabel(product),
          unitPrice: product.price,
          quantity,
          subtotal: product.price * quantity,
        },
      });
    }

    const now = Date.now();
    const total = lines.reduce((sum, l) => sum + l.line.subtotal, 0);
    const nombre = customer ? nombreDeCliente(customer) || undefined : undefined;
    const saleId = await ctx.db.insert("sales", {
      items: lines.map((l) => l.line),
      total,
      sellerId: vendedor._id,
      customer: nombre,
      // Al contado se paga en el acto; el fiado queda sin fecha hasta que salden.
      paidAt: nombre ? undefined : now,
      createdAt: now,
    });

    if (nombre) {
      await recordarCliente(ctx, nombre, now);
    } else {
      // Al contado la plata queda en la mano de quien vendió; el fiado entra al cobrarlo.
      const vendido = lines.map((l) => l.line);
      await anotar(ctx, {
        userId: vendedor._id,
        kind: "venta",
        amount: total,
        portions: porcionesDe(vendido),
        note: detalleVenta(vendido),
        saleId,
      });
    }

    for (const { productId, line } of lines) {
      await sumarCarga(ctx, vendedor._id, productId, -line.quantity);
    }

    return { saleId, total };
  },
});

/**
 * Los últimos días **que tuvieron ventas**, del más reciente al más antiguo. Si ayer no se
 * vendió nada, ayer no aparece: se sigue hacia atrás hasta juntar los días pedidos.
 *
 * Recorre el índice de a poco y corta apenas completa los días, así que no lee el historial
 * entero. El día se calcula con el desfase horario del navegador, para que "hoy" sea el de
 * quien está mirando y no el del servidor.
 */
export const recentDays = query({
  args: { token: v.string(), days: v.number(), tzOffsetMinutes: v.number() },
  handler: async (ctx, { token, days, tzOffsetMinutes }) => {
    await requireUser(ctx, token);

    const jornadas: {
      day: string;
      sales: (Doc<"sales"> & { sellerName?: string })[];
      total: number;
      portions: number;
      fiado: number;
    }[] = [];

    // El historial es de todos, así que cada venta dice quién la hizo.
    const nombres = new Map((await ctx.db.query("users").collect()).map((u) => [u._id, u.name]));

    // Se recorre un día de más solo para saber si queda historia hacia atrás.
    let hayMas = false;

    for await (const sale of ctx.db.query("sales").withIndex("by_createdAt").order("desc")) {
      const day = diaLocal(sale.createdAt, tzOffsetMinutes);
      let jornada = jornadas.at(-1);

      if (jornada?.day !== day) {
        if (jornadas.length >= days) {
          hayMas = true;
          break;
        }
        jornada = { day, sales: [], total: 0, portions: 0, fiado: 0 };
        jornadas.push(jornada);
      }

      jornada.sales.push({
        ...sale,
        customer: sale.customer ? nombreDeCliente(sale.customer) : undefined,
        sellerName: sale.sellerId ? (nombres.get(sale.sellerId) ?? "Cuenta eliminada") : undefined,
      });
      jornada.total += sale.total;
      jornada.portions += sale.items.reduce((n, i) => n + i.quantity, 0);
      if (sale.customer && !sale.paidAt) jornada.fiado += sale.total;
    }

    return { jornadas, hayMas };
  },
});

/** La fecha (AAAA-MM-DD) en la que cayó ese instante para quien está mirando. */
function diaLocal(ms: number, tzOffsetMinutes: number) {
  return new Date(ms - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/**
 * Una venta la maneja quien la hizo. Cobrarla o anularla mueve su stock y su caja, así
 * que nadie toca la de otro; quien administra sí, porque responde por todas.
 */
function exigirDueño(
  quien: Doc<"users">,
  sale: Doc<"sales">,
  accion: "cobrar" | "anular",
) {
  if (quien.admin === true || sale.sellerId === quien._id) return;
  throw new ConvexError(
    accion === "cobrar"
      ? "Solo puedes cobrar los fiados de tus propias ventas."
      : "Solo puedes anular tus propias ventas.",
  );
}

/** Deja el nombre listo para la próxima vez que esa persona pida fiado. */
async function recordarCliente(ctx: MutationCtx, nombre: string, cuando: number) {
  const key = claveDeCliente(nombre);
  const existente = await ctx.db
    .query("customers")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();

  if (existente) {
    await ctx.db.patch(existente._id, {
      name: nombre,
      lastSaleAt: cuando,
      sales: existente.sales + 1,
    });
  } else {
    await ctx.db.insert("customers", { name: nombre, key, lastSaleAt: cuando, sales: 1 });
  }
}

export const setPaid = mutation({
  args: { token: v.string(), saleId: v.id("sales"), paid: v.boolean() },
  handler: async (ctx, { token, saleId, paid }) => {
    const quien = await requireUser(ctx, token);

    const sale = await ctx.db.get(saleId);
    if (!sale) throw new ConvexError("Esa venta ya no existe.");
    exigirDueño(quien, sale, "cobrar");
    if (!sale.customer) throw new ConvexError("Esa venta ya se había pagado al contado.");
    if (Boolean(sale.paidAt) === paid) return;

    await ctx.db.patch(saleId, { paidAt: paid ? Date.now() : undefined });

    // Cobrar un fiado es plata que entra; deshacer el cobro, plata que vuelve a salir.
    if (sale.sellerId) {
      const porciones = porcionesDe(sale.items);
      await anotar(ctx, {
        userId: sale.sellerId,
        kind: paid ? "venta" : "anulacion",
        amount: paid ? sale.total : -sale.total,
        portions: paid ? porciones : -porciones,
        note: `${nombreDeCliente(sale.customer)} · ${detalleVenta(sale.items)}`,
        saleId,
      });
    }
  },
});

// Todo lo que está por cobrar, juntado por persona.
export const debts = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);

    const pendientes = await ctx.db
      .query("sales")
      .withIndex("by_paidAt", (q) => q.eq("paidAt", undefined))
      .collect();

    const porCliente = new Map<
      string,
      { customer: string; total: number; since: number; sales: typeof pendientes }
    >();

    for (const sale of pendientes) {
      const nombre = sale.customer ? nombreDeCliente(sale.customer) : "";
      if (!nombre) continue;
      // "doña marta" y "Doña Marta" son la misma persona.
      const clave = claveDeCliente(nombre);
      const actual = porCliente.get(clave);
      if (actual) {
        actual.total += sale.total;
        actual.since = Math.min(actual.since, sale.createdAt);
        actual.sales.push(sale);
      } else {
        porCliente.set(clave, {
          customer: nombre,
          total: sale.total,
          since: sale.createdAt,
          sales: [sale],
        });
      }
    }

    const clientes = [...porCliente.values()]
      .map((c) => ({ ...c, sales: c.sales.sort((a, b) => b.createdAt - a.createdAt) }))
      .sort((a, b) => b.total - a.total);

    // Lo mismo visto al revés: a quién le deben. Cada fiado es plata que le entra a
    // quien vendió cuando lo cobre, y solo esa persona (o quien administra) lo cobra.
    const users = await ctx.db.query("users").collect();
    const nombres = new Map(users.map((u) => [u._id as string, u.name]));
    const porVendedor = new Map<string, { name: string; total: number; ventas: number }>();

    for (const sale of pendientes) {
      if (!sale.customer) continue;
      const clave = sale.sellerId ?? "sin-vendedor";
      const name = sale.sellerId
        ? (nombres.get(sale.sellerId) ?? "Cuenta eliminada")
        : "Sin vendedor";
      const actual = porVendedor.get(clave);
      if (actual) {
        actual.total += sale.total;
        actual.ventas += 1;
      } else {
        porVendedor.set(clave, { name, total: sale.total, ventas: 1 });
      }
    }

    const vendedores = [...porVendedor.entries()]
      .map(([userId, v]) => ({ userId, ...v }))
      .sort((a, b) => b.total - a.total);

    return {
      clientes,
      vendedores,
      total: clientes.reduce((sum, c) => sum + c.total, 0),
      oldest: clientes.length ? Math.min(...clientes.map((c) => c.since)) : null,
    };
  },
});

export const remove = mutation({
  args: { token: v.string(), saleId: v.id("sales") },
  handler: async (ctx, { token, saleId }) => {
    const quien = await requireUser(ctx, token);

    const sale = await ctx.db.get(saleId);
    if (!sale) throw new ConvexError("Esa venta ya no existe.");
    exigirDueño(quien, sale, "anular");

    // Si la venta ya estaba pagada, su plata también se deshace.
    if (sale.sellerId && sale.paidAt) {
      await anotar(ctx, {
        userId: sale.sellerId,
        kind: "anulacion",
        amount: -sale.total,
        portions: -porcionesDe(sale.items),
        note: `Venta anulada · ${detalleVenta(sale.items)}`,
      });
    }

    // Lo vendido vuelve a manos de quien vendió, que es de donde salió.
    for (const item of sale.items) {
      const product = await ctx.db.get(item.productId);
      if (!product) continue;

      if (sale.sellerId) {
        await sumarCarga(ctx, sale.sellerId, item.productId, item.quantity);
        continue;
      }

      // Las ventas anteriores al reparto salieron de la bodega: allá vuelven.
      const stockAfter = product.stock + item.quantity;
      await ctx.db.patch(item.productId, { stock: stockAfter });
      await ctx.db.insert("stockMoves", {
        productId: item.productId,
        kind: "ajuste",
        quantity: item.quantity,
        stockAfter,
        note: "Venta anulada",
        createdAt: Date.now(),
      });
    }
    await ctx.db.delete(saleId);
  },
});
