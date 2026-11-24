<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { daysAgo, money, shortDate } from "../lib/format";
import { copiar } from "../lib/portapapeles";

type Sale = {
  _id: string;
  createdAt: number;
  total: number;
  customer?: string;
  sellerId?: string;
  items: { name: string; quantity: number; subtotal: number }[];
};

type Cliente = { customer: string; total: number; since: number; sales: Sale[] };

/** Cuánto le deben a cada quien: cada fiado es plata que le entra al cobrarlo. */
type Vendedor = { userId: string; name: string; total: number; ventas: number };

const emit = defineEmits<{ toast: [message: string] }>();

const debts = useQuery(api.sales.debts, {});
const yo = useQuery(api.auth.me, {});
const setPaid = useMutation(api.sales.setPaid);

// Cobrar una venta mueve la caja de quien la hizo: solo su dueño, o quien administra.
const quien = computed(() => yo.data.value as { _id: string; admin: boolean } | null | undefined);
const puedoCobrar = (sale: Sale) =>
  quien.value?.admin === true || (!!sale.sellerId && sale.sellerId === quien.value?._id);

const abierto = ref<string | null>(null);

// Cobrar mueve la caja de quien vendió, así que se pregunta antes: una venta suelta
// por su identificador, y la cuenta entera por el nombre del cliente.
const porCobrar = ref<string | null>(null);
const porCobrarTodo = ref<string | null>(null);

const resumen = computed(
  () =>
    debts.data.value as
      | { clientes: Cliente[]; vendedores: Vendedor[]; total: number; oldest: number | null }
      | undefined,
);
/*
 * "Quién debe" es la lista de cobros propios: solo los fiados que salieron de las
 * ventas de quien está mirando, con su total y su antigüedad recalculados sobre
 * esas ventas. Lo que le deben a los demás se ve arriba, en "A quién le deben".
 */
const clientes = computed<Cliente[]>(() => {
  const mi = quien.value?._id;
  if (!mi) return [];

  return (resumen.value?.clientes ?? [])
    .map((cliente) => {
      const sales = cliente.sales.filter((venta) => venta.sellerId === mi);
      return {
        ...cliente,
        sales,
        total: sales.reduce((suma, venta) => suma + venta.total, 0),
        since: sales.length ? Math.min(...sales.map((venta) => venta.createdAt)) : cliente.since,
      };
    })
    .filter((cliente) => cliente.sales.length > 0);
});
const vendedores = computed<Vendedor[]>(() => resumen.value?.vendedores ?? []);

/** El resumen mira lo mismo que la lista: lo que le deben a quien está mirando. */
const porCobrarMio = computed(() => clientes.value.reduce((suma, c) => suma + c.total, 0));

async function cobrarVenta(sale: Sale, customer: string) {
  porCobrar.value = null;
  const done = await setPaid.run({ saleId: sale._id as never, paid: true });
  if (done !== undefined) emit("toast", `${customer} pagó ${money(sale.total)}.`);
}

/*
 * El cobro escrito para mandarlo por WhatsApp: una línea por producto con su día, de
 * más viejo a más nuevo, con lo que costó, y el total aparte. Una línea en
 * blanco separa el saludo, los productos y el total. Los asteriscos son las negritas de WhatsApp.
 */
function textoDeCobro(cliente: Cliente) {
  const fiados = [...cliente.sales].sort((a, b) => a.createdAt - b.createdAt);
  const lineas = fiados.flatMap((venta) =>
    venta.items.map(
      (i) => `• ${shortDate(venta.createdAt)} · ${i.quantity}× ${i.name}: ${money(i.subtotal)}`,
    ),
  );
  return [
    "Hola, te dejo el detalle de lo que tienes pendiente:",
    "",
    ...lineas,
    "",
    `*Total: ${money(cliente.total)}*`,
  ].join("\n");
}

async function copiarCobro(cliente: Cliente) {
  const listo = await copiar(textoDeCobro(cliente));
  emit(
    "toast",
    listo
      ? `Cobro de ${cliente.customer} copiado: pégalo en WhatsApp.`
      : "No se pudo copiar. Inténtalo de nuevo.",
  );
}

async function cobrarTodo(cliente: Cliente) {
  porCobrarTodo.value = null;
  for (const sale of cliente.sales) {
    await setPaid.run({ saleId: sale._id as never, paid: true });
  }
  emit("toast", `${cliente.customer} quedó al día: ${money(cliente.total)}.`);
}
</script>

<template>
  <div class="space-y-6">
    <section class="stats">
      <div class="card px-4 py-3">
        <p class="label mb-1">Por cobrar</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
          {{ money(porCobrarMio) }}
        </p>
        <p class="mt-1 text-xs text-piel-700">en fiados sin pagar</p>
      </div>
      <div class="card px-4 py-3">
        <p class="label mb-1">Personas</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
          {{ clientes.length }}
        </p>
        <p class="mt-1 text-xs text-piel-700">te deben algo</p>
      </div>
    </section>

    <!-- La otra cara de lo mismo: a quién le va a entrar esa plata al cobrarla. -->
    <section v-if="vendedores.length">
      <h2 class="font-display mb-3 text-2xl font-bold text-cacao-900">A quién le deben</h2>

      <ul class="card divide-y divide-arena-100 overflow-hidden">
        <li
          v-for="vendedor in vendedores"
          :key="vendedor.userId"
          class="flex items-center gap-3 px-4 py-2.5"
        >
          <span class="min-w-0 flex-1 truncate font-medium text-cacao-900">
            {{ vendedor.name }}
          </span>
          <span class="shrink-0 text-xs text-piel-700">
            {{ vendedor.ventas }} {{ vendedor.ventas === 1 ? "fiado" : "fiados" }}
          </span>
          <span class="tabular w-24 shrink-0 text-right font-semibold text-tostado-600">
            {{ money(vendedor.total) }}
          </span>
        </li>
      </ul>
    </section>

    <section>
      <h2 class="font-display mb-3 text-2xl font-bold text-cacao-900">Quién debe</h2>

      <ul v-if="clientes.length" class="space-y-3">
        <li v-for="cliente in clientes" :key="cliente.customer" class="card overflow-hidden">
          <!--
            Misma pauta que una venta del historial —tarjeta de 12 por 16, nombre en
            14, seña en 12, monto en 16 semibold, acciones como enlace— y una fila
            sola desde sm. En el teléfono el nombre encabeza con el monto al lado, sin
            los enlaces disputándole el ancho: es lo que se viene a mirar.
          -->
          <div class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4">
            <div class="flex items-baseline gap-3 sm:contents">
              <p class="min-w-0 flex-1 truncate text-sm font-medium text-cacao-900 sm:order-1">
                {{ cliente.customer }}
              </p>
              <span
                class="tabular shrink-0 font-semibold text-piel-800 sm:order-3 sm:w-24 sm:text-right"
              >
                {{ money(cliente.total) }}
              </span>
            </div>

            <div class="flex items-baseline gap-3 sm:contents">
              <p class="min-w-0 flex-1 truncate text-xs text-piel-700 sm:order-2">
                {{ cliente.sales.length }}
                {{ cliente.sales.length === 1 ? "fiado" : "fiados" }} ·
                <span class="first-letter:uppercase">{{ daysAgo(cliente.since) }}</span>
              </p>

              <span class="flex shrink-0 items-baseline gap-1 sm:order-4">
                <template v-if="porCobrarTodo === cliente.customer">
                  <span class="text-xs text-piel-700">
                    ¿Cobrar <span class="tabular">{{ money(cliente.total) }}</span>?
                  </span>
                  <button
                    class="btn-link font-semibold text-brote"
                    type="button"
                    :disabled="setPaid.pending.value"
                    @click="cobrarTodo(cliente)"
                  >
                    Sí
                  </button>
                  <button class="btn-link" type="button" @click="porCobrarTodo = null">No</button>
                </template>

                <template v-else>
                  <button
                    class="btn-link"
                    type="button"
                    @click="abierto = abierto === cliente.customer ? null : cliente.customer"
                  >
                    {{ abierto === cliente.customer ? "Ocultar" : "Ver detalle" }}
                  </button>
                  <button class="btn-link" type="button" @click="copiarCobro(cliente)">
                    Copiar
                  </button>
                  <button
                    v-if="cliente.sales.every(puedoCobrar)"
                    class="btn-link text-tostado-600 hover:text-brote"
                    type="button"
                    @click="porCobrarTodo = cliente.customer"
                  >
                    Cobrar todo
                  </button>
                </template>
              </span>
            </div>
          </div>

          <ul v-if="abierto === cliente.customer" class="divide-y divide-arena-100 border-t border-arena-200 bg-arena-50">
            <!--
              En el teléfono cada fiado ocupa dos líneas: cuándo y qué se puede hacer
              arriba, qué se llevó y por cuánto abajo. Desde sm cabe todo en una fila.
            -->
            <li
              v-for="sale in cliente.sales"
              :key="sale._id"
              class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"
            >
              <div class="flex items-center gap-2 sm:contents">
                <span class="tabular min-w-0 flex-1 text-sm text-piel-700 sm:order-1 sm:flex-none">
                  {{ shortDate(sale.createdAt) }}
                </span>
                <span
                  v-if="porCobrar === sale._id"
                  class="flex shrink-0 items-baseline gap-1 sm:order-4"
                >
                  <span class="text-xs text-piel-700">¿Cobrar?</span>
                  <button
                    class="btn-link font-semibold text-brote"
                    type="button"
                    :disabled="setPaid.pending.value"
                    @click="cobrarVenta(sale, cliente.customer)"
                  >
                    Sí
                  </button>
                  <button class="btn-link" type="button" @click="porCobrar = null">No</button>
                </span>

                <button
                  v-else-if="puedoCobrar(sale)"
                  class="btn-link shrink-0 hover:text-brote sm:order-4"
                  type="button"
                  @click="porCobrar = sale._id"
                >
                  Marcar pagada
                </button>
                <span v-else class="shrink-0 text-xs text-piel-700 sm:order-4">
                  lo cobra quien vendió
                </span>
              </div>

              <div class="flex items-baseline gap-3 sm:contents">
                <p class="min-w-0 flex-1 truncate text-sm text-cacao-900 sm:order-2">
                  {{ sale.items.map((i) => i.quantity + "× " + i.name).join(" · ") }}
                </p>
                <span class="tabular shrink-0 font-semibold text-piel-800 sm:order-3">
                  {{ money(sale.total) }}
                </span>
              </div>
            </li>
          </ul>
        </li>
      </ul>

      <p v-else-if="debts.loading.value" class="card p-8 text-center text-piel-700">Cargando fiados…</p>

      <div v-else class="card p-8 text-center">
        <p class="font-display text-lg font-bold text-cacao-900">Nadie te debe nada</p>
        <p class="mt-1 text-sm text-piel-700">
          Cuando anotes un cliente al registrar una venta, el fiado aparece acá hasta que te pague.
        </p>
      </div>

      <p v-if="setPaid.error.value" class="mt-3 text-sm text-quemado">{{ setPaid.error.value }}</p>
    </section>
  </div>
</template>
