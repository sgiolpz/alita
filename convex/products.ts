import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { portionType } from "./schema";

function portionLabel(type: "gramos" | "unidad", size: number) {
  return type === "gramos" ? `${size} g` : size === 1 ? "1 unidad" : `${size} unidades`;
}

export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, { includeArchived }) => {
    const products = includeArchived
      ? await ctx.db.query("products").collect()
      : await ctx.db.query("products").withIndex("by_active", (q) => q.eq("active", true)).collect();

    return products
      .map((p) => ({ ...p, portionLabel: portionLabel(p.portionType, p.portionSize) }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    portionType,
    portionSize: v.number(),
    price: v.number(),
    stock: v.number(),
    minStock: v.number(),
  },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name) throw new ConvexError("El producto necesita un nombre.");
    if (args.portionSize <= 0) throw new ConvexError("La porción debe ser mayor que cero.");
    if (args.price < 0) throw new ConvexError("El precio no puede ser negativo.");
    if (args.stock < 0 || args.minStock < 0) throw new ConvexError("El stock no puede ser negativo.");

    const now = Date.now();
    const productId = await ctx.db.insert("products", {
      name,
      portionType: args.portionType,
      portionSize: args.portionSize,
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
        note: "Stock inicial",
        createdAt: now,
      });
    }

    return productId;
  },
});

export const update = mutation({
  args: {
    productId: v.id("products"),
    name: v.string(),
    portionType,
    portionSize: v.number(),
    price: v.number(),
    minStock: v.number(),
  },
  handler: async (ctx, { productId, ...fields }) => {
    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");
    const name = fields.name.trim();
    if (!name) throw new ConvexError("El producto necesita un nombre.");
    if (fields.portionSize <= 0) throw new ConvexError("La porción debe ser mayor que cero.");
    if (fields.price < 0) throw new ConvexError("El precio no puede ser negativo.");
    await ctx.db.patch(productId, { ...fields, name });
  },
});

// Suma porciones al inventario: una tanda nueva que llegó al depósito.
export const addStock = mutation({
  args: { productId: v.id("products"), quantity: v.number(), note: v.optional(v.string()) },
  handler: async (ctx, { productId, quantity, note }) => {
    if (quantity <= 0) throw new ConvexError("Ingresa una cantidad mayor que cero.");
    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");

    const stockAfter = product.stock + quantity;
    await ctx.db.patch(productId, { stock: stockAfter });
    await ctx.db.insert("stockMoves", {
      productId,
      kind: "entrada",
      quantity,
      stockAfter,
      note,
      createdAt: Date.now(),
    });
    return stockAfter;
  },
});

// Deja el stock en el número contado a mano: corrige mermas y errores.
export const setStock = mutation({
  args: { productId: v.id("products"), stock: v.number(), note: v.optional(v.string()) },
  handler: async (ctx, { productId, stock, note }) => {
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
  args: { productId: v.id("products"), active: v.boolean() },
  handler: async (ctx, { productId, active }) => {
    const product = await ctx.db.get(productId);
    if (!product) throw new ConvexError("Ese producto ya no existe.");
    await ctx.db.patch(productId, { active });
  },
});

export const moves = query({
  args: { productId: v.id("products"), limit: v.optional(v.number()) },
  handler: async (ctx, { productId, limit }) =>
    await ctx.db
      .query("stockMoves")
      .withIndex("by_product", (q) => q.eq("productId", productId))
      .order("desc")
      .take(limit ?? 20),
});
