import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { categoriaDeVehiculo, itemDeVehiculo, tipoDeMovimiento } from "./auto";

export const portionType = v.union(v.literal("gramos"), v.literal("unidad"));

// Un elemento de una mezcla. Un producto puede ser una sola cosa —250 g de maní— o
// una bolsa con varias: almendra 40 g y maní 35 g siguen siendo un solo producto,
// una sola bolsa y un solo precio.
export const componentType = v.object({
  name: v.string(),
  portionType,
  portionSize: v.number(),
});

export default defineSchema({
  // Un producto es una presentación a la venta: un nombre con su porción y su precio.
  // El stock se cuenta en porciones listas para vender (bolsas o unidades).
  products: defineTable({
    name: v.string(),
    portionType,
    portionSize: v.number(), // gramos por porción, o cantidad de unidades por porción
    // Lo que va dentro de la bolsa cuando el producto es una mezcla. Sin esto, el
    // producto es una sola cosa y portionType/portionSize la describen enteros.
    components: v.optional(v.array(componentType)),
    price: v.number(), // CLP por porción
    stock: v.number(), // porciones disponibles
    minStock: v.number(), // umbral de aviso
    active: v.boolean(),
    createdAt: v.number(),
  }).index("by_active", ["active"]),

  // Bitácora de todo lo que entra y sale del inventario.
  stockMoves: defineTable({
    productId: v.id("products"),
    kind: v.union(
      v.literal("entrada"),
      v.literal("ajuste"),
      v.literal("venta"), // ventas anteriores al reparto por persona
      v.literal("entrega"),
      v.literal("devolucion"),
      // Un conteo de lo que lleva alguien: la bodega no se mueve, cambia su carga.
      v.literal("ajusteCarga"),
    ),
    quantity: v.number(), // positivo entra, negativo sale
    // Lo que quedó en bodega; en un ajusteCarga, lo que quedó llevando esa persona.
    stockAfter: v.number(),
    // Lo que se pagó por la tanda, cuando el movimiento es una entrada. Guardarlo aquí
    // deja que después se calcule el costo de cada porción con el método que se elija.
    cost: v.optional(v.number()),
    // Quién recibió la entrega o quién hizo la devolución.
    userId: v.optional(v.id("users")),
    note: v.optional(v.string()),
    saleId: v.optional(v.id("sales")),
    createdAt: v.number(),
  })
    .index("by_product", ["productId"])
    .index("by_createdAt", ["createdAt"]),

  // Lo que cada persona lleva encima para vender. La bodega ya se lo entregó, y
  // al registrar una venta el descuento sale de aquí, no del stock central.
  holdings: defineTable({
    userId: v.id("users"),
    productId: v.id("products"),
    stock: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_product", ["userId", "productId"])
    .index("by_product", ["productId"]),

  // La caja de cada persona: la plata que tiene en mano y lo que lleva recaudado.
  // Se mantiene al día con cada venta y cada movimiento, así mirar lo recaudado no
  // obliga a recorrer el historial entero.
  cashBoxes: defineTable({
    userId: v.id("users"),
    balance: v.number(), // plata en mano
    sold: v.number(), // dinero cobrado por ventas
    portions: v.number(), // porciones vendidas y cobradas
    added: v.number(), // plata agregada a mano
    withdrawn: v.number(), // plata retirada a mano
  }).index("by_user", ["userId"]),

  // Cada entrada y salida de plata, para que el saldo siempre se pueda explicar.
  cashMoves: defineTable({
    userId: v.id("users"),
    kind: v.union(
      v.literal("venta"), // una venta que se cobró
      v.literal("anulacion"), // una venta anulada o un cobro deshecho
      v.literal("ingreso"), // plata que se agrega a mano
      v.literal("retiro"), // plata que sale: comprar maní, abastecerse
    ),
    amount: v.number(), // positivo entra, negativo sale
    balanceAfter: v.number(),
    note: v.optional(v.string()),
    saleId: v.optional(v.id("sales")),
    createdBy: v.optional(v.id("users")), // quién lo anotó, si fue a mano
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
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

  // El peso de cada persona, un registro por día. El día se guarda escrito
  // (AAAA-MM-DD) para que dos pesajes del mismo día no puedan convivir, y aparte
  // queda la hora exacta en que se anotó.
  weights: defineTable({
    userId: v.id("users"),
    kg: v.number(),
    day: v.string(),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()), // cuándo se corrigió, si se corrigió
    // Anotado después, para un día que ya pasó: se sabe el día pero no la hora del
    // pesaje, así que createdAt dice cuándo se escribió y no cuándo se pesó.
    backdated: v.optional(v.boolean()),
  })
    .index("by_user_day", ["userId", "day"])
    .index("by_day", ["day"]),

  // En qué se fue la plata. Las administra quien usa la app, así que son filas y no
  // una lista fija en el código.
  expenseCategories: defineTable({
    name: v.string(),
    active: v.boolean(), // archivada deja de ofrecerse, pero lo viejo la sigue nombrando
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
  }).index("by_active", ["active"]),

  // Un gasto del hogar. El monto es el total aunque se pague en cuotas, y el período
  // es el ciclo del 25 al 25 en el que cayó: de ahí arrancan las cuotas.
  expenses: defineTable({
    description: v.string(),
    amount: v.number(), // CLP, el total del gasto
    category: v.id("expenseCategories"),
    installments: v.number(), // 1 es al contado
    period: v.string(), // AAAA-MM del período de la primera cuota
    // Quién lo pagó, que es de quien es el gasto para el reparto. Se elige al anotarlo:
    // casi siempre es quien está escribiendo, pero uno puede anotar lo que pagó el otro.
    payerId: v.id("users"),
    createdBy: v.id("users"), // quién lo escribió
    createdAt: v.number(),
  }).index("by_period", ["period"]),

  // Un gasto que se repite período a período: se anota una vez y se cuenta solo,
  // hasta el mes de término si es que tiene uno.
  //
  // Hay de dos clases. Los de monto parejo —el internet, los gastos comunes— traen su
  // monto acá y valen lo mismo en todos los períodos. Los que varían —el agua, la luz—
  // no tienen monto propio: el de cada período se anota aparte, en fixedAmounts.
  fixedExpenses: defineTable({
    name: v.string(), // de qué es la cuenta, escrito por quien la anota
    variable: v.boolean(), // true cuando el monto cambia de un período a otro
    amount: v.optional(v.number()), // el monto de todos los meses, si no varía
    startPeriod: v.string(), // desde qué período se cuenta
    endPeriod: v.optional(v.string()), // el último que lo cuenta; sin esto, es indefinido
    payerId: v.id("users"), // a quién le toca pagarlo
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_startPeriod", ["startPeriod"]),

  // Lo que costó un gasto fijo variable en un período. Mientras no exista la fila, ese
  // período lo tiene pendiente de anotar y no suma nada.
  fixedAmounts: defineTable({
    fixedId: v.id("fixedExpenses"),
    period: v.string(),
    amount: v.number(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_fixed_period", ["fixedId", "period"])
    .index("by_period", ["period"])
    .index("by_fixed", ["fixedId"]),

  // Un vehículo de la casa. Sus gastos viven en vehicleEvents: el total, la última
  // mantención y la próxima se calculan de ahí, así no hay dos números que se desfasen.
  vehicles: defineTable({
    brand: v.string(), // marca
    model: v.string(),
    year: v.number(),
    plate: v.string(), // patente en mayúsculas y sin guiones, para reconocerla
    color: v.optional(v.string()),
    vin: v.optional(v.string()), // número de chasis o VIN
    notes: v.optional(v.string()),
    // Cada cuántos km toca mantención. Casi siempre 10.000, pero hay marcas que piden otra.
    interval: v.number(),
    active: v.boolean(), // archivado deja de aparecer en el panel, pero guarda su historia
    createdBy: v.id("users"),
    createdAt: v.number(),
  }).index("by_plate", ["plate"]),

  // Todo lo que se le hizo o se le compró a un vehículo, en una sola bitácora: así el
  // historial y los totales de cualquier período salen de una misma consulta.
  vehicleEvents: defineTable({
    vehicleId: v.id("vehicles"),
    kind: tipoDeMovimiento,
    // En qué fue la compra o el gasto. Las mantenciones y reparaciones no la llevan.
    category: v.optional(categoriaDeVehiculo),
    day: v.string(), // AAAA-MM-DD, el día en que se hizo o se compró
    // El cuentakilómetros ese día. Obligatorio en una mantención: de ahí sale la próxima.
    km: v.optional(v.number()),
    // La pauta que se hizo: la mantención de los 70.000, aunque el auto llegara con 73.000.
    milestone: v.optional(v.number()),
    // Un resumen opcional: "Compra en Autoplanet", "Embrague". El detalle va en items.
    description: v.string(),
    provider: v.optional(v.string()), // taller, servicentro o tienda
    // Lo que se hizo o se compró, línea por línea, cada una con su monto, como en Gastos.
    // En el taller cada línea dice si fue mano de obra, un repuesto o un insumo.
    items: v.optional(v.array(itemDeVehiculo)),
    // Lo que costó en total, en CLP: siempre la suma exacta de las líneas.
    amount: v.number(),
    // De la primera versión, antes de las líneas. Un movimiento que los tenga los pierde
    // la próxima vez que se edite: el formulario los pasa a líneas.
    parts: v.optional(v.string()),
    supplies: v.optional(v.string()),
    laborCost: v.optional(v.number()),
    partsCost: v.optional(v.number()),
    notes: v.optional(v.string()),
    // Fotos y comprobantes guardados en el almacenamiento de archivos de Convex.
    files: v.optional(v.array(v.object({ storageId: v.id("_storage"), name: v.string() }))),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  }).index("by_vehicle_day", ["vehicleId", "day"]),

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
    // Quién vendió: la venta salió de lo que esa persona llevaba.
    sellerId: v.optional(v.id("users")),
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
