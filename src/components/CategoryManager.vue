<script setup lang="ts">
import { computed, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useMutation, useQuery } from "../lib/convex";
import { conMayusculaInicial } from "../lib/format";

type Categoria = { _id: string; name: string; active: boolean; usos: number };

const emit = defineEmits<{ toast: [message: string] }>();

const lista = useQuery(api.expenses.categorias, {});
const crear = useMutation(api.expenses.crearCategoria);
const renombrar = useMutation(api.expenses.renombrarCategoria);
const archivar = useMutation(api.expenses.archivarCategoria);
const eliminar = useMutation(api.expenses.eliminarCategoria);

const categorias = computed<Categoria[]>(() => (lista.data.value ?? []) as Categoria[]);
const vigentes = computed(() => categorias.value.filter((c) => c.active).length);

const nueva = ref("");
// La que se está renombrando, con el nombre a medio escribir.
const renombrando = ref<string | null>(null);
const nombre = ref("");
const porBorrar = ref<string | null>(null);

const error = computed(
  () =>
    crear.error.value ??
    renombrar.error.value ??
    archivar.error.value ??
    eliminar.error.value ??
    lista.error.value,
);

function limpiarAvisos() {
  crear.error.value = null;
  renombrar.error.value = null;
  archivar.error.value = null;
  eliminar.error.value = null;
}

async function agregar() {
  if (!nueva.value.trim()) {
    crear.error.value = "Escribe el nombre de la categoría.";
    return;
  }
  limpiarAvisos();

  const hecho = await crear.run({ name: nueva.value });
  if (hecho === undefined) return;

  emit("toast", `${conMayusculaInicial(nueva.value)} quedó como categoría.`);
  nueva.value = "";
}

function abrirNombre(categoria: Categoria) {
  renombrando.value = renombrando.value === categoria._id ? null : categoria._id;
  nombre.value = categoria.name;
  porBorrar.value = null;
  limpiarAvisos();
}

async function guardarNombre(categoria: Categoria) {
  if (!nombre.value.trim()) {
    renombrar.error.value = "Escribe el nombre de la categoría.";
    return;
  }

  const puesto = await renombrar.run({ categoryId: categoria._id as never, name: nombre.value });
  if (puesto === undefined) return;

  renombrando.value = null;
  if (puesto !== categoria.name) emit("toast", `${categoria.name} ahora es ${puesto}.`);
}

async function cambiarEstado(categoria: Categoria) {
  limpiarAvisos();
  const hecho = await archivar.run({
    categoryId: categoria._id as never,
    active: !categoria.active,
  });
  if (hecho === undefined) return;

  emit(
    "toast",
    categoria.active
      ? `${categoria.name} ya no se ofrece al anotar.`
      : `${categoria.name} vuelve a la lista.`,
  );
}

async function borrar(categoria: Categoria) {
  porBorrar.value = null;
  const hecho = await eliminar.run({ categoryId: categoria._id as never });
  if (hecho !== undefined) emit("toast", `${categoria.name} quedó fuera.`);
}
</script>

<template>
  <div class="space-y-6">
    <section class="stats">
      <div class="card px-4 py-3">
        <p class="label mb-1">Categorías</p>
        <p class="tabular text-2xl leading-none font-semibold text-cacao-900">{{ vigentes }}</p>
        <p class="mt-1 text-xs text-piel-700">se ofrecen al anotar</p>
      </div>
    </section>

    <div class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section class="order-2 lg:order-1">
        <ul v-if="categorias.length" class="card divide-y divide-arena-100 overflow-hidden">
          <li
            v-for="categoria in categorias"
            :key="categoria._id"
            class="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4"
            :class="categoria.active ? '' : 'bg-arena-50/60'"
          >
            <!-- Renombrar cambia el nombre en su sitio; los gastos siguen apuntando acá. -->
            <template v-if="renombrando === categoria._id">
              <input
                v-model="nombre"
                class="field min-w-0 flex-1"
                :aria-label="`Nuevo nombre de ${categoria.name}`"
                autocapitalize="sentences"
                @keydown.enter="guardarNombre(categoria)"
              />
              <span class="flex shrink-0 items-baseline gap-1">
                <button
                  class="btn-link font-semibold text-brote"
                  type="button"
                  :disabled="renombrar.pending.value"
                  @click="guardarNombre(categoria)"
                >
                  Guardar
                </button>
                <button class="btn-link" type="button" @click="renombrando = null">Cancelar</button>
              </span>
            </template>

            <template v-else>
              <div class="flex items-baseline gap-3 sm:contents">
                <p class="flex min-w-0 flex-1 items-baseline gap-2 sm:order-1">
                  <span
                    class="truncate text-sm font-medium sm:flex-1"
                    :class="categoria.active ? 'text-cacao-900' : 'text-piel-700'"
                  >
                    {{ categoria.name }}
                  </span>
                  <span v-if="!categoria.active" class="chip chip-dato shrink-0">
                    archivada
                  </span>
                </p>
                <span
                  class="tabular shrink-0 text-xs text-piel-700 sm:order-2 sm:w-28 sm:text-right"
                >
                  {{ categoria.usos }} {{ categoria.usos === 1 ? "gasto" : "gastos" }}
                </span>
              </div>

              <span class="flex shrink-0 items-baseline gap-1 self-end sm:order-3 sm:self-auto">
                <template v-if="porBorrar === categoria._id">
                  <span class="text-xs text-piel-700">¿Borrar?</span>
                  <button
                    class="btn-link font-semibold text-quemado"
                    type="button"
                    :disabled="eliminar.pending.value"
                    @click="borrar(categoria)"
                  >
                    Sí
                  </button>
                  <button class="btn-link" type="button" @click="porBorrar = null">No</button>
                </template>

                <template v-else>
                  <button class="btn-link" type="button" @click="abrirNombre(categoria)">
                    Renombrar
                  </button>
                  <button class="btn-link" type="button" @click="cambiarEstado(categoria)">
                    {{ categoria.active ? "Archivar" : "Restaurar" }}
                  </button>
                  <button
                    class="btn-link hover:text-quemado"
                    type="button"
                    @click="porBorrar = categoria._id"
                  >
                    Borrar
                  </button>
                </template>
              </span>
            </template>
          </li>
        </ul>

        <p v-else-if="lista.loading.value" class="card p-8 text-center text-piel-700">
          Cargando las categorías…
        </p>

        <div v-else class="card p-8 text-center">
          <p class="font-display text-lg font-bold text-cacao-900">Todavía no hay categorías</p>
          <p class="mt-1 text-sm text-piel-700">
            Sin al menos una no se puede anotar un gasto. Crea las que uses: casa, alimento,
            auto, lo que sea.
          </p>
        </div>

        <p v-if="error" class="mt-3 text-sm text-quemado">{{ error }}</p>
      </section>

      <aside class="order-1 lg:order-2">
        <form class="card p-5 lg:sticky lg:top-6" @submit.prevent="agregar">
          <h3 class="font-display mb-3 text-lg font-bold text-cacao-900">Agregar una categoría</h3>
          <label class="label" for="categoria-nueva">Cómo se llama</label>
          <input
            id="categoria-nueva"
            v-model="nueva"
            class="field"
            placeholder="Mascotas"
            autocomplete="off"
            autocapitalize="sentences"
            required
          />
          <button class="btn-primary mt-4 w-full" type="submit" :disabled="crear.pending.value">
            Agregar
          </button>
          <p class="mt-3 text-xs text-piel-700">
            Archivar una categoría la saca de la lista al anotar, pero los gastos que ya la
            usaban la siguen nombrando. Borrar solo se puede si no la usa ninguno.
          </p>
        </form>
      </aside>
    </div>
  </div>
</template>
