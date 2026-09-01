<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { money } from "../lib/format";
import ProductForm from "./ProductForm.vue";
import ProductRow from "./ProductRow.vue";

type Product = {
  _id: string;
  name: string;
  portionType: "gramos" | "unidad";
  portionSize: number;
  portionLabel: string;
  price: number;
  stock: number;
  minStock: number;
  active: boolean;
  // Si es una mezcla, lo que lleva dentro la bolsa.
  components?: { name: string; portionType: "gramos" | "unidad"; portionSize: number }[];
};

const emit = defineEmits<{ toast: [message: string] }>();

const all = useQuery(api.products.list, { includeArchived: true });
const reparto = useQuery(api.holdings.list, {});
const yo = useQuery(api.auth.me, {});
const setActive = useMutation(api.products.setActive);

const search = ref("");
const editing = ref<Product | null>(null);

const products = computed<Product[]>(() => (all.data.value ?? []) as Product[]);
const active = computed(() => products.value.filter((p) => p.active));
const archived = computed(() => products.value.filter((p) => !p.active));

const visible = computed(() => {
  const term = search.value.trim().toLowerCase();
  if (!term) return active.value;
  return active.value.filter((p) => p.name.toLowerCase().includes(term));
});

type Holder = { productId: string; userId: string; userName: string; stock: number };

const holders = computed<Holder[]>(() => (reparto.data.value as Holder[] | undefined) ?? []);
const cuenta = computed(
  () => (yo.data.value as { _id: string; admin: boolean } | null | undefined) ?? null,
);
const esAdmin = computed(() => cuenta.value?.admin === true);
const miId = computed(() => cuenta.value?._id ?? null);

/** Quién lleva qué, agrupado por producto para repartirlo entre las filas. */
const porProducto = computed(() => {
  const mapa = new Map<string, Holder[]>();
  for (const fila of holders.value) {
    const lista = mapa.get(fila.productId);
    if (lista) lista.push(fila);
    else mapa.set(fila.productId, [fila]);
  }
  return mapa;
});

const repartido = computed(() => holders.value.reduce((n, h) => n + h.stock, 0));

const scale = computed(() => Math.max(1, ...active.value.map((p) => p.stock)));
const portions = computed(() => active.value.reduce((n, p) => n + p.stock, 0));
const value = computed(() => active.value.reduce((n, p) => n + p.stock * p.price, 0));
const toRestock = computed(() => active.value.filter((p) => p.stock <= p.minStock));

// En móvil el formulario queda debajo de la lista, así que hay que ir a buscarlo.
const formulario = ref<HTMLElement | null>(null);

function startEdit(product: Product) {
  editing.value = product;
  nextTick(() => formulario.value?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

async function restore(product: Product) {
  const hecho = await setActive.run({ productId: product._id as never, active: true });
  if (hecho === undefined) return;
  emit("toast", `${product.name} volvió al catálogo.`);
}
</script>

<template>
  <div class="space-y-6">
    <!-- En móvil el resumen estorba: lo que se busca ahí es la lista. -->
    <section class="hidden gap-3 lg:grid lg:grid-cols-4">
      <div v-for="stat in [
          { label: 'Productos', value: String(active.length), hint: 'en catálogo' },
          { label: 'En bodega', value: String(portions), hint: 'sin repartir' },
          { label: 'Repartido', value: String(repartido), hint: 'en manos de la gente' },
          { label: 'Valor', value: money(value), hint: 'a precio de venta' },
        ]" :key="stat.label" class="card px-4 py-3">
        <p class="label mb-1">{{ stat.label }}</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">{{ stat.value }}</p>
        <p class="mt-1 text-xs text-piel-700">{{ stat.hint }}</p>
      </div>
    </section>

    <div class="grid gap-6" :class="esAdmin ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : ''">
      <section class="order-2 lg:order-1">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-display text-2xl font-bold text-cacao-900">Inventario</h2>
          <input
            v-model="search"
            class="field max-w-56"
            type="search"
            placeholder="Buscar producto"
            aria-label="Buscar producto"
          />
        </div>

        <details
          v-if="toRestock.length"
          class="group mb-3 rounded-xl border border-tostado-500/30 bg-tostado-500/10 text-sm text-piel-800"
        >
          <summary
            class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden"
          >
            <span class="flex-1">
              Hay que reponer
              <span class="tabular">{{ toRestock.length }}</span>
              {{ toRestock.length === 1 ? "producto" : "productos" }}
            </span>
            <span aria-hidden="true" class="text-tostado-600 transition-transform group-open:rotate-180">▾</span>
          </summary>
          <ul class="border-t border-tostado-500/20 px-4 py-2">
            <li
              v-for="producto in toRestock"
              :key="producto._id"
              class="flex items-center justify-between gap-3 py-1"
            >
              <span>{{ producto.name }}</span>
              <span class="tabular text-xs text-piel-700">
                quedan {{ producto.stock }} · aviso desde {{ producto.minStock }}
              </span>
            </li>
          </ul>
        </details>

        <ul v-if="visible.length" class="space-y-3">
          <ProductRow
            v-for="product in visible"
            :key="product._id"
            :product="product"
            :scale="scale"
            :holders="porProducto.get(product._id) ?? []"
            :mi-id="miId"
            :admin="esAdmin"
            @edit="startEdit"
            @done="emit('toast', $event)"
          />
        </ul>

        <p v-else-if="all.loading.value" class="card p-8 text-center text-piel-700">Cargando inventario…</p>

        <div v-else-if="search" class="card p-8 text-center text-piel-700">
          Ningún producto se llama así. Prueba con otra palabra.
        </div>

        <div v-else class="card p-8 text-center">
          <p class="font-display text-lg font-bold text-cacao-900">Todavía no hay productos</p>
          <p class="mt-1 text-sm text-piel-700">
            {{
              esAdmin
                ? "Crea el primero con el formulario de al lado y luego súmale porciones."
                : "Quien administra tiene que crear los productos de la bodega."
            }}
          </p>
        </div>

        <section v-if="esAdmin && archived.length" class="mt-8">
          <h3 class="label">Archivados</h3>

          <p v-if="setActive.error.value" class="mt-2 text-sm text-quemado">
            {{ setActive.error.value }}
          </p>
          <ul class="mt-2 space-y-2">
            <li
              v-for="product in archived"
              :key="product._id"
              class="flex items-center justify-between gap-3 rounded-xl border border-dashed border-arena-300 px-4 py-2.5 text-sm text-piel-700"
            >
              <span>{{ product.name }} · {{ product.portionLabel }}</span>
              <button class="btn-ghost text-sm" type="button" @click="restore(product)">Restaurar</button>
            </li>
          </ul>
        </section>
      </section>

      <aside v-if="esAdmin" ref="formulario" class="order-1 lg:order-2">
        <div class="lg:sticky lg:top-6">
          <ProductForm
            :product="editing"
            @saved="
              (name) => {
                editing = null;
                emit('toast', `${name} está guardado.`);
              }
            "
            @cancel="editing = null"
          />
        </div>
      </aside>
    </div>
  </div>
</template>
