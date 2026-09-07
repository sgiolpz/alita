import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireUser } from "./auth";
import { diaLocal, kilos } from "./formato";

/** Entre cuánto y cuánto pesa una persona. Fuera de ahí el número no está en kilos. */
const MINIMO = 20;
const MAXIMO = 300;

/** Cuántos pesajes de cada quien se miran: uno al día, alcanza para más de un año. */
const HISTORIA = 400;

/** Cuántos días trae el historial cuando nadie pide más. */
const PAGINA = 14;

/**
 * El peso tal como se guarda: kilos con un decimal. Lo que no sea un número, o caiga
 * fuera de lo que pesa una persona, no entra a la base.
 */
function enKilos(kg: number) {
  if (!Number.isFinite(kg)) {
    throw new ConvexError("Escribe tu peso en kilos, por ejemplo 72,4.");
  }

  const peso = redondear(kg);
  if (peso < MINIMO || peso > MAXIMO) {
    throw new ConvexError(`El peso va en kilos, entre ${MINIMO} y ${MAXIMO}.`);
  }
  return peso;
}

/** Un decimal basta: es lo que muestra una pesa de baño. */
function redondear(kg: number) {
  return Math.round(kg * 10) / 10;
}

/**
 * El peso de todos: lo último de cada quien y el historial por día, del más nuevo al
 * más viejo. Anotar es cosa de cada persona, pero mirar la evolución es de los dos.
 */
export const historial = query({
  args: { token: v.string(), tzOffsetMinutes: v.number(), limit: v.optional(v.number()) },
  handler: async (ctx, { token, tzOffsetMinutes, limit }) => {
    const quien = await requireUser(ctx, token);
    const hoy = diaLocal(Date.now(), tzOffsetMinutes);
    const dias = Math.min(Math.max(limit ?? PAGINA, PAGINA), 200);

    const users = (await ctx.db.query("users").collect()).sort((a, b) =>
      a.name.localeCompare(b.name, "es"),
    );

    // Cada quien con sus pesajes, del más nuevo al más viejo. El índice ordena por día,
    // así que el primero es siempre el último que se pesó.
    const porPersona = await Promise.all(
      users.map(async (u) => ({
        user: u,
        pesajes: await ctx.db
          .query("weights")
          .withIndex("by_user_day", (q) => q.eq("userId", u._id))
          .order("desc")
          .take(HISTORIA),
      })),
    );

    const personas = porPersona.map(({ user, pesajes }) => ({
      userId: user._id,
      name: user.name,
      yo: user._id === quien._id,
      ultimo: pesajes[0]
        ? { _id: pesajes[0]._id, kg: pesajes[0].kg, day: pesajes[0].day }
        : null,
      // Cuánto subió o bajó desde la vez anterior. Sin una anterior, no hay cambio que contar.
      cambio: pesajes.length > 1 ? redondear(pesajes[0].kg - pesajes[1].kg) : null,
      // La evolución dibujable: del pesaje más viejo al más nuevo.
      serie: pesajes
        .slice(0, 30)
        .map((p) => p.kg)
        .reverse(),
    }));

    const pesajes = porPersona
      .flatMap(({ user, pesajes }) =>
        pesajes.map((pesaje, i) => ({
          _id: pesaje._id,
          userId: user._id,
          name: user.name,
          yo: user._id === quien._id,
          kg: pesaje.kg,
          day: pesaje.day,
          createdAt: pesaje.createdAt,
          updatedAt: pesaje.updatedAt,
          // Contra el pesaje anterior de esa misma persona, no contra la fila de arriba.
          cambio: i + 1 < pesajes.length ? redondear(pesaje.kg - pesajes[i + 1].kg) : null,
        })),
      )
      // Del más reciente al más antiguo; dentro de un mismo día, el último anotado primero.
      .sort((a, b) => (a.day === b.day ? b.createdAt - a.createdAt : (a.day < b.day ? 1 : -1)));

    // Un día es una jornada con lo que pesó cada quien. Como los pesajes ya vienen del
    // más nuevo al más viejo, el mapa guarda los días en ese mismo orden.
    const jornadas = new Map<string, typeof pesajes>();
    for (const pesaje of pesajes) {
      const jornada = jornadas.get(pesaje.day);
      if (jornada) jornada.push(pesaje);
      else jornadas.set(pesaje.day, [pesaje]);
    }

    const historia = [...jornadas].map(([day, delDia]) => ({ day, pesajes: delDia }));

    return {
      hoy,
      personas,
      dias: historia.slice(0, dias),
      hayMas: historia.length > dias,
    };
  },
});

/**
 * Anotar el peso del día. Uno solo por persona y por día: si ya está, se corrige en
 * vez de anotarse de nuevo.
 */
export const registrar = mutation({
  args: { token: v.string(), kg: v.number(), tzOffsetMinutes: v.number() },
  handler: async (ctx, { token, kg, tzOffsetMinutes }) => {
    const quien = await requireUser(ctx, token);
    const peso = enKilos(kg);
    const day = diaLocal(Date.now(), tzOffsetMinutes);

    const anotado = await ctx.db
      .query("weights")
      .withIndex("by_user_day", (q) => q.eq("userId", quien._id).eq("day", day))
      .unique();

    if (anotado) {
      throw new ConvexError(
        `Hoy ya anotaste ${kilos(anotado.kg)}. Corrige ese pesaje si el número cambió.`,
      );
    }

    await ctx.db.insert("weights", { userId: quien._id, kg: peso, day, createdAt: Date.now() });
    return peso;
  },
});

/**
 * Cambiar un peso mal anotado. El peso es de cada quien: nadie toca el de otro, ni
 * siquiera quien administra.
 */
export const corregir = mutation({
  args: { token: v.string(), weightId: v.id("weights"), kg: v.number() },
  handler: async (ctx, { token, weightId, kg }) => {
    const quien = await requireUser(ctx, token);

    const pesaje = await ctx.db.get(weightId);
    if (!pesaje) throw new ConvexError("Ese pesaje ya no existe.");
    if (pesaje.userId !== quien._id) {
      throw new ConvexError("Cada quien anota y corrige su propio peso.");
    }

    const peso = enKilos(kg);
    if (peso !== pesaje.kg) await ctx.db.patch(weightId, { kg: peso, updatedAt: Date.now() });
    return peso;
  },
});
