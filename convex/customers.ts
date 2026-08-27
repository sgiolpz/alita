import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireUser } from "./auth";

/** Los nombres a los que ya les has fiado, del más reciente al más antiguo. */
export const list = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);
    return await ctx.db.query("customers").withIndex("by_lastSaleAt").order("desc").take(100);
  },
});

/**
 * Rescata los nombres de las ventas anteriores a esta tabla. Se corre una sola vez
 * con `npx convex run customers:backfill`; después la tabla se llena al fiar.
 */
export const backfill = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireUser(ctx, token);

    const ventas = await ctx.db.query("sales").collect();
    let creados = 0;

    for (const venta of ventas) {
      const nombre = venta.customer?.trim();
      if (!nombre) continue;

      const key = nombre.toLocaleLowerCase("es");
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
