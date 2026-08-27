<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { dayRange, money, time } from "../lib/format";

type Product = {
  _id: string;
  name: string;
  portionLabel: string;
  price: number;
  stock: number;
  minStock: number;
};

const emit = defineEmits<{ toast: [message: string] }>();

const products = useQuery(api.products.list, {});
const today = useQuery(api.sales.listRange, dayRange());
const registerSale = useMutation(api.sales.create);
const removeSale = useMutation(api.sales.remove);

const search = ref("");
const cart = ref<Record<string, number>>({});
const customer = ref("");
const note = ref("");

type Sale = {
  _id: string;
  createdAt: number;
  total: number;
  customer?: string;
  note?: string;
  items: { name: string; quantity: number }[];
};

const summary = computed(
  () => today.data.value as { sales: Sale[]; total: number; portions: number } | undefined,
);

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
  note.value = "";
}

async function confirm() {
  const result = await registerSale.run({
    items: lines.value.map((line) => ({ productId: line.product._id as never, quantity: line.quantity })),
    customer: customer.value || undefined,
    note: note.value || undefined,
  });
  if (result) {
    emit("toast", "Venta registrada por " + money(result.total) + ".");
    clear();
  }
}

async function cancelSale(saleId: string) {
  await removeSale.run({ saleId: saleId as never });
  emit("toast", "Venta anulada y porciones devueltas al inventario.");
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
    <div class="space-y-6">
      <section>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-display text-2xl font-bold text-cacao-900">Registrar venta</h2>
          <input
            v-model="search"
            class="field max-w-56"
            type="search"
            placeholder="Buscar producto"
            aria-label="Buscar producto"
          />
        </div>

        <ul v-if="visible.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <li v-for="product in visible" :key="product._id">
            <button
              type="button"
              class="card w-full p-4 text-left transition hover:border-tostado-500 disabled:cursor-not-allowed disabled:opacity-55"
              :disabled="product.stock <= 0"
              @click="add(product)"
            >
              <div class="flex items-start justify-between gap-2">
                <h3 class="font-display leading-tight font-bold text-cacao-900">{{ product.name }}</h3>
                <span
                  v-if="cart[product._id]"
                  class="tabular rounded-full bg-piel-700 px-2 py-0.5 text-sm font-semibold text-cascara-50"
                >
                  {{ cart[product._id] }}
                </span>
              </div>
              <p class="mt-1 text-sm text-piel-700">{{ product.portionLabel }}</p>
              <div class="mt-3 flex items-end justify-between">
                <span class="tabular text-xl font-semibold text-piel-800">{{ money(product.price) }}</span>
                <span
                  class="tabular text-xs"
                  :class="
                    product.stock <= 0
                      ? 'text-quemado'
                      : product.stock <= product.minStock
                        ? 'text-tostado-600'
                        : 'text-piel-700/70'
                  "
                >
                  {{ product.stock <= 0 ? "Agotado" : "Quedan " + product.stock }}
                </span>
              </div>
            </button>
          </li>
        </ul>

        <p v-else-if="products.loading.value" class="card p-8 text-center text-piel-700">
          Cargando productos…
        </p>

        <div v-else class="card p-8 text-center">
          <p class="font-display text-lg font-bold text-cacao-900">No hay nada que vender todavía</p>
          <p class="mt-1 text-sm text-piel-700">
            Crea productos en Inventario y aparecerán aquí listos para cobrar.
          </p>
        </div>
      </section>

      <section>
        <div class="mb-3 flex flex-wrap items-baseline justify-between gap-3">
          <h2 class="font-display text-2xl font-bold text-cacao-900">Ventas de hoy</h2>
          <p class="text-sm text-piel-700">
            <span class="tabular font-semibold text-cacao-900">{{ money(summary?.total ?? 0) }}</span>
            en {{ summary?.sales.length ?? 0 }} {{ summary?.sales.length === 1 ? "venta" : "ventas" }} ·
            <span class="tabular">{{ summary?.portions ?? 0 }}</span> porciones
          </p>
        </div>

        <ul v-if="summary?.sales.length" class="space-y-2">
          <li
            v-for="sale in summary.sales"
            :key="sale._id"
            class="card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
          >
            <span class="tabular text-sm text-piel-700">{{ time(sale.createdAt) }}</span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm text-cacao-900">
                {{ sale.items.map((i) => i.quantity + "× " + i.name).join(" · ") }}
              </p>
              <p v-if="sale.customer || sale.note" class="truncate text-xs text-piel-700">
                {{ [sale.customer, sale.note].filter(Boolean).join(" — ") }}
              </p>
            </div>
            <span class="tabular font-semibold text-piel-800">{{ money(sale.total) }}</span>
            <button
              class="text-sm font-medium text-piel-700 underline-offset-4 hover:text-quemado hover:underline"
              type="button"
              @click="cancelSale(sale._id)"
            >
              Anular
            </button>
          </li>
        </ul>

        <p v-else class="card px-4 py-6 text-center text-sm text-piel-700">
          Ninguna venta todavía hoy. La primera aparece aquí apenas la registres.
        </p>
      </section>
    </div>

    <aside class="lg:sticky lg:top-6 lg:self-start">
      <div class="card overflow-hidden">
        <div class="flex items-baseline justify-between border-b border-cascara-200 px-5 py-4">
          <h2 class="font-display text-xl font-bold text-cacao-900">Esta venta</h2>
          <span class="tabular text-sm text-piel-700">{{ count }} porciones</span>
        </div>

        <ul v-if="lines.length" class="divide-y divide-cascara-100">
          <li v-for="line in lines" :key="line.product._id" class="flex items-center gap-3 px-5 py-3">
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium text-cacao-900">{{ line.product.name }}</p>
              <p class="tabular text-xs text-piel-700">
                {{ line.product.portionLabel }} · {{ money(line.product.price) }}
              </p>
            </div>
            <div class="flex items-center gap-1">
              <button
                class="h-8 w-8 rounded-lg border border-cascara-300 text-piel-800 transition hover:bg-cascara-100"
                type="button"
                :aria-label="'Quitar una porción de ' + line.product.name"
                @click="setQuantity(line.product, line.quantity - 1)"
              >
                −
              </button>
              <input
                class="tabular h-8 w-11 rounded-lg border border-cascara-300 bg-sal text-center"
                type="number"
                min="0"
                :max="line.product.stock"
                :value="line.quantity"
                :aria-label="'Porciones de ' + line.product.name"
                @change="setQuantity(line.product, Number(($event.target as HTMLInputElement).value))"
              />
              <button
                class="h-8 w-8 rounded-lg border border-cascara-300 text-piel-800 transition hover:bg-cascara-100 disabled:opacity-40"
                type="button"
                :disabled="line.quantity >= line.product.stock"
                :aria-label="'Agregar una porción de ' + line.product.name"
                @click="setQuantity(line.product, line.quantity + 1)"
              >
                +
              </button>
            </div>
            <span class="tabular w-20 text-right font-semibold text-piel-800">{{ money(line.subtotal) }}</span>
          </li>
        </ul>

        <p v-else class="px-5 py-8 text-center text-sm text-piel-700">
          Toca un producto para agregarlo a la venta.
        </p>

        <!-- La cintura de la cáscara separa lo vendido del total. -->
        <div class="flex items-center gap-2 px-5 text-cascara-300" aria-hidden="true">
          <span class="h-px flex-1 bg-current"></span>
          <svg viewBox="0 0 100 52" class="h-3 w-6">
            <path
              d="M6 26C6 12 20 4 32 8c8 3 12 8 18 8s10-5 18-8c12-4 26 4 26 18s-14 22-26 18c-8-3-12-8-18-8s-10 5-18 8C20 48 6 40 6 26Z"
              fill="currentColor"
            />
          </svg>
          <span class="h-px flex-1 bg-current"></span>
        </div>

        <div class="space-y-3 px-5 pt-4 pb-5">
          <div>
            <label class="label" for="sale-customer">Cliente (opcional)</label>
            <input id="sale-customer" v-model="customer" class="field" placeholder="Nombre o apodo" />
          </div>
          <div>
            <label class="label" for="sale-note">Nota (opcional)</label>
            <textarea
              id="sale-note"
              v-model="note"
              class="field resize-none"
              rows="2"
              placeholder="Paga el viernes, pedido para la feria…"
            ></textarea>
          </div>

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
            {{ registerSale.pending.value ? "Registrando…" : "Registrar venta" }}
          </button>
          <button
            v-if="lines.length"
            class="w-full text-sm text-piel-700 underline-offset-4 hover:underline"
            type="button"
            @click="clear"
          >
            Vaciar la venta
          </button>
        </div>
      </div>
    </aside>
  </div>
</template>
