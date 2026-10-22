import { ConvexClient } from "convex/browser";
import { ConvexError } from "convex/values";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { computed, ref, shallowRef, toValue, watchEffect, type MaybeRefOrGetter } from "vue";
import { SESION_INVALIDA } from "../../convex/mensajes";
import { setToken, token } from "./session";

const url = import.meta.env.VITE_CONVEX_URL as string | undefined;

/** Falso mientras no exista VITE_CONVEX_URL: la app muestra las instrucciones de conexión. */
export const convexReady = Boolean(url);
export const convex = url ? new ConvexClient(url) : null;

type QueryRef = FunctionReference<"query">;

/** Los argumentos que escribe cada componente: el token lo pone esta capa. */
type SinToken<A> = Omit<A, "token">;
type Opciones = { auth?: boolean };

/** Suscripción viva a una consulta de Convex: se re-renderiza sola cuando cambian los datos. */
export function useQuery<Q extends QueryRef>(
  query: Q,
  args: MaybeRefOrGetter<SinToken<FunctionArgs<Q>>> = {} as SinToken<FunctionArgs<Q>>,
  opciones: Opciones = {},
) {
  const data = shallowRef<FunctionReturnType<Q> | undefined>(undefined);
  const error = shallowRef<string | null>(null);

  if (convex) {
    watchEffect((onCleanup) => {
      // Leer el token acá deja la suscripción atada a la sesión: al entrar o salir, se rehace.
      const unsubscribe = convex.onUpdate(
        query,
        conToken(toValue(args), opciones),
        (value) => {
          data.value = value as FunctionReturnType<Q>;
          error.value = null;
        },
        (err) => {
          error.value = traducir(err);
        },
      );
      onCleanup(unsubscribe);
    });
  }

  return { data, error, loading: computed(() => convexReady && data.value === undefined) };
}

/** Mutación con estado de envío y el mensaje de error listo para mostrar. */
export function useMutation<M extends FunctionReference<"mutation">>(
  mutation: M,
  opciones: Opciones = {},
) {
  return ejecutable<M>((args) => convex!.mutation(mutation, args), opciones);
}

/** Igual que useMutation, para las funciones que corren fuera de la base (como entrar). */
export function useAction<A extends FunctionReference<"action">>(
  action: A,
  opciones: Opciones = {},
) {
  return ejecutable<A>((args) => convex!.action(action, args), opciones);
}

function ejecutable<F extends FunctionReference<"mutation" | "action">>(
  llamar: (args: FunctionArgs<F>) => Promise<unknown>,
  opciones: Opciones,
) {
  const pending = ref(false);
  const error = ref<string | null>(null);

  async function run(args: SinToken<FunctionArgs<F>>): Promise<FunctionReturnType<F> | undefined> {
    if (!convex) {
      error.value = "Todavía no hay conexión con Convex.";
      return undefined;
    }
    pending.value = true;
    error.value = null;
    try {
      return (await llamar(conToken(args, opciones))) as FunctionReturnType<F>;
    } catch (err) {
      error.value = traducir(err);
      return undefined;
    } finally {
      pending.value = false;
    }
  }

  return { run, pending, error };
}

function conToken(args: Record<string, unknown>, { auth = true }: Opciones) {
  return auth ? { ...args, token: token.value ?? "" } : args;
}

function traducir(err: unknown) {
  const mensaje = leerMensaje(err);
  // Si el servidor dice que la sesión murió, el token guardado ya no sirve para nada.
  if (mensaje === SESION_INVALIDA) setToken(null);
  return mensaje;
}

function leerMensaje(err: unknown) {
  if (err instanceof ConvexError) return String(err.data);
  if (err instanceof Error) {
    // Los errores del servidor llegan con prefijos internos; nos quedamos con el mensaje.
    const match = err.message.match(/Uncaught ConvexError:\s*(.*)/);
    if (match) return match[1].split("\n")[0].trim();
    return err.message.split("\n")[0];
  }
  return "Algo salió mal. Inténtalo otra vez.";
}
