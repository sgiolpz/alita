<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, useId, watch } from "vue";
import { api } from "../../convex/_generated/api";
import {
  CATEGORIAS,
  NOMBRE_DE_TIPO,
  pautaCercana,
  proximaMantencion,
  type Categoria,
  type Tipo,
} from "../../convex/auto";
import { ACEPTA, preparar, subir } from "../lib/archivos";
import { useMutation } from "../lib/convex";
import { km, miles, money, todayKey } from "../lib/format";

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
  parts?: string;
  supplies?: string;
  laborCost?: number;
  partsCost?: number;
  amount: number;
  notes?: string;
  files: Adjunto[];
};

/*
 * Un formulario para dos familias: lo que pasa por el taller (mantención o reparación,
 * con su desglose de costos) y lo que se compra o se paga (con su categoría).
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
const texto = (n: number | undefined) => (n === undefined ? "" : n) as number | "";

const form = reactive({
  kind: (m?.kind ?? props.tipoInicial ?? (props.grupo === "taller" ? "mantencion" : "compra")) as Tipo,
  category: (m?.category ?? "") as Categoria | "",
  day: m?.day ?? hoy,
  km: texto(m?.km),
  milestone: texto(m?.milestone),
  description: m?.description ?? "",
  provider: m?.provider ?? "",
  parts: m?.parts ?? "",
  supplies: m?.supplies ?? "",
  laborCost: texto(m?.laborCost),
  partsCost: texto(m?.partsCost),
  // Con desglose el total se calcula; sin él, se escribe.
  amount: texto(m && m.laborCost === undefined && m.partsCost === undefined ? m.amount : undefined),
  notes: m?.notes ?? "",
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
    if (props.grupo === "compra" && categoria) form.kind = CATEGORIAS[categoria].tipo;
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
    form.milestone = valor === "" || Number(valor) <= 0 ? "" : pautaCercana(Number(valor), props.vehiculo.interval);
  },
);

const numero = (valor: number | "") => (valor === "" ? undefined : Number(valor));

const conDesglose = computed(() => form.laborCost !== "" || form.partsCost !== "");
const total = computed(() =>
  conDesglose.value
    ? (numero(form.laborCost) ?? 0) + (numero(form.partsCost) ?? 0)
    : (numero(form.amount) ?? 0),
);

/** Cómo quedaría la próxima con lo que se está escribiendo. */
const proxima = computed(() => {
  const kmHecho = numero(form.km);
  if (!esMantencion.value || kmHecho === undefined) return null;
  return proximaMantencion({ km: kmHecho, milestone: numero(form.milestone) }, props.vehiculo.interval);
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
  if (props.grupo === "compra" && !form.category) {
    error.value = "Elige una categoría.";
    return;
  }
  if (esMantencion.value && form.km === "") {
    error.value = "Anota el kilometraje de la mantención: de ahí sale la próxima.";
    return;
  }
  if (!esMantencion.value && !form.description.trim()) {
    error.value = props.grupo === "taller" ? "Escribe qué se reparó." : "Escribe qué se compró o en qué se gastó.";
    return;
  }
  if (!conDesglose.value && form.amount === "") {
    error.value = "Anota cuánto costó.";
    return;
  }

  enviando.value = true;
  try {
    const files = await subirAdjuntos();
    const taller = props.grupo === "taller";
    const datos = {
      kind: form.kind,
      category: taller || !form.category ? undefined : form.category,
      day: form.day,
      km: numero(form.km),
      milestone: esMantencion.value ? numero(form.milestone) : undefined,
      description: form.description,
      provider: form.provider,
      parts: taller ? form.parts : undefined,
      supplies: esMantencion.value ? form.supplies : undefined,
      laborCost: taller ? numero(form.laborCost) : undefined,
      partsCost: taller ? numero(form.partsCost) : undefined,
      amount: conDesglose.value ? undefined : numero(form.amount),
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
        {{ grupo === "taller" ? NOMBRE_DE_TIPO[form.kind].toLowerCase() : "compra o gasto" }}
      </h3>

      <!-- Mantención y reparación comparten formulario: se cambia de una a otra sin perder lo escrito. -->
      <div
        v-if="grupo === 'taller'"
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
      <div v-if="grupo === 'compra'" class="sm:col-span-2 lg:col-span-1">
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

      <div :class="grupo === 'compra' ? '' : 'sm:col-span-2 lg:col-span-1'">
        <label class="label" :for="`${id}-proveedor`">{{ grupo === "taller" ? "Taller" : "Proveedor" }}</label>
        <input
          :id="`${id}-proveedor`"
          v-model="form.provider"
          class="field"
          :placeholder="grupo === 'taller' ? 'Opcional' : 'Servicentro, tienda… (opcional)'"
          autocomplete="off"
        />
      </div>

      <div class="sm:col-span-2" :class="grupo === 'taller' ? 'lg:col-span-4' : 'lg:col-span-3'">
        <label class="label" :for="`${id}-desc`">
          {{
            esMantencion
              ? "Trabajos efectuados"
              : grupo === "taller"
                ? "Qué se reparó"
                : "Qué se compró o en qué se gastó"
          }}
        </label>
        <textarea
          v-if="grupo === 'taller'"
          :id="`${id}-desc`"
          v-model="form.description"
          class="field min-h-20"
          :placeholder="esMantencion ? 'Cambio de aceite y filtros, revisión de frenos… (opcional)' : 'Embrague, alternador…'"
          autocapitalize="sentences"
        ></textarea>
        <input
          v-else
          :id="`${id}-desc`"
          v-model="form.description"
          class="field"
          placeholder="Bencina 95, 4 neumáticos…"
          autocomplete="off"
          autocapitalize="sentences"
        />
      </div>

      <template v-if="grupo === 'taller'">
        <div class="sm:col-span-2">
          <label class="label" :for="`${id}-repuestos`">Repuestos utilizados</label>
          <textarea
            :id="`${id}-repuestos`"
            v-model="form.parts"
            class="field min-h-16"
            placeholder="Filtro de aceite, filtro de aire… (opcional)"
          ></textarea>
        </div>
        <div v-if="esMantencion" class="sm:col-span-2">
          <label class="label" :for="`${id}-insumos`">Aceite y otros insumos</label>
          <textarea
            :id="`${id}-insumos`"
            v-model="form.supplies"
            class="field min-h-16"
            placeholder="4 L de aceite 5W-30, refrigerante… (opcional)"
          ></textarea>
        </div>

        <div>
          <label class="label" :for="`${id}-obra`">Mano de obra</label>
          <input
            :id="`${id}-obra`"
            v-model="form.laborCost"
            class="field tabular"
            type="number"
            min="0"
            step="1"
            inputmode="numeric"
            placeholder="Opcional"
          />
        </div>
        <div>
          <label class="label" :for="`${id}-piezas`">Repuestos e insumos</label>
          <input
            :id="`${id}-piezas`"
            v-model="form.partsCost"
            class="field tabular"
            type="number"
            min="0"
            step="1"
            inputmode="numeric"
            placeholder="Opcional"
          />
        </div>
      </template>

      <div>
        <label class="label" :for="`${id}-total`">{{ grupo === "taller" ? "Costo total" : "Monto" }}</label>
        <!-- Con desglose, el total no se escribe: es la suma, y así nunca dice otra cosa. -->
        <p
          v-if="conDesglose"
          :id="`${id}-total`"
          class="field tabular border-dashed bg-arena-50 font-semibold"
        >
          {{ money(total) }}
        </p>
        <input
          v-else
          :id="`${id}-total`"
          v-model="form.amount"
          class="field tabular"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          placeholder="0"
        />
      </div>

      <div class="sm:col-span-2" :class="grupo === 'taller' ? 'lg:col-span-1' : 'lg:col-span-4'">
        <label class="label" :for="`${id}-obs`">Observaciones</label>
        <input :id="`${id}-obs`" v-model="form.notes" class="field" placeholder="Opcional" autocomplete="off" />
      </div>
    </div>

    <!-- Fotos del trabajo o de la boleta. -->
    <div class="mt-4">
      <p class="label">{{ grupo === "taller" ? "Fotos y comprobantes" : "Comprobantes" }}</p>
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
