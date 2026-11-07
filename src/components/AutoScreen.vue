<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useQuery } from "../lib/convex";
import { dayWithYear, miles, money, plural } from "../lib/format";
import VehicleDetail from "./VehicleDetail.vue";
import VehicleForm from "./VehicleForm.vue";

type Resumen = {
  _id: string;
  brand: string;
  model: string;
  year: number;
  plate: string;
  color?: string;
  active: boolean;
  interval: number;
  ultimoKm: number | null;
  ultima: { day: string; km: number; milestone?: number } | null;
  proxima: { km: number; pauta?: number } | null;
  total: number;
  cuantos: number;
};

const emit = defineEmits<{ toast: [mensaje: string] }>();

const panel = useQuery(api.vehicles.panel, {});
const vehiculos = computed(() => (panel.data.value as Resumen[] | undefined) ?? []);
const activos = computed(() => vehiculos.value.filter((v) => v.active));
const archivados = computed(() => vehiculos.value.filter((v) => !v.active));

/** Lo invertido en todos los autos que se siguen usando. */
const totalActivos = computed(() => activos.value.reduce((n, v) => n + v.total, 0));

// El vehículo que se está mirando. Sin uno, se ve el panel con todos.
const elegido = ref<string | null>(null);
const registrando = ref(false);
const verArchivados = ref(false);

function registrado(vehicleId: string, mensaje: string) {
  registrando.value = false;
  emit("toast", mensaje);
  // Recién registrado, lo que sigue es anotar su última mantención: se entra directo.
  elegido.value = vehicleId;
}
</script>

<template>
  <VehicleDetail
    v-if="elegido"
    :vehicle-id="elegido"
    @volver="elegido = null"
    @toast="(mensaje) => emit('toast', mensaje)"
  />

  <div v-else class="space-y-6">
    <div class="flex flex-wrap items-center gap-3">
      <h2 class="font-display text-2xl font-bold text-cacao-900">Auto</h2>
      <button v-if="!registrando" class="btn-primary ml-auto text-sm" type="button" @click="registrando = true">
        Registrar vehículo
      </button>
    </div>

    <VehicleForm v-if="registrando" @saved="registrado" @cerrar="registrando = false" />

    <p v-if="panel.loading.value" class="text-piel-700">Cargando…</p>

    <p v-else-if="!activos.length && !registrando" class="card p-5 text-sm text-piel-800">
      Todavía no hay vehículos. Registra uno con su marca, modelo, año y patente; después anotas su
      última mantención y lo que le vayas comprando.
    </p>

    <template v-else>
      <p v-if="activos.length > 1" class="text-sm text-piel-700">
        Entre todos llevan <span class="tabular font-semibold text-piel-800">{{ money(totalActivos) }}</span>
        invertidos.
      </p>

      <ul class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <li v-for="vehiculo in activos" :key="vehiculo._id">
          <!-- La tarjeta entera lleva a su historial. -->
          <button
            type="button"
            class="card block h-full w-full p-4 text-left transition hover:border-tostado-500"
            @click="elegido = vehiculo._id"
          >
            <div class="flex flex-wrap items-baseline gap-2">
              <h3 class="font-display text-lg leading-tight font-bold break-words text-cacao-900">
                {{ vehiculo.brand }} {{ vehiculo.model }}
              </h3>
              <span class="tabular text-sm font-semibold text-piel-700">{{ vehiculo.year }}</span>
              <span class="chip chip-dato tabular ml-auto">{{ vehiculo.plate }}</span>
            </div>

            <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
              <div>
                <dt class="label mb-0.5">Kilometraje</dt>
                <dd class="tabular font-semibold text-cacao-900">
                  {{ vehiculo.ultimoKm !== null ? miles(vehiculo.ultimoKm) : "—" }}
                </dd>
              </div>
              <div>
                <dt class="label mb-0.5">Invertido</dt>
                <dd class="tabular font-semibold text-piel-800">{{ money(vehiculo.total) }}</dd>
              </div>
              <div>
                <dt class="label mb-0.5">Última mantención</dt>
                <dd class="tabular font-semibold text-cacao-900">
                  {{ vehiculo.ultima ? miles(vehiculo.ultima.km) : "—" }}
                </dd>
                <dd v-if="vehiculo.ultima" class="text-xs text-piel-700">{{ dayWithYear(vehiculo.ultima.day) }}</dd>
              </div>
              <div>
                <dt class="label mb-0.5">Próxima</dt>
                <dd class="tabular font-semibold text-brote">
                  {{ vehiculo.proxima ? miles(vehiculo.proxima.km) : "—" }}
                </dd>
                <dd v-if="vehiculo.proxima?.pauta" class="text-xs text-piel-700">
                  pauta de los {{ miles(vehiculo.proxima.pauta) }}
                </dd>
              </div>
            </dl>

            <p class="mt-4 text-sm font-medium text-piel-700">
              Ver historial ·
              <span class="tabular">{{ vehiculo.cuantos }}</span>
              {{ plural(vehiculo.cuantos, "movimiento", "movimientos") }} ›
            </p>
          </button>
        </li>
      </ul>
    </template>

    <!-- Los archivados no estorban, pero su historia sigue a mano. -->
    <section v-if="archivados.length">
      <button class="btn-link -ml-2" type="button" @click="verArchivados = !verArchivados">
        {{ verArchivados ? "Ocultar archivados" : `Ver archivados (${archivados.length})` }}
      </button>
      <ul v-if="verArchivados" class="mt-2 space-y-2">
        <li v-for="vehiculo in archivados" :key="vehiculo._id">
          <button
            type="button"
            class="card flex w-full items-baseline gap-3 px-4 py-3 text-left transition hover:border-tostado-500"
            @click="elegido = vehiculo._id"
          >
            <span class="min-w-0 flex-1 truncate text-sm font-medium text-cacao-900">
              {{ vehiculo.brand }} {{ vehiculo.model }} <span class="tabular text-piel-700">{{ vehiculo.year }}</span>
            </span>
            <span class="chip chip-dato tabular">{{ vehiculo.plate }}</span>
            <span class="tabular text-sm font-semibold text-piel-800">{{ money(vehiculo.total) }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
