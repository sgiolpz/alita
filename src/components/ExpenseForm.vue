<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation } from "../lib/convex";
import { conMayusculaInicial, money } from "../lib/format";

// Las categorías se administran en su propia pestaña, así que llegan de afuera.
const props = defineProps<{
  categorias: { _id: string; name: string }[];
  personas: { _id: string; name: string }[];
  yo?: string;
}>();
const emit = defineEmits<{ saved: [descripcion: string] }>();

const crear = useMutation(api.expenses.crear);

const blank = () => ({
  description: "",
  amount: "" as number | "",
  category: props.categorias[0]?._id ?? "",
  installments: 1 as number | "",
  // Casi siempre paga quien está anotando, pero uno puede anotar lo que pagó el otro.
  payerId: props.yo ?? "",
});

const form = reactive(blank());
const primero = ref<HTMLInputElement | null>(null);

// Para llegar desde afuera con el cursor puesto donde se empieza a escribir.
defineExpose({ enfocar: () => primero.value?.focus() });

// La sesión llega después de armar el formulario, así que el pagador se pone cuando
// se sepa quién está mirando: paga uno, salvo que se elija a la otra persona.
watch(
  () => props.yo,
  (yo) => {
    if (!form.payerId && yo) form.payerId = yo;
  },
  { immediate: true },
);

const monto = computed(() => (form.amount === "" ? 0 : Math.round(Number(form.amount))));
const cuotas = computed(() => {
  const n = Math.round(Number(form.installments));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 60) : 1;
});

/*
 * Cómo queda repartido el total. El resto de la división se le carga a la primera
 * cuota, así las cuotas suman exactamente lo que se gastó.
 */
const reparto = computed(() => {
  const base = Math.floor(monto.value / cuotas.value);
  return { base, primera: base + (monto.value - base * cuotas.value) };
});

async function submit() {
  if (!form.description.trim()) {
    crear.error.value = "Escribe en qué se gastó.";
    return;
  }
  if (monto.value <= 0) {
    crear.error.value = "El monto tiene que ser mayor que cero.";
    return;
  }
  if (!form.category) {
    crear.error.value = "Elige una categoría.";
    return;
  }
  if (!form.payerId) {
    crear.error.value = "Elige quién lo pagó.";
    return;
  }

  const anotado = await crear.run({
    description: form.description,
    amount: monto.value,
    category: form.category as never,
    installments: cuotas.value,
    payerId: form.payerId as never,
    // La fecha y la hora las pone el servidor; el desfase dice a qué período caen.
    tzOffsetMinutes: new Date().getTimezoneOffset(),
  });
  if (anotado === undefined) return;

  const dicho = conMayusculaInicial(form.description);
  const categoria = form.category;
  Object.assign(form, blank());
  // La siguiente compra suele ser de lo mismo: la categoría se queda puesta. Quien
  // paga, en cambio, vuelve a ser uno, que es lo que va a ser casi siempre.
  form.category = categoria;
  primero.value?.focus();
  emit("saved", dicho);
}
</script>

<template>
  <form class="card p-5" @submit.prevent="submit">
    <div class="space-y-4">
      <div>
        <label class="label" for="gasto-desc">En qué se gastó</label>
        <input
          id="gasto-desc"
          ref="primero"
          v-model="form.description"
          class="field"
          placeholder="Comida"
          autocomplete="off"
          autocapitalize="sentences"
          required
        />
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="label" for="gasto-monto">Monto</label>
          <input
            id="gasto-monto"
            v-model="form.amount"
            class="field tabular"
            type="number"
            min="1"
            step="1"
            inputmode="numeric"
            placeholder="0"
            required
          />
        </div>
        <div>
          <label class="label" for="gasto-cuotas">Cuotas</label>
          <input
            id="gasto-cuotas"
            v-model="form.installments"
            class="field tabular"
            type="number"
            min="1"
            max="60"
            step="1"
            inputmode="numeric"
            required
          />
        </div>
      </div>

      <div>
        <label class="label" for="gasto-categoria">Categoría</label>
        <select id="gasto-categoria" v-model="form.category" class="field" required>
          <option value="" disabled>
            {{ categorias.length ? "Elige una" : "Todavía no hay categorías" }}
          </option>
          <option v-for="opcion in categorias" :key="opcion._id" :value="opcion._id">
            {{ opcion.name }}
          </option>
        </select>
      </div>

      <div>
        <label class="label" for="gasto-paga">Quién pagó</label>
        <select id="gasto-paga" v-model="form.payerId" class="field" required>
          <option value="" disabled>Elige a alguien</option>
          <option v-for="persona in personas" :key="persona._id" :value="persona._id">
            {{ persona.name }}
          </option>
        </select>
      </div>
    </div>

    <button class="btn-primary mt-5 w-full" type="submit" :disabled="crear.pending.value">
      Agregar
    </button>

    <p v-if="crear.error.value" class="mt-3 text-sm text-quemado">{{ crear.error.value }}</p>
    <p v-else-if="cuotas > 1 && monto > 0" class="mt-3 text-xs text-piel-700">
      <span class="tabular">{{ cuotas }}</span> cuotas de
      <span class="tabular font-semibold">{{ money(reparto.base) }}</span>
      <template v-if="reparto.primera !== reparto.base">
        · la primera, <span class="tabular">{{ money(reparto.primera) }}</span>
      </template>
      · una por período, desde este.
    </p>
  </form>
</template>
