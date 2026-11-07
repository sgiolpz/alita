<script setup lang="ts">
import { reactive, ref, useId } from "vue";
import { api } from "../../convex/_generated/api";
import { INTERVALO } from "../../convex/auto";
import { useMutation } from "../lib/convex";

export type VehiculoEditable = {
  _id: string;
  brand: string;
  model: string;
  year: number;
  plate: string;
  color?: string;
  vin?: string;
  notes?: string;
  interval: number;
};

// Sin vehículo es para registrar uno nuevo; con él, para corregir sus datos.
const props = defineProps<{ vehiculo?: VehiculoEditable }>();
const emit = defineEmits<{ saved: [vehicleId: string, mensaje: string]; cerrar: [] }>();

const crear = useMutation(api.vehicles.crearVehiculo);
const actualizar = useMutation(api.vehicles.actualizarVehiculo);
const id = useId();

const form = reactive({
  brand: props.vehiculo?.brand ?? "",
  model: props.vehiculo?.model ?? "",
  year: (props.vehiculo?.year ?? "") as number | "",
  plate: props.vehiculo?.plate ?? "",
  color: props.vehiculo?.color ?? "",
  vin: props.vehiculo?.vin ?? "",
  notes: props.vehiculo?.notes ?? "",
  interval: (props.vehiculo?.interval ?? INTERVALO) as number | "",
});
const error = ref<string | null>(null);
const enviando = ref(false);

async function guardar() {
  error.value = null;
  if (!form.brand.trim() || !form.model.trim()) {
    error.value = "Escribe la marca y el modelo.";
    return;
  }
  if (form.year === "" || !form.plate.trim()) {
    error.value = "Falta el año o la patente.";
    return;
  }

  const datos = {
    brand: form.brand,
    model: form.model,
    year: Number(form.year),
    plate: form.plate,
    color: form.color,
    vin: form.vin,
    notes: form.notes,
    interval: form.interval === "" ? undefined : Number(form.interval),
  };

  enviando.value = true;
  try {
    if (props.vehiculo) {
      // Corregir no devuelve nada: lo que dice si salió bien es que no haya error.
      await actualizar.run({ vehicleId: props.vehiculo._id as never, ...datos });
      if (actualizar.error.value) {
        error.value = actualizar.error.value;
        return;
      }
      emit("saved", props.vehiculo._id, "Datos del vehículo guardados.");
    } else {
      const nuevo = await crear.run(datos);
      if (nuevo === undefined) {
        error.value = crear.error.value;
        return;
      }
      emit("saved", nuevo, `${form.brand.trim()} ${form.model.trim()} quedó registrado.`);
    }
  } finally {
    enviando.value = false;
  }
}
</script>

<template>
  <form class="card p-5" @submit.prevent="guardar">
    <h3 class="font-display text-lg font-bold text-cacao-900">
      {{ vehiculo ? "Editar vehículo" : "Registrar un vehículo" }}
    </h3>

    <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label class="label" :for="`${id}-marca`">Marca</label>
        <input :id="`${id}-marca`" v-model="form.brand" class="field" placeholder="Toyota" autocomplete="off" required />
      </div>
      <div>
        <label class="label" :for="`${id}-modelo`">Modelo</label>
        <input :id="`${id}-modelo`" v-model="form.model" class="field" placeholder="Yaris" autocomplete="off" required />
      </div>
      <div>
        <label class="label" :for="`${id}-ano`">Año</label>
        <input
          :id="`${id}-ano`"
          v-model="form.year"
          class="field tabular"
          type="number"
          min="1900"
          step="1"
          inputmode="numeric"
          placeholder="2018"
          required
        />
      </div>
      <div>
        <label class="label" :for="`${id}-patente`">Patente</label>
        <input
          :id="`${id}-patente`"
          v-model="form.plate"
          class="field tabular uppercase"
          placeholder="BBCL12"
          autocomplete="off"
          autocapitalize="characters"
          required
        />
      </div>
      <div>
        <label class="label" :for="`${id}-color`">Color</label>
        <input :id="`${id}-color`" v-model="form.color" class="field" placeholder="Opcional" autocomplete="off" />
      </div>
      <div>
        <label class="label" :for="`${id}-vin`">N° de chasis o VIN</label>
        <input
          :id="`${id}-vin`"
          v-model="form.vin"
          class="field tabular uppercase"
          placeholder="Opcional"
          autocomplete="off"
          autocapitalize="characters"
        />
      </div>
      <div>
        <label class="label" :for="`${id}-intervalo`">Mantención cada (km)</label>
        <input
          :id="`${id}-intervalo`"
          v-model="form.interval"
          class="field tabular"
          type="number"
          min="1000"
          step="1000"
          inputmode="numeric"
        />
      </div>
      <div class="sm:col-span-2 lg:col-span-1">
        <label class="label" :for="`${id}-notas`">Notas</label>
        <input :id="`${id}-notas`" v-model="form.notes" class="field" placeholder="Opcional" autocomplete="off" />
      </div>
    </div>

    <div class="mt-5 flex flex-wrap gap-2">
      <button class="btn-primary" type="submit" :disabled="enviando">
        {{ vehiculo ? "Guardar cambios" : "Registrar" }}
      </button>
      <button class="btn-ghost" type="button" @click="emit('cerrar')">Cancelar</button>
    </div>
    <p v-if="error" class="mt-3 text-sm text-quemado">{{ error }}</p>
  </form>
</template>
