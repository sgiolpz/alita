<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation } from "../lib/convex";
import { conMayusculaInicial, periodLabel } from "../lib/format";

type Fijo = {
  _id: string;
  name: string;
  variable: boolean;
  amount?: number;
  startPeriod: string;
  endPeriod?: string;
  payerId: string;
};

const props = defineProps<{
  personas: { _id: string; name: string }[];
  yo?: string;
  actual: string;
  fijo?: Fijo | null;
}>();
const emit = defineEmits<{ saved: [nombre: string]; cancel: [] }>();

const crear = useMutation(api.expenses.crearFijo);
const actualizar = useMutation(api.expenses.actualizarFijo);

const blank = () => ({
  name: "",
  // El agua y la luz cambian todos los meses; el internet o los comunes, no.
  variable: false,
  amount: "" as number | "",
  // Sin término es lo normal en una cuenta del hogar: el agua no se acaba.
  indefinido: true,
  endPeriod: "",
  payerId: props.yo ?? "",
});

const form = reactive(blank());
const nombre = ref<HTMLInputElement | null>(null);

const editando = computed(() => !!props.fijo);
const enviando = computed(() => crear.pending.value || actualizar.pending.value);
const error = computed(() => crear.error.value ?? actualizar.error.value);
const aviso = computed(() => (editando.value ? actualizar : crear).error);

// Un gasto que empezó hace meses puede terminar antes de hoy; uno nuevo, no.
const desde = computed(() => props.fijo?.startPeriod ?? props.actual);

// Editar carga la cuenta elegida; cerrar la edición devuelve el formulario en blanco.
watch(
  () => props.fijo,
  (fijo) => {
    const base = blank();
    if (fijo) {
      base.name = fijo.name;
      base.variable = fijo.variable;
      base.amount = fijo.amount ?? "";
      base.indefinido = !fijo.endPeriod;
      base.endPeriod = fijo.endPeriod ?? "";
      base.payerId = fijo.payerId;
    }
    Object.assign(form, base);
    crear.error.value = null;
    actualizar.error.value = null;
    nombre.value?.focus();
  },
  { immediate: true },
);

// Quien está mirando paga, mientras no se elija a otra persona.
watch(
  () => props.yo,
  (yo) => {
    if (!form.payerId && yo) form.payerId = yo;
  },
  { immediate: true },
);

async function submit() {
  if (!form.name.trim()) {
    aviso.value.value = "Escribe el nombre del gasto fijo.";
    nombre.value?.focus();
    return;
  }
  if (!form.payerId) {
    aviso.value.value = "Elige quién lo paga.";
    return;
  }
  if (!form.indefinido && !form.endPeriod) {
    aviso.value.value = "Elige hasta qué mes va, o déjalo indefinido.";
    return;
  }
  if (!form.variable && form.amount === "") {
    aviso.value.value = "Escribe el monto, o marca que cambia cada mes.";
    return;
  }

  // El que varía no lleva monto propio: el de cada período se anota aparte.
  const campos = {
    name: form.name,
    variable: form.variable,
    amount: form.variable || form.amount === "" ? undefined : Math.round(Number(form.amount)),
    endPeriod: form.indefinido ? undefined : form.endPeriod,
    payerId: form.payerId as never,
  };

  const hecho = props.fijo
    ? await actualizar.run({ fixedId: props.fijo._id as never, ...campos })
    : await crear.run({ ...campos, tzOffsetMinutes: new Date().getTimezoneOffset() });
  if (hecho === undefined) return;

  const dicho = conMayusculaInicial(form.name);
  const quienPaga = form.payerId;
  Object.assign(form, blank());
  form.payerId = quienPaga;
  emit("saved", dicho);
}
</script>

<template>
  <form class="card p-5" @submit.prevent="submit">
    <div class="space-y-4">
      <div>
        <label class="label" for="fijo-nombre">Nombre</label>
        <input
          id="fijo-nombre"
          ref="nombre"
          v-model="form.name"
          class="field"
          placeholder="Luz"
          autocomplete="off"
          autocapitalize="sentences"
          required
        />
      </div>

      <!-- Hay cuentas que llegan siempre por lo mismo y otras que nunca. -->
      <div>
        <span class="label">El monto</span>
        <div class="flex gap-2">
          <button
            v-for="opcion in [
              { variable: false, label: 'Siempre igual' },
              { variable: true, label: 'Cambia cada mes' },
            ]"
            :key="String(opcion.variable)"
            type="button"
            class="flex-1 rounded-xl border px-2 py-2.5 text-sm font-semibold transition"
            :class="
              form.variable === opcion.variable
                ? 'border-piel-700 bg-piel-700 text-arena-50'
                : 'border-arena-300 bg-hueso text-piel-800 hover:border-tostado-500'
            "
            :aria-pressed="form.variable === opcion.variable"
            @click="form.variable = opcion.variable"
          >
            {{ opcion.label }}
          </button>
        </div>
      </div>

      <!-- El que cambia cada mes no tiene monto que escribir acá: va en cada período. -->
      <div v-if="!form.variable">
        <label class="label" for="fijo-monto">Monto de todos los meses</label>
        <input
          id="fijo-monto"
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
        <label class="label" for="fijo-paga">Quién lo paga</label>
        <select id="fijo-paga" v-model="form.payerId" class="field" required>
          <option value="" disabled>Elige a alguien</option>
          <option v-for="persona in personas" :key="persona._id" :value="persona._id">
            {{ persona.name }}
          </option>
        </select>
      </div>

      <div>
        <span class="label">Hasta cuándo</span>
        <div class="flex gap-2">
          <button
            v-for="opcion in [
              { indefinido: true, label: 'Indefinido' },
              { indefinido: false, label: 'Hasta un mes' },
            ]"
            :key="String(opcion.indefinido)"
            type="button"
            class="flex-1 rounded-xl border px-2 py-2.5 text-sm font-semibold transition"
            :class="
              form.indefinido === opcion.indefinido
                ? 'border-piel-700 bg-piel-700 text-arena-50'
                : 'border-arena-300 bg-hueso text-piel-800 hover:border-tostado-500'
            "
            :aria-pressed="form.indefinido === opcion.indefinido"
            @click="form.indefinido = opcion.indefinido"
          >
            {{ opcion.label }}
          </button>
        </div>

        <input
          v-if="!form.indefinido"
          v-model="form.endPeriod"
          class="field tabular mt-2"
          type="month"
          :min="desde"
          aria-label="Mes y año de término"
          required
        />
      </div>
    </div>

    <div class="mt-5 flex gap-2">
      <button class="btn-primary flex-1" type="submit" :disabled="enviando">
        {{ editando ? "Guardar cambios" : "Agregar el gasto fijo" }}
      </button>
      <button v-if="editando" class="btn-ghost" type="button" @click="emit('cancel')">
        Cancelar
      </button>
    </div>

    <p v-if="error" class="mt-3 text-sm text-quemado">{{ error }}</p>
    <p v-else class="mt-3 text-xs text-piel-700">
      <template v-if="!form.indefinido && !form.endPeriod">
        Elige el mes y el año en que deja de pagarse.
      </template>
      <template v-else>
        <template v-if="form.variable">
          Aparece en cada período esperando su monto, que se escribe cuando llega la cuenta.
        </template>
        <template v-else>Se cuenta por el mismo monto en cada período.</template>
        <template v-if="form.indefinido">
          Desde {{ periodLabel(desde) }}, hasta que lo termines.
        </template>
        <template v-else>
          Desde {{ periodLabel(desde) }} hasta {{ periodLabel(form.endPeriod) }}.
        </template>
      </template>
    </p>
  </form>
</template>
