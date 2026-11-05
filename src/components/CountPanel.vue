<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { plural } from "../lib/format";

type Holder = { userId: string; userName: string; stock: number };

const props = defineProps<{
  product: { _id: string; name: string; stock: number };
  holders: Holder[];
}>();
const emit = defineEmits<{ done: [message: string]; cerrar: [] }>();

// La lista de cuentas solo se pide cuando alguien abre este panel.
const users = useQuery(api.users.list, {});
const setStock = useMutation(api.products.setStock);
const ajustarCarga = useMutation(api.holdings.ajustar);

const dondeId = useId();
const contadoId = useId();
const notaId = useId();

/*
 * Se cuenta la bodega o lo que lleva una persona. Están todas las cuentas, no solo
 * las que llevan algo: a veces aparecen porciones donde la app creía que no había.
 */
const BODEGA = "bodega";
const donde = ref(BODEGA);
const contado = ref<number | "">(props.product.stock);
const nota = ref("");

const cuentas = computed(
  () => (users.data.value as { _id: string; name: string }[] | undefined) ?? [],
);
const elegida = computed(() => cuentas.value.find((u) => u._id === donde.value));

/** Lo que la app cree que hay ahí, que es desde donde parte el conteo. */
const registrado = computed(() =>
  donde.value === BODEGA
    ? props.product.stock
    : (props.holders.find((h) => h.userId === donde.value)?.stock ?? 0),
);

watch(donde, () => (contado.value = registrado.value));

const pendiente = computed(() => setStock.pending.value || ajustarCarga.pending.value);
const error = computed(() => setStock.error.value ?? ajustarCarga.error.value);

async function confirmar() {
  const stock = Number(contado.value);
  if (contado.value === "" || !Number.isInteger(stock) || stock < 0) {
    setStock.error.value = "El conteo tiene que ser un número entero, cero o más.";
    return;
  }
  setStock.error.value = null;
  ajustarCarga.error.value = null;

  if (donde.value === BODEGA) {
    const quedo = await setStock.run({
      productId: props.product._id as never,
      stock,
      note: nota.value || "Conteo manual",
    });
    if (quedo === undefined) return;
    emit("done", `${props.product.name} quedó en ${quedo} ${plural(quedo, "porción", "porciones")} en bodega.`);
  } else {
    const quedo = await ajustarCarga.run({
      productId: props.product._id as never,
      userId: donde.value as never,
      stock,
      note: nota.value || "Conteo manual",
    });
    if (quedo === undefined) return;
    const nombre = elegida.value?.name ?? "La cuenta";
    emit("done", `${nombre} quedó con ${quedo} de ${props.product.name}.`);
  }
  emit("cerrar");
}
</script>

<template>
  <div class="border-t border-arena-200 bg-arena-50 p-4">
    <div class="flex flex-wrap items-end gap-3">
      <div class="w-44">
        <label class="label" :for="dondeId">Qué se cuenta</label>
        <select :id="dondeId" v-model="donde" class="field">
          <option :value="BODEGA">Bodega</option>
          <option v-for="cuenta in cuentas" :key="cuenta._id" :value="cuenta._id">
            Lo que lleva {{ cuenta.name }}
          </option>
        </select>
      </div>

      <div class="w-32">
        <label class="label" :for="contadoId">Porciones contadas</label>
        <input
          :id="contadoId"
          v-model.number="contado"
          class="field tabular"
          type="number"
          min="0"
          step="1"
          @keydown.enter="confirmar"
        />
      </div>

      <div class="min-w-40 flex-1">
        <label class="label" :for="notaId">Nota</label>
        <input :id="notaId" v-model="nota" class="field" placeholder="Merma, humedad, regalo…" />
      </div>

      <button class="btn-primary" type="button" :disabled="pendiente" @click="confirmar">
        Dejar en ese número
      </button>
      <button class="btn-ghost" type="button" @click="emit('cerrar')">Cerrar</button>
    </div>

    <p class="mt-3 text-xs text-piel-700">
      <template v-if="donde === BODEGA">
        En bodega la app tiene <span class="tabular font-semibold">{{ registrado }}</span>.
      </template>
      <template v-else>
        La app dice que {{ elegida?.name }} lleva
        <span class="tabular font-semibold">{{ registrado }}</span>. Ajustarlo cambia solo lo
        suyo: la bodega se queda como está.
      </template>
    </p>

    <p v-if="error" class="mt-2 text-sm text-quemado">{{ error }}</p>
  </div>
</template>
