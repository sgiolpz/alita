<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation } from "../lib/convex";
import { money } from "../lib/format";
import ShellGauge from "./ShellGauge.vue";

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
};

const props = defineProps<{ product: Product; scale: number }>();
const emit = defineEmits<{ edit: [product: Product]; done: [message: string] }>();

const addStock = useMutation(api.products.addStock);
const setStock = useMutation(api.products.setStock);
const setActive = useMutation(api.products.setActive);

const panel = ref<"none" | "agregar" | "ajustar">("none");
const amount = ref(12);
const counted = ref(props.product.stock);
const note = ref("");

const state = computed(() => {
  if (props.product.stock <= 0) return { label: "Agotado", class: "bg-quemado/12 text-quemado" };
  if (props.product.stock <= props.product.minStock)
    return { label: "Por reponer", class: "bg-tostado-500/15 text-tostado-600" };
  return { label: "Surtido", class: "bg-brote/15 text-brote" };
});

function open(next: "agregar" | "ajustar") {
  panel.value = panel.value === next ? "none" : next;
  counted.value = props.product.stock;
  note.value = "";
}

async function confirmAdd() {
  const stock = await addStock.run({
    productId: props.product._id as never,
    quantity: Number(amount.value),
    note: note.value || undefined,
  });
  if (stock !== undefined) {
    panel.value = "none";
    emit("done", `Entraron ${amount.value} porciones de ${props.product.name}.`);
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
    emit("done", `${props.product.name} quedó en ${stock} porciones.`);
  }
}

async function archive() {
  await setActive.run({ productId: props.product._id as never, active: false });
  emit("done", `${props.product.name} salió del catálogo.`);
}
</script>

<template>
  <li class="card overflow-hidden">
    <div class="flex items-start gap-4 p-4">
      <div class="w-20 shrink-0 sm:w-24">
        <ShellGauge :stock="product.stock" :min-stock="product.minStock" :scale="scale" />
        <p class="mt-1 text-center">
          <span class="tabular text-lg leading-none font-semibold text-cacao-900">{{ product.stock }}</span>
          <span class="ml-1 text-xs text-piel-700">porc.</span>
        </p>
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="font-display text-lg leading-tight font-bold text-cacao-900">{{ product.name }}</h3>
          <span class="rounded-full px-2 py-0.5 text-[0.68rem] font-semibold" :class="state.class">
            {{ state.label }}
          </span>
        </div>
        <p class="mt-1 text-sm text-piel-700">
          {{ product.portionLabel }} · <span class="tabular">{{ money(product.price) }}</span> por porción ·
          aviso desde <span class="tabular">{{ product.minStock }}</span>
        </p>

        <div class="mt-3 flex flex-wrap gap-2">
          <button class="btn-ghost text-sm" type="button" @click="open('agregar')">Agregar stock</button>
          <button class="btn-ghost text-sm" type="button" @click="open('ajustar')">Ajustar conteo</button>
          <button class="btn-ghost text-sm" type="button" @click="emit('edit', product)">Editar</button>
          <button class="btn-ghost text-sm" type="button" @click="archive">Archivar</button>
        </div>
      </div>

      <p class="hidden shrink-0 text-right sm:block">
        <span class="label mb-0">En stock</span>
        <span class="tabular text-lg font-semibold text-piel-800">
          {{ money(product.price * product.stock) }}
        </span>
      </p>
    </div>

    <div v-if="panel !== 'none'" class="border-t border-cascara-200 bg-cascara-50 p-4">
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
        <div class="min-w-40 flex-1">
          <label class="label" :for="`note-${product._id}`">Nota</label>
          <input
            :id="`note-${product._id}`"
            v-model="note"
            class="field"
            :placeholder="panel === 'agregar' ? 'Tanda del martes' : 'Merma, humedad, regalo…'"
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
      <p v-if="addStock.error.value || setStock.error.value" class="mt-3 text-sm text-quemado">
        {{ addStock.error.value || setStock.error.value }}
      </p>
    </div>
  </li>
</template>
