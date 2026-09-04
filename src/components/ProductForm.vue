<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation } from "../lib/convex";
import { money, porcionDeMezcla, portionLabel } from "../lib/format";

type Elemento = { name: string; portionType: "gramos" | "unidad"; portionSize: number };

type Product = {
  _id: string;
  name: string;
  portionType: "gramos" | "unidad";
  portionSize: number;
  price: number;
  minStock: number;
  components?: Elemento[];
};

const props = defineProps<{ product?: Product | null }>();
const emit = defineEmits<{ saved: [name: string]; cancel: [] }>();

/** Cómo se arma la bolsa: una sola cosa —pesada o contada— o varias juntas. */
type Modo = "gramos" | "unidad" | "mezcla";

const MODOS: { id: Modo; label: string }[] = [
  { id: "gramos", label: "Por gramos" },
  { id: "unidad", label: "Por unidad" },
  { id: "mezcla", label: "Mezcla" },
];

// Tamaños con los que parte el formulario según cómo se venda el producto.
const PORCION_POR_DEFECTO: Record<"gramos" | "unidad", number> = { gramos: 100, unidad: 1 };

const create = useMutation(api.products.create);
const update = useMutation(api.products.update);

const elementoEnBlanco = (): Elemento => ({ name: "", portionType: "gramos", portionSize: 50 });

const blank = () => ({
  name: "",
  modo: "gramos" as Modo,
  portionType: "gramos" as "gramos" | "unidad",
  portionSize: PORCION_POR_DEFECTO.gramos,
  // La mezcla parte con dos filas: con una sola no sería mezcla.
  elementos: [elementoEnBlanco(), elementoEnBlanco()],
  price: 1000,
  stock: 0,
  costo: "" as number | "",
  minStock: 5,
});

const form = reactive(blank());
const nameInput = ref<HTMLInputElement | null>(null);

/** Lo escrito es por porción; esto es lo que sale por toda la primera tanda. */
/*
 * Las flechas del precio suben de mil en mil, que es como se piensan los precios,
 * pero escribir $2.490 tiene que seguir valiendo. Como el paso de un campo numérico
 * decide las dos cosas —cuánto salta y qué se acepta—, solo vale 1000 mientras el
 * precio esté en un múltiplo; en cuanto deja de estarlo, baja a 1 y no rechaza nada.
 */
const pasoPrecio = computed(() => (Number(form.price) % 1000 === 0 ? 1000 : 1));

const totalTanda = computed(() =>
  form.costo === "" ? 0 : Math.round(Number(form.costo)) * Number(form.stock),
);

watch(
  () => props.product,
  (product) => {
    const base = blank();
    if (product) {
      base.name = product.name;
      base.portionType = product.portionType;
      base.portionSize = product.portionSize;
      base.price = product.price;
      base.minStock = product.minStock;
      if (product.components?.length) {
        base.modo = "mezcla";
        base.elementos = product.components.map((elemento) => ({ ...elemento }));
      } else {
        base.modo = product.portionType;
      }
    }
    Object.assign(form, base);
    nameInput.value?.focus();
  },
  { immediate: true },
);

function setModo(modo: Modo) {
  if (modo === form.modo) return;
  form.modo = modo;
  if (modo !== "mezcla") {
    form.portionType = modo;
    form.portionSize = PORCION_POR_DEFECTO[modo];
  }
}

/*
 * La bolsa que se vende va en múltiplos de 10, pero dentro de una mezcla se mide
 * más fino: la del negocio lleva 35 g de maní. Ahí el escalón es de 5.
 */
function acomodar(elemento: Elemento) {
  if (elemento.portionType !== "gramos") return;
  elemento.portionSize = Math.max(5, Math.round(Number(elemento.portionSize) / 5) * 5);
}

function agregarElemento() {
  form.elementos.push(elementoEnBlanco());
}

function quitarElemento(i: number) {
  form.elementos.splice(i, 1);
}

/** Los elementos como los va a recibir el servidor, o nada si esto no es una mezcla. */
const mezcla = computed<Elemento[] | undefined>(() =>
  form.modo === "mezcla"
    ? form.elementos.map((elemento) => ({
        name: elemento.name.trim(),
        portionType: elemento.portionType,
        portionSize: Number(elemento.portionSize),
      }))
    : undefined,
);

// Los que ya están completos: con los demás todavía no se puede decir cómo queda la bolsa.
const listos = computed(() =>
  (mezcla.value ?? []).filter((elemento) => elemento.name && elemento.portionSize > 0),
);

const porcion = computed(() => {
  if (form.modo !== "mezcla") {
    return portionLabel({ portionType: form.portionType, portionSize: Number(form.portionSize) });
  }
  if (!listos.value.length) return "lo que le pongas arriba";
  return portionLabel({ ...porcionDeMezcla(listos.value), components: listos.value });
});

/** Cuánto pesa la bolsa entera, cuando todo lo que lleva se pesa en gramos. */
const total = computed(() => {
  if (form.modo !== "mezcla" || listos.value.length < 2) return null;
  const bolsa = porcionDeMezcla(listos.value);
  return bolsa.portionType === "gramos" ? `${bolsa.portionSize} g en total` : null;
});

async function submit() {
  if (props.product) {
    const done = await update.run({
      productId: props.product._id as never,
      name: form.name,
      portionType: form.portionType,
      portionSize: Number(form.portionSize),
      price: Number(form.price),
      minStock: Number(form.minStock),
      components: mezcla.value,
    });
    if (done !== undefined) emit("saved", form.name);
    return;
  }

  const unitario = form.costo === "" ? undefined : Math.round(Number(form.costo));
  if (unitario !== undefined && (!Number.isFinite(unitario) || unitario < 0)) {
    create.error.value = "Lo que pagaste tiene que ser un monto válido.";
    return;
  }

  const id = await create.run({
    name: form.name,
    portionType: form.portionType,
    portionSize: Number(form.portionSize),
    price: Number(form.price),
    stock: Number(form.stock),
    // Se escribe el precio de una porción, pero se guarda lo que costó toda la tanda.
    cost: unitario === undefined ? undefined : unitario * Number(form.stock),
    minStock: Number(form.minStock),
    components: mezcla.value,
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
            v-for="opcion in MODOS"
            :key="opcion.id"
            type="button"
            class="flex-1 rounded-xl border px-2 py-2.5 text-sm font-semibold transition"
            :class="
              form.modo === opcion.id
                ? 'border-piel-700 bg-piel-700 text-arena-50'
                : 'border-arena-300 bg-hueso text-piel-800 hover:border-tostado-500'
            "
            :aria-pressed="form.modo === opcion.id"
            @click="setModo(opcion.id)"
          >
            {{ opcion.label }}
          </button>
        </div>
      </div>

      <!-- La mezcla: una bolsa con varias cosas dentro, pero un solo producto. -->
      <div v-if="form.modo === 'mezcla'">
        <span class="label">Lo que tiene cada bolsa</span>
        <ul class="space-y-2">
          <li v-for="(elemento, i) in form.elementos" :key="i" class="flex items-center gap-2">
            <input
              v-model="elemento.name"
              class="field min-w-0 flex-1"
              placeholder="Almendra"
              :aria-label="`Nombre del elemento ${i + 1}`"
              required
            />
            <input
              v-model.number="elemento.portionSize"
              class="field tabular w-16 shrink-0 px-2"
              type="number"
              :min="elemento.portionType === 'gramos' ? 5 : 1"
              :step="elemento.portionType === 'gramos' ? 5 : 1"
              :aria-label="`Cuánto tiene de ${elemento.name || 'ese elemento'}`"
              required
            />
            <!-- Abreviado porque al lado del nombre no cabe más; la frase de abajo lo dice entero. -->
            <select
              v-model="elemento.portionType"
              class="field w-16 shrink-0 px-2"
              :aria-label="`Cómo se mide ${elemento.name || 'ese elemento'}`"
              @change="acomodar(elemento)"
            >
              <option value="gramos">g</option>
              <option value="unidad">u.</option>
            </select>
            <button
              v-if="form.elementos.length > 2"
              class="btn-ghost shrink-0 px-2"
              type="button"
              :aria-label="`Quitar ${elemento.name || 'ese elemento'}`"
              @click="quitarElemento(i)"
            >
              ×
            </button>
          </li>
        </ul>
        <button class="btn-ghost mt-2 text-sm" type="button" @click="agregarElemento">
          Agregar elemento
        </button>
        <p class="mt-2 text-xs text-piel-700">
          Se vende, se entrega y se cuenta como un solo producto: la bolsa entera es la porción.
        </p>
      </div>

      <div :class="form.modo === 'mezcla' ? '' : 'grid grid-cols-2 gap-3'">
        <div v-if="form.modo !== 'mezcla'">
          <label class="label" for="pf-size">
            {{ form.portionType === "gramos" ? "Gramos" : "Unidades" }}
          </label>
          <!--
            El mínimo va en el mismo escalón que el paso: con min 1 y paso 10 el
            navegador solo aceptaba 1, 11, 21… y rechazaba 100.
          -->
          <input
            id="pf-size"
            v-model.number="form.portionSize"
            class="field tabular"
            type="number"
            :min="form.portionType === 'gramos' ? 10 : 1"
            :step="form.portionType === 'gramos' ? 10 : 1"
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
            :step="pasoPrecio"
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
          <label class="label" for="pf-costo">
            Pagaste {{ form.portionType === "unidad" ? "por unidad" : "por bolsa" }}
          </label>
          <input
            id="pf-costo"
            v-model="form.costo"
            class="field tabular"
            type="number"
            min="0"
            step="1"
            inputmode="numeric"
            placeholder="Opcional"
          />
          <p v-if="totalTanda > 0" class="mt-1 text-xs text-piel-700">
            Por las {{ form.stock }} pagas
            <span class="tabular font-semibold">{{ money(totalTanda) }}</span>.
          </p>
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
      {{ porcion }}<template v-if="total"> · {{ total }}</template>
    </p>
  </form>
</template>
