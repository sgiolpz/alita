<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { api } from "../convex/_generated/api";
import AdminScreen from "./components/AdminScreen.vue";
import AutoScreen from "./components/AutoScreen.vue";
import CalculatorScreen from "./components/CalculatorScreen.vue";
import DebtsScreen from "./components/DebtsScreen.vue";
import FinanceScreen from "./components/FinanceScreen.vue";
import CashScreen from "./components/CashScreen.vue";
import InventoryScreen from "./components/InventoryScreen.vue";
import LoginScreen from "./components/LoginScreen.vue";
import SalesScreen from "./components/SalesScreen.vue";
import WeightScreen from "./components/WeightScreen.vue";
import { convexReady, useMutation, useQuery } from "./lib/convex";
import { longDate } from "./lib/format";
import { setToken } from "./lib/session";

type Screen =
  | "ventas"
  | "inventario"
  | "fiados"
  | "recaudacion"
  | "calculadora"
  | "pesa"
  | "finanzas"
  | "auto"
  | "usuarios";

const pantallas: Screen[] = [
  "ventas",
  "inventario",
  "fiados",
  "recaudacion",
  "calculadora",
  "pesa",
  "finanzas",
  "auto",
  "usuarios",
];

/** La sección vive en la dirección, así recargar no devuelve a Ventas. */
function pantallaDeLaUrl(): Screen {
  const clave = window.location.hash.replace(/^#\/?/, "");
  return (pantallas as string[]).includes(clave) ? (clave as Screen) : "ventas";
}

const screen = ref<Screen>(pantallaDeLaUrl());

watch(screen, (destino) => {
  if (window.location.hash !== `#/${destino}`) window.location.hash = `#/${destino}`;
});

// Los botones de atrás y adelante del navegador mueven la sección.
function seguirLaUrl() {
  screen.value = pantallaDeLaUrl();
}
window.addEventListener("hashchange", seguirLaUrl);
onUnmounted(() => window.removeEventListener("hashchange", seguirLaUrl));
const toast = ref<string | null>(null);
const menuAbierto = ref(false);
let toastTimer: number | undefined;

const sesion = useQuery(api.auth.me, {});
const salir = useMutation(api.auth.signOut);

// undefined mientras se pregunta, null si no hay nadie dentro.
const usuario = computed(
  () =>
    sesion.data.value as
      | { _id: string; name: string; username: string; admin: boolean }
      | null
      | undefined,
);

watch(usuario, (quien) => {
  // En el teléfono se sale desde dentro del menú, así que la sesión se lo lleva consigo:
  // si no, al volver a entrar la app aparecía con el menú desplegado.
  if (!quien) menuAbierto.value = false;
  // Nadie llega a Usuarios por la dirección si no administra.
  if (quien && !quien.admin && screen.value === "usuarios") screen.value = "ventas";
});

const debts = useQuery(api.sales.debts, {});

/*
 * Cuánta gente le debe a quien está mirando: el número vive en la pestaña para no
 * tener que entrar a ver. Cuenta lo mismo que la pantalla de Fiados, que también
 * es de cobros propios.
 */
const deudores = computed(() => {
  const mi = usuario.value?._id;
  if (!mi) return 0;

  const clientes =
    (debts.data.value as { clientes: { sales: { sellerId?: string }[] }[] } | undefined)
      ?.clientes ?? [];
  return clientes.filter((c) => c.sales.some((venta) => venta.sellerId === mi)).length;
});

// La pestaña de usuarios solo existe para quien administra.
const tabs = computed<{ id: Screen; label: string }[]>(() => [
  { id: "ventas", label: "Ventas" },
  { id: "inventario", label: "Inventario" },
  { id: "fiados", label: "Fiados" },
  { id: "recaudacion", label: "Recaudación" },
  { id: "calculadora", label: "Calculadora" },
  { id: "pesa", label: "Peso" },
  { id: "finanzas", label: "Gastos" },
  { id: "auto", label: "Auto" },
  ...(usuario.value?.admin ? [{ id: "usuarios" as const, label: "Usuarios" }] : []),
]);

/** Elegir una sección en el teléfono cierra el menú: si no, tapa la pantalla. */
function irA(destino: Screen) {
  screen.value = destino;
  menuAbierto.value = false;
}

// Gastos se abre ya listo para escribir; hay que esperar a que la pantalla exista.
const pantallaGastos = ref<InstanceType<typeof FinanceScreen> | null>(null);

async function anotarGasto() {
  irA("finanzas");
  await nextTick();
  pantallaGastos.value?.anotar();
}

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
  <div v-if="!convexReady" class="flex min-h-svh items-center justify-center px-4 py-10">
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
    class="flex min-h-svh items-center justify-center text-piel-700"
  >
    Abriendo Alita…
  </div>

  <LoginScreen v-else-if="usuario === null" @entro="(name) => showToast('Hola, ' + name + '.')" />

  <div v-else class="min-h-svh">
    <!-- safe-top: instalada en el iPhone, la cabecera se mete bajo la barra de estado. -->
    <header class="safe-top relative bg-cacao-900 text-arena-100">
      <div class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-4 px-4 py-4 sm:px-6 lg:gap-x-4">
        <!--
          Los dos atajos de todos los días: Alita, la pug que le da el nombre a la app,
          lleva a registrar una venta; el nombre escrito, a agregar un gasto.
        -->
        <div class="flex items-center gap-3">
          <button
            type="button"
            class="shrink-0 rounded-lg transition hover:opacity-80"
            aria-label="Registrar una venta"
            title="Registrar una venta"
            @click="irA('ventas')"
          >
            <img src="/alita.png" alt="" class="h-9 w-auto" />
          </button>
          <h1 class="font-display text-2xl leading-none font-extrabold tracking-tight text-hueso">
            <button
              type="button"
              class="rounded-lg transition hover:opacity-80"
              aria-label="Agregar un gasto"
              title="Agregar un gasto"
              @click="anotarGasto"
            >
              Alita
            </button>
          </h1>
        </div>

        <!--
          Hasta 1024 px todo esto se pliega tras la hamburguesa: con siete secciones,
          la fecha y la cuenta, la fila entera recién cabe ahí. Un teléfono en
          horizontal mide 780 u 844 y antes se quedaba sin menú y con la cabecera
          partida en dos.
        -->
        <button
          class="ml-auto rounded-lg border border-arena-300/30 p-2.5 text-arena-200 transition hover:bg-cacao-950/60 lg:hidden"
          type="button"
          :aria-expanded="menuAbierto"
          aria-controls="menu-principal"
          :aria-label="menuAbierto ? 'Ocultar el menú' : 'Ver el menú'"
          @click="menuAbierto = !menuAbierto"
        >
          <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <template v-if="menuAbierto">
              <path d="M6 6l12 12M18 6L6 18" />
            </template>
            <template v-else>
              <path d="M4 7h16M4 12h16M4 17h16" />
            </template>
          </svg>
        </button>

        <!-- Al tocar fuera se cierra, como cualquier menú del teléfono. -->
        <div
          v-if="menuAbierto"
          class="fixed inset-0 z-30 lg:hidden"
          aria-hidden="true"
          @click="menuAbierto = false"
        ></div>

        <div
          id="menu-principal"
          class="absolute top-full right-0 z-40 max-h-[70svh] w-56 overflow-y-auto overscroll-contain rounded-l-xl border border-r-0 border-arena-300/15 bg-cacao-950 p-2 shadow-[0_18px_40px_-16px_rgb(0_0_0/0.75)] lg:contents"
          :class="menuAbierto ? 'flex flex-col gap-2' : 'hidden lg:contents'"
        >
        <nav class="w-full lg:order-none lg:w-auto" aria-label="Secciones">
          <!-- En el teléfono es una lista hacia abajo; en escritorio, una fila. -->
          <div class="flex flex-col gap-1 lg:flex-row lg:rounded-xl lg:bg-cacao-950/60 lg:p-1">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              class="flex items-center rounded-lg px-3 py-2.5 text-left text-sm font-semibold transition lg:block lg:flex-none lg:px-3 lg:py-2 lg:text-center"
              :class="
                screen === tab.id
                  ? 'bg-arena-300 text-cacao-900'
                  : 'text-arena-200 hover:bg-cacao-900/70'
              "
              :aria-current="screen === tab.id ? 'page' : undefined"
              @click="irA(tab.id)"
            >
              {{ tab.label }}
              <span
                v-if="tab.id === 'fiados' && deudores > 0"
                class="chip tabular ml-1.5"
                :class="screen === tab.id ? 'bg-cacao-900 text-arena-100' : 'bg-tostado-500 text-cacao-950'"
              >
                {{ deudores }}
              </span>
            </button>
          </div>
        </nav>

        <div
          class="flex items-center justify-between gap-3 border-t border-arena-300/15 px-1 pt-2 lg:ml-auto lg:gap-5 lg:border-0 lg:px-0 lg:pt-0"
        >
          <p class="hidden text-sm text-arena-300 first-letter:uppercase lg:block">
            {{ longDate(Date.now()) }}
          </p>
          <div class="flex items-center gap-2">
            <span class="text-sm font-semibold text-arena-100">{{ usuario?.name }}</span>
            <button
              class="rounded-lg border border-arena-300/30 px-3 py-2.5 text-xs font-semibold text-arena-200 transition hover:bg-cacao-950/60 lg:py-1.5"
              type="button"
              :disabled="salir.pending.value"
              @click="cerrarSesion"
            >
              Salir
            </button>
          </div>
        </div>
        </div>
      </div>
    </header>

    <main class="safe-bottom mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <SalesScreen v-if="screen === 'ventas'" @toast="showToast" />
      <InventoryScreen v-else-if="screen === 'inventario'" @toast="showToast" />
      <DebtsScreen v-else-if="screen === 'fiados'" @toast="showToast" />
      <CashScreen v-else-if="screen === 'recaudacion'" @toast="showToast" />
      <CalculatorScreen v-else-if="screen === 'calculadora'" />
      <WeightScreen v-else-if="screen === 'pesa'" @toast="showToast" />
      <FinanceScreen
        v-else-if="screen === 'finanzas'"
        ref="pantallaGastos"
        @toast="showToast"
      />
      <AutoScreen v-else-if="screen === 'auto'" @toast="showToast" />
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
      class="fixed inset-x-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 mx-auto w-fit max-w-[90vw] rounded-full bg-cacao-900 px-5 py-3 text-center text-sm font-medium text-arena-100 shadow-lg"
      role="status"
    >
      {{ toast }}
    </p>
  </Transition>
</template>
