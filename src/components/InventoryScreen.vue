<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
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
  // Lo que costó cada porción la última vez que entró una tanda, si se anotó.
  lastUnitCost?: number;
  // Si es una mezcla, lo que lleva dentro la bolsa.
  components?: { name: string; portionType: "gramos" | "unidad"; portionSize: number }[];
};

const emit = defineEmits<{ toast: [message: string] }>();

const all = useQuery(api.products.list, { includeArchived: true });
const reparto = useQuery(api.holdings.list, {});
const yo = useQuery(api.auth.me, {});
const setActive = useMutation(api.products.setActive);

const search = ref("");

// Se parte por la vista simple, que es la que se usa a diario; la elegida se recuerda.
const VISTA = "alita:inventario-vista";
const vista = ref<"tarjetas" | "lista">(leerVista());

function leerVista(): "tarjetas" | "lista" {
  try {
    return localStorage.getItem(VISTA) === "tarjetas" ? "tarjetas" : "lista";
  } catch {
    return "lista";
  }
}

watch(vista, (elegida) => {
  try {
    localStorage.setItem(VISTA, elegida);
  } catch {
    // En navegación privada no se puede guardar; durará lo que dure la pestaña.
  }
});
const editing = ref<Product | null>(null);

const products = computed<Product[]>(() => (all.data.value ?? []) as Product[]);
const active = computed(() => products.value.filter((p) => p.active));
const archived = computed(() => products.value.filter((p) => !p.active));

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

/** Cuánto lleva encima quien mira, para no perderlo de vista en la lista simple. */
function miStock(productId: string) {
  if (!miId.value) return 0;
  return holders.value.find((h) => h.productId === productId && h.userId === miId.value)?.stock ?? 0;
}

/*
 * Cada vista se ordena como se usa. En la simple, primero lo que uno lleva encima,
 * de más a menos: es lo que se está vendiendo y lo que se viene a mirar. En el
 * detalle, que es donde se administra la bodega, alfabético para encontrar rápido.
 */
const visible = computed(() => {
  const term = search.value.trim().toLowerCase();
  const encontrados = term
    ? active.value.filter((p) => p.name.toLowerCase().includes(term))
    : [...active.value];

  const porNombre = (a: Product, b: Product) => a.name.localeCompare(b.name, "es");
  if (vista.value === "tarjetas") return encontrados.sort(porNombre);

  return encontrados.sort((a, b) => miStock(b._id) - miStock(a._id) || porNombre(a, b));
});

const repartido = computed(() => holders.value.reduce((n, h) => n + h.stock, 0));

const scale = computed(() => Math.max(1, ...active.value.map((p) => p.stock)));
const portions = computed(() => active.value.reduce((n, p) => n + p.stock, 0));
/*
 * Lo que vale el maní del catálogo, esté donde esté: el de la bodega más el que
 * anda en manos de la gente. Solo cuenta lo activo, así que lo que alguien lleve
 * encima de un producto archivado queda fuera, igual que en las otras tarjetas.
 */
const precios = computed(() => new Map(active.value.map((p) => [p._id, p.price])));

const valorEnBodega = computed(() => active.value.reduce((n, p) => n + p.stock * p.price, 0));

const valorRepartido = computed(() =>
  holders.value.reduce((n, h) => n + h.stock * (precios.value.get(h.productId) ?? 0), 0),
);

const value = computed(() => valorEnBodega.value + valorRepartido.value);
const toRestock = computed(() => active.value.filter((p) => p.stock <= p.minStock));

/*
 * En el teléfono el formulario va primero pero plegado: abierto ocupa la pantalla
 * entera y hay que bajar mucho para ver el inventario, que es a lo que se entra.
 * En escritorio vive en su columna y está siempre abierto.
 */
const anchoLg = window.matchMedia("(min-width: 1024px)");
const formAbierto = ref(anchoLg.matches);
const seguirAncho = (e: MediaQueryListEvent) => (formAbierto.value = e.matches);
anchoLg.addEventListener("change", seguirAncho);
onUnmounted(() => anchoLg.removeEventListener("change", seguirAncho));

const formulario = ref<HTMLElement | null>(null);

function startEdit(product: Product) {
  editing.value = product;
  formAbierto.value = true;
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
    <!-- En el teléfono solo caben dos: las que se miran de verdad, lo que queda y lo que vale. -->
    <section class="stats">
      <div v-for="stat in [
          { label: 'Productos', value: String(active.length), hint: 'en catálogo', movil: false },
          { label: 'En bodega', value: String(portions), hint: 'sin repartir', movil: true },
          { label: 'Repartido', value: String(repartido), hint: 'en manos de la gente', movil: false },
          { label: 'Valor', value: money(value), hint: 'bodega y repartido', movil: true },
        ]" :key="stat.label" class="card px-4 py-3" :class="stat.movil ? '' : 'hidden md:block'">
        <p class="label mb-1">{{ stat.label }}</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">{{ stat.value }}</p>
        <p class="mt-1 text-xs text-piel-700">{{ stat.hint }}</p>
      </div>
    </section>

    <!-- minmax(0,1fr) también en el teléfono: sin eso la columna crece con el
         contenido más largo y la pantalla se va de lado. -->
    <div
      class="grid grid-cols-[minmax(0,1fr)] gap-6"
      :class="esAdmin ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : ''"
    >
      <section class="order-2 lg:order-1">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="font-display text-2xl font-bold text-cacao-900">Inventario</h2>
            <div class="flex rounded-xl border border-arena-300 bg-arena-50 p-0.5" role="group" aria-label="Cómo ver el inventario">
              <button
                v-for="modo in (['lista', 'tarjetas'] as const)"
                :key="modo"
                type="button"
                class="rounded-lg px-3 py-2.5 text-sm font-semibold transition"
                :class="vista === modo ? 'bg-cacao-900 text-arena-100' : 'text-piel-700 hover:bg-arena-100'"
                :aria-pressed="vista === modo"
                @click="vista = modo"
              >
                {{ modo === "lista" ? "Simple" : "Detalle" }}
              </button>
            </div>
          </div>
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

        <details
          v-if="toRestock.length"
          class="group mb-3 rounded-xl border border-tostado-500/30 bg-tostado-500/10 text-sm text-piel-800"
        >
          <summary
            class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden"
          >
            <span>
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
              <span class="tabular text-xs text-piel-700">quedan {{ producto.stock }}</span>
            </li>
          </ul>
        </details>

        <!-- La vista simple: una fila delgada por producto, para revisar de corrido. -->
        <ul v-if="visible.length && vista === 'lista'" class="card divide-y divide-arena-100 overflow-hidden">
          <li
            v-for="product in visible"
            :key="product._id"
            class="flex items-center gap-3 px-4 py-2.5"
          >
            <!-- El nombre cede el ancho: los números de la derecha son columnas fijas. -->
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium text-cacao-900">{{ product.name }}</span>
              <span class="block truncate text-xs text-piel-700">{{ product.portionLabel }}</span>
            </span>

            <span v-if="miStock(product._id)" class="chip tabular bg-brote/15 text-brote">
              Tienes {{ miStock(product._id) }}
            </span>

            <!-- La B dice de dónde sale el número sin gastar la palabra entera. -->
            <!-- En fila y centradas: la B es más chica y por línea base quedaba hundida. -->
            <span class="flex w-12 shrink-0 items-center justify-end gap-1 sm:w-14">
              <span class="text-xs leading-none text-piel-700">B</span>
              <span
                class="tabular text-sm leading-none font-semibold"
                :class="
                  product.stock <= 0
                    ? 'text-quemado'
                    : product.stock <= product.minStock
                      ? 'text-tostado-600'
                      : 'text-piel-800'
                "
              >
                {{ product.stock }}
              </span>
            </span>

            <span class="hidden w-20 shrink-0 text-right sm:block">
              <span class="label mb-0 block">precio</span>
              <span class="tabular text-sm text-piel-700">{{ money(product.price) }}</span>
            </span>
          </li>
        </ul>

        <ul v-else-if="visible.length" class="space-y-3">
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

        <!-- Archivados ocupaba más que el propio inventario: ahora se pide. -->
        <details v-if="esAdmin && archived.length" class="group mt-8">
          <summary
            class="flex cursor-pointer list-none items-center gap-2 py-2 text-piel-700 [&::-webkit-details-marker]:hidden"
          >
            <span class="label mb-0">Archivados</span>
            <span class="tabular text-sm">{{ archived.length }}</span>
            <span aria-hidden="true" class="transition-transform group-open:rotate-180">▾</span>
          </summary>

          <p v-if="setActive.error.value" class="mt-2 text-sm text-quemado">
            {{ setActive.error.value }}
          </p>
          <ul class="mt-2 space-y-2">
            <li
              v-for="product in archived"
              :key="product._id"
              class="flex items-center justify-between gap-3 rounded-xl border border-dashed border-arena-300 px-4 py-2 text-sm text-piel-700"
            >
              <span class="min-w-0 truncate">{{ product.name }} · {{ product.portionLabel }}</span>
              <button class="btn-ghost shrink-0 text-sm" type="button" @click="restore(product)">
                Restaurar
              </button>
            </li>
          </ul>
        </details>
      </section>

      <aside v-if="esAdmin" ref="formulario" class="order-1 lg:order-2">
        <details
          class="group lg:sticky lg:top-6"
          :open="formAbierto"
          @toggle="formAbierto = ($event.target as HTMLDetailsElement).open"
        >
          <summary
            class="card flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 lg:hidden [&::-webkit-details-marker]:hidden"
          >
            <span class="font-display text-lg font-bold text-cacao-900">
              {{ editing ? "Editar producto" : "Crear producto" }}
            </span>
            <span aria-hidden="true" class="text-piel-700 transition-transform group-open:rotate-180">▾</span>
          </summary>

          <!-- En el teléfono el título ya lo dice la barra que se despliega. -->
          <div class="mt-3 [&_h3]:hidden lg:mt-0 lg:[&_h3]:block">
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
        </details>
      </aside>
    </div>
  </div>
</template>
