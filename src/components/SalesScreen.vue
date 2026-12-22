<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { dayLabel, money, plural, time } from "../lib/format";
import CustomerField from "./CustomerField.vue";

type Product = {
  _id: string;
  name: string;
  portionLabel: string;
  price: number;
  stock: number;
  minStock: number;
};

const emit = defineEmits<{ toast: [message: string] }>();

// Solo se vende lo que uno lleva encima, no todo el catálogo.
const products = useQuery(api.holdings.mine, {});
// El desfase del navegador decide dónde corta cada día para quien está vendiendo.
// El historial parte en dos días y crece de a dos cuando se pide más.
const dias = ref(2);
const historial = useQuery(api.sales.recentDays, () => ({
  days: dias.value,
  tzOffsetMinutes: new Date().getTimezoneOffset(),
}));
const yo = useQuery(api.auth.me, {});
const registerSale = useMutation(api.sales.create);
const removeSale = useMutation(api.sales.remove);
const setPaid = useMutation(api.sales.setPaid);

const search = ref("");
const cart = ref<Record<string, number>>({});
const customer = ref("");

// Anotar un cliente es dejar la venta fiada: se la lleva ahora y paga después.
const esFiado = computed(() => customer.value.trim().length > 0);

type Sale = {
  _id: string;
  createdAt: number;
  total: number;
  customer?: string;
  paidAt?: number;
  sellerId?: string;
  sellerName?: string;
  items: { name: string; quantity: number }[];
};

type Jornada = {
  day: string;
  sales: Sale[];
  total: number;
  portions: number;
  fiado: number;
};

// Cobrar o anular mueve el stock y la caja de quien vendió: solo su dueño, o quien administra.
const quien = computed(() => yo.data.value as { _id: string; admin: boolean } | null | undefined);
const esMia = (sale: Sale) =>
  quien.value?.admin === true || (!!sale.sellerId && sale.sellerId === quien.value?._id);

const resumenHistorial = computed(
  () => historial.data.value as { jornadas: Jornada[]; hayMas: boolean } | undefined,
);
const jornadas = computed<Jornada[]>(() => resumenHistorial.value?.jornadas ?? []);

const catalog = computed<Product[]>(() => (products.data.value ?? []) as Product[]);
const visible = computed(() => {
  const term = search.value.trim().toLowerCase();
  const found = term
    ? catalog.value.filter((p) => p.name.toLowerCase().includes(term))
    : [...catalog.value];
  // Lo que se puede vender va primero; los agotados quedan al final.
  return found.sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0));
});

const lines = computed(() =>
  Object.entries(cart.value)
    .map(([id, quantity]) => {
      const product = catalog.value.find((p) => p._id === id);
      return product ? { product, quantity, subtotal: product.price * quantity } : null;
    })
    .filter((line): line is { product: Product; quantity: number; subtotal: number } => line !== null),
);

const total = computed(() => lines.value.reduce((sum, line) => sum + line.subtotal, 0));
const count = computed(() => lines.value.reduce((sum, line) => sum + line.quantity, 0));

function add(product: Product) {
  const current = cart.value[product._id] ?? 0;
  if (current >= product.stock) return;
  cart.value = { ...cart.value, [product._id]: current + 1 };
}

function setQuantity(product: Product, quantity: number) {
  const next = { ...cart.value };
  const capped = Math.min(Math.max(0, Math.round(quantity)), product.stock);
  if (capped <= 0) delete next[product._id];
  else next[product._id] = capped;
  cart.value = next;
}

function clear() {
  cart.value = {};
  customer.value = "";
}

async function confirm() {
  const nombre = customer.value.trim();
  const result = await registerSale.run({
    items: lines.value.map((line) => ({ productId: line.product._id as never, quantity: line.quantity })),
    customer: nombre || undefined,
  });
  if (result) {
    emit(
      "toast",
      nombre
        ? "Fiado anotado a " + nombre + " por " + money(result.total) + "."
        : "Venta registrada por " + money(result.total) + ".",
    );
    clear();
  }
}

// Cobrar mueve la caja de quien vendió, así que se pregunta antes.
const porCobrar = ref<string | null>(null);

async function cobrar(sale: Sale) {
  porCobrar.value = null;
  const done = await setPaid.run({ saleId: sale._id as never, paid: true });
  if (done !== undefined) emit("toast", (sale.customer ?? "El cliente") + " pagó " + money(sale.total) + ".");
}

// Anular borra la venta y no hay cómo deshacerlo, así que también se pregunta.
const porAnular = ref<string | null>(null);

async function cancelSale(saleId: string) {
  porAnular.value = null;
  const hecho = await removeSale.run({ saleId: saleId as never });
  if (hecho === undefined) return;
  emit("toast", "Venta anulada. Las porciones volvieron a lo que tienes.");
}
</script>

<template>
  <!-- minmax(0,1fr) también en el teléfono: sin eso la columna crece con el
       contenido más largo y la pantalla se va de lado. -->
  <div class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
    <section class="lg:col-start-1 lg:row-start-1">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-display text-2xl font-bold text-cacao-900">Registrar venta</h2>
        <!--
          Sin v-model, igual que el campo de fiado: v-model descarta lo que se
          escribe mientras el teclado compone una palabra, y los de Android componen
          todas. Con él la lista no se filtraba hasta el espacio.
        -->
        <input
          :value="search"
          class="field sm:max-w-56"
          type="search"
          autocorrect="off"
          spellcheck="false"
          placeholder="Buscar producto"
          aria-label="Buscar producto"
          @input="search = ($event.target as HTMLInputElement).value"
        />
      </div>

      <ul v-if="visible.length" class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4">
        <li v-for="product in visible" :key="product._id">
          <button
            type="button"
            class="card flex h-full w-full flex-col rounded-xl p-3 text-left transition hover:border-tostado-500 disabled:cursor-not-allowed disabled:opacity-55"
            :disabled="product.stock <= 0"
            @click="add(product)"
          >
            <div class="flex items-start gap-1.5">
              <h3 class="font-display min-w-0 flex-1 text-sm leading-snug font-bold text-cacao-900">
                {{ product.name }}
                <!-- Sin nowrap: una mezcla larga no cabía en la tarjeta y se salía de la pantalla. -->
                <span class="font-sans ml-0.5 text-xs font-medium text-piel-700">
                  {{ product.portionLabel }}
                </span>
              </h3>
              <span
                v-if="cart[product._id]"
                class="tabular shrink-0 rounded-full bg-piel-700 px-1.5 py-0.5 text-xs font-semibold text-arena-50"
              >
                {{ cart[product._id] }}
              </span>
            </div>
            <div class="mt-auto flex items-baseline justify-between gap-2 pt-2.5">
              <span class="tabular text-base leading-none font-semibold text-piel-800">
                {{ money(product.price) }}
              </span>
              <span
                class="chip"
                :class="
                  product.stock <= 0
                    ? 'bg-quemado/12 text-quemado'
                    : product.stock <= product.minStock
                      ? 'bg-tostado-500/15 text-tostado-600'
                      : 'bg-brote/15 text-brote'
                "
              >
                <template v-if="product.stock <= 0">Sin stock</template>
                <template v-else>
                  Tienes <span class="tabular text-sm">{{ product.stock }}</span>
                </template>
              </span>
            </div>
          </button>
        </li>
      </ul>

      <p v-else-if="products.loading.value" class="card p-8 text-center text-piel-700">
        Cargando lo que tienes…
      </p>

      <div v-else-if="search" class="card p-8 text-center text-piel-700">
        No tienes ningún producto que se llame así.
      </div>

      <div v-else class="card p-8 text-center">
        <p class="font-display text-lg font-bold text-cacao-900">Todavía no tienes nada</p>
        <p class="mt-1 text-sm text-piel-700">
          Se vende lo que te entregan de la bodega. Pide una entrega desde Inventario y
          aparecerá aquí.
        </p>
      </div>
    </section>

    <aside class="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-6 lg:self-start">
      <div class="card overflow-hidden">
        <div class="flex items-baseline justify-between border-b border-arena-200 px-5 py-4">
          <h2 class="font-display text-xl font-bold text-cacao-900">Esta venta</h2>
          <span class="tabular text-sm text-piel-700">
            {{ count }} {{ plural(count, "porción", "porciones") }}
          </span>
        </div>

        <ul v-if="lines.length" class="divide-y divide-arena-100">
          <!--
            En el teléfono el nombre no cabía junto a los botones y quedaba en "Mani con…":
            ahí va arriba con su total y los botones debajo. Desde sm vuelve a ser una fila.
          -->
          <li
            v-for="line in lines"
            :key="line.product._id"
            class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-2 sm:px-5"
          >
            <div class="flex min-w-0 items-baseline gap-3 sm:contents">
              <div class="min-w-0 flex-1">
                <p class="leading-snug font-medium text-cacao-900">{{ line.product.name }}</p>
                <p class="tabular truncate text-xs text-piel-700">
                  {{ line.product.portionLabel }} · {{ money(line.product.price) }}
                </p>
              </div>
              <span
                class="tabular w-20 shrink-0 text-right font-semibold text-piel-800 sm:order-3 sm:w-16"
              >
                {{ money(line.subtotal) }}
              </span>
            </div>

            <div class="flex items-center gap-1 sm:order-2">
              <button
                class="h-10 w-10 rounded-lg border border-arena-300 text-piel-800 transition hover:bg-arena-100 sm:h-8 sm:w-8"
                type="button"
                :aria-label="'Quitar una porción de ' + line.product.name"
                @click="setQuantity(line.product, line.quantity - 1)"
              >
                −
              </button>
              <input
                class="tabular h-10 w-12 rounded-lg border border-arena-300 bg-hueso text-center sm:h-8 sm:w-11"
                type="number"
                min="0"
                :max="line.product.stock"
                :value="line.quantity"
                :aria-label="'Porciones de ' + line.product.name"
                @change="setQuantity(line.product, Number(($event.target as HTMLInputElement).value))"
              />
              <button
                class="h-10 w-10 rounded-lg border border-arena-300 text-piel-800 transition hover:bg-arena-100 disabled:opacity-40 sm:h-8 sm:w-8"
                type="button"
                :disabled="line.quantity >= line.product.stock"
                :aria-label="'Agregar una porción de ' + line.product.name"
                @click="setQuantity(line.product, line.quantity + 1)"
              >
                +
              </button>
            </div>
          </li>
        </ul>

        <p v-else class="px-5 py-8 text-center text-sm text-piel-700">
          Toca un producto para agregarlo a la venta.
        </p>

        <!-- Una huella separa lo vendido del total. -->
        <div class="flex items-center gap-2 px-5 text-arena-300" aria-hidden="true">
          <span class="h-px flex-1 bg-current"></span>
          <svg viewBox="0 0 24 22" class="h-4 w-4" fill="currentColor">
            <ellipse cx="5" cy="7.4" rx="2.4" ry="3.1" />
            <ellipse cx="10" cy="4.6" rx="2.5" ry="3.3" />
            <ellipse cx="15.4" cy="4.8" rx="2.5" ry="3.3" />
            <ellipse cx="20.2" cy="8" rx="2.3" ry="2.9" />
            <path d="M12.6 10.4c4 0 7.2 3 7.2 6.1 0 2.5-2.6 3.6-7.2 3.6s-7.2-1.1-7.2-3.6c0-3.1 3.2-6.1 7.2-6.1Z" />
          </svg>
          <span class="h-px flex-1 bg-current"></span>
        </div>

        <div class="space-y-3 px-5 pt-4 pb-5">
          <CustomerField v-model="customer" />

          <div class="flex items-baseline justify-between pt-1">
            <span class="label mb-0">Total</span>
            <span class="tabular font-display text-3xl font-bold text-cacao-900">{{ money(total) }}</span>
          </div>

          <p v-if="registerSale.error.value" class="text-sm text-quemado">{{ registerSale.error.value }}</p>

          <button
            class="btn-primary w-full py-3 text-lg"
            type="button"
            :disabled="!lines.length || registerSale.pending.value"
            @click="confirm"
          >
            {{
              registerSale.pending.value
                ? "Registrando…"
                : esFiado
                  ? "Registrar fiado"
                  : "Registrar venta"
            }}
          </button>
          <button
            v-if="lines.length"
            class="w-full rounded-lg py-2.5 text-sm text-piel-700 underline-offset-4 hover:bg-arena-100 hover:underline"
            type="button"
            @click="clear"
          >
            Vaciar la venta
          </button>
        </div>
    </div>
    </aside>

    <section class="lg:col-start-1 lg:row-start-2">
      <h2 class="font-display mb-4 text-2xl font-bold text-cacao-900">Historial de ventas</h2>

      <div v-if="jornadas.length" class="space-y-6">
        <div v-for="jornada in jornadas" :key="jornada.day">
          <div class="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 class="font-display text-lg font-bold text-cacao-900 first-letter:uppercase">
              {{ dayLabel(jornada.day) }}
            </h3>
            <p class="text-sm text-piel-700">
              <span class="tabular font-semibold text-cacao-900">{{ money(jornada.total) }}</span>
              en {{ jornada.sales.length }}
              {{ jornada.sales.length === 1 ? "venta" : "ventas" }} ·
              <span class="tabular">{{ jornada.portions }}</span>
              {{ plural(jornada.portions, "porción", "porciones") }}
              <template v-if="jornada.fiado > 0">
                · <span class="tabular text-tostado-600">{{ money(jornada.fiado) }}</span> fiado
              </template>
            </p>
          </div>

          <ul class="space-y-2">
            <!--
              Hasta 1280 px cada venta ocupa tres líneas: cuándo y quién vendió, qué se
              llevó y por cuánto, y a quién se le fió. Recién ahí sobra ancho para que las
              dos cajas se disuelvan (xl:contents) y las cinco piezas quepan en una sola
              fila de columnas fijas; antes de eso el detalle se recortaba a nada.
            -->
            <li
              v-for="sale in jornada.sales"
              :key="sale._id"
              class="card flex flex-col gap-0.5 px-4 py-3 xl:flex-row xl:items-baseline xl:gap-4"
            >
              <div class="flex items-baseline gap-2 xl:contents">
                <p
                  class="min-w-0 flex-1 truncate text-xs whitespace-nowrap text-piel-700 xl:order-1 xl:w-40 xl:flex-none"
                >
                  <span class="tabular">{{ time(sale.createdAt) }}</span>
                  <template v-if="sale.sellerName"> · {{ sale.sellerName }}</template>
                </p>

                <span class="flex shrink-0 items-baseline gap-1 xl:order-5">
                  <!-- Al cobrar o anular, la fila pregunta en su sitio en vez de abrir un diálogo. -->
                  <template v-if="porCobrar === sale._id">
                    <span class="text-xs text-piel-700">¿Cobrar?</span>
                    <button
                      class="btn-link font-semibold text-brote"
                      type="button"
                      :disabled="setPaid.pending.value"
                      @click="cobrar(sale)"
                    >
                      Sí
                    </button>
                    <button class="btn-link" type="button" @click="porCobrar = null">No</button>
                  </template>

                  <template v-else-if="porAnular === sale._id">
                    <span class="text-xs text-piel-700">¿Anular?</span>
                    <button
                      class="btn-link font-semibold text-quemado"
                      type="button"
                      :disabled="removeSale.pending.value"
                      @click="cancelSale(sale._id)"
                    >
                      Sí
                    </button>
                    <button class="btn-link" type="button" @click="porAnular = null">No</button>
                  </template>

                  <template v-else>
                    <button
                      v-if="sale.customer && !sale.paidAt && esMia(sale)"
                      class="btn-link text-tostado-600 hover:text-brote"
                      type="button"
                      @click="porCobrar = sale._id; porAnular = null"
                    >
                      Cobrar
                    </button>
                    <button
                      v-if="esMia(sale)"
                      class="btn-link hover:text-quemado"
                      type="button"
                      @click="porAnular = sale._id; porCobrar = null"
                    >
                      Anular
                    </button>
                  </template>
                </span>
              </div>

              <div class="flex items-baseline gap-3 xl:contents">
                <p class="min-w-0 flex-1 truncate text-sm text-cacao-900 xl:order-2">
                  {{ sale.items.map((i) => i.quantity + "× " + i.name).join(" · ") }}
                </p>
                <span
                  class="tabular shrink-0 font-semibold text-piel-800 xl:order-4 xl:w-20 xl:text-right"
                >
                  {{ money(sale.total) }}
                </span>
              </div>

              <!-- Lo fiado se dice aparte: es lo que queda pendiente de esa venta. -->
              <p
                v-if="sale.customer"
                class="truncate text-xs xl:order-3 xl:w-48 xl:shrink-0 xl:text-right"
                :class="sale.paidAt ? 'text-brote' : 'text-tostado-600'"
              >
                <span class="font-semibold">{{ sale.paidAt ? "Pagó" : "Fiado a" }}</span>
                {{ sale.customer }}
              </p>
            </li>
          </ul>
        </div>
      </div>

      <div v-if="resumenHistorial?.hayMas" class="mt-4 text-center">
        <button class="btn-ghost text-sm" type="button" @click="dias += 2">
          Ver días anteriores
        </button>
      </div>

      <p v-if="!jornadas.length && historial.loading.value" class="card px-4 py-6 text-center text-sm text-piel-700">
        Cargando el historial…
      </p>

      <p
        v-else-if="!jornadas.length"
        class="card px-4 py-6 text-center text-sm text-piel-700"
      >
        Todavía no hay ventas registradas. La primera aparece aquí apenas la registres.
      </p>

      <p v-if="removeSale.error.value || setPaid.error.value" class="mt-3 text-sm text-quemado">
        {{ removeSale.error.value || setPaid.error.value }}
      </p>
    </section>
  </div>
</template>
