import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { requireUser } from "./auth";
import {
  conMayusculaInicial,
  esPeriodo,
  indiceDePeriodo,
  montoDeCuota,
  periodoDe,
} from "./formato";

/** Hasta dónde llega una compra en cuotas: cinco años dan de sobra. */
const MAX_CUOTAS = 60;

/**
 * Lo que cuesta un período: los gastos que cayeron en él, las cuotas de compras
 * anteriores que todavía se están pagando, y las cuentas fijas que siguen vigentes.
 * Es una sola consulta porque la pantalla muestra las tres cosas juntas y sus totales
 * tienen que cuadrar entre sí.
 */
export const resumen = query({
  args: { token: v.string(), tzOffsetMinutes: v.number(), period: v.optional(v.string()) },
  handler: async (ctx, { token, tzOffsetMinutes, period }) => {
    await requireUser(ctx, token);

    const actual = periodoDe(Date.now(), tzOffsetMinutes);
    const periodo = period && esPeriodo(period) ? period : actual;
    const indice = indiceDePeriodo(periodo);

    const users = (await ctx.db.query("users").collect()).sort((a, b) =>
      a.name.localeCompare(b.name, "es"),
    );
    const nombres = new Map(users.map((u) => [u._id, u.name]));
    const quienEs = (userId: Id<"users">) => nombres.get(userId) ?? "Cuenta eliminada";

    const categorias = await ctx.db.query("expenseCategories").collect();
    const comoSeLlama = new Map(categorias.map((c) => [c._id as string, c.name]));
    const categoriaDe = (id: Id<"expenseCategories">) =>
      comoSeLlama.get(id) ?? "Categoría borrada";

    // Todo lo anotado hasta este período: una cuota de una compra vieja cae acá.
    const anotados = await ctx.db
      .query("expenses")
      .withIndex("by_period", (q) => q.lte("period", periodo))
      .collect();

    const gastos: Gasto[] = [];
    const cuotas: Gasto[] = [];

    for (const gasto of anotados) {
      // La primera cuota es la del período en que se compró; de ahí, una por mes.
      const cuota = indice - indiceDePeriodo(gasto.period) + 1;
      if (cuota < 1 || cuota > gasto.installments) continue;

      const fila = {
        _id: gasto._id,
        description: gasto.description,
        category: gasto.category,
        categoryName: categoriaDe(gasto.category),
        total: gasto.amount,
        installments: gasto.installments,
        cuota,
        // Lo que toca pagar en este período: el gasto entero si fue al contado.
        monto: montoDeCuota(gasto.amount, gasto.installments, cuota),
        restantes: gasto.installments - cuota,
        createdAt: gasto.createdAt,
        payerId: gasto.payerId,
        payer: quienEs(gasto.payerId),
      };

      (gasto.installments > 1 ? cuotas : gastos).push(fila);
    }

    // Lo que se anotó en este período para los fijos que varían.
    const anotadosDelPeriodo = new Map(
      (
        await ctx.db
          .query("fixedAmounts")
          .withIndex("by_period", (q) => q.eq("period", periodo))
          .collect()
      ).map((fila) => [fila.fixedId as string, fila.amount]),
    );

    // Una cuenta fija cuenta desde que se anotó y hasta su mes de término, si tiene.
    const fijos = (
      await ctx.db
        .query("fixedExpenses")
        .withIndex("by_startPeriod", (q) => q.lte("startPeriod", periodo))
        .collect()
    )
      .filter((fijo) => !fijo.endPeriod || indiceDePeriodo(fijo.endPeriod) >= indice)
      .map((fijo) => ({
        _id: fijo._id,
        name: fijo.name,
        variable: fijo.variable,
        endPeriod: fijo.endPeriod,
        payerId: fijo.payerId,
        payer: quienEs(fijo.payerId),
        // Lo que costó en este período. Null es "todavía no se anota", no cero.
        monto: fijo.variable ? (anotadosDelPeriodo.get(fijo._id) ?? null) : (fijo.amount ?? null),
      }))
      // Primero el que más pesa; los que faltan por anotar, al final.
      .sort((a, b) => (b.monto ?? -1) - (a.monto ?? -1));

    const recientes = (a: Gasto, b: Gasto) => b.createdAt - a.createdAt;
    gastos.sort(recientes);
    cuotas.sort(recientes);

    // En qué se fue la plata. Las cuentas fijas van aparte: no son de estas categorías.
    const porCategoria = new Map<string, number>();
    for (const gasto of [...gastos, ...cuotas]) {
      porCategoria.set(gasto.category, (porCategoria.get(gasto.category) ?? 0) + gasto.monto);
    }

    const suma = (filas: { monto: number }[]) => filas.reduce((n, f) => n + f.monto, 0);
    const totales = {
      gastos: suma(gastos),
      cuotas: suma(cuotas),
      fijos: fijos.reduce((n, f) => n + (f.monto ?? 0), 0),
      total: 0,
    };
    totales.total = totales.gastos + totales.cuotas + totales.fijos;

    /*
     * Cuánto puso cada quien. En un gasto suelto o en cuotas paga quien lo anotó; en
     * una cuenta fija, quien se eligió. Lo que todavía no tiene monto anotado no suma:
     * el reparto queda provisorio hasta que llegue esa cuenta.
     */
    const puesto = new Map<string, number>();
    const anotar = (userId: string, monto: number) =>
      puesto.set(userId, (puesto.get(userId) ?? 0) + monto);
    for (const gasto of [...gastos, ...cuotas]) anotar(gasto.payerId, gasto.monto);
    for (const fijo of fijos) anotar(fijo.payerId, fijo.monto ?? 0);

    const porPersona = users.map((u) => ({
      userId: u._id,
      name: u.name,
      pagado: puesto.get(u._id) ?? 0,
    }));

    /*
     * El período se reparte en partes iguales, así que a cada quien le toca la misma
     * parte del total. Quien puso de menos le pasa la diferencia a quien puso de más.
     *
     * La casa son dos, Ivanna y Sergio, y con dos esta cuenta da exactamente la
     * transferencia que los deja iguales. No se fija el dos en el código porque el
     * deployment de desarrollo tiene además una cuenta de pruebas, y ahí un reparto
     * a medias mentiría; con más gente esto muestra el movimiento más grande pendiente.
     */
    const parte = users.length ? Math.round(totales.total / users.length) : 0;
    const saldos = porPersona.map((p) => ({ ...p, saldo: p.pagado - parte }));
    const debe = [...saldos].sort((a, b) => a.saldo - b.saldo)[0];
    const puso = [...saldos].sort((a, b) => b.saldo - a.saldo)[0];
    const aTransferir = debe && puso ? Math.min(-debe.saldo, puso.saldo) : 0;
    const reparto =
      aTransferir > 0
        ? { monto: Math.round(aTransferir), de: debe.name, a: puso.name, deId: debe.userId }
        : null;

    return {
      periodo,
      actual,
      gastos,
      cuotas,
      fijos,
      porCategoria: [...porCategoria]
        .map(([category, monto]) => ({
          category,
          name: categoriaDe(category as Id<"expenseCategories">),
          monto,
        }))
        .sort((a, b) => b.monto - a.monto),
      totales,
      porPersona,
      parte,
      reparto,
      // Cuántos fijos variables esperan que alguien escriba lo que costaron.
      porAnotar: fijos.filter((f) => f.monto === null).length,
      // Para elegir quién paga una cuenta fija, sin pedir los usuarios aparte.
      personas: users.map((u) => ({ _id: u._id, name: u.name })),
      // Y las categorías que se ofrecen al anotar un gasto.
      categorias: categorias
        .filter((c) => c.active)
        .map((c) => ({ _id: c._id, name: c.name }))
        .sort(porNombre),
    };
  },
});

type Gasto = {
  _id: Id<"expenses">;
  description: string;
  category: Id<"expenseCategories">;
  categoryName: string;
  total: number;
  installments: number;
  cuota: number;
  monto: number;
  restantes: number;
  createdAt: number;
  payerId: Id<"users">;
  payer: string;
};

/** Todas las cuentas fijas, vigentes y terminadas: la sección donde se administran. */
export const fijos = query({
  args: { token: v.string(), tzOffsetMinutes: v.number() },
  handler: async (ctx, { token, tzOffsetMinutes }) => {
    await requireUser(ctx, token);

    const actual = periodoDe(Date.now(), tzOffsetMinutes);
    const indice = indiceDePeriodo(actual);

    const users = (await ctx.db.query("users").collect()).sort((a, b) =>
      a.name.localeCompare(b.name, "es"),
    );
    const nombres = new Map(users.map((u) => [u._id, u.name]));

    const delPeriodo = new Map(
      (
        await ctx.db
          .query("fixedAmounts")
          .withIndex("by_period", (q) => q.eq("period", actual))
          .collect()
      ).map((fila) => [fila.fixedId as string, fila.amount]),
    );

    const todos = (await ctx.db.query("fixedExpenses").collect()).map((fijo) => ({
      _id: fijo._id,
      name: fijo.name,
      variable: fijo.variable,
      amount: fijo.amount,
      startPeriod: fijo.startPeriod,
      endPeriod: fijo.endPeriod,
      payerId: fijo.payerId,
      payer: nombres.get(fijo.payerId) ?? "Cuenta eliminada",
      // Terminado es el que ya no se cuenta en el período que corre.
      vigente: !fijo.endPeriod || indiceDePeriodo(fijo.endPeriod) >= indice,
      // Lo que vale en el período que corre: el suyo, o lo anotado si varía.
      monto: fijo.variable ? (delPeriodo.get(fijo._id) ?? null) : (fijo.amount ?? null),
    }));

    return {
      actual,
      fijos: todos.sort((a, b) =>
        a.vigente === b.vigente ? (b.monto ?? -1) - (a.monto ?? -1) : a.vigente ? -1 : 1,
      ),
      personas: users.map((u) => ({ _id: u._id, name: u.name })),
      total: todos.filter((f) => f.vigente).reduce((n, f) => n + (f.monto ?? 0), 0),
    };
  },
});

export const crear = mutation({
  args: {
    token: v.string(),
    description: v.string(),
    amount: v.number(),
    category: v.id("expenseCategories"),
    installments: v.number(),
    payerId: v.id("users"),
    tzOffsetMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const quien = await requireUser(ctx, args.token);

    const description = conMayusculaInicial(args.description);
    if (!description) throw new ConvexError("Escribe en qué se gastó.");

    const categoria = await ctx.db.get(args.category);
    if (!categoria) throw new ConvexError("Esa categoría ya no existe.");

    const pagador = await ctx.db.get(args.payerId);
    if (!pagador) throw new ConvexError("Esa cuenta ya no existe.");

    const amount = enPesos(args.amount);
    const installments = Math.round(args.installments);
    if (!Number.isFinite(installments) || installments < 1 || installments > MAX_CUOTAS) {
      throw new ConvexError(`Las cuotas van de 1 a ${MAX_CUOTAS}.`);
    }

    const createdAt = Date.now();
    return await ctx.db.insert("expenses", {
      description,
      amount,
      category: args.category,
      installments,
      // La fecha del gasto es la de ahora: de ella sale el período, y de ahí las cuotas.
      period: periodoDe(createdAt, args.tzOffsetMinutes),
      payerId: args.payerId,
      createdBy: quien._id,
      createdAt,
    });
  },
});

/** Borrar un gasto. Los gastos son de la casa, así que cualquiera puede corregirlos. */
export const eliminar = mutation({
  args: { token: v.string(), expenseId: v.id("expenses") },
  handler: async (ctx, { token, expenseId }) => {
    await requireUser(ctx, token);

    const gasto = await ctx.db.get(expenseId);
    if (!gasto) throw new ConvexError("Ese gasto ya no existe.");
    await ctx.db.delete(expenseId);
  },
});

/**
 * Corregir en qué se gastó. Solo cambia el texto: el monto, las cuotas y quién pagó
 * mueven los totales y el reparto, y para eso se borra y se anota de nuevo.
 */
export const cambiarTexto = mutation({
  args: { token: v.string(), expenseId: v.id("expenses"), description: v.string() },
  handler: async (ctx, { token, expenseId, description }) => {
    await requireUser(ctx, token);

    const gasto = await ctx.db.get(expenseId);
    if (!gasto) throw new ConvexError("Ese gasto ya no existe.");

    const texto = conMayusculaInicial(description);
    if (!texto) throw new ConvexError("Escribe en qué se gastó.");
    if (texto !== gasto.description) await ctx.db.patch(expenseId, { description: texto });
    return texto;
  },
});

export const crearFijo = mutation({
  args: {
    token: v.string(),
    name: v.string(),
    variable: v.boolean(),
    // Solo lo trae el de monto parejo. El que varía nace sin monto: el de cada
    // período se anota después, cuando llega la cuenta.
    amount: v.optional(v.number()),
    endPeriod: v.optional(v.string()),
    payerId: v.id("users"),
    tzOffsetMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const quien = await requireUser(ctx, args.token);

    const name = conMayusculaInicial(args.name);
    if (!name) throw new ConvexError("Escribe el nombre del gasto fijo.");

    if (!args.variable && args.amount === undefined) {
      throw new ConvexError("Escribe el monto, o marca que cambia cada mes.");
    }
    const amount = args.amount === undefined ? undefined : enPesos(args.amount);

    const payer = await ctx.db.get(args.payerId);
    if (!payer) throw new ConvexError("Esa cuenta ya no existe.");

    const startPeriod = periodoDe(Date.now(), args.tzOffsetMinutes);

    return await ctx.db.insert("fixedExpenses", {
      name,
      variable: args.variable,
      // El de monto parejo lo lleva encima; el que varía lo lleva período a período.
      amount: args.variable ? undefined : amount,
      startPeriod,
      endPeriod: revisarTermino(args.endPeriod, startPeriod),
      payerId: args.payerId,
      createdBy: quien._id,
      createdAt: Date.now(),
    });
  },
});

/**
 * Cambiar una cuenta fija: el nombre, de qué clase es, cuánto, quién paga o hasta
 * cuándo va. Lo que ya se anotó período a período no se toca, así que pasar de parejo
 * a variable y volver no pierde nada.
 */
export const actualizarFijo = mutation({
  args: {
    token: v.string(),
    fixedId: v.id("fixedExpenses"),
    name: v.string(),
    variable: v.boolean(),
    amount: v.optional(v.number()),
    endPeriod: v.optional(v.string()),
    payerId: v.id("users"),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx, args.token);

    const fijo = await ctx.db.get(args.fixedId);
    if (!fijo) throw new ConvexError("Esa cuenta ya no existe.");

    const name = conMayusculaInicial(args.name);
    if (!name) throw new ConvexError("Escribe el nombre del gasto fijo.");

    if (!args.variable && args.amount === undefined) {
      throw new ConvexError("Escribe el monto, o marca que cambia cada mes.");
    }
    const amount = args.amount === undefined ? undefined : enPesos(args.amount);

    const payer = await ctx.db.get(args.payerId);
    if (!payer) throw new ConvexError("Esa cuenta ya no existe.");

    await ctx.db.patch(args.fixedId, {
      name,
      variable: args.variable,
      amount: args.variable ? undefined : amount,
      endPeriod: revisarTermino(args.endPeriod, fijo.startPeriod),
      payerId: args.payerId,
    });

    return name;
  },
});

/**
 * Lo que costó un gasto fijo variable en un período. Se escribe cuando llega la cuenta,
 * desde el propio período que se está mirando, y se puede corregir las veces que haga falta.
 */
export const anotarMonto = mutation({
  args: {
    token: v.string(),
    fixedId: v.id("fixedExpenses"),
    period: v.string(),
    amount: v.number(),
  },
  handler: async (ctx, { token, fixedId, period, amount }) => {
    const quien = await requireUser(ctx, token);

    const fijo = await ctx.db.get(fixedId);
    if (!fijo) throw new ConvexError("Esa cuenta ya no existe.");
    if (!fijo.variable) {
      throw new ConvexError("Esa cuenta tiene el mismo monto todos los meses.");
    }
    if (!esPeriodo(period)) throw new ConvexError("Ese período no existe.");

    // Fuera de su vigencia la cuenta no se cuenta, así que tampoco se le anota nada.
    const cuando = indiceDePeriodo(period);
    if (cuando < indiceDePeriodo(fijo.startPeriod)) {
      throw new ConvexError("Esa cuenta todavía no existía en ese período.");
    }
    if (fijo.endPeriod && cuando > indiceDePeriodo(fijo.endPeriod)) {
      throw new ConvexError("Esa cuenta ya estaba terminada en ese período.");
    }

    const pesos = enPesos(amount);
    const anotado = await ctx.db
      .query("fixedAmounts")
      .withIndex("by_fixed_period", (q) => q.eq("fixedId", fixedId).eq("period", period))
      .unique();

    if (anotado) {
      if (anotado.amount !== pesos) {
        await ctx.db.patch(anotado._id, { amount: pesos, updatedAt: Date.now() });
      }
    } else {
      await ctx.db.insert("fixedAmounts", {
        fixedId,
        period,
        amount: pesos,
        createdBy: quien._id,
        createdAt: Date.now(),
      });
    }

    return pesos;
  },
});

/**
 * Dar de baja una cuenta fija sin borrar lo que ya costó: se cuenta hasta este
 * período y de ahí en adelante deja de aparecer.
 */
export const terminarFijo = mutation({
  args: { token: v.string(), fixedId: v.id("fixedExpenses"), tzOffsetMinutes: v.number() },
  handler: async (ctx, { token, fixedId, tzOffsetMinutes }) => {
    await requireUser(ctx, token);

    const fijo = await ctx.db.get(fixedId);
    if (!fijo) throw new ConvexError("Esa cuenta ya no existe.");

    const actual = periodoDe(Date.now(), tzOffsetMinutes);
    // Una cuenta anotada recién no puede terminar antes de empezar.
    const endPeriod =
      indiceDePeriodo(actual) < indiceDePeriodo(fijo.startPeriod) ? fijo.startPeriod : actual;
    await ctx.db.patch(fixedId, { endPeriod });
    return endPeriod;
  },
});

export const eliminarFijo = mutation({
  args: { token: v.string(), fixedId: v.id("fixedExpenses") },
  handler: async (ctx, { token, fixedId }) => {
    await requireUser(ctx, token);

    const fijo = await ctx.db.get(fixedId);
    if (!fijo) throw new ConvexError("Esa cuenta ya no existe.");

    // Con la cuenta se van los montos que se le anotaron: sin ella no significan nada.
    for (const mes of await ctx.db
      .query("fixedAmounts")
      .withIndex("by_fixed", (q) => q.eq("fixedId", fixedId))
      .collect()) {
      await ctx.db.delete(mes._id);
    }
    await ctx.db.delete(fixedId);
  },
});

/**
 * Las categorías van por nombre, salvo "Otro", que es el cajón de sastre y siempre
 * cierra la lista: al elegir se busca primero la que corresponde, y esa es la última.
 */
function porNombre(a: { name: string }, b: { name: string }) {
  const cajon = (nombre: string) => /^otros?$/.test(nombre.trim().toLocaleLowerCase("es"));
  if (cajon(a.name) !== cajon(b.name)) return cajon(a.name) ? 1 : -1;
  return a.name.localeCompare(b.name, "es");
}

/** Un monto en pesos: entero y mayor que cero, que es lo que se puede gastar. */
function enPesos(monto: number) {
  const pesos = Math.round(monto);
  if (!Number.isFinite(pesos) || pesos <= 0) {
    throw new ConvexError("El monto tiene que ser mayor que cero.");
  }
  return pesos;
}

/** El mes de término, si se puso uno: nunca antes del período en que empieza. */
function revisarTermino(endPeriod: string | undefined, startPeriod: string) {
  if (!endPeriod) return undefined;
  if (!esPeriodo(endPeriod)) throw new ConvexError("Ese mes de término no existe.");
  if (indiceDePeriodo(endPeriod) < indiceDePeriodo(startPeriod)) {
    throw new ConvexError("El gasto no puede terminar antes de empezar.");
  }
  return endPeriod;
}

/* ------------------------------------------------------------------------- */
/* Las categorías de un gasto, que se administran desde la propia aplicación. */

/** Todas, con cuántos gastos usan cada una: sin eso no se sabe cuál se puede borrar. */
export const categorias = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);

    const gastos = await ctx.db.query("expenses").collect();
    const usos = new Map<string, number>();
    for (const gasto of gastos) {
      usos.set(gasto.category, (usos.get(gasto.category) ?? 0) + 1);
    }

    return (await ctx.db.query("expenseCategories").collect())
      .map((categoria) => ({
        _id: categoria._id,
        name: categoria.name,
        active: categoria.active,
        usos: usos.get(categoria._id) ?? 0,
      }))
      .sort((a, b) => (a.active === b.active ? porNombre(a, b) : a.active ? -1 : 1));
  },
});

export const crearCategoria = mutation({
  args: { token: v.string(), name: v.string() },
  handler: async (ctx, { token, name }) => {
    const quien = await requireUser(ctx, token);

    const nombre = conMayusculaInicial(name);
    if (!nombre) throw new ConvexError("Escribe el nombre de la categoría.");
    await exigirNombreLibre(ctx, nombre);

    return await ctx.db.insert("expenseCategories", {
      name: nombre,
      active: true,
      createdBy: quien._id,
      createdAt: Date.now(),
    });
  },
});

/** Cambiarle el nombre. Los gastos siguen apuntando a la misma fila, así que no se pierde nada. */
export const renombrarCategoria = mutation({
  args: { token: v.string(), categoryId: v.id("expenseCategories"), name: v.string() },
  handler: async (ctx, { token, categoryId, name }) => {
    await requireUser(ctx, token);

    const categoria = await ctx.db.get(categoryId);
    if (!categoria) throw new ConvexError("Esa categoría ya no existe.");

    const nombre = conMayusculaInicial(name);
    if (!nombre) throw new ConvexError("Escribe el nombre de la categoría.");
    if (nombre !== categoria.name) {
      await exigirNombreLibre(ctx, nombre);
      await ctx.db.patch(categoryId, { name: nombre });
    }
    return nombre;
  },
});

/**
 * Archivar una categoría la saca de la lista al anotar un gasto, pero los que ya la
 * usaban la siguen nombrando. Es la salida para las que ya no se usan y no se pueden borrar.
 */
export const archivarCategoria = mutation({
  args: { token: v.string(), categoryId: v.id("expenseCategories"), active: v.boolean() },
  handler: async (ctx, { token, categoryId, active }) => {
    await requireUser(ctx, token);

    const categoria = await ctx.db.get(categoryId);
    if (!categoria) throw new ConvexError("Esa categoría ya no existe.");
    await ctx.db.patch(categoryId, { active });
  },
});

/** Borrarla del todo. Solo si no hay ningún gasto anotado con ella. */
export const eliminarCategoria = mutation({
  args: { token: v.string(), categoryId: v.id("expenseCategories") },
  handler: async (ctx, { token, categoryId }) => {
    await requireUser(ctx, token);

    const categoria = await ctx.db.get(categoryId);
    if (!categoria) throw new ConvexError("Esa categoría ya no existe.");

    const usos = (await ctx.db.query("expenses").collect()).filter(
      (gasto) => gasto.category === categoryId,
    ).length;
    if (usos > 0) {
      const uno = usos === 1;
      throw new ConvexError(
        `${uno ? "Hay un gasto" : `Hay ${usos} gastos`} con esa categoría. Archívala para dejar de ofrecerla.`,
      );
    }

    await ctx.db.delete(categoryId);
  },
});

/**
 * Crea las categorías con las que parte el módulo, si todavía no hay ninguna. Va como
 * función interna: se corre una vez por deployment desde la CLI.
 *
 *     npx convex run expenses:sembrarCategorias
 */
export const sembrarCategorias = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existentes = await ctx.db.query("expenseCategories").collect();
    if (existentes.length > 0) return { creadas: 0 };

    const nombres = ["Casa", "Alimento", "Auto", "Vacaciones", "Transporte", "Ocio", "Otro"];
    for (const name of nombres) {
      await ctx.db.insert("expenseCategories", { name, active: true, createdAt: Date.now() });
    }
    return { creadas: nombres.length };
  },
});

/** Dos categorías con el mismo nombre solo confunden a quien elige. */
async function exigirNombreLibre(ctx: QueryCtx, nombre: string) {
  const clave = nombre.toLocaleLowerCase("es");
  const repetida = (await ctx.db.query("expenseCategories").collect()).some(
    (categoria) => categoria.name.toLocaleLowerCase("es") === clave,
  );
  if (repetida) throw new ConvexError(`Ya existe la categoría ${nombre}.`);
}
