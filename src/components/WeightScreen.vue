<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { dayLabel, kilos, numeroDeKilos, shortDayLabel, time, variacion } from "../lib/format";

type Persona = {
  userId: string;
  name: string;
  yo: boolean;
  ultimo: { _id: string; kg: number; day: string } | null;
  cambio: number | null;
  serie: number[];
};

type Pesaje = {
  _id: string;
  userId: string;
  name: string;
  yo: boolean;
  kg: number;
  day: string;
  createdAt: number;
  updatedAt?: number;
  cambio: number | null;
};

/** Un día del historial con lo que pesó cada quien. */
type Jornada = { day: string; pesajes: Pesaje[] };

type Historial = { hoy: string; personas: Persona[]; dias: Jornada[]; hayMas: boolean };

const emit = defineEmits<{ toast: [message: string] }>();

// El desfase del navegador decide dónde corta el día: el pesaje diario es el de acá.
const desfase = () => new Date().getTimezoneOffset();

// El historial parte en dos semanas de pesajes y crece de a dos cuando se pide más.
const cuantos = ref(14);
const pesa = useQuery(api.weights.historial, () => ({
  tzOffsetMinutes: desfase(),
  limit: cuantos.value,
}));
const registrar = useMutation(api.weights.registrar);
const corregir = useMutation(api.weights.corregir);

const datos = computed(() => pesa.data.value as Historial | undefined);
const personas = computed<Persona[]>(() => datos.value?.personas ?? []);
const dias = computed<Jornada[]>(() => datos.value?.dias ?? []);

/** Lo mío de hoy, si ya está anotado: entonces el campo corrige en vez de crear. */
const hoy = computed(() => {
  const ultimo = personas.value.find((p) => p.yo)?.ultimo;
  return ultimo && ultimo.day === datos.value?.hoy ? ultimo : null;
});

const peso = ref("");
const corrigiendo = ref(false);
const aviso = ref<string | null>(null);

// Sin pesaje de hoy el campo está a la vista: es lo que se viene a hacer.
const pidiendoPeso = computed(() => !hoy.value || corrigiendo.value);
const enviando = computed(() => registrar.pending.value || corregir.pending.value);
const error = computed(() => aviso.value ?? registrar.error.value ?? corregir.error.value);

/** Un color por persona, estable: el servidor las manda siempre en el mismo orden. */
const TONOS = [
  { punto: "bg-tostado-500", linea: "text-tostado-500" },
  { punto: "bg-brote", linea: "text-brote" },
  { punto: "bg-piel-700", linea: "text-piel-700" },
  { punto: "bg-arena-400", linea: "text-arena-400" },
];
const tonos = computed(
  () => new Map(personas.value.map((p, i) => [p.userId, TONOS[i % TONOS.length]])),
);
const tono = (userId: string) => tonos.value.get(userId) ?? TONOS[0];

/**
 * La evolución dibujada: la serie estirada a una caja de 100×24, del pesaje más viejo
 * al más nuevo. Con un solo pesaje no hay línea que trazar.
 */
const trazos = computed(() => new Map(personas.value.map((p) => [p.userId, trazar(p.serie)])));

function trazar(serie: number[]) {
  if (serie.length < 2) return null;

  const menor = Math.min(...serie);
  const mayor = Math.max(...serie);
  const alto = mayor - menor || 1;

  return serie
    .map((kg, i) => {
      const x = (i / (serie.length - 1)) * 100;
      const y = 22 - ((kg - menor) / alto) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** Lo que subió o bajó, dicho corto. Sin nada antes, este es el primero. */
function cambio(kg: number | null) {
  if (kg === null) return "primero";
  return kg === 0 ? "igual" : variacion(kg);
}

function corregirHoy() {
  corrigiendo.value = true;
  aviso.value = null;
  registrar.error.value = null;
  corregir.error.value = null;
  // Parte con lo anotado: casi siempre se cambia un dígito, no el número entero.
  peso.value = hoy.value ? kilos(hoy.value.kg).replace(" kg", "") : "";
}

function cancelar() {
  corrigiendo.value = false;
  peso.value = "";
  aviso.value = null;
}

async function guardar() {
  // La coma es como se escribe un decimal en Chile; el punto también se acepta.
  const kg = Number(peso.value.trim().replace(",", "."));

  if (!peso.value.trim() || !Number.isFinite(kg)) {
    aviso.value = "Escribe tu peso en kilos, por ejemplo 72,45.";
    return;
  }
  aviso.value = null;

  const anotado = hoy.value;
  const guardado = anotado
    ? await corregir.run({ weightId: anotado._id as never, kg })
    : await registrar.run({ kg, tzOffsetMinutes: desfase() });
  if (guardado === undefined) return;

  corrigiendo.value = false;
  peso.value = "";
  emit("toast", `Hoy pesas ${kilos(guardado)}.`);
}
</script>

<template>
  <div class="space-y-6">
    <!-- Una tarjeta por persona: cuánto pesa, cuánto cambió y cómo viene la curva. -->
    <section class="stats">
      <div v-for="persona in personas" :key="persona.userId" class="card px-4 py-3">
        <div class="flex items-center gap-2">
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :class="tono(persona.userId).punto"
            aria-hidden="true"
          ></span>
          <p class="label mb-0 min-w-0 flex-1 truncate">{{ persona.name }}</p>
          <span v-if="persona.yo" class="shrink-0 text-[0.7rem] text-piel-700">tú</span>
        </div>

        <!-- El número manda y la unidad acompaña: con dos decimales, "105,25 kg" entero
             en 24 px no cabe en media pantalla de teléfono. -->
        <p class="mt-1.5 flex items-baseline gap-1 leading-none">
          <span class="tabular text-2xl font-semibold text-cacao-900">
            {{ persona.ultimo ? numeroDeKilos(persona.ultimo.kg) : "—" }}
          </span>
          <span v-if="persona.ultimo" class="text-xs font-medium text-piel-700">kg</span>
        </p>

        <p class="mt-1 truncate text-xs text-piel-700">
          <template v-if="persona.ultimo">
            <span class="tabular font-semibold text-piel-800">{{ cambio(persona.cambio) }}</span>
            · {{ shortDayLabel(persona.ultimo.day).toLocaleLowerCase("es") }}
          </template>
          <template v-else>todavía no se pesa</template>
        </p>

        <svg
          v-if="trazos.get(persona.userId)"
          class="mt-2 h-8 w-full"
          :class="tono(persona.userId).linea"
          viewBox="0 0 100 24"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polyline
            :points="trazos.get(persona.userId) ?? ''"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            vector-effect="non-scaling-stroke"
          />
        </svg>
      </div>
    </section>

    <!-- Anotar es cosa de uno: acá solo se toca el peso propio, y el de hoy. -->
    <section class="card p-4">
      <div v-if="pidiendoPeso" class="flex flex-wrap items-end gap-3">
        <div class="w-36">
          <label class="label" for="peso-hoy">
            {{ hoy ? "Corregir tu peso" : "Tu peso de hoy" }}
          </label>
          <div class="relative">
            <input
              id="peso-hoy"
              v-model="peso"
              class="field tabular pr-9"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="72,45"
              @keydown.enter="guardar"
            />
            <span
              class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-piel-700"
            >
              kg
            </span>
          </div>
        </div>

        <button class="btn-primary" type="button" :disabled="enviando" @click="guardar">
          {{ hoy ? "Guardar" : "Anotar" }}
        </button>
        <button v-if="hoy" class="btn-ghost" type="button" @click="cancelar">Cancelar</button>
      </div>

      <div v-else class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p class="text-sm text-cacao-900">Tu peso de hoy ya está anotado.</p>
        <button class="btn-link" type="button" @click="corregirHoy">Corregir</button>
      </div>

      <p v-if="error" class="mt-3 text-sm text-quemado">{{ error }}</p>
      <p v-else-if="pidiendoPeso" class="mt-3 text-xs text-piel-700">
        Un pesaje al día. Si te equivocas, lo corriges el mismo día.
      </p>
    </section>

    <section>
      <h2 class="font-display mb-3 text-2xl font-bold text-cacao-900">Historial</h2>

      <ul v-if="dias.length" class="space-y-3">
        <!--
          Una tarjeta por día con lo que pesó cada quien: así se compara de una mirada
          y no hay que ir juntando filas sueltas del mismo día.
        -->
        <li v-for="jornada in dias" :key="jornada.day" class="card overflow-hidden">
          <h3
            class="font-display border-b border-arena-100 bg-arena-50 px-4 py-2 text-sm font-bold text-cacao-900 first-letter:uppercase"
          >
            {{ dayLabel(jornada.day) }}
          </h3>

          <ul class="divide-y divide-arena-100">
            <!--
              En el teléfono cada persona ocupa dos líneas: quién y cuánto arriba —el
              nombre entero, que es lo que se viene a mirar—, la hora y el cambio abajo.
              Desde sm las dos cajas se disuelven y todo entra en una fila.
            -->
            <li
              v-for="pesaje in jornada.pesajes"
              :key="pesaje._id"
              class="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-3"
            >
              <div class="flex items-baseline gap-2 sm:contents">
                <span
                  class="h-2 w-2 shrink-0 self-center rounded-full sm:order-1"
                  :class="tono(pesaje.userId).punto"
                  aria-hidden="true"
                ></span>
                <span
                  class="min-w-0 flex-1 truncate text-sm font-medium text-cacao-900 sm:order-2"
                >
                  {{ pesaje.name }}
                </span>
                <span
                  class="tabular shrink-0 font-semibold text-piel-800 sm:order-4 sm:w-20 sm:text-right"
                >
                  {{ kilos(pesaje.kg) }}
                </span>
              </div>

              <!-- pl-4: en el teléfono la segunda línea entra bajo el nombre, no bajo el punto. -->
              <div class="flex items-baseline gap-3 pl-4 sm:contents">
                <span class="tabular min-w-0 flex-1 truncate text-xs text-piel-700 sm:order-3 sm:flex-none">
                  {{ time(pesaje.createdAt) }}
                  <template v-if="pesaje.updatedAt"> · corregido</template>
                </span>
                <span
                  class="tabular shrink-0 text-xs text-piel-700 sm:order-5 sm:w-16 sm:text-right"
                >
                  {{ cambio(pesaje.cambio) }}
                </span>
              </div>
            </li>
          </ul>
        </li>
      </ul>

      <div v-if="datos?.hayMas" class="mt-4 text-center">
        <button class="btn-ghost text-sm" type="button" @click="cuantos += 14">
          Ver días anteriores
        </button>
      </div>

      <p v-if="!dias.length && pesa.loading.value" class="card p-8 text-center text-piel-700">
        Cargando los pesajes…
      </p>

      <div v-else-if="!dias.length" class="card p-8 text-center">
        <p class="font-display text-lg font-bold text-cacao-900">Todavía nadie se pesa</p>
        <p class="mt-1 text-sm text-piel-700">
          Anota tu peso acá arriba y cada día queda con lo que pesó cada quien, del último al
          primero.
        </p>
      </div>

      <p v-if="pesa.error.value" class="mt-3 text-sm text-quemado">{{ pesa.error.value }}</p>
    </section>
  </div>
</template>
