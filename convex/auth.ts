import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { SESION_INVALIDA } from "./mensajes";
import type { Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";

const ITERACIONES = 120_000;
const DURACION = 30 * 24 * 60 * 60 * 1000; // la sesión dura un mes

/**
 * Deja pasar solo si el token corresponde a una sesión viva. Todas las consultas y
 * mutaciones de la app la llaman antes de tocar nada.
 */
export async function requireUser(ctx: QueryCtx, token: string) {
  const sesion = await ctx.db
    .query("sessions")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();

  if (!sesion || sesion.expiresAt < Date.now()) throw new ConvexError(SESION_INVALIDA);

  const user = await ctx.db.get(sesion.userId);
  if (!user) throw new ConvexError(SESION_INVALIDA);

  return user;
}

/** Como requireUser, pero además exige que la persona administre. */
export async function requireAdmin(ctx: QueryCtx, token: string) {
  const user = await requireUser(ctx, token);
  if (user.admin !== true) {
    throw new ConvexError("Solo un administrador puede hacer eso.");
  }
  return user;
}

/** Para las acciones, que no tocan la base directamente y necesitan preguntar. */
export const sesionActual = internalQuery({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const sesion = await ctx.db
      .query("sessions")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    if (!sesion || sesion.expiresAt < Date.now()) return null;

    const user = await ctx.db.get(sesion.userId);
    if (!user) return null;
    return { _id: user._id, name: user.name, username: user.username, admin: user.admin === true };
  },
});

/** Quién está conectado. Devuelve null en vez de fallar: es lo que decide qué pantalla mostrar. */
export const me = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!token) return null;
    const sesion = await ctx.db
      .query("sessions")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();

    if (!sesion || sesion.expiresAt < Date.now()) return null;

    const user = await ctx.db.get(sesion.userId);
    return user
      ? { _id: user._id, name: user.name, username: user.username, admin: user.admin === true }
      : null;
  },
});

/**
 * Entrar. Va como acción porque derivar la contraseña necesita Web Crypto, que no
 * está disponible dentro de una mutación.
 */
export const signIn = action({
  args: { username: v.string(), password: v.string() },
  handler: async (ctx, { username, password }): Promise<{ token: string; name: string }> => {
    const usuario: { _id: Id<"users">; name: string; salt: string; hash: string } | null =
      await ctx.runQuery(internal.auth.buscarUsuario, {
        username: username.trim().toLocaleLowerCase("es"),
      });

    // Se deriva igual aunque el usuario no exista, para no delatar cuáles sí existen.
    const salt = usuario?.salt ?? "00".repeat(16);
    const derivada = await derivar(password, salt);

    if (!usuario || !iguales(derivada, usuario.hash)) {
      throw new ConvexError("Usuario o contraseña incorrectos.");
    }

    const token: string = await ctx.runMutation(internal.auth.abrirSesion, {
      userId: usuario._id,
    });
    return { token, name: usuario.name };
  },
});

export const signOut = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const sesion = await ctx.db
      .query("sessions")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    if (sesion) await ctx.db.delete(sesion._id);
  },
});

/**
 * Crea los usuarios que faltan, con la contraseña que se le pase. Va como función interna:
 * se corre desde la CLI y no queda expuesta en internet. La contraseña llega como
 * argumento a propósito, así no queda escrita en el repositorio.
 *
 *     npx convex run auth:seed '{"password":"…"}'
 */
export const seed = internalAction({
  args: { password: v.string() },
  handler: async (ctx, { password }): Promise<string[]> => {
    if (password.length < 4) throw new ConvexError("La contraseña es demasiado corta.");

    const nuevos: string[] = [];

    for (const { username, name } of [
      { username: "sergio", name: "Sergio" },
      { username: "ivanna", name: "Ivanna" },
    ]) {
      const existe = await ctx.runQuery(internal.auth.buscarUsuario, { username });
      if (existe) continue;

      const salt = azarHex(16);
      const hash = await derivar(password, salt);
      await ctx.runMutation(internal.auth.crearUsuario, { username, name, salt, hash });
      nuevos.push(username);
    }

    return nuevos;
  },
});

export const buscarUsuario = internalQuery({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_username", (q) => q.eq("username", username))
      .unique();
    return user ? { _id: user._id, name: user.name, salt: user.salt, hash: user.hash } : null;
  },
});

export const crearUsuario = internalMutation({
  args: { username: v.string(), name: v.string(), salt: v.string(), hash: v.string() },
  handler: async (ctx, args) => await ctx.db.insert("users", args),
});

export const abrirSesion = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => {
    const ahora = Date.now();

    // De paso se barren las sesiones vencidas de esa persona.
    for (const vieja of await ctx.db.query("sessions").collect()) {
      if (vieja.expiresAt < ahora) await ctx.db.delete(vieja._id);
    }

    const token = azarHex(32);
    await ctx.db.insert("sessions", {
      token,
      userId,
      createdAt: ahora,
      expiresAt: ahora + DURACION,
    });
    return token;
  },
});

export async function derivar(password: string, saltHex: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: desdeHex(saltHex), iterations: ITERACIONES, hash: "SHA-256" },
    key,
    256,
  );
  return aHex(new Uint8Array(bits));
}

/** Comparación de tiempo constante: no se corta al primer carácter distinto. */
function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) diferencia |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferencia === 0;
}

export function azarHex(bytes: number) {
  return aHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

function aHex(bytes: Uint8Array) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function desdeHex(hex: string) {
  return Uint8Array.from(hex.match(/../g)!.map((par) => parseInt(par, 16)));
}
