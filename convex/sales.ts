import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";

export const create = mutation({
  args: {
    items: v.array(v.object({ productId: v.id("products"), quantity: v.number() })),
    customer: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { items, customer, note }) => {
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
      if (product.stock < quantity) {
        throw new ConvexError(
          `Quedan ${product.stock} de ${product.name} y estás vendiendo ${quantity}.`,
        );
      }
      const portionLabel =
        product.portionType === "gramos"
          ? `${product.portionSize} g`
          : product.portionSize === 1
            ? "1 unidad"
            : `${product.portionSize} unidades`;

      lines.push({
        productId,
        product,
        line: {
          productId,
          name: product.name,
          portionLabel,
          unitPrice: product.price,
          quantity,
          subtotal: product.price * quantity,
        },
      });
    }

    const now = Date.now();
    const total = lines.reduce((sum, l) => sum + l.line.subtotal, 0);
    const saleId = await ctx.db.insert("sales", {
      items: lines.map((l) => l.line),
      total,
      customer: customer?.trim() || undefined,
      note: note?.trim() || undefined,
      createdAt: now,
    });

    for (const { productId, product, line } of lines) {
      const stockAfter = product.stock - line.quantity;
      await ctx.db.patch(productId, { stock: stockAfter });
      await ctx.db.insert("stockMoves", {
        productId,
        kind: "venta",
        quantity: -line.quantity,
        stockAfter,
        saleId,
        createdAt: now,
      });
    }

    return { saleId, total };
  },
});

// Ventas de un rango horario, calculado en el navegador para respetar la hora local.
export const listRange = query({
  args: { since: v.number(), until: v.number() },
  handler: async (ctx, { since, until }) => {
    const sales = await ctx.db
      .query("sales")
      .withIndex("by_createdAt", (q) => q.gte("createdAt", since).lt("createdAt", until))
      .order("desc")
      .collect();

    return {
      sales,
      total: sales.reduce((sum, s) => sum + s.total, 0),
      portions: sales.reduce(
        (sum, s) => sum + s.items.reduce((n, i) => n + i.quantity, 0),
        0,
      ),
    };
  },
});

export const remove = mutation({
  args: { saleId: v.id("sales") },
  handler: async (ctx, { saleId }) => {
    const sale = await ctx.db.get(saleId);
    if (!sale) throw new ConvexError("Esa venta ya no existe.");

    // Devolver al inventario lo que se había descontado.
    for (const item of sale.items) {
      const product = await ctx.db.get(item.productId);
      if (!product) continue;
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
