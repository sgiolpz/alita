import { ConvexClient } from "convex/browser";
import { ConvexError } from "convex/values";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { computed, ref, shallowRef, toValue, watchEffect, type MaybeRefOrGetter } from "vue";

const url = import.meta.env.VITE_CONVEX_URL as string | undefined;

/** Falso mientras no exista VITE_CONVEX_URL: la app muestra las instrucciones de conexión. */
export const convexReady = Boolean(url);
export const convex = url ? new ConvexClient(url) : null;

type QueryRef = FunctionReference<"query">;

/** Suscripción viva a una consulta de Convex: se re-renderiza sola cuando cambian los datos. */
export function useQuery<Q extends QueryRef>(
  query: Q,
  args: MaybeRefOrGetter<Q["_args"]> = {} as Q["_args"],
) {
  const data = shallowRef<FunctionReturnType<Q> | undefined>(undefined);
  const error = shallowRef<string | null>(null);

  if (convex) {
    watchEffect((onCleanup) => {
      const unsubscribe = convex.onUpdate(
        query,
        toValue(args),
        (value) => {
          data.value = value as FunctionReturnType<Q>;
          error.value = null;
        },
        (err) => {
          error.value = readableError(err);
        },
      );
      onCleanup(unsubscribe);
    });
  }

  return { data, error, loading: computed(() => convexReady && data.value === undefined) };
}

/** Mutación con estado de envío y el mensaje de error listo para mostrar. */
export function useMutation<M extends FunctionReference<"mutation">>(mutation: M) {
  const pending = ref(false);
  const error = ref<string | null>(null);

  async function run(args: M["_args"]): Promise<FunctionReturnType<M> | undefined> {
    if (!convex) {
      error.value = "Todavía no hay conexión con Convex.";
      return undefined;
    }
    pending.value = true;
    error.value = null;
    try {
      return (await convex.mutation(mutation, args)) as FunctionReturnType<M>;
    } catch (err) {
      error.value = readableError(err);
      return undefined;
    } finally {
      pending.value = false;
    }
  }

  return { run, pending, error };
}

function readableError(err: unknown) {
  if (err instanceof ConvexError) return String(err.data);
  if (err instanceof Error) {
    // Los errores del servidor llegan con prefijos internos; nos quedamos con el mensaje.
    const match = err.message.match(/Uncaught ConvexError:\s*(.*)/);
    if (match) return match[1].split("\n")[0].trim();
    return err.message.split("\n")[0];
  }
  return "Algo salió mal. Inténtalo otra vez.";
}
