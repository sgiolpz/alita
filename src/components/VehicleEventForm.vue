<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, useId, watch } from "vue";
import { api } from "../../convex/_generated/api";
import {
  CATEGORIAS,
  MAX_ITEMS,
  NOMBRE_DE_CLASE,
  NOMBRE_DE_TIPO,
  pautaCercana,
  proximaMantencion,
  type Categoria,
  type ClaseDeItem,
  type Item,
  type Tipo,
} from "../../convex/auto";
import { ACEPTA, preparar, subir } from "../lib/archivos";
import { useMutation } from "../lib/convex";
import { conMayusculaInicial, km, miles, money, todayKey } from "../lib/format";

export type Adjunto = { storageId: string; name: string; url: string | null; type: string };

export type Movimiento = {
  _id: string;
  kind: Tipo;
  category?: Categoria;
  day: string;
  km?: number;
  milestone?: number;
  description: string;
  provider?: string;
  items: Item[];
  amount: number;
  notes?: string;
  files: Adjunto[];
  // De la primera versión, antes de las líneas.
  parts?: string;
  supplies?: string;
  laborCost?: number;
  partsCost?: number;
};

/*
 * Un formulario para dos familias: lo que pasa por el taller (mantención o reparación)
 * y lo que se compra o se paga (con su categoría). En las dos, lo que se hizo o se
 * compró se anota línea por línea, cada una con su monto, como en Gastos.
 */
const props = defineProps<{
  vehiculo: { _id: string; interval: number; ultimoKm: number | null };
  grupo: "taller" | "compra";
  tipoInicial?: "mantencion" | "reparacion";
  movimiento?: Movimiento;
}>();
const emit = defineEmits<{ saved: [mensaje: string]; cerrar: [] }>();

const anotar = useMutation(api.vehicles.anotar);
const corregir = useMutation(api.vehicles.corregir);
const urlDeSubida = useMutation(api.vehicles.urlDeSubida);
const id = useId();

const m = props.movimiento;
const hoy = todayKey();
const taller = props.grupo === "taller";

const form = reactive({
  kind: (m?.kind ?? props.tipoInicial ?? (taller ? "mantencion" : "compra")) as Tipo,
  category: (m?.category ?? "") as Categoria | "",
  day: m?.day ?? hoy,
  km: (m?.km ?? "") as number | "",
  milestone: (m?.milestone ?? "") as number | "",
  description: m?.description ?? "",
  provider: m?.provider ?? "",
  // Los insumos escritos de corrido en la primera versión pasan a las observaciones.
  notes: [m?.notes, m?.supplies && !m.items.length ? `Insumos: ${m.supplies}` : ""]
    .filter(Boolean)
    .join(". "),
});

const esMantencion = computed(() => form.kind === "mantencion");

/** Las categorías agrupadas como se eligen: primero las compras, después los gastos. */
const grupos = computed(() =>
  (["compra", "gasto"] as const).map((tipo) => ({
    tipo,
    nombre: tipo === "compra" ? "Compras" : "Otros gastos",
    opciones: (Object.keys(CATEGORIAS) as Categoria[]).filter((c) => CATEGORIAS[c].tipo === tipo),
  })),
);

// En una compra, la categoría decide si es una compra o un gasto.
watch(
  () => form.category,
  (categoria) => {
    if (!taller && categoria) form.kind = CATEGORIAS[categoria].tipo;
  },
);

/*
 * La pauta se sugiere sola a partir del kilometraje: 73.000 km es la de los 70.000.
 * Si alguien la escribe a mano, se respeta y deja de seguir al kilometraje.
 */
const pautaAMano = ref(m?.milestone !== undefined);
watch(
  () => form.km,
  (valor) => {
    if (!esMantencion.value || pautaAMano.value) return;
    form.milestone =
      valor === "" || Number(valor) <= 0 ? "" : pautaCercana(Number(valor), props.vehiculo.interval);
  },
);

const numero = (valor: number | "") => (valor === "" ? undefined : Number(valor));

/** Cómo quedaría la próxima con lo que se está escribiendo. */
const proxima = computed(() => {
  const kmHecho = numero(form.km);
  if (!esMantencion.value || kmHecho === undefined) return null;
  return proximaMantencion({ km: kmHecho, milestone: numero(form.milestone) }, props.vehiculo.interval);
});

// ---------------------------- Las líneas ----------------------------

type Linea = Item & { clave: number };
let siguiente = 0;
const conClave = (item: Item): Linea => ({ ...item, clave: siguiente++ });

/** Un movimiento de la primera versión trae costos sueltos: se vuelven líneas. */
function lineasDe(mov: Movimiento | undefined): Linea[] {
  if (!mov) return [];
  if (mov.items.length) return mov.items.map(conClave);

  const viejas: Item[] = [];
  if (mov.laborCost !== undefined) {
    viejas.push({ type: "obra", description: "Mano de obra", amount: mov.laborCost });
  }
  if (mov.partsCost !== undefined) {
    viejas.push({ type: "repuesto", description: mov.parts || "Repuestos e insumos", amount: mov.partsCost });
  }
  if (!viejas.length) {
    viejas.push({
      type: taller ? "obra" : undefined,
      description: mov.description || NOMBRE_DE_TIPO[mov.kind],
      amount: mov.amount,
    });
  }
  return viejas.map(conClave);
}

const lineas = ref<Linea[]>(lineasDe(m));
const nueva = reactive({
  type: "obra" as ClaseDeItem,
  description: "",
  amount: "" as number | "",
});
const textoLinea = ref<HTMLInputElement | null>(null);
const errorLinea = ref<string | null>(null);

const escribiendo = computed(() => nueva.description.trim() !== "" || nueva.amount !== "");

/** Pasa lo que está en la fila de escritura a la lista. Devuelve si se pudo. */
function agregarLinea() {
  errorLinea.value = null;
  const texto = conMayusculaInicial(nueva.description);
  const monto = Math.round(Number(nueva.amount));
  if (!texto) {
    errorLinea.value = taller ? "Escribe qué se hizo." : "Escribe qué se compró.";
    return false;
  }
  if (nueva.amount === "" || !Number.isFinite(monto) || monto < 0) {
    errorLinea.value = "Escribe cuánto costó esa línea.";
    return false;
  }
  if (lineas.value.length >= MAX_ITEMS) {
    errorLinea.value = `Un movimiento lleva hasta ${MAX_ITEMS} líneas.`;
    return false;
  }

  lineas.value.push(
    conClave({ type: taller ? nueva.type : undefined, description: texto, amount: monto }),
  );
  // La clase se queda puesta: los repuestos suelen venir varios seguidos.
  nueva.description = "";
  nueva.amount = "";
  textoLinea.value?.focus();
  return true;
}

/** Vuelve una línea a la fila de escritura para corregirla. */
async function editarLinea(linea: Linea) {
  if (escribiendo.value && !agregarLinea()) return;
  lineas.value = lineas.value.filter((l) => l.clave !== linea.clave);
  nueva.type = linea.type ?? "obra";
  nueva.description = linea.description;
  nueva.amount = linea.amount;
  await nextTick();
  textoLinea.value?.focus();
}

function quitarLinea(linea: Linea) {
  lineas.value = lineas.value.filter((l) => l.clave !== linea.clave);
}

const total = computed(() => lineas.value.reduce((n, l) => n + l.amount, 0));

/** En el taller, cuánto fue mano de obra, cuánto repuestos y cuánto insumos. */
const porClase = computed(() =>
  (["obra", "repuesto", "insumo"] as const)
    .map((clase) => ({
      clase,
      monto: lineas.value.filter((l) => l.type === clase).reduce((n, l) => n + l.amount, 0),
      cuantas: lineas.value.filter((l) => l.type === clase).length,
    }))
    .filter((fila) => fila.cuantas > 0),
);

const TONO_CLASE: Record<ClaseDeItem, string> = {
  obra: "bg-tostado-500/15 text-tostado-600",
  repuesto: "bg-brote/15 text-brote",
  insumo: "bg-piel-700/12 text-piel-800",
};

const ejemplo = computed(() => {
  if (!taller) return "Bencina 95";
  if (esMantencion.value) {
    return nueva.type === "obra" ? "Cambio de aceite" : nueva.type === "repuesto" ? "Filtro de aceite" : "Aceite 5W-30, 4 L";
  }
  return nueva.type === "obra" ? "Cambio de embrague" : nueva.type === "repuesto" ? "Kit de embrague" : "Líquido de frenos";
});

// ---------------------------- Fotos y comprobantes ----------------------------

type Pendiente = { clave: string; name: string; type: string; file?: File; storageId?: string; url: string | null };

const adjuntos = ref<Pendiente[]>(
  (m?.files ?? []).map((a) => ({ clave: a.storageId, name: a.name, type: a.type, storageId: a.storageId, url: a.url })),
);
const selector = ref<HTMLInputElement | null>(null);

function agregarArchivos(evento: Event) {
  const entrada = evento.target as HTMLInputElement;
  for (const file of Array.from(entrada.files ?? [])) {
    adjuntos.value.push({
      clave: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
      name: file.name,
      type: file.type,
      file,
      // La vista previa vive en el navegador hasta que se guarde.
      url: file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    });
  }
  entrada.value = "";
}

function quitar(clave: string) {
  const adjunto = adjuntos.value.find((a) => a.clave === clave);
  if (adjunto?.file && adjunto.url) URL.revokeObjectURL(adjunto.url);
  adjuntos.value = adjuntos.value.filter((a) => a.clave !== clave);
}

onUnmounted(() => {
  for (const a of adjuntos.value) if (a.file && a.url) URL.revokeObjectURL(a.url);
});

/** Sube lo que falte y devuelve la lista como la guarda el servidor. */
async function subirAdjuntos() {
  const listos: { storageId: string; name: string }[] = [];
  for (const adjunto of adjuntos.value) {
    if (!adjunto.storageId && adjunto.file) {
      const preparado = await preparar(adjunto.file);
      const destino = await urlDeSubida.run({});
      if (!destino) throw new Error(urlDeSubida.error.value ?? "No se pudo subir el archivo.");
      // Queda anotado: si algo falla después, no se vuelve a subir al reintentar.
      adjunto.storageId = await subir(destino, preparado);
    }
    if (adjunto.storageId) listos.push({ storageId: adjunto.storageId, name: adjunto.name });
  }
  return listos;
}

// ---------------------------- Guardar ----------------------------

const error = ref<string | null>(null);
const enviando = ref(false);

async function guardar() {
  error.value = null;
  // Lo que quedó escrito en la fila sin apretar Agregar también cuenta.
  if (escribiendo.value && !agregarLinea()) return;

  if (!taller && !form.category) {
    error.value = "Elige una categoría.";
    return;
  }
  if (esMantencion.value && form.km === "") {
    error.value = "Anota el kilometraje de la mantención: de ahí sale la próxima.";
    return;
  }
  if (!lineas.value.length) {
    error.value = "Agrega al menos una línea con lo que se hizo o se compró.";
    return;
  }

  enviando.value = true;
  try {
    const files = await subirAdjuntos();
    const datos = {
      kind: form.kind,
      category: taller || !form.category ? undefined : form.category,
      day: form.day,
      km: numero(form.km),
      milestone: esMantencion.value ? numero(form.milestone) : undefined,
      description: form.description,
      provider: form.provider,
      items: lineas.value.map(({ type, description, amount }) => ({ type, description, amount })),
      notes: form.notes,
      files: files as never,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
    };

    if (props.movimiento) {
      await corregir.run({ eventId: props.movimiento._id as never, ...datos });
      if (corregir.error.value) {
        error.value = corregir.error.value;
        return;
      }
      emit("saved", "Movimiento corregido.");
    } else {
      const nuevo = await anotar.run({ vehicleId: props.vehiculo._id as never, ...datos });
      if (nuevo === undefined) {
        error.value = anotar.error.value;
        return;
      }
      emit("saved", `${NOMBRE_DE_TIPO[form.kind]} por ${money(total.value)} quedó en el historial.`);
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : "No se pudo guardar.";
  } finally {
    enviando.value = false;
  }
}
</script>

<template>
  <form class="card p-5" @submit.prevent="guardar">
    <div class="flex flex-wrap items-center gap-3">
      <h3 class="font-display text-lg font-bold text-cacao-900">
        {{ movimiento ? "Corregir" : "Anotar" }}
        {{ taller ? NOMBRE_DE_TIPO[form.kind].toLowerCase() : "compra o gasto" }}
      </h3>

      <!-- Mantención y reparación comparten formulario: se cambia de una a otra sin perder lo escrito. -->
      <div
        v-if="taller"
        class="flex rounded-xl border border-arena-300 bg-arena-50 p-0.5"
        role="group"
        aria-label="Qué se hizo"
      >
        <button
          v-for="tipo in (['mantencion', 'reparacion'] as const)"
          :key="tipo"
          type="button"
          class="rounded-lg px-3 py-2 text-sm font-semibold transition"
          :class="form.kind === tipo ? 'bg-cacao-900 text-arena-100' : 'text-piel-700 hover:bg-arena-100'"
          :aria-pressed="form.kind === tipo"
          @click="form.kind = tipo"
        >
          {{ NOMBRE_DE_TIPO[tipo] }}
        </button>
      </div>
    </div>

    <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div v-if="!taller" class="sm:col-span-2 lg:col-span-1">
        <label class="label" :for="`${id}-categoria`">Categoría</label>
        <select :id="`${id}-categoria`" v-model="form.category" class="field" required>
          <option value="" disabled>Elige una</option>
          <optgroup v-for="g in grupos" :key="g.tipo" :label="g.nombre">
            <option v-for="c in g.opciones" :key="c" :value="c">{{ CATEGORIAS[c].nombre }}</option>
          </optgroup>
        </select>
      </div>

      <div>
        <label class="label" :for="`${id}-dia`">Fecha</label>
        <input :id="`${id}-dia`" v-model="form.day" class="field" type="date" :max="hoy" required />
      </div>

      <div>
        <label class="label" :for="`${id}-km`">
          Kilometraje{{ esMantencion ? "" : " (opcional)" }}
        </label>
        <input
          :id="`${id}-km`"
          v-model="form.km"
          class="field tabular"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          :placeholder="vehiculo.ultimoKm !== null ? miles(vehiculo.ultimoKm) : '73000'"
          :required="esMantencion"
        />
      </div>

      <div v-if="esMantencion">
        <label class="label" :for="`${id}-pauta`">Pauta (mantención de los)</label>
        <input
          :id="`${id}-pauta`"
          v-model="form.milestone"
          class="field tabular"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          placeholder="70000"
          @input="pautaAMano = true"
        />
      </div>

      <div>
        <label class="label" :for="`${id}-proveedor`">{{ taller ? "Taller" : "Proveedor" }}</label>
        <input
          :id="`${id}-proveedor`"
          v-model="form.provider"
          class="field"
          :placeholder="taller ? 'Opcional' : 'Servicentro, tienda… (opcional)'"
          autocomplete="off"
        />
      </div>

      <div v-if="!esMantencion" class="sm:col-span-2" :class="taller ? 'lg:col-span-1' : 'lg:col-span-4'">
        <label class="label" :for="`${id}-resumen`">Resumen</label>
        <input
          :id="`${id}-resumen`"
          v-model="form.description"
          class="field"
          :placeholder="taller ? 'Embrague (opcional)' : 'Compra en Autoplanet (opcional)'"
          autocomplete="off"
          autocapitalize="sentences"
        />
      </div>
    </div>

    <!-- ================= Línea por línea, como en Gastos ================= -->
    <div class="mt-5 rounded-xl border border-arena-200 bg-arena-50 p-3">
      <p class="label">{{ taller ? "Lo que se hizo" : "Lo que se compró" }}</p>

      <div class="flex flex-wrap items-end gap-2">
        <div v-if="taller" class="w-36">
          <label class="sr-only" :for="`${id}-clase`">De qué es</label>
          <select :id="`${id}-clase`" v-model="nueva.type" class="field">
            <option v-for="(nombre, clase) in NOMBRE_DE_CLASE" :key="clase" :value="clase">{{ nombre }}</option>
          </select>
        </div>
        <div class="min-w-0 flex-1 basis-44">
          <label class="sr-only" :for="`${id}-linea`">{{ taller ? "Qué se hizo" : "Qué se compró" }}</label>
          <input
            :id="`${id}-linea`"
            ref="textoLinea"
            v-model="nueva.description"
            class="field"
            :placeholder="ejemplo"
            autocomplete="off"
            autocapitalize="sentences"
            @keydown.enter.prevent="agregarLinea"
          />
        </div>
        <div class="w-32">
          <label class="sr-only" :for="`${id}-monto`">Monto</label>
          <input
            :id="`${id}-monto`"
            v-model="nueva.amount"
            class="field tabular"
            type="number"
            min="0"
            step="1"
            inputmode="numeric"
            placeholder="Monto"
            @keydown.enter.prevent="agregarLinea"
          />
        </div>
        <button class="btn-ghost" type="button" @click="agregarLinea">Agregar</button>
      </div>
      <p v-if="errorLinea" class="mt-2 text-sm text-quemado">{{ errorLinea }}</p>

      <ul v-if="lineas.length" class="mt-3 divide-y divide-arena-200 rounded-xl border border-arena-200 bg-hueso">
        <li v-for="linea in lineas" :key="linea.clave" class="flex items-baseline gap-2 px-3 py-2">
          <span v-if="linea.type" class="chip shrink-0" :class="TONO_CLASE[linea.type]">
            {{ NOMBRE_DE_CLASE[linea.type] }}
          </span>
          <span class="min-w-0 flex-1 truncate text-sm text-cacao-900">{{ linea.description }}</span>
          <span class="tabular shrink-0 text-sm font-semibold text-piel-800">{{ money(linea.amount) }}</span>
          <span class="flex shrink-0 gap-1">
            <button class="btn-link" type="button" @click="editarLinea(linea)">Editar</button>
            <button class="btn-link hover:text-quemado" type="button" @click="quitarLinea(linea)">Quitar</button>
          </span>
        </li>
      </ul>
      <p v-else class="mt-3 text-xs text-piel-700">
        Escribe cada cosa con su monto y apreta Agregar (o Enter). El total es la suma.
      </p>

      <div v-if="lineas.length" class="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1">
        <p v-if="taller" class="text-xs text-piel-700">
          <template v-for="(fila, i) in porClase" :key="fila.clase">
            <template v-if="i > 0"> · </template>
            {{ NOMBRE_DE_CLASE[fila.clase] }} <span class="tabular font-semibold">{{ money(fila.monto) }}</span>
          </template>
        </p>
        <p class="ml-auto text-sm text-piel-800">
          Total <span class="tabular text-lg font-semibold text-cacao-900">{{ money(total) }}</span>
        </p>
      </div>
    </div>

    <div class="mt-4">
      <label class="label" :for="`${id}-obs`">Observaciones</label>
      <input :id="`${id}-obs`" v-model="form.notes" class="field" placeholder="Opcional" autocomplete="off" />
    </div>

    <!-- Fotos del trabajo o de la boleta. -->
    <div class="mt-4">
      <p class="label">{{ taller ? "Fotos y comprobantes" : "Comprobantes" }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <div
          v-for="adjunto in adjuntos"
          :key="adjunto.clave"
          class="flex items-center gap-2 rounded-xl border border-arena-300 bg-arena-50 py-1 pr-1 pl-1"
        >
          <img
            v-if="adjunto.url && adjunto.type.startsWith('image/')"
            :src="adjunto.url"
            alt=""
            class="h-10 w-10 rounded-lg object-cover"
          />
          <span v-else class="chip chip-dato ml-1">PDF</span>
          <span class="max-w-36 truncate text-xs text-piel-800">{{ adjunto.name }}</span>
          <button class="btn-link hover:text-quemado" type="button" :aria-label="`Quitar ${adjunto.name}`" @click="quitar(adjunto.clave)">
            Quitar
          </button>
        </div>

        <button class="btn-ghost text-sm" type="button" @click="selector?.click()">Adjuntar</button>
        <input ref="selector" class="hidden" type="file" :accept="ACEPTA" multiple @change="agregarArchivos" />
      </div>
    </div>

    <p v-if="proxima" class="mt-4 text-sm text-piel-800">
      La próxima mantención quedará a los <span class="tabular font-semibold">{{ km(proxima.km) }}</span>
      <template v-if="proxima.pauta">
        (pauta de los <span class="tabular">{{ miles(proxima.pauta) }}</span>)</template>.
    </p>

    <div class="mt-5 flex flex-wrap gap-2">
      <button class="btn-primary" type="submit" :disabled="enviando">
        {{ enviando ? "Guardando…" : movimiento ? "Guardar cambios" : "Anotar" }}
      </button>
      <button class="btn-ghost" type="button" :disabled="enviando" @click="emit('cerrar')">Cancelar</button>
    </div>
    <p v-if="error" class="mt-3 text-sm text-quemado">{{ error }}</p>
  </form>
</template>
