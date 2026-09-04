import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireUser } from "./auth";
import { claveDeCliente, nombreDeCliente } from "./formato";

/** Los nombres a los que ya les has fiado, del más reciente al más antiguo. */
export const list = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);
    return await ctx.db.query("customers").withIndex("by_lastSaleAt").order("desc").take(100);
  },
});

/**
 * Rescata los nombres de las ventas anteriores a esta tabla. Va como función interna:
 * se corre una sola vez desde la CLI con `npx convex run customers:backfill`, y después
 * la tabla se llena sola al fiar.
 */
export const backfill = internalMutation({
  args: {},
  handler: async (ctx) => {
    const ventas = await ctx.db.query("sales").collect();
    let creados = 0;

    for (const venta of ventas) {
      const nombre = venta.customer ? nombreDeCliente(venta.customer) : "";
      if (!nombre) continue;

      const key = claveDeCliente(nombre);
      const existente = await ctx.db
        .query("customers")
        .withIndex("by_key", (q) => q.eq("key", key))
        .unique();

      if (existente) {
        await ctx.db.patch(existente._id, {
          name: nombre,
          lastSaleAt: Math.max(existente.lastSaleAt, venta.createdAt),
          sales: existente.sales + 1,
        });
      } else {
        await ctx.db.insert("customers", {
          name: nombre,
          key,
          lastSaleAt: venta.createdAt,
          sales: 1,
        });
        creados += 1;
      }
    }

    return { ventas: ventas.length, creados };
  },
});

/**
 * Pasa a mayúsculas los fiados que ya estaban anotados: los nombres de las ventas,
 * la libreta de clientes —juntando los que quedan iguales al normalizar— y el
 * apunte de caja de cada cobro, que lleva el nombre por delante. Se corre una vez
 * con `npx convex run customers:aMayusculas`, y desde ahí se guarda así solo.
 */
export const aMayusculas = internalMutation({
  args: {},
  handler: async (ctx) => {
    let ventas = 0;
    const porSale = new Map<string, string>();

    for (const venta of await ctx.db.query("sales").collect()) {
      if (!venta.customer) continue;
      const nombre = nombreDeCliente(venta.customer);
      porSale.set(venta._id, nombre);
      if (nombre === venta.customer) continue;
      await ctx.db.patch(venta._id, { customer: nombre });
      ventas += 1;
    }

    let clientes = 0;
    let juntados = 0;
    const porClave = new Map<string, { _id: string; sales: number; lastSaleAt: number }>();

    for (const cliente of await ctx.db.query("customers").collect()) {
      const nombre = nombreDeCliente(cliente.name);
      const key = claveDeCliente(nombre);
      const previo = porClave.get(key);

      // Dos formas del mismo nombre son una sola persona: se suman y queda una fila.
      if (previo) {
        await ctx.db.patch(previo._id as never, {
          sales: previo.sales + cliente.sales,
          lastSaleAt: Math.max(previo.lastSaleAt, cliente.lastSaleAt),
        });
        previo.sales += cliente.sales;
        previo.lastSaleAt = Math.max(previo.lastSaleAt, cliente.lastSaleAt);
        await ctx.db.delete(cliente._id);
        juntados += 1;
        continue;
      }

      porClave.set(key, { _id: cliente._id, sales: cliente.sales, lastSaleAt: cliente.lastSaleAt });
      if (nombre === cliente.name && key === cliente.key) continue;
      await ctx.db.patch(cliente._id, { name: nombre, key });
      clientes += 1;
    }

    // Los nombres conocidos, para reconocerlos en los apuntes de ventas ya borradas.
    const conocidos = new Set(porClave.keys());
    for (const nombre of porSale.values()) conocidos.add(claveDeCliente(nombre));

    let apuntes = 0;
    for (const mov of await ctx.db.query("cashMoves").collect()) {
      if (!mov.note) continue;

      // Solo el apunte que empieza con el nombre de un cliente: los demás dicen otra cosa.
      const corte = mov.note.indexOf(" · ");
      const cabeza = corte === -1 ? mov.note : mov.note.slice(0, corte);
      const nombre = nombreDeCliente(cabeza);
      if (cabeza === nombre || !conocidos.has(claveDeCliente(cabeza))) continue;

      await ctx.db.patch(mov._id, {
        note: corte === -1 ? nombre : nombre + mov.note.slice(corte),
      });
      apuntes += 1;
    }

    return { ventas, clientes, juntados, apuntes };
  },
});
