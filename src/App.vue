<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../convex/_generated/api";
import AdminScreen from "./components/AdminScreen.vue";
import DebtsScreen from "./components/DebtsScreen.vue";
import InventoryScreen from "./components/InventoryScreen.vue";
import LoginScreen from "./components/LoginScreen.vue";
import SalesScreen from "./components/SalesScreen.vue";
import { convexReady, useMutation, useQuery } from "./lib/convex";
import { longDate } from "./lib/format";
import { setToken } from "./lib/session";

type Screen = "ventas" | "inventario" | "fiados" | "usuarios";

const screen = ref<Screen>("ventas");
const toast = ref<string | null>(null);
let toastTimer: number | undefined;

const sesion = useQuery(api.auth.me, {});
const salir = useMutation(api.auth.signOut);

// undefined mientras se pregunta, null si no hay nadie dentro.
const usuario = computed(
  () => sesion.data.value as { name: string; username: string; admin: boolean } | null | undefined,
);

const debts = useQuery(api.sales.debts, {});
// Cuánta gente debe: el número vive en la pestaña para no tener que entrar a mirar.
const deudores = computed(
  () => (debts.data.value as { clientes: unknown[] } | undefined)?.clientes.length ?? 0,
);

// La pestaña de usuarios solo existe para quien administra.
const tabs = computed<{ id: Screen; label: string }[]>(() => [
  { id: "ventas", label: "Ventas" },
  { id: "inventario", label: "Inventario" },
  { id: "fiados", label: "Fiados" },
  ...(usuario.value?.admin ? [{ id: "usuarios" as const, label: "Usuarios" }] : []),
]);

async function cerrarSesion() {
  await salir.run({});
  setToken(null);
  screen.value = "ventas";
}

function showToast(message: string) {
  toast.value = message;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 4000);
}
</script>

<template>
  <div v-if="!convexReady" class="flex min-h-screen items-center justify-center px-4 py-10">
    <div class="card max-w-2xl p-8">
      <h2 class="font-display text-2xl font-bold text-cacao-900">Falta conectar la base de datos</h2>
      <p class="mt-2 text-piel-700">
        Los productos y las ventas viven en Convex. Ejecuta este comando en la carpeta del proyecto y
        vuelve a cargar la página:
      </p>
      <pre
        class="mt-4 overflow-x-auto rounded-xl bg-cacao-900 px-4 py-3 font-mono text-sm text-arena-200"
      >npx convex dev</pre>
      <p class="mt-3 text-sm text-piel-700">
        El comando crea el archivo <code class="font-mono">.env.local</code> con
        <code class="font-mono">VITE_CONVEX_URL</code> y deja las funciones publicadas.
      </p>
    </div>
  </div>

  <div
    v-else-if="usuario === undefined"
    class="flex min-h-screen items-center justify-center text-piel-700"
  >
    Abriendo Alita…
  </div>

  <LoginScreen v-else-if="usuario === null" @entro="(name) => showToast('Hola, ' + name + '.')" />

  <div v-else class="min-h-screen">
    <header class="bg-cacao-900 text-arena-100">
      <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-4 px-4 py-4 sm:px-6">
        <div class="flex items-center gap-3">
          <!-- Alita, la pug que le da el nombre a la app. -->
          <img src="/alita.png" alt="" class="h-11 w-auto shrink-0" />
          <h1 class="font-display text-2xl leading-none font-extrabold tracking-tight text-hueso">
            Alita
          </h1>
        </div>

        <nav class="order-3 w-full sm:order-none sm:w-auto" aria-label="Secciones">
          <div class="flex gap-1 rounded-xl bg-cacao-950/60 p-1">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              class="flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition sm:flex-none"
              :class="
                screen === tab.id
                  ? 'bg-arena-300 text-cacao-900'
                  : 'text-arena-200 hover:bg-cacao-900/70'
              "
              :aria-current="screen === tab.id ? 'page' : undefined"
              @click="screen = tab.id"
            >
              {{ tab.label }}
              <span
                v-if="tab.id === 'fiados' && deudores > 0"
                class="tabular ml-1.5 rounded-full px-1.5 py-0.5 text-xs"
                :class="screen === tab.id ? 'bg-cacao-900 text-arena-100' : 'bg-tostado-500 text-cacao-950'"
              >
                {{ deudores }}
              </span>
            </button>
          </div>
        </nav>

        <div class="ml-auto flex items-center gap-3 sm:gap-5">
          <p class="hidden text-sm text-arena-300 first-letter:uppercase sm:block">
            {{ longDate(Date.now()) }}
          </p>
          <div class="flex items-center gap-2">
            <span class="text-sm font-semibold text-arena-100">{{ usuario?.name }}</span>
            <button
              class="rounded-lg border border-arena-300/30 px-2.5 py-1 text-xs font-semibold text-arena-200 transition hover:bg-cacao-950/60"
              type="button"
              :disabled="salir.pending.value"
              @click="cerrarSesion"
            >
              Salir
            </button>
          </div>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <SalesScreen v-if="screen === 'ventas'" @toast="showToast" />
      <InventoryScreen v-else-if="screen === 'inventario'" @toast="showToast" />
      <DebtsScreen v-else-if="screen === 'fiados'" @toast="showToast" />
      <AdminScreen v-else @toast="showToast" />
    </main>
  </div>

  <Transition
    enter-active-class="transition duration-200"
    leave-active-class="transition duration-200"
    enter-from-class="translate-y-3 opacity-0"
    leave-to-class="translate-y-3 opacity-0"
  >
    <p
      v-if="toast"
      class="fixed inset-x-4 bottom-5 z-50 mx-auto w-fit max-w-[90vw] rounded-full bg-cacao-900 px-5 py-3 text-center text-sm font-medium text-arena-100 shadow-lg"
      role="status"
    >
      {{ toast }}
    </p>
  </Transition>
</template>
