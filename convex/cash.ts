import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireUser } from "./auth";
import { pesos } from "./formato";

/** Lo que se movió en una caja. El signo dice todo: positivo entra, negativo sale. */
type Movimiento = {
  userId: Id<"users">;
  kind: Doc<"cashMoves">["kind"];
  amount: number;
  portions?: number;
  note?: string;
  saleId?: Id<"sales">;
  createdBy?: Id<"users">;
};

export async function buscarCaja(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("cashBoxes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

/** La caja de esa persona; se abre vacía la primera vez que le entra o le sale plata. */
async function cajaDe(ctx: MutationCtx, userId: Id<"users">) {
  const caja = await buscarCaja(ctx, userId);
  if (caja) return caja;

  const id = await ctx.db.insert("cashBoxes", {
    userId,
    balance: 0,
    sold: 0,
    portions: 0,
    added: 0,
    withdrawn: 0,
  });
  return (await ctx.db.get(id))!;
}

/**
 * Anota un movimiento y deja la caja al día. Es el único camino por el que cambia un
 * saldo, así el historial siempre explica hasta el último peso de lo que hay adentro.
 */
export async function anotar(ctx: MutationCtx, mov: Movimiento) {
  const caja = await cajaDe(ctx, mov.userId);
  const balance = caja.balance + mov.amount;

  const cambios: Partial<Doc<"cashBoxes">> = { balance };
  if (mov.kind === "venta" || mov.kind === "anulacion") {
    cambios.sold = caja.sold + mov.amount;
    cambios.portions = caja.portions + (mov.portions ?? 0);
  } else if (mov.amount > 0) {
    cambios.added = caja.added + mov.amount;
  } else {
    cambios.withdrawn = caja.withdrawn - mov.amount;
  }

  await ctx.db.patch(caja._id, cambios);
  await ctx.db.insert("cashMoves", {
    userId: mov.userId,
    kind: mov.kind,
    amount: mov.amount,
    balanceAfter: balance,
    note: mov.note,
    saleId: mov.saleId,
    createdBy: mov.createdBy,
    createdAt: Date.now(),
  });

  return balance;
}

/** Cómo se lee una venta en el historial de la caja: "3× Maní 100 g · 2× Almendras". */
export function detalleVenta(items: Doc<"sales">["items"]) {
  return items.map((i) => `${i.quantity}× ${i.name}`).join(" · ");
}

export function porcionesDe(items: Doc<"sales">["items"]) {
  return items.reduce((n, i) => n + i.quantity, 0);
}

/**
 * Lo que cada persona tiene en la mano y lo que lleva recaudado. Quien administra ve
 * todas las cajas; el resto, solo la suya.
 */
export const resumen = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const quien = await requireUser(ctx, token);
    const esAdmin = quien.admin === true;

    const users = await ctx.db.query("users").collect();
    const visibles = esAdmin ? users : users.filter((u) => u._id === quien._id);

    // Un fiado sin cobrar todavía no es plata: va aparte, anotado a quien vendió.
    const pendientes = await ctx.db
      .query("sales")
      .withIndex("by_paidAt", (q) => q.eq("paidAt", undefined))
      .collect();

    const porCobrar = new Map<string, number>();
    for (const sale of pendientes) {
      if (!sale.sellerId) continue;
      porCobrar.set(sale.sellerId, (porCobrar.get(sale.sellerId) ?? 0) + sale.total);
    }

    const cajas = await Promise.all(
      visibles.map(async (u) => {
        const caja = await buscarCaja(ctx, u._id);
        return {
          userId: u._id,
          name: u.name,
          yo: u._id === quien._id,
          balance: caja?.balance ?? 0,
          sold: caja?.sold ?? 0,
          portions: caja?.portions ?? 0,
          added: caja?.added ?? 0,
          withdrawn: caja?.withdrawn ?? 0,
          pending: porCobrar.get(u._id) ?? 0,
        };
      }),
    );

    // Uno se busca a sí mismo primero; el resto, por nombre.
    cajas.sort((a, b) => Number(b.yo) - Number(a.yo) || a.name.localeCompare(b.name, "es"));

    const suma = (campo: (c: (typeof cajas)[number]) => number) =>
      cajas.reduce((total, c) => total + campo(c), 0);

    return {
      admin: esAdmin,
      cajas,
      total: {
        balance: suma((c) => c.balance),
        sold: suma((c) => c.sold),
        portions: suma((c) => c.portions),
        added: suma((c) => c.added),
        withdrawn: suma((c) => c.withdrawn),
        pending: suma((c) => c.pending),
      },
    };
  },
});

/** Los últimos movimientos: de una caja si se pide una, o de todas si administras. */
export const movimientos = query({
  args: { token: v.string(), userId: v.optional(v.id("users")), limit: v.optional(v.number()) },
  handler: async (ctx, { token, userId, limit }) => {
    const quien = await requireUser(ctx, token);
    // Quien no administra solo mira lo suyo, pida lo que pida.
    const caja = quien.admin === true ? userId : quien._id;
    const cuantos = Math.min(Math.max(Math.round(limit ?? 25), 1), 500);

    // Se pide uno de más: si aparece, es que queda historia más atrás.
    const traidos = caja
      ? await ctx.db
          .query("cashMoves")
          .withIndex("by_user", (q) => q.eq("userId", caja))
          .order("desc")
          .take(cuantos + 1)
      : await ctx.db.query("cashMoves").withIndex("by_createdAt").order("desc").take(cuantos + 1);

    const hayMas = traidos.length > cuantos;
    const moves = hayMas ? traidos.slice(0, cuantos) : traidos;

    const users = await ctx.db.query("users").collect();
    const nombres = new Map(users.map((u) => [u._id as string, u.name]));

    const movimientos = moves.map((m) => ({
      _id: m._id,
      userId: m.userId,
      userName: nombres.get(m.userId) ?? "Cuenta eliminada",
      by: m.createdBy && m.createdBy !== m.userId ? (nombres.get(m.createdBy) ?? null) : null,
      kind: m.kind,
      amount: m.amount,
      balanceAfter: m.balanceAfter,
      note: m.note,
      createdAt: m.createdAt,
    }));

    return { movimientos, hayMas };
  },
});

/**
 * Meter o sacar plata de una caja a mano: el aporte para salir a vender, o lo que se
 * retira para ir a comprar más maní.
 */
export const mover = mutation({
  args: {
    token: v.string(),
    userId: v.id("users"),
    kind: v.union(v.literal("ingreso"), v.literal("retiro")),
    amount: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { token, userId, kind, amount, note }) => {
    const quien = await requireUser(ctx, token);
    // Cada quien mueve su propia caja; quien administra puede mover la de cualquiera.
    if (quien._id !== userId && quien.admin !== true) {
      throw new ConvexError("Solo puedes mover tu propia caja.");
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new ConvexError("Escribe un monto entero mayor que cero.");
    }

    const duenio = await ctx.db.get(userId);
    if (!duenio) throw new ConvexError("Esa cuenta ya no existe.");

    const saldo = (await buscarCaja(ctx, userId))?.balance ?? 0;
    if (kind === "retiro" && saldo < amount) {
      throw new ConvexError(
        `En la caja de ${duenio.name} hay ${pesos(saldo)} y estás retirando ${pesos(amount)}.`,
      );
    }

    const balance = await anotar(ctx, {
      userId,
      kind,
      amount: kind === "ingreso" ? amount : -amount,
      note: note?.trim() || undefined,
      createdBy: quien._id,
    });

    return { balance };
  },
});

/**
 * Rehace todas las cajas desde el historial. Sirve para estrenar el módulo con las
 * ventas que ya estaban anotadas, y para cuadrar si alguna vez algo quedara torcido.
 *
 *     npx convex run cash:recalcular
 */
export const recalcular = internalMutation({
  args: {},
  handler: async (ctx) => {
    const [users, sales, moves] = await Promise.all([
      ctx.db.query("users").collect(),
      ctx.db.query("sales").collect(),
      ctx.db.query("cashMoves").collect(),
    ]);

    const cuentas = new Map(
      users.map((u) => [
        u._id as string,
        { balance: 0, sold: 0, portions: 0, added: 0, withdrawn: 0 },
      ]),
    );

    // Lo cobrado sale de las ventas pagadas…
    for (const sale of sales) {
      const cuenta = sale.sellerId && sale.paidAt ? cuentas.get(sale.sellerId) : undefined;
      if (!cuenta) continue;
      cuenta.sold += sale.total;
      cuenta.portions += porcionesDe(sale.items);
      cuenta.balance += sale.total;
    }

    // …y los aportes y retiros, de lo que se anotó a mano.
    for (const move of moves) {
      const cuenta = cuentas.get(move.userId);
      if (!cuenta || (move.kind !== "ingreso" && move.kind !== "retiro")) continue;
      cuenta.balance += move.amount;
      if (move.amount > 0) cuenta.added += move.amount;
      else cuenta.withdrawn -= move.amount;
    }

    for (const [userId, cuenta] of cuentas) {
      const caja = await buscarCaja(ctx, userId as Id<"users">);
      if (caja) await ctx.db.patch(caja._id, cuenta);
      else await ctx.db.insert("cashBoxes", { userId: userId as Id<"users">, ...cuenta });
    }

    return [...cuentas.entries()].map(([userId, cuenta]) => ({
      name: users.find((u) => u._id === userId)?.name,
      ...cuenta,
    }));
  },
});
