import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const portionType = v.union(v.literal("gramos"), v.literal("unidad"));

export default defineSchema({
  // Un producto es una presentación a la venta: un nombre con su porción y su precio.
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

  // Quién puede entrar. La contraseña nunca se guarda: solo su derivación PBKDF2
  // con una sal distinta por usuario.
  users: defineTable({
    username: v.string(), // en minúsculas, es lo que se escribe al entrar
    name: v.string(), // como se muestra en pantalla
    // Manda en la pantalla de usuarios: crea cuentas y cambia contraseñas.
    admin: v.optional(v.boolean()),
    salt: v.string(),
    hash: v.string(),
  }).index("by_username", ["username"]),

  // Una sesión abierta. El token vive en el navegador y acompaña cada llamada.
  sessions: defineTable({
    token: v.string(),
    userId: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.number(),
  }).index("by_token", ["token"]),

  // Cada persona a la que le has fiado alguna vez, para no volver a escribir su
  // nombre entero ni terminar con "Marta", "marta" y "Doña Marta" por separado.
  customers: defineTable({
    name: v.string(), // como se escribió la última vez
    key: v.string(), // el mismo nombre en minúsculas, para reconocerlo
    lastSaleAt: v.number(),
    sales: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_lastSaleAt", ["lastSaleAt"]),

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
    // Con cliente, la venta quedó fiada: se la lleva ahora y paga después.
    customer: v.optional(v.string()),
    // Cuándo se pagó. Una venta al contado nace pagada; un fiado no tiene fecha
    // hasta que el cliente salda, así que su ausencia es la deuda por cobrar.
    paidAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_paidAt", ["paidAt"]),
});
