<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { money, plural, shortDate, time } from "../lib/format";

type Caja = {
  userId: string;
  name: string;
  yo: boolean;
  balance: number;
  sold: number;
  portions: number;
  added: number;
  withdrawn: number;
  pending: number;
};

type Total = Omit<Caja, "userId" | "name" | "yo">;

type Resumen = { admin: boolean; cajas: Caja[]; total: Total };

type Movimiento = {
  _id: string;
  userId: string;
  userName: string;
  by: string | null;
  kind: "venta" | "anulacion" | "ingreso" | "retiro";
  amount: number;
  balanceAfter: number;
  note?: string;
  createdAt: number;
};

const emit = defineEmits<{ toast: [message: string] }>();

// Con una caja abierta el historial se acota a esa persona; sin ninguna, se ven todas.
const filtro = ref<string | null>(null);

const resumen = useQuery(api.cash.resumen, {});
// La bitácora parte en 30 y crece de a 30 cuando se pide más.
const cuantos = ref(30);
const historial = useQuery(api.cash.movimientos, () => ({
  userId: (filtro.value ?? undefined) as never,
  limit: cuantos.value,
}));
const mover = useMutation(api.cash.mover);

const datos = computed(() => resumen.data.value as Resumen | undefined);
const cajas = computed<Caja[]>(() => datos.value?.cajas ?? []);
const total = computed<Total>(
  () =>
    datos.value?.total ?? {
      balance: 0,
      sold: 0,
      portions: 0,
      added: 0,
      withdrawn: 0,
      pending: 0,
    },
);
const bitacora = computed(
  () => historial.data.value as { movimientos: Movimiento[]; hayMas: boolean } | undefined,
);
const movimientos = computed<Movimiento[]>(() => bitacora.value?.movimientos ?? []);
// Quien no administra ve solo su caja, así que los títulos le hablan de tú.
const soloLaMia = computed(() => datos.value !== undefined && !datos.value.admin);

const panel = ref<{ userId: string; kind: "ingreso" | "retiro" } | null>(null);
const monto = ref("");
const motivo = ref("");

const etiquetas: Record<Movimiento["kind"], string> = {
  venta: "Venta",
  anulacion: "Anulada",
  ingreso: "Ingreso",
  retiro: "Retiro",
};

function abrirPanel(caja: Caja, kind: "ingreso" | "retiro") {
  const mismo = panel.value?.userId === caja.userId && panel.value.kind === kind;
  panel.value = mismo ? null : { userId: caja.userId, kind };
  monto.value = "";
  motivo.value = "";
  mover.error.value = null;
}

async function guardar(caja: Caja) {
  if (!panel.value) return;
  const kind = panel.value.kind;
  const cantidad = Math.round(Number(monto.value));

  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    mover.error.value = "Escribe cuánta plata estás moviendo.";
    return;
  }

  const hecho = await mover.run({
    userId: caja.userId as never,
    kind,
    amount: cantidad,
    note: motivo.value.trim() || undefined,
  });
  if (!hecho) return;

  const quien = caja.yo ? "tu caja" : "la caja de " + caja.name;
  emit(
    "toast",
    kind === "ingreso"
      ? `Entraron ${money(cantidad)} a ${quien}.`
      : `Salieron ${money(cantidad)} de ${quien}.`,
  );
  panel.value = null;
  monto.value = "";
  motivo.value = "";
}

function verMovimientos(caja: Caja) {
  filtro.value = filtro.value === caja.userId ? null : caja.userId;
  cuantos.value = 30;
}
</script>

<template>
  <div class="space-y-6">
    <section class="stats">
      <div class="card px-4 py-3">
        <p class="label mb-1">En caja</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
          {{ money(total.balance) }}
        </p>
        <p class="mt-1 text-xs text-piel-700">plata en efectivo</p>
      </div>
      <div class="card px-4 py-3">
        <p class="label mb-1">Recaudación</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
          {{ money(total.sold) }}
        </p>
        <p class="mt-1 text-xs text-piel-700">
          <span class="tabular">{{ total.portions }}</span>
          {{ plural(total.portions, "porción cobrada", "porciones cobradas") }}
        </p>
      </div>
      <div class="card px-4 py-3">
        <p class="label mb-1">Por cobrar</p>
        <p class="tabular text-2xl leading-none font-semibold text-tostado-600">
          {{ money(total.pending) }}
        </p>
        <p class="mt-1 text-xs text-piel-700">fiados sin pagar</p>
      </div>
      <div class="card px-4 py-3">
        <p class="label mb-1">Retirado</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
          {{ money(total.withdrawn) }}
        </p>
        <p class="mt-1 text-xs text-piel-700">para comprar y abastecerse</p>
      </div>
    </section>

    <section>
      <h2 class="font-display mb-3 text-2xl font-bold text-cacao-900">
        {{ soloLaMia ? "Tu caja" : "Cajas" }}
      </h2>

      <ul v-if="cajas.length" class="space-y-3">
        <li v-for="caja in cajas" :key="caja.userId" class="card overflow-hidden">
          <div class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-display text-lg leading-tight font-bold text-cacao-900">
                  {{ caja.name }}
                </h3>
                <span v-if="caja.yo && !soloLaMia" class="text-xs text-piel-700">— eres tú</span>
              </div>
              <p class="mt-0.5 text-sm text-piel-700">
                Recaudó <span class="tabular font-semibold">{{ money(caja.sold) }}</span> en
                <span class="tabular">{{ caja.portions }}</span>
                {{ plural(caja.portions, "porción", "porciones") }}
                <template v-if="caja.pending > 0">
                  · le deben <span class="tabular text-tostado-600">{{ money(caja.pending) }}</span>
                </template>
              </p>
            </div>

            <div class="text-right">
              <p class="tabular font-display text-2xl font-bold text-cacao-900">
                {{ money(caja.balance) }}
              </p>
              <p class="text-xs text-piel-700">en efectivo</p>
            </div>

            <div class="flex w-full gap-2 sm:w-auto">
              <button class="btn-ghost text-sm" type="button" @click="abrirPanel(caja, 'ingreso')">
                Agregar
              </button>
              <button class="btn-ghost text-sm" type="button" @click="abrirPanel(caja, 'retiro')">
                Retirar
              </button>
              <button
                v-if="!soloLaMia"
                class="btn-ghost text-sm"
                type="button"
                @click="verMovimientos(caja)"
              >
                {{ filtro === caja.userId ? "Ver todos" : "Ver movimientos" }}
              </button>
            </div>
          </div>

          <div
            v-if="caja.added > 0 || caja.withdrawn > 0"
            class="flex flex-wrap gap-x-6 gap-y-1 border-t border-arena-100 px-4 py-2 text-xs text-piel-700"
          >
            <span>
              Agregado a mano
              <span class="tabular font-semibold text-piel-800">{{ money(caja.added) }}</span>
            </span>
            <span>
              Retirado
              <span class="tabular font-semibold text-piel-800">{{ money(caja.withdrawn) }}</span>
            </span>
          </div>

          <div
            v-if="panel?.userId === caja.userId"
            class="border-t border-arena-200 bg-arena-50 p-4"
          >
            <div class="flex flex-wrap items-end gap-3">
              <div class="w-40">
                <label class="label" :for="`monto-${caja.userId}`">
                  {{ panel.kind === "ingreso" ? "Cuánto entra" : "Cuánto sale" }}
                </label>
                <input
                  :id="`monto-${caja.userId}`"
                  v-model="monto"
                  class="field tabular"
                  type="number"
                  min="1"
                  step="1"
                  inputmode="numeric"
                  placeholder="0"
                  @keydown.enter="guardar(caja)"
                />
              </div>
              <div class="min-w-48 flex-1">
                <label class="label" :for="`motivo-${caja.userId}`">Motivo</label>
                <input
                  :id="`motivo-${caja.userId}`"
                  v-model="motivo"
                  class="field"
                  :placeholder="
                    panel.kind === 'ingreso' ? 'Capital para comprar productos' : 'Compra de maní'
                  "
                  @keydown.enter="guardar(caja)"
                />
              </div>
              <button
                class="btn-primary"
                type="button"
                :disabled="mover.pending.value"
                @click="guardar(caja)"
              >
                {{ panel.kind === "ingreso" ? "Agregar" : "Retirar" }}
              </button>
              <button class="btn-ghost" type="button" @click="panel = null">Cerrar</button>
            </div>

            <p v-if="mover.error.value" class="mt-3 text-sm text-quemado">
              {{ mover.error.value }}
            </p>
            <p v-else class="mt-3 text-xs text-piel-700">
              {{
                panel.kind === "ingreso"
                  ? "El capital que se pone en la caja para comprar más productos y salir a vender."
                  : "Lo que sale de la caja: comprar maní, pagar el traslado, guardar lo recaudado."
              }}
            </p>
          </div>
        </li>
      </ul>

      <p v-else-if="resumen.loading.value" class="card p-8 text-center text-piel-700">
        Cargando las cajas…
      </p>

      <p v-if="resumen.error.value" class="mt-3 text-sm text-quemado">{{ resumen.error.value }}</p>
    </section>

    <section>
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 class="font-display text-2xl font-bold text-cacao-900">Movimientos</h2>
        <p v-if="filtro" class="text-sm text-piel-700">
          solo los de
          <span class="font-semibold">{{ cajas.find((c) => c.userId === filtro)?.name }}</span>
          ·
          <button class="btn-link" type="button" @click="filtro = null">ver todos</button>
        </p>
      </div>

      <ul v-if="movimientos.length" class="space-y-2">
        <li v-for="mov in movimientos" :key="mov._id" class="card flex items-start gap-3 px-4 py-3">
          <!-- Cuándo y de qué tipo van juntos: en el teléfono ocupan la primera línea. -->
          <div class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <div class="flex shrink-0 items-center gap-3">
              <span class="tabular text-sm whitespace-nowrap text-piel-700">
                {{ shortDate(mov.createdAt) }} {{ time(mov.createdAt) }}
              </span>

              <!-- El chip vive fuera del párrafo: si estuviera dentro, el recorte se lo comería. -->
              <span
              class="chip"
                :class="
                  mov.kind === 'venta'
                    ? 'bg-brote/15 text-brote'
                    : mov.kind === 'retiro'
                      ? 'bg-tostado-500/15 text-tostado-600'
                      : mov.kind === 'anulacion'
                        ? 'bg-quemado/12 text-quemado'
                        : 'bg-piel-700/12 text-piel-800'
                "
              >
                {{ etiquetas[mov.kind] }}
              </span>
            </div>

            <div class="min-w-0 sm:flex-1">
              <p class="truncate text-sm text-cacao-900">
                <span v-if="!soloLaMia" class="font-semibold">{{ mov.userName }}</span>
                <span v-if="mov.note" class="text-piel-700">
                  <template v-if="!soloLaMia"> · </template>{{ mov.note }}
                </span>
              </p>
              <p v-if="mov.by" class="truncate text-xs text-piel-700">lo anotó {{ mov.by }}</p>
            </div>
          </div>

          <div class="shrink-0 text-right">
            <p
              class="tabular font-semibold"
              :class="mov.amount >= 0 ? 'text-brote' : 'text-quemado'"
            >
              {{ mov.amount > 0 ? "+" : "" }}{{ money(mov.amount) }}
            </p>
            <p class="tabular text-xs text-piel-700">efectivo {{ money(mov.balanceAfter) }}</p>
          </div>
        </li>
      </ul>

      <div v-if="bitacora?.hayMas" class="mt-4 text-center">
        <button class="btn-ghost text-sm" type="button" @click="cuantos += 30">
          Ver movimientos anteriores
        </button>
      </div>

      <p
        v-if="!movimientos.length && historial.loading.value"
        class="card p-8 text-center text-piel-700"
      >
        Cargando los movimientos…
      </p>

      <div v-else-if="!movimientos.length" class="card p-8 text-center">
        <p class="font-display text-lg font-bold text-cacao-900">Todavía no se mueve nada</p>
        <p class="mt-1 text-sm text-piel-700">
          Cada venta cobrada entra sola a la caja de quien vendió. Lo demás —la plata que se pone
          y la que se saca para comprar— se anota acá.
        </p>
      </div>
    </section>
  </div>
</template>
