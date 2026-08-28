<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation } from "../lib/convex";
import { money } from "../lib/format";

type Product = {
  _id: string;
  name: string;
  portionType: "gramos" | "unidad";
  portionSize: number;
  price: number;
  minStock: number;
};

const props = defineProps<{ product?: Product | null }>();
const emit = defineEmits<{ saved: [name: string]; cancel: [] }>();

// Tamaños con los que parte el formulario según cómo se venda el producto.
const PORCION_POR_DEFECTO: Record<"gramos" | "unidad", number> = { gramos: 100, unidad: 1 };

const create = useMutation(api.products.create);
const update = useMutation(api.products.update);

const blank = () => ({
  name: "",
  portionType: "gramos" as "gramos" | "unidad",
  portionSize: PORCION_POR_DEFECTO.gramos,
  price: 1000,
  stock: 0,
  costo: "" as number | "",
  minStock: 5,
});

const form = reactive(blank());
const nameInput = ref<HTMLInputElement | null>(null);

watch(
  () => props.product,
  (product) => {
    if (product) {
      Object.assign(form, {
        name: product.name,
        portionType: product.portionType,
        portionSize: product.portionSize,
        price: product.price,
        stock: 0,
        minStock: product.minStock,
      });
    } else {
      Object.assign(form, blank());
    }
    nameInput.value?.focus();
  },
  { immediate: true },
);

function setPortionType(type: "gramos" | "unidad") {
  form.portionType = type;
  form.portionSize = PORCION_POR_DEFECTO[type];
}

async function submit() {
  if (props.product) {
    const done = await update.run({
      productId: props.product._id as never,
      name: form.name,
      portionType: form.portionType,
      portionSize: Number(form.portionSize),
      price: Number(form.price),
      minStock: Number(form.minStock),
    });
    if (done !== undefined) emit("saved", form.name);
    return;
  }

  const pagado = form.costo === "" ? undefined : Math.round(Number(form.costo));
  if (pagado !== undefined && (!Number.isFinite(pagado) || pagado < 0)) {
    create.error.value = "Lo que pagaste tiene que ser un monto válido.";
    return;
  }

  const id = await create.run({
    name: form.name,
    portionType: form.portionType,
    portionSize: Number(form.portionSize),
    price: Number(form.price),
    stock: Number(form.stock),
    cost: pagado,
    minStock: Number(form.minStock),
  });
  if (id) {
    const saved = form.name;
    Object.assign(form, blank());
    nameInput.value?.focus();
    emit("saved", saved);
  }
}
</script>

<template>
  <form class="card p-5" @submit.prevent="submit">
    <h3 class="font-display text-xl font-bold text-cacao-900">
      {{ product ? "Editar producto" : "Crear producto" }}
    </h3>
    <p class="mt-1 text-sm text-piel-700">
      {{
        product
          ? "Los cambios se aplican a las próximas ventas."
          : "Primero se crea el producto; después le agregas porciones al inventario."
      }}
    </p>

    <div class="mt-5 space-y-4">
      <div>
        <label class="label" for="pf-name">Nombre</label>
        <input
          id="pf-name"
          ref="nameInput"
          v-model="form.name"
          class="field"
          placeholder="Nombre del producto"
          required
        />
      </div>

      <div>
        <span class="label">Porción</span>
        <div class="flex gap-2">
          <button
            v-for="option in (['gramos', 'unidad'] as const)"
            :key="option"
            type="button"
            class="flex-1 rounded-xl border px-3 py-2.5 text-sm font-semibold capitalize transition"
            :class="
              form.portionType === option
                ? 'border-piel-700 bg-piel-700 text-arena-50'
                : 'border-arena-300 bg-hueso text-piel-800 hover:border-tostado-500'
            "
            :aria-pressed="form.portionType === option"
            @click="setPortionType(option)"
          >
            {{ option === "gramos" ? "Por gramos" : "Por unidad" }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="label" for="pf-size">
            {{ form.portionType === "gramos" ? "Gramos" : "Unidades" }}
          </label>
          <input
            id="pf-size"
            v-model.number="form.portionSize"
            class="field tabular"
            type="number"
            min="1"
            step="1"
            required
          />
        </div>
        <div>
          <label class="label" for="pf-price">Precio</label>
          <input
            id="pf-price"
            v-model.number="form.price"
            class="field tabular"
            type="number"
            min="0"
            step="50"
            required
          />
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div v-if="!product">
          <label class="label" for="pf-stock">Stock inicial</label>
          <input
            id="pf-stock"
            v-model.number="form.stock"
            class="field tabular"
            type="number"
            min="0"
            step="1"
          />
        </div>
        <div v-if="!product && form.stock > 0">
          <label class="label" for="pf-costo">Pagaste</label>
          <input
            id="pf-costo"
            v-model="form.costo"
            class="field tabular"
            type="number"
            min="0"
            step="500"
            inputmode="numeric"
            placeholder="Opcional"
          />
        </div>
        <div>
          <label class="label" for="pf-min">Avisar desde</label>
          <input
            id="pf-min"
            v-model.number="form.minStock"
            class="field tabular"
            type="number"
            min="0"
            step="1"
          />
        </div>
      </div>
    </div>

    <p
      v-if="create.error.value || update.error.value"
      class="mt-4 rounded-xl border border-quemado/30 bg-quemado/10 px-3 py-2 text-sm text-quemado"
    >
      {{ create.error.value || update.error.value }}
    </p>

    <div class="mt-5 flex items-center gap-3">
      <button class="btn-primary flex-1" type="submit" :disabled="create.pending.value || update.pending.value">
        {{ product ? "Guardar cambios" : "Crear producto" }}
      </button>
      <button v-if="product" class="btn-ghost" type="button" @click="emit('cancel')">Cancelar</button>
    </div>

    <p class="mt-3 text-center text-sm text-piel-700">
      Se venderá a <span class="tabular font-semibold">{{ money(form.price || 0) }}</span> la porción de
      {{ form.portionType === "gramos" ? `${form.portionSize} g` : `${form.portionSize} unidad(es)` }}
    </p>
  </form>
</template>
