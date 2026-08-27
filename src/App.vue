<script setup lang="ts">
import { ref } from "vue";
import InventoryScreen from "./components/InventoryScreen.vue";
import SalesScreen from "./components/SalesScreen.vue";
import { convexReady } from "./lib/convex";
import { longDate } from "./lib/format";

type Screen = "ventas" | "inventario";

const screen = ref<Screen>("ventas");
const toast = ref<string | null>(null);
let toastTimer: number | undefined;

const tabs: { id: Screen; label: string }[] = [
  { id: "ventas", label: "Ventas" },
  { id: "inventario", label: "Inventario" },
];

function showToast(message: string) {
  toast.value = message;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.value = null), 4000);
}
</script>

<template>
  <div class="min-h-screen">
    <header class="bg-cacao-900 text-cascara-100">
      <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-4 px-4 py-4 sm:px-6">
        <div class="flex items-center gap-3">
          <svg viewBox="0 0 100 52" class="h-8 w-14 shrink-0" aria-hidden="true">
            <path
              d="M6 26C6 12 20 4 32 8c8 3 12 8 18 8s10-5 18-8c12-4 26 4 26 18s-14 22-26 18c-8-3-12-8-18-8s-10 5-18 8C20 48 6 40 6 26Z"
              fill="#d2ac74"
              stroke="#e3c79a"
              stroke-width="3"
            />
            <path
              d="M50 15v22M31 15c3 5 3 17 0 22M69 15c-3 5-3 17 0 22"
              stroke="#7a4726"
              stroke-width="2.5"
              stroke-linecap="round"
              opacity=".6"
              fill="none"
            />
          </svg>
          <div>
            <h1 class="font-display text-2xl leading-none font-extrabold tracking-tight text-sal">alita</h1>
            <p class="mt-1 text-xs tracking-[0.18em] text-cascara-300 uppercase">
              Maní tostado con cáscara
            </p>
          </div>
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
                  ? 'bg-cascara-300 text-cacao-900'
                  : 'text-cascara-200 hover:bg-cacao-900/70'
              "
              :aria-current="screen === tab.id ? 'page' : undefined"
              @click="screen = tab.id"
            >
              {{ tab.label }}
            </button>
          </div>
        </nav>

        <p class="ml-auto text-sm text-cascara-300 first-letter:uppercase">{{ longDate(Date.now()) }}</p>
      </div>
    </header>

    <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div v-if="!convexReady" class="card mx-auto max-w-2xl p-8">
        <h2 class="font-display text-2xl font-bold text-cacao-900">Falta conectar la base de datos</h2>
        <p class="mt-2 text-piel-700">
          Los productos y las ventas viven en Convex. Ejecuta este comando en la carpeta del proyecto y
          vuelve a cargar la página:
        </p>
        <pre
          class="mt-4 overflow-x-auto rounded-xl bg-cacao-900 px-4 py-3 font-mono text-sm text-cascara-200"
        >npx convex dev</pre>
        <p class="mt-3 text-sm text-piel-700">
          El comando crea el archivo <code class="font-mono">.env.local</code> con
          <code class="font-mono">VITE_CONVEX_URL</code> y deja las funciones publicadas.
        </p>
      </div>

      <SalesScreen v-else-if="screen === 'ventas'" @toast="showToast" />
      <InventoryScreen v-else @toast="showToast" />
    </main>

    <Transition
      enter-active-class="transition duration-200"
      leave-active-class="transition duration-200"
      enter-from-class="translate-y-3 opacity-0"
      leave-to-class="translate-y-3 opacity-0"
    >
      <p
        v-if="toast"
        class="fixed inset-x-4 bottom-5 z-50 mx-auto w-fit max-w-[90vw] rounded-full bg-cacao-900 px-5 py-3 text-center text-sm font-medium text-cascara-100 shadow-lg"
        role="status"
      >
        {{ toast }}
      </p>
    </Transition>
  </div>
</template>
