<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation } from "../lib/convex";
import { money, plural } from "../lib/format";
import DeliveryPanel from "./DeliveryPanel.vue";
import ProductMoves from "./ProductMoves.vue";
import StockGauge from "./StockGauge.vue";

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

type Holder = { userId: string; userName: string; stock: number };

const props = defineProps<{
  product: Product;
  scale: number;
  holders: Holder[];
  admin: boolean;
  miId: string | null;
}>();
const emit = defineEmits<{ edit: [product: Product]; done: [message: string] }>();

const addStock = useMutation(api.products.addStock);
const setStock = useMutation(api.products.setStock);
const setActive = useMutation(api.products.setActive);

const panel = ref<"none" | "agregar" | "ajustar" | "entregar" | "movimientos" | "archivar">("none");
const amount = ref(10);
const costo = ref<number | "">("");
const counted = ref(props.product.stock);
const note = ref("");

const state = computed(() => {
  if (props.product.stock <= 0) return { label: "Agotado", class: "bg-quemado/12 text-quemado" };
  if (props.product.stock <= props.product.minStock)
    return { label: "Por reponer", class: "bg-tostado-500/15 text-tostado-600" };
  return { label: "Surtido", class: "bg-brote/15 text-brote" };
});

/** Lo propio va primero: es lo que uno viene a buscar. */
const repartido = computed(() =>
  [...props.holders].sort((a, b) => {
    if (a.userId === props.miId) return -1;
    if (b.userId === props.miId) return 1;
    return b.stock - a.stock;
  }),
);
/** Lo escrito es por porción; esto es lo que sale por toda la tanda. */
const totalTanda = computed(() =>
  costo.value === "" ? 0 : Math.round(Number(costo.value)) * Number(amount.value),
);

const loMio = computed(() => props.holders.find((h) => h.userId === props.miId)?.stock ?? 0);

function open(next: "agregar" | "ajustar" | "entregar" | "movimientos" | "archivar") {
  panel.value = panel.value === next ? "none" : next;
  counted.value = props.product.stock;
  // Lo que se pagó la última vez viene puesto: casi siempre se repite, y si no, se escribe encima.
  costo.value = next === "agregar" ? (props.product.lastUnitCost ?? "") : "";
  note.value = "";
}

async function confirmAdd() {
  const unitario = costo.value === "" ? undefined : Math.round(Number(costo.value));
  if (unitario !== undefined && (!Number.isFinite(unitario) || unitario < 0)) {
    addStock.error.value = "Lo que pagaste tiene que ser un monto válido.";
    return;
  }

  const stock = await addStock.run({
    productId: props.product._id as never,
    quantity: Number(amount.value),
    // Se escribe el precio de una porción, pero se guarda lo que costó toda la tanda.
    cost: unitario === undefined ? undefined : unitario * Number(amount.value),
    note: note.value || undefined,
  });
  if (stock !== undefined) {
    panel.value = "none";
    const cuantas = plural(amount.value, "porción", "porciones");
    emit("done", `${amount.value === 1 ? "Entró" : "Entraron"} ${amount.value} ${cuantas} de ${props.product.name}.`);
  }
}

async function confirmAdjust() {
  const stock = await setStock.run({
    productId: props.product._id as never,
    stock: Number(counted.value),
    note: note.value || "Conteo manual",
  });
  if (stock !== undefined) {
    panel.value = "none";
    emit("done", `${props.product.name} quedó en ${stock} ${plural(stock, "porción", "porciones")}.`);
  }
}

async function archive() {
  const hecho = await setActive.run({ productId: props.product._id as never, active: false });
  if (hecho === undefined) return;
  panel.value = "none";
  emit("done", `${props.product.name} salió del catálogo.`);
}
</script>

<template>
  <li class="card overflow-hidden">
    <div class="flex items-start gap-4 p-4">
      <div class="w-14 shrink-0 sm:w-16">
        <StockGauge :stock="product.stock" :min-stock="product.minStock" :scale="scale" />
        <p class="mt-1.5 text-center">
          <span class="tabular block text-lg leading-none font-semibold text-cacao-900">
            {{ product.stock }}
          </span>
          <span class="label mt-1 mb-0 block">bodega</span>
        </p>
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <!-- break-words: un nombre largo sin espacios se cortaba contra el borde de la tarjeta. -->
          <h3 class="font-display text-lg leading-tight font-bold break-words text-cacao-900">
            {{ product.name }}
          </h3>
          <span class="chip" :class="state.class">{{ state.label }}</span>
          <span v-if="loMio" class="chip bg-brote/15 text-brote">
            Tienes <span class="tabular">{{ loMio }}</span>
          </span>
        </div>
        <p class="mt-1 text-sm text-piel-700">
          {{ product.portionLabel }} · <span class="tabular">{{ money(product.price) }}</span> por porción ·
          aviso desde <span class="tabular">{{ product.minStock }}</span>
        </p>

        <p v-if="repartido.length" class="mt-1.5 text-sm text-piel-800">
          <span class="label mb-0 mr-1 inline">Repartido</span>
          <span v-for="(quien, i) in repartido" :key="quien.userId">
            <template v-if="i > 0"> · </template>
            <span :class="quien.userId === miId ? 'font-semibold text-brote' : ''">
              {{ quien.userName }}
              <span class="tabular font-semibold">{{ quien.stock }}</span>
            </span>
          </span>
        </p>

        <div v-if="admin" class="mt-3 flex flex-wrap gap-2">
          <button class="btn-ghost text-sm" type="button" @click="open('agregar')">Agregar stock</button>
          <button class="btn-ghost text-sm" type="button" @click="open('entregar')">Entregar</button>
          <button class="btn-ghost text-sm" type="button" @click="open('ajustar')">Ajustar conteo</button>
          <button class="btn-ghost text-sm" type="button" @click="emit('edit', product)">Editar</button>
          <button class="btn-link" type="button" @click="open('movimientos')">
            {{ panel === "movimientos" ? "Ocultar movimientos" : "Ver movimientos" }}
          </button>
          <button class="btn-link hover:text-quemado" type="button" @click="open('archivar')">
            Archivar
          </button>
        </div>

        <p v-if="admin && setActive.error.value" class="mt-2 text-sm text-quemado">
          {{ setActive.error.value }}
        </p>
      </div>

      <p class="hidden shrink-0 text-right sm:block">
        <span class="label mb-0.5 block">Valor en bodega</span>
        <span class="tabular text-lg font-semibold text-piel-800">
          {{ money(product.price * product.stock) }}
        </span>
      </p>
    </div>

    <ProductMoves
      v-if="panel === 'movimientos'"
      :product-id="product._id"
      :por-unidad="product.portionType === 'unidad'"
    />

    <DeliveryPanel
      v-else-if="panel === 'entregar'"
      :product="product"
      :holders="holders"
      @done="
        (mensaje) => {
          emit('done', mensaje);
        }
      "
      @cerrar="panel = 'none'"
    />

    <div v-else-if="panel === 'archivar'" class="border-t border-arena-200 bg-arena-50 p-4">
      <p class="text-sm text-piel-800">
        ¿Archivar <strong>{{ product.name }}</strong>? Sale del catálogo y deja de aparecer en el
        inventario. Puedes restaurarlo después desde la lista de archivados.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <button
          class="btn-primary"
          type="button"
          :disabled="setActive.pending.value"
          @click="archive"
        >
          Sí, archivar
        </button>
        <button class="btn-ghost" type="button" @click="panel = 'none'">Mejor no</button>
      </div>
    </div>

    <div v-else-if="panel !== 'none'" class="border-t border-arena-200 bg-arena-50 p-4">
      <div class="flex flex-wrap items-end gap-3">
        <div class="w-32">
          <label class="label" :for="`qty-${product._id}`">
            {{ panel === "agregar" ? "Porciones que entran" : "Porciones contadas" }}
          </label>
          <input
            v-if="panel === 'agregar'"
            :id="`qty-${product._id}`"
            v-model.number="amount"
            class="field tabular"
            type="number"
            min="1"
            step="1"
          />
          <input
            v-else
            :id="`qty-${product._id}`"
            v-model.number="counted"
            class="field tabular"
            type="number"
            min="0"
            step="1"
          />
        </div>
        <div v-if="panel === 'agregar'" class="w-36">
          <label class="label" :for="`costo-${product._id}`">
            Pagaste {{ product.portionType === "unidad" ? "por unidad" : "por bolsa" }}
          </label>
          <input
            :id="`costo-${product._id}`"
            v-model="costo"
            class="field tabular"
            type="number"
            min="0"
            step="1"
            inputmode="numeric"
            placeholder="Opcional"
          />
        </div>

        <div v-if="panel === 'ajustar'" class="min-w-40 flex-1">
          <label class="label" :for="`note-${product._id}`">Nota</label>
          <input
            :id="`note-${product._id}`"
            v-model="note"
            class="field"
            placeholder="Merma, humedad, regalo…"
          />
        </div>
        <button
          class="btn-primary"
          type="button"
          :disabled="addStock.pending.value || setStock.pending.value"
          @click="panel === 'agregar' ? confirmAdd() : confirmAdjust()"
        >
          {{ panel === "agregar" ? "Sumar al inventario" : "Dejar en ese número" }}
        </button>
        <button class="btn-ghost" type="button" @click="panel = 'none'">Cerrar</button>
      </div>
      <p v-if="panel === 'agregar'" class="mt-3 text-xs text-piel-700">
        <template v-if="product.lastUnitCost !== undefined">
          Viene lo de la última tanda; cámbialo si esta vez pagaste otra cosa.
        </template>
        <template v-else>
          Lo que te costó una sola {{ product.portionType === "unidad" ? "unidad" : "bolsa" }}. Sirve
          para saber después cuánto ganas con cada porción; si no lo sabes ahora, déjalo en blanco.
        </template>
        <template v-if="totalTanda > 0">
          Por las {{ amount }} pagas <span class="tabular font-semibold">{{ money(totalTanda) }}</span>.
        </template>
      </p>

      <p v-if="addStock.error.value || setStock.error.value" class="mt-3 text-sm text-quemado">
        {{ addStock.error.value || setStock.error.value }}
      </p>
    </div>
  </li>
</template>
