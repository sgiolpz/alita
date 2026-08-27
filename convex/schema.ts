import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const portionType = v.union(v.literal("gramos"), v.literal("unidad"));

export default defineSchema({
  // Un producto es una presentación a la venta: "Maní tostado con cáscara 250 g".
  // El stock se cuenta en porciones listas para vender (bolsas o unidades).
  products: defineTable({
    name: v.string(),
    portionType,
    portionSize: v.number(), // gramos por porción, o cantidad de unidades por porción
    price: v.number(), // CLP por porción
    stock: v.number(), // porciones disponibles
    minStock: v.number(), // umbral de aviso
    active: v.boolean(),
    createdAt: v.number(),
  }).index("by_active", ["active"]),

  // Bitácora de todo lo que entra y sale del inventario.
  stockMoves: defineTable({
    productId: v.id("products"),
    kind: v.union(v.literal("entrada"), v.literal("ajuste"), v.literal("venta")),
    quantity: v.number(), // positivo entra, negativo sale
    stockAfter: v.number(),
    note: v.optional(v.string()),
    saleId: v.optional(v.id("sales")),
    createdAt: v.number(),
  })
    .index("by_product", ["productId"])
    .index("by_createdAt", ["createdAt"]),

  sales: defineTable({
    items: v.array(
      v.object({
        productId: v.id("products"),
        name: v.string(),
        portionLabel: v.string(),
        unitPrice: v.number(),
        quantity: v.number(),
        subtotal: v.number(),
      }),
    ),
    total: v.number(),
    customer: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_createdAt", ["createdAt"]),
});
