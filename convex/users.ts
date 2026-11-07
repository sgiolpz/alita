import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
} from "./_generated/server";
import { azarHex, derivar, requireAdmin } from "./auth";
import { buscarCaja } from "./cash";
import { pesos } from "./formato";

const MINIMO = 4;

export const list = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    await requireAdmin(ctx, token);

    const users = await ctx.db.query("users").collect();
    return users
      .map((u) => ({ _id: u._id, username: u.username, name: u.name, admin: u.admin === true }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

/** Crear una cuenta. Va como acción porque hay que derivar la contraseña. */
export const create = action({
  args: {
    token: v.string(),
    username: v.string(),
    name: v.string(),
    password: v.string(),
    admin: v.boolean(),
  },
  handler: async (ctx, { token, username, name, password, admin }): Promise<Id<"users">> => {
    await exigirAdmin(ctx, token);

    const usuario = username.trim().toLocaleLowerCase("es");
    if (!/^[a-z0-9._-]{3,}$/.test(usuario)) {
      throw new ConvexError("El usuario necesita al menos 3 letras o números, sin espacios.");
    }
    if (!name.trim()) throw new ConvexError("Falta el nombre.");
    if (password.length < MINIMO) {
      throw new ConvexError(`La contraseña necesita al menos ${MINIMO} caracteres.`);
    }

    const salt = azarHex(16);
    const hash = await derivar(password, salt);
    return await ctx.runMutation(internal.users.guardarNuevo, {
      username: usuario,
      name: name.trim(),
      admin,
      salt,
      hash,
    });
  },
});

/** Cambiar una contraseña: la propia siempre, la ajena solo si administras. */
export const setPassword = action({
  args: { token: v.string(), userId: v.id("users"), password: v.string() },
  handler: async (ctx, { token, userId, password }): Promise<null> => {
    const quien = await sesion(ctx, token);
    if (!quien.admin && quien._id !== userId) {
      throw new ConvexError("Solo puedes cambiar tu propia contraseña.");
    }
    if (password.length < MINIMO) {
      throw new ConvexError(`La contraseña necesita al menos ${MINIMO} caracteres.`);
    }

    const salt = azarHex(16);
    const hash = await derivar(password, salt);
    await ctx.runMutation(internal.users.guardarClave, { userId, salt, hash, token });
    return null;
  },
});

/** Cambiar el nombre con que se muestra a alguien en la app. */
export const setName = mutation({
  args: { token: v.string(), userId: v.id("users"), name: v.string() },
  handler: async (ctx, { token, userId, name }) => {
    await requireAdmin(ctx, token);

    const nombre = name.trim();
    if (!nombre) throw new ConvexError("Falta el nombre.");

    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("Esa cuenta ya no existe.");
    await ctx.db.patch(userId, { name: nombre });
  },
});

export const setAdmin = mutation({
  args: { token: v.string(), userId: v.id("users"), admin: v.boolean() },
  handler: async (ctx, { token, userId, admin }) => {
    const quien = await requireAdmin(ctx, token);
    if (quien._id === userId && !admin) {
      throw new ConvexError("No puedes quitarte a ti quien administra.");
    }
    if (!admin) await exigirOtroAdmin(ctx, userId);

    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("Esa cuenta ya no existe.");
    await ctx.db.patch(userId, { admin });
  },
});

export const remove = mutation({
  args: { token: v.string(), userId: v.id("users") },
  handler: async (ctx, { token, userId }) => {
    const quien = await requireAdmin(ctx, token);
    if (quien._id === userId) throw new ConvexError("No puedes borrar tu propia cuenta.");
    await exigirOtroAdmin(ctx, userId);

    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("Esa cuenta ya no existe.");

    // La plata no se borra junto con la cuenta: primero hay que sacarla de la caja.
    const caja = await buscarCaja(ctx, userId);
    if (caja && caja.balance !== 0) {
      throw new ConvexError(
        `${user.name} tiene ${pesos(caja.balance)} en su caja. Retíralos desde Recaudación antes de eliminar la cuenta.`,
      );
    }

    // Un fiado sin cobrar es plata del negocio que todavía está en la calle. Si la
    // cuenta se borra, al cobrarlo la plata entraría a una caja que ya no existe.
    const sinCobrar = (
      await ctx.db
        .query("sales")
        .withIndex("by_paidAt", (q) => q.eq("paidAt", undefined))
        .collect()
    ).filter((venta) => venta.sellerId === userId);

    if (sinCobrar.length > 0) {
      const total = sinCobrar.reduce((suma, venta) => suma + venta.total, 0);
      const uno = sinCobrar.length === 1;
      const cuantos = uno ? "un fiado sin cobrar" : `${sinCobrar.length} fiados sin cobrar`;
      const accion = uno ? "Cóbralo o anúlalo" : "Cóbralos o anúlalos";
      throw new ConvexError(
        `${user.name} tiene ${cuantos} por ${pesos(total)}. ${accion} desde Fiados antes de eliminar la cuenta.`,
      );
    }
    if (caja) await ctx.db.delete(caja._id);

    // Se va la cuenta y con ella cualquier sesión que hubiera dejado abierta.
    for (const sesion of await ctx.db.query("sessions").collect()) {
      if (sesion.userId === userId) await ctx.db.delete(sesion._id);
    }
    await ctx.db.delete(userId);
  },
});

/**
 * Nombra a los primeros administradores. Va como función interna: se corre desde la CLI
 * una vez por deployment y no queda expuesta en internet.
 *
 *     npx convex run users:bootstrapAdmins '{"usernames":["sergio","ivanna"]}'
 */
export const bootstrapAdmins = internalMutation({
  args: { usernames: v.array(v.string()) },
  handler: async (ctx, { usernames }) => {
    const todos = await ctx.db.query("users").collect();
    if (todos.some((u) => u.admin === true)) {
      throw new ConvexError("Ya hay administradores: nómbralos desde la pantalla de usuarios.");
    }

    const nombrados: string[] = [];
    for (const username of usernames.map((u) => u.trim().toLocaleLowerCase("es"))) {
      const user = todos.find((u) => u.username === username);
      if (!user) continue;
      await ctx.db.patch(user._id, { admin: true });
      nombrados.push(username);
    }
    return nombrados;
  },
});

export const guardarNuevo = internalMutation({
  args: {
    username: v.string(),
    name: v.string(),
    admin: v.boolean(),
    salt: v.string(),
    hash: v.string(),
  },
  handler: async (ctx, args) => {
    const repetido = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", args.username))
      .unique();
    if (repetido) throw new ConvexError("Ese usuario ya existe.");

    return await ctx.db.insert("users", args);
  },
});

/**
 * Ponerle una clave nueva a una cuenta desde la consola, para cuando nadie que
 * administre puede entrar a hacerlo. Es interna: no queda expuesta en internet.
 * Cierra todas las sesiones de esa cuenta, porque nadie la está cambiando desde adentro.
 *
 *     npx convex run users:restablecerClave '{"username":"sergio","password":"…"}'
 */
export const restablecerClave = internalAction({
  args: { username: v.string(), password: v.string() },
  handler: async (ctx, { username, password }): Promise<string> => {
    if (password.length < MINIMO) {
      throw new ConvexError(`La contraseña necesita al menos ${MINIMO} caracteres.`);
    }
    const user = await ctx.runQuery(internal.auth.buscarUsuario, {
      username: username.trim().toLowerCase(),
    });
    if (!user) throw new ConvexError(`No hay ninguna cuenta "${username}".`);

    const salt = azarHex(16);
    const hash = await derivar(password, salt);
    await ctx.runMutation(internal.users.guardarClave, { userId: user._id, salt, hash, token: "" });
    return `Clave de ${user.name} cambiada.`;
  },
});

export const guardarClave = internalMutation({
  args: { userId: v.id("users"), salt: v.string(), hash: v.string(), token: v.string() },
  handler: async (ctx, { userId, salt, hash, token }) => {
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("Esa cuenta ya no existe.");
    await ctx.db.patch(userId, { salt, hash });

    // Cambiar la contraseña cierra las sesiones de esa cuenta, salvo la que la está cambiando.
    for (const sesion of await ctx.db.query("sessions").collect()) {
      if (sesion.userId === userId && sesion.token !== token) await ctx.db.delete(sesion._id);
    }
  },
});

/**
 * Barre lo que queda de cuentas borradas: su caja vacía y el stock que ya no lleva
 * nadie. Se corre desde la CLI cuando haga falta.
 *
 *     npx convex run users:limpiarHuerfanos
 *
 * Una caja con plata adentro no se toca: ese dinero existe fuera de la aplicación y
 * borrarlo solo lo escondería. Se informa para que alguien decida qué hacer.
 */
export const limpiarHuerfanos = internalMutation({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const vivos = new Set(users.map((u) => u._id as string));

    const cajasBorradas: string[] = [];
    const conPlata: { userId: string; balance: number }[] = [];
    for (const caja of await ctx.db.query("cashBoxes").collect()) {
      if (vivos.has(caja.userId)) continue;
      if (caja.balance !== 0) {
        conPlata.push({ userId: caja.userId, balance: caja.balance });
        continue;
      }
      await ctx.db.delete(caja._id);
      cajasBorradas.push(caja.userId);
    }

    let cargasBorradas = 0;
    const conStock: { userId: string; stock: number }[] = [];
    for (const carga of await ctx.db.query("holdings").collect()) {
      if (vivos.has(carga.userId)) continue;
      if (carga.stock > 0) {
        conStock.push({ userId: carga.userId, stock: carga.stock });
        continue;
      }
      await ctx.db.delete(carga._id);
      cargasBorradas += 1;
    }

    // Las cargas en cero de cuentas vivas tampoco dicen nada: son filas de relleno.
    let vaciasBorradas = 0;
    for (const carga of await ctx.db.query("holdings").collect()) {
      if (!vivos.has(carga.userId) || carga.stock !== 0) continue;
      await ctx.db.delete(carga._id);
      vaciasBorradas += 1;
    }

    return {
      cajasBorradas: cajasBorradas.length,
      cargasBorradas,
      vaciasBorradas,
      // Lo que no se tocó, porque tiene algo dentro.
      cajasConPlata: conPlata,
      cargasConStock: conStock,
    };
  },
});

/** No dejar el sistema sin nadie que pueda administrarlo. */
async function exigirOtroAdmin(ctx: MutationCtx, userId: Id<"users">) {
  const admins = (await ctx.db.query("users").collect()).filter((u) => u.admin === true);
  if (admins.length <= 1 && admins.some((u) => u._id === userId)) {
    throw new ConvexError("Tiene que quedar al menos un administrador.");
  }
}

async function sesion(ctx: ActionCtx, token: string) {
  const quien = await ctx.runQuery(internal.auth.sesionActual, { token });
  if (!quien) throw new ConvexError("Tu sesión terminó. Vuelve a entrar.");
  return quien;
}

async function exigirAdmin(ctx: ActionCtx, token: string) {
  const quien = await sesion(ctx, token);
  if (!quien.admin) throw new ConvexError("Solo un administrador puede hacer eso.");
  return quien;
}
