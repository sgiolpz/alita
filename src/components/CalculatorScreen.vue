<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { money } from "../lib/format";

type Unidad = "gramos" | "kilos" | "unidades";

const form = reactive({
  cantidad: 1,
  unidad: "kilos" as Unidad,
  costo: 5000,
  precio: 1000,
});

// Se compre en gramos o en kilos, las bolsas se arman en gramos.
const enUnidades = computed(() => form.unidad === "unidades");
const sufijo = computed(() => (enUnidades.value ? "u" : "g"));
const paso = computed(() => (enUnidades.value ? 1 : 5));
const salto = computed(() => (form.unidad === "kilos" ? 0.5 : enUnidades.value ? 1 : 50));

/** Una cantidad de gramos dicha en la unidad que eligió quien compra. */
function comoCompraste(gramos: number) {
  if (enUnidades.value) return `${gramos} u`;
  if (form.unidad !== "kilos") return `${gramos} g`;
  const kilos = gramos / 1000;
  const escrito = kilos.toLocaleString("es-CL", { maximumFractionDigits: 2 });
  return `${escrito} ${kilos === 1 ? "kilo" : "kilos"}`;
}

/** Lo comprado llevado a la unidad en que se arman las bolsas. */
const comprado = computed(() => {
  const cantidad = Math.max(0, Number(form.cantidad) || 0);
  return form.unidad === "kilos" ? cantidad * 1000 : cantidad;
});

// Cambiar de gramos a kilos no cambia lo que compraste, solo cómo se escribe.
watch(
  () => form.unidad,
  (ahora, antes) => {
    if (antes === "gramos" && ahora === "kilos") form.cantidad = form.cantidad / 1000;
    else if (antes === "kilos" && ahora === "gramos") form.cantidad = form.cantidad * 1000;
  },
);

/** El tamaño que hace falta para terminar con el doble de lo pagado. */
const calculado = computed(() => {
  const costo = Math.max(0, Number(form.costo) || 0);
  const precio = Math.max(0, Number(form.precio) || 0);

  // Cuántas bolsas hacen falta a ese precio. Se redondea hacia arriba: con media bolsa
  // no se llega al doble, hace falta una entera.
  const necesarias = precio > 0 ? Math.ceil((costo * 2) / precio) : 0;
  const exacto = necesarias > 0 ? comprado.value / necesarias : 0;

  // Se redondea hacia abajo: bolsas un poco más chicas, nunca menos plata que la buscada.
  return { exacto, tamano: Math.floor(exacto / paso.value) * paso.value };
});

// El tamaño se puede escribir a mano para tantear otras bolsas; null es "usa el calculado".
const tamanoEditado = ref<number | null>(null);

const tamano = computed({
  get: () => tamanoEditado.value ?? calculado.value.tamano,
  set: (valor) => {
    tamanoEditado.value = Math.max(0, Math.floor(Number(valor) || 0));
  },
});

// Tocar cualquier dato de la compra devuelve el mando al cálculo.
watch(
  () => [form.cantidad, form.unidad, form.costo, form.precio],
  () => {
    tamanoEditado.value = null;
  },
);

const editado = computed(
  () => tamanoEditado.value !== null && tamanoEditado.value !== calculado.value.tamano,
);

const ajustado = computed(
  () => !editado.value && Math.abs(calculado.value.exacto - tamano.value) >= 0.5,
);

const cuenta = computed(() => {
  const cantidad = comprado.value;
  const costo = Math.max(0, Number(form.costo) || 0);
  const precio = Math.max(0, Number(form.precio) || 0);
  const medida = tamano.value;

  const sirve = medida >= paso.value && medida <= cantidad && precio > 0;
  const bolsas = sirve ? Math.floor(cantidad / medida) : 0;
  const sobra = sirve ? cantidad - bolsas * medida : 0;
  const recauda = bolsas * precio;
  const gana = recauda - costo;
  const margen = costo > 0 ? (recauda / costo - 1) * 100 : 0;
  // El hito que importa: cuántas bolsas hay que vender para tener de vuelta lo puesto.
  const paraRecuperar = precio > 0 ? Math.ceil(costo / precio) : 0;

  return {
    bolsas,
    sobra,
    costoPorBolsa: bolsas > 0 ? costo / bolsas : 0,
    recauda,
    gana,
    margen,
    paraRecuperar,
    cantidadParaRecuperar: paraRecuperar * medida,
    recuperaTodo: costo > 0 && recauda >= costo,
    sirve,
  };
});
</script>

<template>
  <!-- Acotada: estirada a todo el ancho quedaban dos columnas casi vacías. -->
  <div class="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
    <section class="card p-5 sm:p-6 lg:self-start">
      <h2 class="font-display text-2xl font-bold text-cacao-900">Calculadora de precio</h2>
      <p class="mt-1 text-sm text-piel-700">
        Dile qué compraste y a cuánto quieres vender cada bolsa. Te dice cuánto poner en cada una
        para terminar con el doble de lo que pagaste.
      </p>

      <div class="mt-6 space-y-5">
        <div>
          <span class="label">Lo que compraste</span>
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="sr-only" for="calc-cantidad">Cantidad</label>
              <div class="flex">
                <input
                  id="calc-cantidad"
                  v-model.number="form.cantidad"
                  class="field tabular rounded-r-none"
                  type="number"
                  min="0"
                  :step="salto"
                />
                <select
                  v-model="form.unidad"
                  class="field w-28 rounded-l-none border-l-0"
                  aria-label="Unidad de la compra"
                >
                  <option value="gramos">gramos</option>
                  <option value="kilos">kilos</option>
                  <option value="unidades">unidades</option>
                </select>
              </div>
            </div>
            <div>
              <label class="sr-only" for="calc-costo">Lo que pagaste</label>
              <div class="flex">
                <span
                  class="flex items-center rounded-l-xl border border-r-0 border-arena-300 bg-arena-100 px-3 text-sm text-piel-700"
                >
                  Pagaste
                </span>
                <input
                  id="calc-costo"
                  v-model.number="form.costo"
                  class="field tabular rounded-l-none"
                  type="number"
                  min="0"
                  step="500"
                />
              </div>
            </div>
          </div>
        </div>

        <div>
          <label class="label" for="calc-precio">A cuánto vendes cada bolsa</label>
          <input
            id="calc-precio"
            v-model.number="form.precio"
            class="field tabular max-w-40"
            type="number"
            min="0"
            step="100"
          />
          <p class="mt-1.5 text-xs text-piel-700">
            El precio que quieres cobrar. Conviene que sea redondo y fácil de pagar.
          </p>
        </div>
      </div>
    </section>

    <aside class="lg:sticky lg:top-6 lg:self-start">
      <div class="card overflow-hidden">
        <div class="border-b border-arena-200 px-5 py-4">
          <h2 class="font-display text-xl font-bold text-cacao-900">Cuánto va en cada bolsa</h2>
        </div>

        <div class="px-5 py-5">
          <div class="flex items-baseline gap-2">
            <label class="sr-only" for="calc-tamano">
              {{ enUnidades ? "Unidades por bolsa" : "Gramos por bolsa" }}
            </label>
            <input
              id="calc-tamano"
              v-model.number="tamano"
              class="tabular font-display w-28 border-b-2 border-arena-300 bg-transparent text-4xl leading-none font-bold text-cacao-900 focus:border-tostado-500 focus:outline-none"
              type="number"
              min="0"
              :step="paso"
            />
            <span class="font-display text-2xl font-bold text-cacao-900">{{ sufijo }}</span>
          </div>
          <p class="mt-2 text-sm text-piel-700">
            a <span class="tabular font-semibold">{{ money(form.precio) }}</span> cada una
          </p>
          <p v-if="ajustado" class="mt-1 text-xs text-piel-700">
            El cálculo exacto da
            <span class="tabular">{{ calculado.exacto.toFixed(1) }} {{ sufijo }}</span>, ajustado hacia
            abajo para que la bolsa quede en un número redondo.
          </p>
          <button
            v-else-if="editado"
            class="mt-1 text-xs text-tostado-600 underline-offset-4 hover:underline"
            type="button"
            @click="tamanoEditado = null"
          >
            Volver a los {{ calculado.tamano }} {{ sufijo }} que calculé
          </button>

          <p v-if="!cuenta.sirve" class="mt-4 border-t border-arena-200 pt-4 text-sm text-piel-700">
            Con ese tamaño no sale ni una bolsa completa de lo que compraste.
          </p>

          <dl v-else class="mt-5 space-y-2.5 border-t border-arena-200 pt-4 text-sm">
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-piel-700">Te salen</dt>
              <dd class="tabular font-semibold text-cacao-900">
                {{ cuenta.bolsas }} {{ cuenta.bolsas === 1 ? "bolsa" : "bolsas" }}
              </dd>
            </div>
            <div v-if="cuenta.sobra > 0" class="flex items-baseline justify-between gap-3">
              <dt class="text-piel-700">Sobran</dt>
              <dd class="tabular text-tostado-600">{{ cuenta.sobra }} {{ sufijo }}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-piel-700">Cada bolsa te costó</dt>
              <dd class="tabular text-piel-800">{{ money(Math.round(cuenta.costoPorBolsa)) }}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-piel-700">Si vendes todo recaudas</dt>
              <dd class="tabular font-semibold text-cacao-900">{{ money(cuenta.recauda) }}</dd>
            </div>
            <div class="flex items-baseline justify-between gap-3">
              <dt class="text-piel-700">Ganancia</dt>
              <dd
                class="tabular font-semibold"
                :class="cuenta.gana >= 0 ? 'text-brote' : 'text-quemado'"
              >
                {{ money(cuenta.gana) }}
                <span class="text-xs font-normal">({{ Math.round(cuenta.margen) }}%)</span>
              </dd>
            </div>
          </dl>
        </div>

      </div>

      <!-- A partir de aquí dejas de estar en rojo: lo que sigue es ganancia. -->
      <div v-if="cuenta.sirve && cuenta.recuperaTodo" class="card mt-4 p-5">
        <p class="label mb-1">Para recuperar lo que pagaste</p>
        <p class="font-display text-lg leading-snug font-bold text-cacao-900">
          Vendiendo {{ cuenta.paraRecuperar }}
          {{ cuenta.paraRecuperar === 1 ? "bolsa" : "bolsas" }}
        </p>
        <p class="tabular mt-0.5 text-sm text-piel-700">
          {{ comoCompraste(cuenta.cantidadParaRecuperar) }}
        </p>
      </div>

      <div v-else-if="cuenta.sirve" class="card mt-4 p-5">
        <p class="font-display leading-snug font-bold text-quemado">No recuperas lo que pagaste</p>
        <p class="mt-1 text-sm text-piel-700">
          Vendiendo todo juntas {{ money(cuenta.recauda) }} y pagaste {{ money(form.costo) }}. Sube
          el precio por bolsa o revisa cuánto compraste.
        </p>
      </div>

    </aside>
  </div>
</template>
