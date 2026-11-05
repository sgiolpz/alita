<script setup lang="ts">
import { computed, ref, useId, watch, watchEffect } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";

type Holder = { userId: string; userName: string; stock: number };

const props = defineProps<{
  product: { _id: string; name: string; stock: number };
  holders: Holder[];
  // Cada botón de la tarjeta abre el panel con una sola cosa que hacer.
  modo: "entregar" | "devolver";
}>();
const emit = defineEmits<{ done: [message: string]; cerrar: [] }>();

// La lista de cuentas solo se pide cuando alguien abre este panel.
const users = useQuery(api.users.list, {});
const yo = useQuery(api.auth.me, {});
const entregar = useMutation(api.holdings.entregar);
const devolver = useMutation(api.holdings.devolver);

const personaId = useId();
const cantidadId = useId();

const persona = ref("");
const cantidad = ref(5);

const cuentas = computed(
  () => (users.data.value as { _id: string; name: string }[] | undefined) ?? [],
);
const lleva = computed(() => props.holders.find((h) => h.userId === persona.value)?.stock ?? 0);
const elegida = computed(() => cuentas.value.find((u) => u._id === persona.value));

/*
 * Lo habitual es llevarse uno mismo la mercadería, así que arranca preseleccionado.
 * Al devolver, en cambio, solo tiene sentido alguien que lleve: uno si tiene, si no
 * quien tenga más.
 */
watchEffect(() => {
  if (persona.value) return;
  const mio = (yo.data.value as { _id: string } | null | undefined)?._id;

  if (props.modo === "devolver") {
    const conStock = props.holders.filter((h) => h.stock > 0).sort((a, b) => b.stock - a.stock);
    const elegido = conStock.find((h) => h.userId === mio) ?? conStock[0];
    if (elegido) persona.value = elegido.userId;
  } else if (mio && cuentas.value.some((u) => u._id === mio)) {
    persona.value = mio;
  }
});

// Lo que se devuelve suele ser todo lo que sobró: parte en lo que lleva esa persona.
watch(persona, () => {
  if (props.modo === "devolver" && lleva.value > 0) cantidad.value = lleva.value;
});

async function mover() {
  if (!persona.value) return;
  const args = {
    productId: props.product._id as never,
    userId: persona.value as never,
    quantity: Number(cantidad.value),
  };

  const hecho =
    props.modo === "entregar" ? await entregar.run(args) : await devolver.run(args);
  if (!hecho) return;

  const nombre = elegida.value?.name ?? "la cuenta";
  emit(
    "done",
    props.modo === "entregar"
      ? `${nombre} recibió ${cantidad.value} de ${props.product.name}.`
      : `${nombre} devolvió ${cantidad.value} de ${props.product.name}.`,
  );
}
</script>

<template>
  <div class="border-t border-arena-200 bg-arena-50 p-4">
    <div class="flex flex-wrap items-end gap-3">
      <div class="w-44">
        <label class="label" :for="personaId">Persona</label>
        <select :id="personaId" v-model="persona" class="field">
          <option value="" disabled>Elige a quién</option>
          <option v-for="cuenta in cuentas" :key="cuenta._id" :value="cuenta._id">
            {{ cuenta.name }}
          </option>
        </select>
      </div>

      <div class="w-28">
        <label class="label" :for="cantidadId">Porciones</label>
        <input
          :id="cantidadId"
          v-model.number="cantidad"
          class="field tabular"
          type="number"
          min="1"
          step="1"
        />
      </div>

      <button
        v-if="modo === 'entregar'"
        class="btn-primary"
        type="button"
        :disabled="!persona || entregar.pending.value"
        @click="mover"
      >
        Entregar
      </button>
      <button
        v-else
        class="btn-primary"
        type="button"
        :disabled="!persona || lleva <= 0 || devolver.pending.value"
        @click="mover"
      >
        Devolver
      </button>
      <button class="btn-ghost" type="button" @click="emit('cerrar')">Cerrar</button>
    </div>

    <p
      v-if="modo === 'devolver' && !holders.some((h) => h.stock > 0)"
      class="mt-3 text-xs text-piel-700"
    >
      Nadie tiene porciones de {{ product.name }} encima: no hay nada que devolver.
    </p>
    <p v-else class="mt-3 text-xs text-piel-700">
      <template v-if="persona">
        {{ elegida?.name }} tiene <span class="tabular font-semibold">{{ lleva }}</span> ·
      </template>
      En bodega quedan <span class="tabular font-semibold">{{ product.stock }}</span>
    </p>

    <p v-if="entregar.error.value || devolver.error.value" class="mt-2 text-sm text-quemado">
      {{ entregar.error.value || devolver.error.value }}
    </p>
  </div>
</template>
