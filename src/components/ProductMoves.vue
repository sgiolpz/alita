<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useQuery } from "../lib/convex";
import { money, plural, shortDate, time } from "../lib/format";

type Movimiento = {
  _id: string;
  kind: "entrada" | "ajuste" | "venta" | "entrega" | "devolucion" | "ajusteCarga";
  quantity: number;
  stockAfter: number;
  cost?: number;
  userName: string | null;
  note?: string;
  createdAt: number;
};

const props = defineProps<{ productId: string; porUnidad: boolean }>();

// La consulta solo corre cuando alguien abre este panel.
const cuantos = ref(12);
const historial = useQuery(api.products.moves, () => ({
  productId: props.productId as never,
  limit: cuantos.value,
}));

const datos = computed(
  () => historial.data.value as { movimientos: Movimiento[]; hayMas: boolean } | undefined,
);
const movimientos = computed<Movimiento[]>(() => datos.value?.movimientos ?? []);

const etiquetas: Record<Movimiento["kind"], string> = {
  entrada: "Entrada",
  ajuste: "Ajuste",
  venta: "Venta",
  entrega: "Entrega",
  devolucion: "Devolución",
  ajusteCarga: "Ajuste",
};

const tonos: Record<Movimiento["kind"], string> = {
  entrada: "bg-brote/15 text-brote",
  ajuste: "bg-piel-700/12 text-piel-800",
  venta: "bg-quemado/12 text-quemado",
  entrega: "bg-tostado-500/15 text-tostado-600",
  devolucion: "bg-brote/15 text-brote",
  ajusteCarga: "bg-piel-700/12 text-piel-800",
};

/** Quién está del otro lado del movimiento, cuando lo hay. */
function conQuien(mov: Movimiento) {
  if (!mov.userName) return null;
  if (mov.kind === "devolucion") return `devolvió ${mov.userName}`;
  if (mov.kind === "ajusteCarga") return `lo que lleva ${mov.userName}`;
  return `a ${mov.userName}`;
}

/** Con cuánto quedó: la bodega, o la persona cuando se contó lo suyo. */
function quedo(mov: Movimiento) {
  const cuantas = props.porUnidad
    ? plural(mov.stockAfter, "unidad", "unidades")
    : plural(mov.stockAfter, "porción", "porciones");
  return mov.kind === "ajusteCarga"
    ? `${mov.userName} quedó con ${mov.stockAfter} ${cuantas}`
    : `${plural(mov.stockAfter, "quedó", "quedaron")} ${mov.stockAfter} ${cuantas}`;
}
</script>

<template>
  <div class="border-t border-arena-200 bg-arena-50 p-4">
    <p class="label mb-3">Movimientos en bodega</p>

    <ul v-if="movimientos.length" class="space-y-1.5">
      <!--
        En el panel estrecho del teléfono el detalle quedaba en "a I…": ahí ocupa su
        propia línea bajo la fecha. Desde sm todo vuelve a caber en una (sm:contents).
      -->
      <li v-for="mov in movimientos" :key="mov._id" class="flex flex-col gap-0.5 text-sm sm:flex-row sm:items-center sm:gap-3">
        <div class="flex items-center gap-3 sm:contents">
          <span class="tabular text-xs whitespace-nowrap text-piel-700 sm:order-1">
            {{ shortDate(mov.createdAt) }} {{ time(mov.createdAt) }}
          </span>

          <!-- El chip va fuera de cualquier texto que se recorte. -->
          <span class="chip sm:order-2" :class="tonos[mov.kind]">{{ etiquetas[mov.kind] }}</span>

          <span
            class="tabular w-12 shrink-0 font-semibold sm:order-3"
            :class="mov.quantity >= 0 ? 'text-brote' : 'text-quemado'"
          >
            {{ mov.quantity > 0 ? "+" : "" }}{{ mov.quantity }}
          </span>
        </div>

        <div class="flex items-baseline gap-3 sm:contents">
          <span class="min-w-0 flex-1 truncate text-xs text-piel-700 sm:order-4">
            <template v-if="mov.cost !== undefined">
              <span class="tabular font-semibold text-piel-800">{{ money(mov.cost) }}</span>
              <template v-if="mov.quantity > 0">
                ({{ money(Math.round(mov.cost / mov.quantity)) }} c/u)
              </template>
            </template>
            <template v-if="mov.cost !== undefined && (conQuien(mov) || mov.note)"> · </template>
            <template v-if="conQuien(mov)">{{ conQuien(mov) }}</template>
            <template v-if="conQuien(mov) && mov.note"> · </template>
            <template v-if="mov.note">{{ mov.note }}</template>
          </span>

          <span
            class="tabular shrink-0 text-right text-xs whitespace-nowrap text-piel-700 sm:order-5"
          >
            {{ quedo(mov) }}
          </span>
        </div>
      </li>
    </ul>

    <p v-else-if="historial.loading.value" class="text-sm text-piel-700">Cargando…</p>

    <p v-else class="text-sm text-piel-700">
      Este producto todavía no tiene movimientos anotados.
    </p>

    <button
      v-if="datos?.hayMas"
      class="btn-ghost mt-3 text-sm"
      type="button"
      @click="cuantos += 12"
    >
      Ver movimientos anteriores
    </button>
  </div>
</template>
