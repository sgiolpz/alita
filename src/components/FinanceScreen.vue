<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import {
  dayOfMonth,
  indiceDePeriodo,
  money,
  periodLabel,
  periodMonth,
  periodRange,
  periodoDesde,
} from "../lib/format";
import { TONO_NEUTRO, tonosDe } from "../lib/personas";
import CategoryManager from "./CategoryManager.vue";
import ExpenseForm from "./ExpenseForm.vue";
import FixedExpenseForm from "./FixedExpenseForm.vue";

/** Un gasto tal como cae en un período: al contado es su total, en cuotas es la cuota. */
type Gasto = {
  _id: string;
  description: string;
  categoryName: string;
  total: number;
  installments: number;
  cuota: number;
  monto: number;
  restantes: number;
  createdAt: number;
  payerId: string;
  payer: string;
};

type Fijo = {
  _id: string;
  name: string;
  payerId: string;
  // Los que varían no traen monto propio: el de cada período se anota aparte.
  variable: boolean;
  endPeriod?: string;
  payer: string;
  // Lo que cuesta en el período que se está mirando. Null es "falta anotarlo".
  monto: number | null;
};

type Persona = { _id: string; name: string };

type Resumen = {
  periodo: string;
  actual: string;
  gastos: Gasto[];
  cuotas: Gasto[];
  fijos: Fijo[];
  porCategoria: { category: string; name: string; monto: number }[];
  totales: { gastos: number; cuotas: number; fijos: number; total: number };
  porPersona: { userId: string; name: string; pagado: number }[];
  parte: number;
  reparto: { monto: number; de: string; a: string; deId: string } | null;
  porAnotar: number;
  personas: Persona[];
  categorias: { _id: string; name: string }[];
};

/** Una cuenta fija como se administra: con lo que hace falta para editarla. */
type Administrable = Fijo & {
  amount?: number;
  startPeriod: string;
  vigente: boolean;
};

type Administrables = {
  actual: string;
  fijos: Administrable[];
  personas: Persona[];
  total: number;
};

const emit = defineEmits<{ toast: [message: string] }>();

// Se parte por el período, que es lo que se mira a diario; la vista elegida se recuerda.
const VISTA = "alita:finanzas-vista";
type Vista = "periodo" | "fijos" | "categorias";
const vista = ref<Vista>(leerVista());

function leerVista(): Vista {
  try {
    const guardada = localStorage.getItem(VISTA);
    return guardada === "fijos" || guardada === "categorias" ? guardada : "periodo";
  } catch {
    return "periodo";
  }
}

watch(vista, (elegida) => {
  try {
    localStorage.setItem(VISTA, elegida);
  } catch {
    // En navegación privada no se puede guardar; durará lo que dure la pestaña.
  }
});

// El desfase del navegador decide en qué período cae hoy: el ciclo corta a las 00:00 de acá.
const desfase = () => new Date().getTimezoneOffset();

// Sin período elegido se mira el que corre; las flechas lo fijan para ir hacia atrás.
const elegido = ref<string | null>(null);

const resumen = useQuery(api.expenses.resumen, () => ({
  tzOffsetMinutes: desfase(),
  period: elegido.value ?? undefined,
}));
const administrables = useQuery(api.expenses.fijos, () => ({ tzOffsetMinutes: desfase() }));
const yo = useQuery(api.auth.me, {});

const eliminar = useMutation(api.expenses.eliminar);
const cambiarTexto = useMutation(api.expenses.cambiarTexto);
const anotarMonto = useMutation(api.expenses.anotarMonto);
const terminarFijo = useMutation(api.expenses.terminarFijo);
const eliminarFijo = useMutation(api.expenses.eliminarFijo);

const datos = computed(() => resumen.data.value as Resumen | undefined);
const fijos = computed(() => administrables.data.value as Administrables | undefined);
const quien = computed(() => yo.data.value as { _id: string } | null | undefined);

const periodo = computed(() => datos.value?.periodo ?? "");
const enCurso = computed(() => !!datos.value && datos.value.periodo === datos.value.actual);
const totales = computed(
  () => datos.value?.totales ?? { gastos: 0, cuotas: 0, fijos: 0, total: 0 },
);
// Cuánto puso cada quien y quién le queda debiendo a quién, repartiendo en partes iguales.
const porPersona = computed(() => datos.value?.porPersona ?? []);
const reparto = computed(() => datos.value?.reparto ?? null);
const gastos = computed<Gasto[]>(() => datos.value?.gastos ?? []);
const cuotas = computed<Gasto[]>(() => datos.value?.cuotas ?? []);
const delPeriodo = computed<Fijo[]>(() => datos.value?.fijos ?? []);
const vacio = computed(
  () => !!datos.value && !gastos.value.length && !cuotas.value.length && !delPeriodo.value.length,
);

/** Lo que pesa cada categoría sobre los gastos y cuotas del período. */
const porCategoria = computed(() => {
  const filas = datos.value?.porCategoria ?? [];
  const suma = totales.value.gastos + totales.value.cuotas;
  return filas.map((fila) => ({
    ...fila,
    parte: suma > 0 ? Math.round((fila.monto / suma) * 100) : 0,
  }));
});

/*
 * Cada persona tiene su color, el mismo en toda la aplicación: lo que paga Ivanna y lo
 * que paga Sergio se distinguen de una mirada, sin leer el nombre. En un gasto suelto
 * o en cuotas el color es de quien lo anotó, que es quien lo pagó; en una cuenta fija,
 * de quien se eligió para pagarla.
 */
const tonos = computed(() => tonosDe(datos.value?.personas ?? fijos.value?.personas ?? []));
const tono = (userId: string) => tonos.value.get(userId) ?? TONO_NEUTRO;

function mover(meses: number) {
  if (!periodo.value) return;
  elegido.value = periodoDesde(indiceDePeriodo(periodo.value) + meses);
}

/*
 * En el teléfono el formulario va primero pero plegado: abierto ocupa la pantalla
 * entera y hay que bajar mucho para ver los gastos, que es a lo que se entra.
 * En escritorio vive en su columna y está siempre abierto.
 */
const anotarAbierto = ref(true);
const formGasto = ref<InstanceType<typeof ExpenseForm> | null>(null);

/**
 * Llegar listo para escribir un gasto, venga de donde venga: en el período que corre,
 * que es donde cae lo que se anota, con el formulario abierto y el cursor puesto.
 */
async function anotar() {
  vista.value = "periodo";
  elegido.value = null;
  anotarAbierto.value = true;
  await nextTick();
  formGasto.value?.enfocar();
}

defineExpose({ anotar });
const anchoLg = window.matchMedia("(min-width: 1024px)");
const formAbierto = ref(anchoLg.matches);
const seguirAncho = (e: MediaQueryListEvent) => (formAbierto.value = e.matches);
anchoLg.addEventListener("change", seguirAncho);
onUnmounted(() => anchoLg.removeEventListener("change", seguirAncho));

// Borrar y terminar preguntan en la propia fila, como archivar o cobrar en el resto de la app.
const porBorrar = ref<string | null>(null);
// El texto de un gasto se corrige en su propia fila, como el monto de un fijo.
const corrigiendo = ref<string | null>(null);
const textoNuevo = ref("");
// Un fijo variable se anota en su propia fila, en el período que se está mirando.
const anotando = ref<string | null>(null);
const montoNuevo = ref<number | "">("");
const porTerminar = ref<string | null>(null);
const porBorrarFijo = ref<string | null>(null);

// La cuenta que se está editando; el formulario de al lado la carga.
const editando = ref<Administrable | null>(null);
const formulario = ref<HTMLElement | null>(null);

function editarFijo(fijo: Administrable) {
  editando.value = fijo;
  porTerminar.value = null;
  porBorrarFijo.value = null;
  formAbierto.value = true;
  nextTick(() => formulario.value?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

function abrirMonto(fijo: Fijo) {
  anotando.value = anotando.value === fijo._id ? null : fijo._id;
  montoNuevo.value = fijo.monto ?? "";
  anotarMonto.error.value = null;
}

async function guardarMonto(fijo: Fijo) {
  const monto = Math.round(Number(montoNuevo.value));
  if (montoNuevo.value === "" || !Number.isFinite(monto) || monto <= 0) {
    anotarMonto.error.value = "Escribe cuánto es.";
    return;
  }

  const guardado = await anotarMonto.run({
    fixedId: fijo._id as never,
    period: periodo.value,
    amount: monto,
  });
  if (guardado === undefined) return;

  anotando.value = null;
  montoNuevo.value = "";
  emit("toast", `${fijo.name}: ${money(guardado)} en ${periodLabel(periodo.value)}.`);
}

function abrirTexto(gasto: Gasto) {
  corrigiendo.value = corrigiendo.value === gasto._id ? null : gasto._id;
  textoNuevo.value = gasto.description;
  porBorrar.value = null;
  cambiarTexto.error.value = null;
}

async function guardarTexto(gasto: Gasto) {
  if (!textoNuevo.value.trim()) {
    cambiarTexto.error.value = "Escribe en qué se gastó.";
    return;
  }

  const puesto = await cambiarTexto.run({
    expenseId: gasto._id as never,
    description: textoNuevo.value,
  });
  if (puesto === undefined) return;

  corrigiendo.value = null;
  if (puesto !== gasto.description) emit("toast", `${gasto.description} ahora es ${puesto}.`);
}

async function borrar(gasto: Gasto) {
  porBorrar.value = null;
  const hecho = await eliminar.run({ expenseId: gasto._id as never });
  if (hecho !== undefined) emit("toast", `${gasto.description} quedó fuera.`);
}

async function terminar(fijo: Fijo) {
  porTerminar.value = null;
  const hasta = await terminarFijo.run({
    fixedId: fijo._id as never,
    tzOffsetMinutes: desfase(),
  });
  if (hasta !== undefined) {
    emit("toast", `${fijo.name} se cuenta hasta ${periodLabel(hasta)}.`);
  }
}

async function borrarFijo(fijo: Fijo) {
  porBorrarFijo.value = null;
  const hecho = await eliminarFijo.run({ fixedId: fijo._id as never });
  if (hecho === undefined) return;
  if (editando.value?._id === fijo._id) editando.value = null;
  emit("toast", `${fijo.name} quedó fuera.`);
}

const error = computed(
  () =>
    eliminar.error.value ??
    terminarFijo.error.value ??
    eliminarFijo.error.value ??
    resumen.error.value ??
    administrables.error.value,
);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="font-display text-2xl font-bold text-cacao-900">Gastos</h2>
      <div
        class="flex rounded-xl border border-arena-300 bg-arena-50 p-0.5"
        role="group"
        aria-label="Qué mirar de los gastos"
      >
        <button
          v-for="modo in (['periodo', 'fijos', 'categorias'] as const)"
          :key="modo"
          type="button"
          class="rounded-lg px-3 py-2.5 text-sm font-semibold transition"
          :class="vista === modo ? 'bg-cacao-900 text-arena-100' : 'text-piel-700 hover:bg-arena-100'"
          :aria-pressed="vista === modo"
          @click="vista = modo"
        >
          {{ modo === "periodo" ? "Período" : modo === "fijos" ? "Fijos" : "Categorías" }}
        </button>
      </div>
    </div>

    <!-- ================= El período que se está mirando ================= -->
    <template v-if="vista === 'periodo'">
      <!--
        En el teléfono se entra a anotar, así que el formulario va arriba de todo y el
        resumen queda a un scroll. Desde lg vuelve a su columna, al lado de las listas.
      -->
      <div
        class="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start"
      >
        <!-- El ciclo no es el mes del calendario, así que la barra dice sus bordes. -->
        <section
          class="card order-2 mx-auto flex w-full max-w-md items-center gap-3 px-3 py-2.5 lg:order-none lg:col-span-2"
        >
          <button
            class="btn-ghost shrink-0 px-3"
            type="button"
            aria-label="Ver el período anterior"
            @click="mover(-1)"
          >
            ‹
          </button>

          <div class="min-w-0 flex-1 text-center">
            <p class="font-display truncate text-lg leading-tight font-bold text-cacao-900 first-letter:uppercase">
              {{ periodo ? periodLabel(periodo) : "…" }}
            </p>
            <p class="truncate text-xs text-piel-700">
              <span v-if="enCurso && periodo" class="tabular">{{ periodRange(periodo) }}</span>
              <button
                v-else-if="periodo"
                class="btn-link"
                type="button"
                @click="elegido = null"
              >
                volver al actual
              </button>
            </p>
          </div>

          <button
            class="btn-ghost shrink-0 px-3"
            type="button"
            aria-label="Ver el período siguiente"
            @click="mover(1)"
          >
            ›
          </button>
        </section>

  <!--
          Lo que puso cada quien, y lo que hay que moverse para quedar iguales: el período
          se reparte a medias, así que quien puso de menos le pasa la diferencia al otro.
        -->
        <section class="stats order-3 lg:order-none lg:col-span-2">
          <div v-for="persona in porPersona" :key="persona.userId" class="card px-4 py-3">
            <p class="label mb-1">Gastos</p>
            <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
              {{ money(persona.pagado) }}
            </p>
            <p
              class="mt-1 truncate text-xs font-semibold"
              :class="tono(persona.userId).linea"
            >
              {{ persona.name }}
            </p>
          </div>

          <div class="card px-4 py-3">
            <p class="label mb-1">Paga</p>
            <p class="tabular text-2xl leading-none font-semibold text-tostado-600">
              {{ money(reparto?.monto ?? 0) }}
            </p>
            <p class="mt-1 truncate text-xs text-piel-700">
              <template v-if="reparto">
                <span class="font-semibold" :class="tono(reparto.deId).linea">{{ reparto.de }}</span>
                a {{ reparto.a }}
              </template>
              <template v-else>están a mano</template>
            </p>
          </div>

          <div class="card px-4 py-3">
            <p class="label mb-1">Total</p>
            <p class="tabular text-2xl leading-none font-semibold text-piel-800">
              {{ money(totales.total) }}
            </p>
            <p class="mt-1 truncate text-xs text-piel-700">gastado en el mes</p>
          </div>
        </section>

        <section class="order-4 space-y-6 lg:order-none">
            <!-- Cada clase de gasto en su propia tarjeta: se distinguen de una mirada. -->
            <div v-if="gastos.length" class="card overflow-hidden">
              <div
                class="flex items-baseline justify-between gap-3 border-b border-arena-100 bg-arena-50 px-4 py-2"
              >
                <h3 class="font-display text-sm font-bold text-cacao-900">Gastos</h3>
                <span class="tabular text-xs text-piel-700">{{ money(totales.gastos) }}</span>
              </div>
              <ul class="divide-y divide-arena-100">
                <li v-for="gasto in gastos" :key="gasto._id">
                  <div class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                    <div class="flex items-baseline gap-3 sm:contents">
                      <p class="min-w-0 flex-1 truncate text-sm font-medium text-cacao-900 sm:order-1">
                        {{ gasto.description }}
                      </p>
                      <span
                        class="tabular shrink-0 font-semibold text-piel-800 sm:order-3 sm:w-28 sm:text-right"
                      >
                        {{ money(gasto.monto) }}
                      </span>
                    </div>

                    <div class="flex items-baseline gap-3 sm:contents">
                      <div class="flex min-w-0 flex-1 items-baseline gap-2 sm:order-2">
                        <span class="chip shrink-0" :class="tono(gasto.payerId).chip">
                          {{ gasto.payer }}
                        </span>
                        <p class="min-w-0 flex-1 truncate text-xs text-piel-700">
                          {{ gasto.categoryName }} ·
                          día <span class="tabular">{{ dayOfMonth(gasto.createdAt) }}</span>
                        </p>
                      </div>

                      <span class="flex shrink-0 items-baseline justify-end gap-1 sm:order-4 sm:min-w-20">
                        <template v-if="porBorrar === gasto._id">
                          <span class="text-xs text-piel-700">¿Borrar?</span>
                          <button
                            class="btn-link font-semibold text-quemado"
                            type="button"
                            :disabled="eliminar.pending.value"
                            @click="borrar(gasto)"
                          >
                            Sí
                          </button>
                          <button class="btn-link" type="button" @click="porBorrar = null">No</button>
                        </template>
                        <template v-else>
                          <button class="btn-link" type="button" @click="abrirTexto(gasto)">
                            {{ corrigiendo === gasto._id ? "Cerrar" : "Editar" }}
                          </button>
                          <button
                            class="btn-link hover:text-quemado"
                            type="button"
                            @click="porBorrar = gasto._id; corrigiendo = null"
                          >
                            Borrar
                          </button>
                        </template>
                      </span>
                    </div>
                  </div>

                  <div
                    v-if="corrigiendo === gasto._id"
                    class="border-t border-arena-200 bg-arena-50 px-4 py-3"
                  >
                    <div class="flex flex-wrap items-end gap-3">
                      <div class="min-w-0 flex-1 basis-48">
                        <label class="label" :for="`gasto-texto-${gasto._id}`">En qué se gastó</label>
                        <input
                          :id="`gasto-texto-${gasto._id}`"
                          v-model="textoNuevo"
                          class="field"
                          autocomplete="off"
                          autocapitalize="sentences"
                          @keydown.enter="guardarTexto(gasto)"
                        />
                      </div>
                      <button
                        class="btn-primary"
                        type="button"
                        :disabled="cambiarTexto.pending.value"
                        @click="guardarTexto(gasto)"
                      >
                        Guardar
                      </button>
                      <button class="btn-ghost" type="button" @click="corrigiendo = null">Cerrar</button>
                    </div>
                    <p v-if="cambiarTexto.error.value" class="mt-3 text-sm text-quemado">
                      {{ cambiarTexto.error.value }}
                    </p>
                  </div>
                </li>
              </ul>
            </div>

            <div v-if="cuotas.length" class="card overflow-hidden">
              <div
                class="flex items-baseline justify-between gap-3 border-b border-arena-100 bg-arena-50 px-4 py-2"
              >
                <h3 class="font-display text-sm font-bold text-cacao-900">En cuotas</h3>
                <span class="tabular text-xs text-piel-700">{{ money(totales.cuotas) }}</span>
              </div>
              <ul class="divide-y divide-arena-100">
                <li v-for="gasto in cuotas" :key="gasto._id">
                  <div class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                    <div class="flex items-baseline gap-3 sm:contents">
                      <p class="flex min-w-0 flex-1 items-baseline gap-2 sm:order-1">
                        <span class="truncate text-sm font-medium text-cacao-900">
                          {{ gasto.description }}
                        </span>
                        <span class="chip chip-dato shrink-0">
                          {{ gasto.cuota }}/{{ gasto.installments }}
                        </span>
                      </p>
                      <span
                        class="tabular shrink-0 font-semibold text-piel-800 sm:order-3 sm:w-28 sm:text-right"
                      >
                        {{ money(gasto.monto) }}
                      </span>
                    </div>

                    <div class="flex items-baseline gap-3 sm:contents">
                      <div class="flex min-w-0 flex-1 items-baseline gap-2 sm:order-2">
                        <span class="chip shrink-0" :class="tono(gasto.payerId).chip">
                          {{ gasto.payer }}
                        </span>
                        <p class="min-w-0 flex-1 truncate text-xs text-piel-700">
                          {{ gasto.categoryName }} ·
                          <template v-if="gasto.restantes > 0">
                            quedan <span class="tabular">{{ gasto.restantes }}</span>
                            {{ gasto.restantes === 1 ? "cuota" : "cuotas" }}
                          </template>
                          <template v-else>última cuota</template>
                          · total <span class="tabular">{{ money(gasto.total) }}</span>
                        </p>
                      </div>

                      <span class="flex shrink-0 items-baseline justify-end gap-1 sm:order-4 sm:min-w-20">
                        <template v-if="porBorrar === gasto._id">
                          <span class="text-xs text-piel-700">¿Borrar las cuotas?</span>
                          <button
                            class="btn-link font-semibold text-quemado"
                            type="button"
                            :disabled="eliminar.pending.value"
                            @click="borrar(gasto)"
                          >
                            Sí
                          </button>
                          <button class="btn-link" type="button" @click="porBorrar = null">No</button>
                        </template>
                        <template v-else>
                          <button class="btn-link" type="button" @click="abrirTexto(gasto)">
                            {{ corrigiendo === gasto._id ? "Cerrar" : "Editar" }}
                          </button>
                          <button
                            class="btn-link hover:text-quemado"
                            type="button"
                            @click="porBorrar = gasto._id; corrigiendo = null"
                          >
                            Borrar
                          </button>
                        </template>
                      </span>
                    </div>
                  </div>

                  <div
                    v-if="corrigiendo === gasto._id"
                    class="border-t border-arena-200 bg-arena-50 px-4 py-3"
                  >
                    <div class="flex flex-wrap items-end gap-3">
                      <div class="min-w-0 flex-1 basis-48">
                        <label class="label" :for="`gasto-texto-${gasto._id}`">En qué se gastó</label>
                        <input
                          :id="`gasto-texto-${gasto._id}`"
                          v-model="textoNuevo"
                          class="field"
                          autocomplete="off"
                          autocapitalize="sentences"
                          @keydown.enter="guardarTexto(gasto)"
                        />
                      </div>
                      <button
                        class="btn-primary"
                        type="button"
                        :disabled="cambiarTexto.pending.value"
                        @click="guardarTexto(gasto)"
                      >
                        Guardar
                      </button>
                      <button class="btn-ghost" type="button" @click="corrigiendo = null">Cerrar</button>
                    </div>
                    <p v-if="cambiarTexto.error.value" class="mt-3 text-sm text-quemado">
                      {{ cambiarTexto.error.value }}
                    </p>
                    <p v-else class="mt-3 text-xs text-piel-700">
                      Cambia en todas sus cuotas, también en los otros períodos.
                    </p>
                  </div>
                </li>
              </ul>
            </div>

            <div v-if="delPeriodo.length" class="card overflow-hidden">
              <div
                class="flex items-baseline justify-between gap-3 border-b border-arena-100 bg-arena-50 px-4 py-2"
              >
                <h3 class="font-display text-sm font-bold text-cacao-900">Fijos</h3>
                <span class="truncate text-xs text-piel-700">
                  <span v-if="(datos?.porAnotar ?? 0) > 0" class="text-tostado-600">
                    faltan {{ datos?.porAnotar }} por agregar ·
                  </span>
                  <span class="tabular">{{ money(totales.fijos) }}</span>
                </span>
              </div>
              <ul class="divide-y divide-arena-100">
                <li v-for="fijo in delPeriodo" :key="fijo._id">
                  <div class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                    <div class="flex items-baseline gap-3 sm:contents">
                      <p class="flex min-w-0 flex-1 items-baseline gap-2 sm:order-1">
                        <span class="truncate text-sm font-medium text-cacao-900 sm:flex-1">
                          {{ fijo.name }}
                        </span>
                      </p>
                      <!-- Sin monto anotado no vale cero: vale "todavía no se sabe". -->
                      <span
                        class="tabular shrink-0 font-semibold sm:order-3 sm:w-28 sm:text-right"
                        :class="fijo.monto === null ? 'text-tostado-600' : 'text-piel-800'"
                      >
                        {{ fijo.monto === null ? "—" : money(fijo.monto) }}
                      </span>
                    </div>

                    <div class="flex items-baseline gap-3 sm:contents">
                      <div class="flex min-w-0 flex-1 items-baseline gap-1.5 sm:order-2">
                        <span class="chip shrink-0" :class="tono(fijo.payerId).chip">
                          {{ fijo.payer }}
                        </span>
                        <span
                          v-if="fijo.monto === null"
                          class="truncate text-xs text-tostado-600"
                        >
                          · falta el monto
                        </span>
                      </div>
                      <span class="shrink-0 sm:order-4 sm:min-w-20 sm:text-right">
                        <button
                          v-if="fijo.variable"
                          class="btn-link"
                          type="button"
                          @click="abrirMonto(fijo)"
                        >
                          {{
                            anotando === fijo._id
                              ? "Cerrar"
                              : fijo.monto === null
                                ? "Agregar"
                                : "Cambiar"
                          }}
                        </button>
                      </span>
                    </div>
                  </div>

                  <div
                    v-if="anotando === fijo._id"
                    class="border-t border-arena-200 bg-arena-50 px-4 py-3"
                  >
                    <div class="flex flex-wrap items-end gap-3">
                      <div class="w-36">
                        <label class="label" :for="`fijo-monto-${fijo._id}`">Cuánto es</label>
                        <input
                          :id="`fijo-monto-${fijo._id}`"
                          v-model="montoNuevo"
                          class="field tabular"
                          type="number"
                          min="1"
                          step="1"
                          inputmode="numeric"
                          placeholder="0"
                          @keydown.enter="guardarMonto(fijo)"
                        />
                      </div>
                      <button
                        class="btn-primary"
                        type="button"
                        :disabled="anotarMonto.pending.value"
                        @click="guardarMonto(fijo)"
                      >
                        Guardar
                      </button>
                      <button class="btn-ghost" type="button" @click="anotando = null">Cerrar</button>
                    </div>
                    <p v-if="anotarMonto.error.value" class="mt-3 text-sm text-quemado">
                      {{ anotarMonto.error.value }}
                    </p>
                    <p v-else class="mt-3 text-xs text-piel-700">
                      Es lo que costó en {{ periodLabel(periodo) }}. Cada período lleva el suyo.
                    </p>
                  </div>
                </li>
              </ul>
            </div>

            <div v-if="porCategoria.length" class="card overflow-hidden">
              <h3
                class="font-display border-b border-arena-100 bg-arena-50 px-4 py-2 text-sm font-bold text-cacao-900"
              >
                Por categoría
              </h3>
              <ul class="divide-y divide-arena-100">
                <li
                  v-for="fila in porCategoria"
                  :key="fila.category"
                  class="flex items-center gap-3 px-4 py-2.5"
                >
                  <span class="min-w-0 flex-1 truncate text-sm text-cacao-900">
                    {{ fila.name }}
                  </span>
                  <!-- La barra dice de un vistazo en qué se va la plata. -->
                  <span class="hidden h-1.5 w-24 shrink-0 rounded-full bg-arena-200 sm:block">
                    <span
                      class="block h-full rounded-full bg-tostado-500"
                      :style="{ width: Math.max(fila.parte, 3) + '%' }"
                    ></span>
                  </span>
                  <span class="tabular w-10 shrink-0 text-right text-xs text-piel-700">
                    {{ fila.parte }}%
                  </span>
                  <span class="tabular w-24 shrink-0 text-right font-semibold text-piel-800">
                    {{ money(fila.monto) }}
                  </span>
                </li>
              </ul>
            </div>

            <p v-if="!datos && resumen.loading.value" class="card p-8 text-center text-piel-700">
              Cargando el período…
            </p>

            <div v-else-if="vacio" class="card p-8 text-center">
              <p class="font-display text-lg font-bold text-cacao-900">
                Nada anotado en este período
              </p>
              <p class="mt-1 text-sm text-piel-700">
                Agrega un gasto y aparecerá acá. El período va del 25 al 25, así que lo del 25
                en adelante ya cuenta para el mes siguiente.
              </p>
            </div>
          </section>

          <aside class="order-1 lg:order-none">
            <details
              class="group lg:sticky lg:top-6"
              :open="anotarAbierto"
              @toggle="anotarAbierto = ($event.target as HTMLDetailsElement).open"
            >
              <summary
                class="card flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 lg:hidden [&::-webkit-details-marker]:hidden"
              >
                <span class="font-display text-lg font-bold text-cacao-900">Agregar un gasto</span>
                <span aria-hidden="true" class="text-piel-700 transition-transform group-open:rotate-180">▾</span>
              </summary>

              <div class="mt-3 lg:mt-0">
                <h3 class="font-display mb-3 hidden text-lg font-bold text-cacao-900 lg:block">
                  Agregar un gasto
                </h3>
                <ExpenseForm
                  ref="formGasto"
                  :categorias="datos?.categorias ?? []"
                  :personas="datos?.personas ?? []"
                  :yo="quien?._id"
                  @saved="(nombre) => emit('toast', `${nombre} quedó anotado.`)"
                />
              </div>
            </details>
          </aside>
      </div>
    </template>

    <!-- ================= El mantenedor de categorías ================= -->
    <CategoryManager v-else-if="vista === 'categorias'" @toast="(m) => emit('toast', m)" />

    <!-- ================= Las cuentas de todos los meses ================= -->
    <template v-else>
      <section class="stats">
        <div class="card px-4 py-3">
          <p class="label mb-1">Fijos</p>
          <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
            {{ money(fijos?.total ?? 0) }}
          </p>
        </div>
        <div class="card px-4 py-3">
          <p class="label mb-1">Cuentas</p>
          <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
            {{ (fijos?.fijos ?? []).filter((f) => f.vigente).length }}
          </p>
        </div>
      </section>

      <div class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section class="order-2 lg:order-1">
          <ul v-if="fijos?.fijos.length" class="card divide-y divide-arena-100 overflow-hidden">
            <li
              v-for="fijo in fijos.fijos"
              :key="fijo._id"
              class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4"
              :class="fijo.vigente ? '' : 'bg-arena-50/60'"
            >
              <div class="flex items-baseline gap-3 sm:contents">
                <p class="flex min-w-0 flex-1 items-baseline gap-2 sm:order-1">
                  <span
                    class="truncate text-sm font-medium sm:flex-1"
                    :class="fijo.vigente ? 'text-cacao-900' : 'text-piel-700'"
                  >
                    {{ fijo.name }}
                  </span>
                  <span v-if="!fijo.vigente" class="chip chip-dato shrink-0">terminado</span>
                </p>
                <span
                  class="tabular shrink-0 font-semibold sm:order-3 sm:w-28 sm:text-right"
                  :class="
                    fijo.monto === null
                      ? 'text-tostado-600'
                      : fijo.vigente
                        ? 'text-piel-800'
                        : 'text-piel-700'
                  "
                >
                  {{ fijo.monto === null ? "—" : money(fijo.monto) }}
                </span>
              </div>

              <!--
                La seña lleva quién paga y hasta cuándo va, así que en el teléfono se
                queda con su línea entera y las acciones bajan a la suya.
              -->
              <div class="flex min-w-0 items-baseline gap-1.5 sm:order-2 sm:flex-1">
                <span class="chip shrink-0" :class="tono(fijo.payerId).chip">
                  {{ fijo.payer }}
                </span>
                <p class="min-w-0 flex-1 truncate text-xs text-piel-700">
                  ·
                  <template v-if="fijo.endPeriod">
                    hasta {{ periodMonth(fijo.endPeriod) }}
                    <span class="tabular">{{ fijo.endPeriod.slice(0, 4) }}</span>
                  </template>
                  <template v-else>indefinido</template>
                </p>
              </div>

              <span class="flex shrink-0 items-baseline gap-1 self-end sm:order-4 sm:self-auto">
                <template v-if="porTerminar === fijo._id">
                  <span class="text-xs text-piel-700">¿Termina este mes?</span>
                  <button
                    class="btn-link font-semibold text-tostado-600"
                    type="button"
                    :disabled="terminarFijo.pending.value"
                    @click="terminar(fijo)"
                  >
                    Sí
                  </button>
                  <button class="btn-link" type="button" @click="porTerminar = null">No</button>
                </template>

                <template v-else-if="porBorrarFijo === fijo._id">
                  <span class="text-xs text-piel-700">¿Borrar del todo?</span>
                  <button
                    class="btn-link font-semibold text-quemado"
                    type="button"
                    :disabled="eliminarFijo.pending.value"
                    @click="borrarFijo(fijo)"
                  >
                    Sí
                  </button>
                  <button class="btn-link" type="button" @click="porBorrarFijo = null">
                    No
                  </button>
                </template>

                <template v-else>
                  <button class="btn-link" type="button" @click="editarFijo(fijo)">Editar</button>
                  <button
                    v-if="fijo.vigente"
                    class="btn-link"
                    type="button"
                    @click="porTerminar = fijo._id"
                  >
                    Terminar
                  </button>
                  <button
                    class="btn-link hover:text-quemado"
                    type="button"
                    @click="porBorrarFijo = fijo._id"
                  >
                    Borrar
                  </button>
                </template>
              </span>
            </li>
          </ul>

          <p
            v-else-if="administrables.loading.value"
            class="card p-8 text-center text-piel-700"
          >
            Cargando las cuentas…
          </p>

          <div v-else class="card p-8 text-center">
            <p class="font-display text-lg font-bold text-cacao-900">Todavía no hay cuentas fijas</p>
            <p class="mt-1 text-sm text-piel-700">
              El agua, la luz, el gas: se anotan una vez y se cuentan solas en cada período,
              hasta el mes en que las termines.
            </p>
          </div>
        </section>

        <aside ref="formulario" class="order-1 lg:order-2">
          <details
            class="group lg:sticky lg:top-6"
            :open="formAbierto"
            @toggle="formAbierto = ($event.target as HTMLDetailsElement).open"
          >
            <summary
              class="card flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 lg:hidden [&::-webkit-details-marker]:hidden"
            >
              <span class="font-display text-lg font-bold text-cacao-900">
                {{ editando ? "Editar el gasto fijo" : "Agregar un gasto fijo" }}
              </span>
              <span aria-hidden="true" class="text-piel-700 transition-transform group-open:rotate-180">▾</span>
            </summary>

            <div class="mt-3 lg:mt-0">
              <h3 class="font-display mb-3 hidden text-lg font-bold text-cacao-900 lg:block">
                {{ editando ? "Editar el gasto fijo" : "Agregar un gasto fijo" }}
              </h3>
              <FixedExpenseForm
                v-if="fijos"
                :personas="fijos.personas"
                :yo="quien?._id"
                :actual="fijos.actual"
                :fijo="editando"
                @saved="
                  (nombre) => {
                    const cambiado = !!editando;
                    editando = null;
                    emit('toast', cambiado ? `${nombre} quedó guardado.` : `${nombre} quedó como gasto fijo.`);
                  }
                "
                @cancel="editando = null"
              />
            </div>
          </details>
        </aside>
      </div>
    </template>

    <p v-if="error" class="text-sm text-quemado">{{ error }}</p>
  </div>
</template>
