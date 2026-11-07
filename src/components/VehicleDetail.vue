<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { CATEGORIAS, NOMBRE_DE_CLASE, NOMBRE_DE_TIPO, type Tipo } from "../../convex/auto";
import { useMutation, useQuery } from "../lib/convex";
import { dayWithYear, km, miles, money, plural, shortDayLabel, todayKey } from "../lib/format";
import VehicleEventForm, { type Movimiento } from "./VehicleEventForm.vue";
import VehicleForm, { type VehiculoEditable } from "./VehicleForm.vue";

type Vehiculo = VehiculoEditable & {
  active: boolean;
  ultimoKm: number | null;
  ultima: { day: string; km: number; milestone?: number } | null;
  proxima: { km: number; pauta?: number } | null;
  total: number;
  cuantos: number;
};

const props = defineProps<{ vehicleId: string }>();
const emit = defineEmits<{ volver: []; toast: [mensaje: string] }>();

const consulta = useQuery(api.vehicles.detalle, () => ({ vehicleId: props.vehicleId as never }));
const datos = computed(
  () =>
    consulta.data.value as
      | { vehiculo: Vehiculo; movimientos: Movimiento[] }
      | null
      | undefined,
);
const vehiculo = computed(() => datos.value?.vehiculo);
const movimientos = computed(() => datos.value?.movimientos ?? []);

const borrarMovimiento = useMutation(api.vehicles.borrarMovimiento);
const archivar = useMutation(api.vehicles.archivarVehiculo);
const eliminar = useMutation(api.vehicles.eliminarVehiculo);

const TONOS: Record<Tipo, string> = {
  mantencion: "bg-brote/15 text-brote",
  reparacion: "bg-quemado/12 text-quemado",
  compra: "bg-tostado-500/15 text-tostado-600",
  gasto: "bg-piel-700/12 text-piel-800",
};

const PLURALES: Record<Tipo, string> = {
  mantencion: "Mantenciones",
  reparacion: "Reparaciones",
  compra: "Compras",
  gasto: "Otros gastos",
};
const TIPOS: Tipo[] = ["mantencion", "reparacion", "compra", "gasto"];

/** Cómo se nombra un movimiento en su fila: su resumen, o lo que dicen sus líneas. */
function titulo(mov: Movimiento) {
  if (mov.kind === "mantencion") {
    return mov.milestone !== undefined
      ? `Mantención de los ${miles(mov.milestone)} km`
      : `Mantención a los ${km(mov.km ?? 0)}`;
  }
  return mov.description || mov.items.map((item) => item.description).join(", ");
}

/** En el taller, cuánto fue mano de obra, cuánto repuestos y cuánto insumos. */
function porClase(mov: Movimiento) {
  return (["obra", "repuesto", "insumo"] as const)
    .map((clase) => ({
      clase,
      monto: mov.items.filter((i) => i.type === clase).reduce((n, i) => n + i.amount, 0),
      hay: mov.items.some((i) => i.type === clase),
    }))
    .filter((fila) => fila.hay);
}

/** Lo que acompaña al título: dónde, a qué kilometraje y en qué categoría. */
function detalleCorto(mov: Movimiento) {
  const partes: string[] = [];
  if (mov.category) partes.push(CATEGORIAS[mov.category].nombre);
  if (mov.km !== undefined && !(mov.kind === "mantencion" && mov.milestone === undefined)) {
    partes.push(km(mov.km));
  }
  if (mov.provider) partes.push(mov.provider);
  return partes.join(" · ");
}

// ---------------------------- Formularios ----------------------------

type Formulario = {
  grupo: "taller" | "compra";
  tipoInicial?: "mantencion" | "reparacion";
  movimiento?: Movimiento;
};
const formulario = ref<Formulario | null>(null);
const editandoVehiculo = ref(false);
const arriba = ref<HTMLElement | null>(null);

async function abrir(nuevo: Formulario) {
  editandoVehiculo.value = false;
  formulario.value = nuevo;
  // El formulario aparece arriba: si se corrige algo de más abajo, hay que ir a verlo.
  await nextTick();
  arriba.value?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function corregir(mov: Movimiento) {
  abrir({
    grupo: mov.kind === "mantencion" || mov.kind === "reparacion" ? "taller" : "compra",
    movimiento: mov,
  });
}

function listo(mensaje: string) {
  formulario.value = null;
  editandoVehiculo.value = false;
  emit("toast", mensaje);
}

// ---------------------------- Período ----------------------------

const hoy = todayKey();
const desde = ref(`${hoy.slice(0, 4)}-01-01`);
const hasta = ref(hoy);

function ultimosMeses(meses: number) {
  const inicio = new Date();
  inicio.setMonth(inicio.getMonth() - meses);
  inicio.setDate(inicio.getDate() + 1);
  desde.value = new Date(inicio.getTime() - inicio.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  hasta.value = hoy;
}

function todoElTiempo() {
  desde.value = movimientos.value.at(-1)?.day ?? hoy;
  hasta.value = hoy;
}

const delPeriodo = computed(() =>
  movimientos.value.filter((m) => m.day >= desde.value && m.day <= hasta.value),
);
const totalPeriodo = computed(() => delPeriodo.value.reduce((n, m) => n + m.amount, 0));
const porTipo = computed(() =>
  TIPOS.map((tipo) => ({
    tipo,
    monto: delPeriodo.value.filter((m) => m.kind === tipo).reduce((n, m) => n + m.amount, 0),
  })),
);

// ---------------------------- Historial ----------------------------

const filtro = ref<"todo" | Tipo>("todo");
const abierto = ref<string | null>(null);
const porBorrar = ref<string | null>(null);

/** El historial por año, del más nuevo al más viejo, cada uno con lo que se gastó. */
const porAno = computed(() => {
  const anos = new Map<string, Movimiento[]>();
  for (const mov of movimientos.value) {
    if (filtro.value !== "todo" && mov.kind !== filtro.value) continue;
    const ano = mov.day.slice(0, 4);
    const lista = anos.get(ano);
    if (lista) lista.push(mov);
    else anos.set(ano, [mov]);
  }
  return [...anos].map(([ano, lista]) => ({
    ano,
    lista,
    total: lista.reduce((n, m) => n + m.amount, 0),
  }));
});

async function borrar(mov: Movimiento) {
  await borrarMovimiento.run({ eventId: mov._id as never });
  if (borrarMovimiento.error.value) return;
  porBorrar.value = null;
  abierto.value = null;
  emit("toast", `${titulo(mov) || NOMBRE_DE_TIPO[mov.kind]} salió del historial.`);
}

// ---------------------------- El vehículo ----------------------------

const confirmando = ref<"archivar" | "eliminar" | null>(null);

async function cambiarArchivo() {
  if (!vehiculo.value) return;
  const activo = !vehiculo.value.active;
  await archivar.run({ vehicleId: props.vehicleId as never, active: activo });
  if (archivar.error.value) return;
  confirmando.value = null;
  emit("toast", activo ? "El vehículo volvió al panel." : "Vehículo archivado. Su historia queda guardada.");
  if (!activo) emit("volver");
}

async function borrarVehiculo() {
  await eliminar.run({ vehicleId: props.vehicleId as never });
  if (eliminar.error.value) return;
  emit("toast", "Vehículo eliminado.");
  emit("volver");
}
</script>

<template>
  <div class="space-y-6">
    <button class="btn-link -ml-2" type="button" @click="emit('volver')">‹ Vehículos</button>

    <p v-if="datos === null" class="card p-5 text-piel-700">Ese vehículo ya no existe.</p>
    <p v-else-if="!vehiculo" class="text-piel-700">Cargando…</p>

    <template v-else>
      <!-- ================= Ficha ================= -->
      <section ref="arriba" class="scroll-mt-4">
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="font-display text-2xl font-bold text-cacao-900">
            {{ vehiculo.brand }} {{ vehiculo.model }}
            <span class="tabular font-semibold text-piel-700">{{ vehiculo.year }}</span>
          </h2>
          <span class="chip chip-dato tabular">{{ vehiculo.plate }}</span>
          <span v-if="!vehiculo.active" class="chip bg-piel-700/12 text-piel-800">Archivado</span>
        </div>
        <p
          v-if="vehiculo.color || vehiculo.vin || vehiculo.notes"
          class="mt-1 text-sm text-piel-700"
        >
          <template v-if="vehiculo.color">{{ vehiculo.color }}</template>
          <template v-if="vehiculo.color && vehiculo.vin"> · </template>
          <template v-if="vehiculo.vin">VIN <span class="tabular">{{ vehiculo.vin }}</span></template>
          <template v-if="(vehiculo.color || vehiculo.vin) && vehiculo.notes"> · </template>
          <template v-if="vehiculo.notes">{{ vehiculo.notes }}</template>
        </p>

        <div class="mt-3 flex flex-wrap gap-2">
          <button class="btn-primary text-sm" type="button" @click="abrir({ grupo: 'taller', tipoInicial: 'mantencion' })">
            Anotar mantención
          </button>
          <button class="btn-ghost text-sm" type="button" @click="abrir({ grupo: 'taller', tipoInicial: 'reparacion' })">
            Anotar reparación
          </button>
          <button class="btn-ghost text-sm" type="button" @click="abrir({ grupo: 'compra' })">
            Anotar compra o gasto
          </button>
          <button
            class="btn-link"
            type="button"
            @click="editandoVehiculo = !editandoVehiculo; formulario = null"
          >
            {{ editandoVehiculo ? "Cerrar" : "Editar datos" }}
          </button>
          <button class="btn-link" type="button" @click="confirmando = 'archivar'">
            {{ vehiculo.active ? "Archivar" : "Volver al panel" }}
          </button>
          <button
            v-if="vehiculo.cuantos === 0"
            class="btn-link hover:text-quemado"
            type="button"
            @click="confirmando = 'eliminar'"
          >
            Eliminar
          </button>
        </div>

        <div v-if="confirmando" class="card mt-3 p-4">
          <p class="text-sm text-piel-800">
            <template v-if="confirmando === 'eliminar'">
              ¿Eliminar <strong>{{ vehiculo.brand }} {{ vehiculo.model }}</strong>? No tiene nada anotado,
              así que no se pierde historia.
            </template>
            <template v-else-if="vehiculo.active">
              ¿Archivar <strong>{{ vehiculo.brand }} {{ vehiculo.model }}</strong>? Sale del panel, pero su
              historia queda guardada y se puede traer de vuelta.
            </template>
            <template v-else>¿Traer de vuelta este vehículo al panel?</template>
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              class="btn-primary"
              type="button"
              :disabled="archivar.pending.value || eliminar.pending.value"
              @click="confirmando === 'eliminar' ? borrarVehiculo() : cambiarArchivo()"
            >
              Sí
            </button>
            <button class="btn-ghost" type="button" @click="confirmando = null">Mejor no</button>
          </div>
          <p v-if="archivar.error.value || eliminar.error.value" class="mt-2 text-sm text-quemado">
            {{ archivar.error.value ?? eliminar.error.value }}
          </p>
        </div>

        <VehicleForm
          v-if="editandoVehiculo"
          class="mt-4"
          :vehiculo="vehiculo"
          @saved="(_, mensaje) => listo(mensaje)"
          @cerrar="editandoVehiculo = false"
        />

        <!-- La clave lo arma de nuevo al pasar de un movimiento a otro. -->
        <VehicleEventForm
          v-if="formulario"
          :key="formulario.movimiento?._id ?? `${formulario.grupo}-${formulario.tipoInicial ?? ''}`"
          class="mt-4"
          :vehiculo="vehiculo"
          :grupo="formulario.grupo"
          :tipo-inicial="formulario.tipoInicial"
          :movimiento="formulario.movimiento"
          @saved="listo"
          @cerrar="formulario = null"
        />
      </section>

      <!-- ================= Lo principal, de una mirada ================= -->
      <section class="stats">
        <div class="card px-4 py-3">
          <p class="label mb-1">Kilometraje</p>
          <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
            {{ vehiculo.ultimoKm !== null ? miles(vehiculo.ultimoKm) : "—" }}
          </p>
          <p class="mt-1 truncate text-xs text-piel-700">último anotado</p>
        </div>

        <div class="card px-4 py-3">
          <p class="label mb-1">Última mantención</p>
          <p class="tabular text-2xl leading-none font-semibold text-cacao-900">
            {{ vehiculo.ultima ? miles(vehiculo.ultima.km) : "—" }}
          </p>
          <p class="mt-1 truncate text-xs text-piel-700">
            <template v-if="vehiculo.ultima">
              <template v-if="vehiculo.ultima.milestone">pauta {{ miles(vehiculo.ultima.milestone) }} · </template>
              {{ dayWithYear(vehiculo.ultima.day) }}
            </template>
            <template v-else>ninguna anotada</template>
          </p>
        </div>

        <div class="card px-4 py-3">
          <p class="label mb-1">Próxima mantención</p>
          <p class="tabular text-2xl leading-none font-semibold text-brote">
            {{ vehiculo.proxima ? miles(vehiculo.proxima.km) : "—" }}
          </p>
          <p class="mt-1 truncate text-xs text-piel-700">
            <template v-if="vehiculo.proxima?.pauta">pauta de los {{ miles(vehiculo.proxima.pauta) }}</template>
            <template v-else>cada {{ km(vehiculo.interval) }}</template>
          </p>
        </div>

        <div class="card px-4 py-3">
          <p class="label mb-1">Total invertido</p>
          <p class="tabular text-2xl leading-none font-semibold text-piel-800">
            {{ money(vehiculo.total) }}
          </p>
          <p class="mt-1 truncate text-xs text-piel-700">
            <span class="tabular">{{ vehiculo.cuantos }}</span>
            {{ plural(vehiculo.cuantos, "movimiento", "movimientos") }}
          </p>
        </div>
      </section>

      <!-- Un auto con años encima no parte de cero: basta con la última mantención. -->
      <p v-if="!vehiculo.ultima && !formulario" class="card p-4 text-sm text-piel-800">
        Todavía no hay mantenciones anotadas. Anota la última que se hizo, con el kilometraje en que se
        hizo y su pauta; no hace falta registrar las anteriores.
        <button class="btn-link font-semibold" type="button" @click="abrir({ grupo: 'taller', tipoInicial: 'mantencion' })">
          Anotar la última mantención
        </button>
      </p>

      <div class="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <!-- ================= Historial ================= -->
        <section class="card overflow-hidden">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-arena-100 bg-arena-50 px-4 py-2.5">
            <h3 class="font-display text-sm font-bold text-cacao-900">Historial</h3>
            <div class="flex flex-wrap gap-1" role="group" aria-label="Qué mostrar">
              <button
                v-for="opcion in (['todo', ...TIPOS] as const)"
                :key="opcion"
                type="button"
                class="rounded-lg px-2.5 py-1.5 text-xs font-semibold transition"
                :class="filtro === opcion ? 'bg-cacao-900 text-arena-100' : 'text-piel-700 hover:bg-arena-100'"
                :aria-pressed="filtro === opcion"
                @click="filtro = opcion"
              >
                {{ opcion === "todo" ? "Todo" : PLURALES[opcion] }}
              </button>
            </div>
          </div>

          <p v-if="!porAno.length" class="px-4 py-6 text-sm text-piel-700">
            {{ movimientos.length ? "No hay nada de esto anotado." : "Todavía no hay nada anotado." }}
          </p>

          <div v-for="grupo in porAno" :key="grupo.ano">
            <div class="flex items-baseline justify-between gap-3 border-b border-arena-100 px-4 pt-3 pb-1.5">
              <span class="tabular text-sm font-bold text-cacao-900">{{ grupo.ano }}</span>
              <span class="tabular text-xs text-piel-700">{{ money(grupo.total) }}</span>
            </div>

            <ul class="divide-y divide-arena-100">
              <li v-for="mov in grupo.lista" :key="mov._id">
                <button
                  type="button"
                  class="flex w-full items-baseline gap-3 px-4 py-3 text-left transition hover:bg-arena-50"
                  :aria-expanded="abierto === mov._id"
                  @click="abierto = abierto === mov._id ? null : mov._id; porBorrar = null"
                >
                  <span class="tabular w-14 shrink-0 text-xs text-piel-700">{{ shortDayLabel(mov.day) }}</span>
                  <span class="min-w-0 flex-1">
                    <span class="flex items-baseline gap-2">
                      <span class="chip shrink-0" :class="TONOS[mov.kind]">{{ NOMBRE_DE_TIPO[mov.kind] }}</span>
                      <span class="truncate text-sm font-medium text-cacao-900">
                        {{ titulo(mov) }}
                      </span>
                    </span>
                    <span v-if="detalleCorto(mov) || mov.files.length" class="mt-0.5 block truncate text-xs text-piel-700">
                      {{ detalleCorto(mov) }}
                      <template v-if="detalleCorto(mov) && mov.files.length"> · </template>
                      <template v-if="mov.files.length">
                        {{ mov.files.length }} {{ plural(mov.files.length, "adjunto", "adjuntos") }}
                      </template>
                    </span>
                  </span>
                  <span class="tabular shrink-0 font-semibold text-piel-800">{{ money(mov.amount) }}</span>
                </button>

                <!-- El detalle completo: todo lo que se anotó, con sus fotos. -->
                <div v-if="abierto === mov._id" class="border-t border-arena-200 bg-arena-50 px-4 py-3 text-sm">
                  <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    <div>
                      <dt class="label mb-0.5">Fecha</dt>
                      <dd class="text-piel-800">{{ dayWithYear(mov.day) }}</dd>
                    </div>
                    <div v-if="mov.km !== undefined">
                      <dt class="label mb-0.5">Kilometraje</dt>
                      <dd class="tabular text-piel-800">{{ km(mov.km) }}</dd>
                    </div>
                    <div v-if="mov.milestone !== undefined">
                      <dt class="label mb-0.5">Pauta</dt>
                      <dd class="tabular text-piel-800">{{ km(mov.milestone) }}</dd>
                    </div>
                    <div v-if="mov.provider">
                      <dt class="label mb-0.5">{{ mov.category ? "Proveedor" : "Taller" }}</dt>
                      <dd class="text-piel-800">{{ mov.provider }}</dd>
                    </div>
                    <div v-if="mov.items.length" class="sm:col-span-2">
                      <dt class="label mb-1">
                        {{ mov.kind === "mantencion" || mov.kind === "reparacion" ? "Lo que se hizo" : "Lo que se compró" }}
                      </dt>
                      <dd>
                        <ul class="divide-y divide-arena-200 rounded-xl border border-arena-200 bg-hueso">
                          <li
                            v-for="(item, i) in mov.items"
                            :key="i"
                            class="flex items-baseline gap-2 px-3 py-1.5"
                          >
                            <span v-if="item.type" class="chip chip-dato shrink-0">{{ NOMBRE_DE_CLASE[item.type] }}</span>
                            <span class="min-w-0 flex-1 text-piel-800">{{ item.description }}</span>
                            <span class="tabular shrink-0 font-semibold text-piel-800">{{ money(item.amount) }}</span>
                          </li>
                        </ul>
                        <p v-if="porClase(mov).length > 1" class="mt-1.5 text-xs text-piel-700">
                          <template v-for="(fila, i) in porClase(mov)" :key="fila.clase">
                            <template v-if="i > 0"> · </template>
                            {{ NOMBRE_DE_CLASE[fila.clase] }}
                            <span class="tabular font-semibold">{{ money(fila.monto) }}</span>
                          </template>
                        </p>
                      </dd>
                    </div>
                    <div v-else-if="mov.kind === 'mantencion' && mov.description" class="sm:col-span-2">
                      <dt class="label mb-0.5">Trabajos efectuados</dt>
                      <dd class="whitespace-pre-line text-piel-800">{{ mov.description }}</dd>
                    </div>
                    <div v-if="mov.parts" class="sm:col-span-2">
                      <dt class="label mb-0.5">Repuestos utilizados</dt>
                      <dd class="whitespace-pre-line text-piel-800">{{ mov.parts }}</dd>
                    </div>
                    <div v-if="mov.supplies" class="sm:col-span-2">
                      <dt class="label mb-0.5">Aceite y otros insumos</dt>
                      <dd class="whitespace-pre-line text-piel-800">{{ mov.supplies }}</dd>
                    </div>
                    <div v-if="mov.laborCost !== undefined">
                      <dt class="label mb-0.5">Mano de obra</dt>
                      <dd class="tabular text-piel-800">{{ money(mov.laborCost) }}</dd>
                    </div>
                    <div v-if="mov.partsCost !== undefined">
                      <dt class="label mb-0.5">Repuestos e insumos</dt>
                      <dd class="tabular text-piel-800">{{ money(mov.partsCost) }}</dd>
                    </div>
                    <div>
                      <dt class="label mb-0.5">Costo total</dt>
                      <dd class="tabular font-semibold text-cacao-900">{{ money(mov.amount) }}</dd>
                    </div>
                    <div v-if="mov.notes" class="sm:col-span-2">
                      <dt class="label mb-0.5">Observaciones</dt>
                      <dd class="whitespace-pre-line text-piel-800">{{ mov.notes }}</dd>
                    </div>
                  </dl>

                  <div v-if="mov.files.length" class="mt-3 flex flex-wrap gap-2">
                    <a
                      v-for="archivo in mov.files"
                      :key="archivo.storageId"
                      :href="archivo.url ?? undefined"
                      target="_blank"
                      rel="noopener"
                      class="flex items-center gap-2 rounded-xl border border-arena-300 bg-hueso p-1 pr-3 text-xs text-piel-800 transition hover:border-tostado-500"
                    >
                      <img
                        v-if="archivo.url && archivo.type.startsWith('image/')"
                        :src="archivo.url"
                        :alt="archivo.name"
                        class="h-14 w-14 rounded-lg object-cover"
                        loading="lazy"
                      />
                      <span v-else class="chip chip-dato ml-1">PDF</span>
                      <span class="max-w-40 truncate">{{ archivo.name }}</span>
                    </a>
                  </div>

                  <div class="mt-3 flex flex-wrap items-center gap-1">
                    <template v-if="porBorrar === mov._id">
                      <span class="text-xs text-piel-700">¿Borrar este movimiento y sus archivos?</span>
                      <button
                        class="btn-link font-semibold text-quemado"
                        type="button"
                        :disabled="borrarMovimiento.pending.value"
                        @click="borrar(mov)"
                      >
                        Sí
                      </button>
                      <button class="btn-link" type="button" @click="porBorrar = null">No</button>
                    </template>
                    <template v-else>
                      <button class="btn-link" type="button" @click="corregir(mov)">Editar</button>
                      <button class="btn-link hover:text-quemado" type="button" @click="porBorrar = mov._id">
                        Borrar
                      </button>
                    </template>
                  </div>
                  <p v-if="borrarMovimiento.error.value" class="mt-2 text-sm text-quemado">
                    {{ borrarMovimiento.error.value }}
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <!-- ================= Cuánto se gastó en un período ================= -->
        <section class="card p-4">
          <h3 class="font-display text-sm font-bold text-cacao-900">Gasto por período</h3>
          <div class="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label class="label" for="auto-desde">Desde</label>
              <input id="auto-desde" v-model="desde" class="field" type="date" :max="hasta" />
            </div>
            <div>
              <label class="label" for="auto-hasta">Hasta</label>
              <input id="auto-hasta" v-model="hasta" class="field" type="date" :min="desde" :max="hoy" />
            </div>
          </div>
          <div class="mt-2 flex flex-wrap gap-1">
            <button class="btn-link" type="button" @click="desde = `${hoy.slice(0, 4)}-01-01`; hasta = hoy">
              Este año
            </button>
            <button class="btn-link" type="button" @click="ultimosMeses(12)">Últimos 12 meses</button>
            <button class="btn-link" type="button" @click="todoElTiempo">Desde el inicio</button>
          </div>

          <p class="mt-4 tabular text-3xl leading-none font-semibold text-cacao-900">
            {{ money(totalPeriodo) }}
          </p>
          <p class="mt-1 text-xs text-piel-700">
            <template v-if="desde > hasta">La fecha de inicio va después de la de término.</template>
            <template v-else>
              del {{ dayWithYear(desde) }} al {{ dayWithYear(hasta) }} ·
              <span class="tabular">{{ delPeriodo.length }}</span>
              {{ plural(delPeriodo.length, "movimiento", "movimientos") }}
            </template>
          </p>

          <ul class="mt-4 space-y-2">
            <li v-for="fila in porTipo" :key="fila.tipo" class="flex items-center justify-between gap-3 text-sm">
              <span class="chip" :class="TONOS[fila.tipo]">{{ PLURALES[fila.tipo] }}</span>
              <span class="tabular font-semibold text-piel-800">{{ money(fila.monto) }}</span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>
