<script setup lang="ts">
import { computed, onUnmounted, reactive, ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useAction, useMutation, useQuery } from "../lib/convex";

type Usuario = { _id: string; username: string; name: string; admin: boolean };

const emit = defineEmits<{ toast: [message: string] }>();

const users = useQuery(api.users.list, {});
const yo = useQuery(api.auth.me, {});
const crear = useAction(api.users.create);
const cambiarClave = useAction(api.users.setPassword);
const cambiarNombre = useMutation(api.users.setName);
const setAdmin = useMutation(api.users.setAdmin);
const eliminar = useMutation(api.users.remove);

const lista = computed<Usuario[]>(() => (users.data.value as Usuario[] | undefined) ?? []);
const miUsuario = computed(
  () => (yo.data.value as { username: string } | null | undefined)?.username,
);

// Qué se está editando de quién: la contraseña o el nombre que se muestra.
const abierto = ref<{ userId: string; campo: "clave" | "nombre" } | null>(null);
const clave = ref("");
const nombre = ref("");
const nuevo = reactive({ name: "", username: "", password: "", admin: false });

/*
 * En el teléfono el formulario va plegado: abierto tapa la lista de cuentas, que es
 * a lo que se entra. En escritorio vive en su columna y está siempre abierto.
 */
const anchoLg = window.matchMedia("(min-width: 1024px)");
const formAbierto = ref(anchoLg.matches);
const seguirAncho = (e: MediaQueryListEvent) => (formAbierto.value = e.matches);
anchoLg.addEventListener("change", seguirAncho);
onUnmounted(() => anchoLg.removeEventListener("change", seguirAncho));

function abrirPanel(user: Usuario, campo: "clave" | "nombre") {
  const mismo = abierto.value?.userId === user._id && abierto.value.campo === campo;
  abierto.value = mismo ? null : { userId: user._id, campo };
  clave.value = "";
  nombre.value = user.name;
}

async function guardarClave(user: Usuario) {
  const hecho = await cambiarClave.run({ userId: user._id as never, password: clave.value });
  if (hecho === undefined) return;
  abierto.value = null;
  clave.value = "";
  emit("toast", `${user.name} tiene una contraseña nueva.`);
}

async function guardarNombre(user: Usuario) {
  const antes = user.name;
  const hecho = await cambiarNombre.run({ userId: user._id as never, name: nombre.value });
  if (hecho === undefined) return;
  abierto.value = null;
  emit("toast", `${antes} ahora se muestra como ${nombre.value.trim()}.`);
}

async function alternarAdmin(user: Usuario) {
  const hecho = await setAdmin.run({ userId: user._id as never, admin: !user.admin });
  if (hecho === undefined) return;
  emit("toast", user.admin ? `${user.name} ya no administra.` : `${user.name} ahora administra.`);
}

async function borrar(user: Usuario) {
  const hecho = await eliminar.run({ userId: user._id as never });
  if (hecho === undefined) return;
  emit("toast", `Se eliminó la cuenta de ${user.name}.`);
}

async function crearCuenta() {
  const id = await crear.run({
    username: nuevo.username,
    name: nuevo.name,
    password: nuevo.password,
    admin: nuevo.admin,
  });
  if (!id) return;
  const nombre = nuevo.name;
  Object.assign(nuevo, { name: "", username: "", password: "", admin: false });
  emit("toast", `${nombre} ya puede entrar.`);
}
</script>

<template>
  <div class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
    <section class="order-2 lg:order-1">
      <h2 class="font-display mb-3 text-2xl font-bold text-cacao-900">Usuarios</h2>

      <ul v-if="lista.length" class="space-y-3">
        <li v-for="user in lista" :key="user._id" class="card overflow-hidden">
          <div class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="font-display text-lg leading-tight font-bold text-cacao-900">
                  {{ user.name }}
                </h3>
                <span v-if="user.admin" class="chip bg-piel-700/12 text-piel-800">Administrador</span>
                <span v-if="user.username === miUsuario" class="text-xs text-piel-700">— eres tú</span>
              </div>
              <p class="tabular mt-0.5 text-sm text-piel-700">{{ user.username }}</p>
            </div>

            <div class="flex flex-wrap gap-2">
              <button class="btn-ghost text-sm" type="button" @click="abrirPanel(user, 'nombre')">
                Cambiar nombre
              </button>
              <button class="btn-ghost text-sm" type="button" @click="abrirPanel(user, 'clave')">
                Cambiar contraseña
              </button>
              <button
                class="btn-ghost text-sm"
                type="button"
                :disabled="setAdmin.pending.value"
                @click="alternarAdmin(user)"
              >
                {{ user.admin ? "Quitar administración" : "Hacer administrador" }}
              </button>
              <button
                v-if="user.username !== miUsuario"
                class="btn-ghost text-sm"
                type="button"
                :disabled="eliminar.pending.value"
                @click="borrar(user)"
              >
                Eliminar
              </button>
            </div>
          </div>

          <div
            v-if="abierto?.userId === user._id && abierto.campo === 'nombre'"
            class="border-t border-arena-200 bg-arena-50 p-4"
          >
            <div class="flex flex-wrap items-end gap-3">
              <div class="min-w-48 flex-1">
                <label class="label" :for="`nombre-${user._id}`">
                  Cómo se muestra en la app
                </label>
                <input
                  :id="`nombre-${user._id}`"
                  v-model="nombre"
                  class="field"
                  placeholder="Cómo se llama"
                  @keydown.enter="guardarNombre(user)"
                />
              </div>
              <button
                class="btn-primary"
                type="button"
                :disabled="cambiarNombre.pending.value"
                @click="guardarNombre(user)"
              >
                Guardar
              </button>
              <button class="btn-ghost" type="button" @click="abierto = null">Cerrar</button>
            </div>
            <p class="mt-3 text-xs text-piel-700">
              Cambia solo el nombre que se ve en pantalla. Para entrar sigue usando
              <span class="tabular">{{ user.username }}</span>.
            </p>
          </div>

          <div
            v-if="abierto?.userId === user._id && abierto.campo === 'clave'"
            class="border-t border-arena-200 bg-arena-50 p-4"
          >
            <div class="flex flex-wrap items-end gap-3">
              <div class="min-w-48 flex-1">
                <label class="label" :for="`clave-${user._id}`">
                  Contraseña nueva para {{ user.name }}
                </label>
                <input
                  :id="`clave-${user._id}`"
                  v-model="clave"
                  class="field"
                  type="password"
                  autocomplete="new-password"
                  placeholder="Al menos 4 caracteres"
                  @keydown.enter="guardarClave(user)"
                />
              </div>
              <button
                class="btn-primary"
                type="button"
                :disabled="cambiarClave.pending.value"
                @click="guardarClave(user)"
              >
                Guardar
              </button>
              <button class="btn-ghost" type="button" @click="abierto = null">Cerrar</button>
            </div>
            <p class="mt-3 text-xs text-piel-700">
              Al cambiarla se cierran las sesiones que esa cuenta tenga abiertas en otros equipos.
            </p>
          </div>
        </li>
      </ul>

      <p v-else-if="users.loading.value" class="card p-8 text-center text-piel-700">
        Cargando usuarios…
      </p>

      <p
        v-if="
          setAdmin.error.value ||
          eliminar.error.value ||
          cambiarClave.error.value ||
          cambiarNombre.error.value
        "
        class="mt-3 text-sm text-quemado"
      >
        {{
          setAdmin.error.value ||
          eliminar.error.value ||
          cambiarClave.error.value ||
          cambiarNombre.error.value
        }}
      </p>
    </section>

    <aside class="order-1 lg:order-2">
      <details
        class="group lg:sticky lg:top-6"
        :open="formAbierto"
        @toggle="formAbierto = ($event.target as HTMLDetailsElement).open"
      >
        <summary
          class="card flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 lg:hidden [&::-webkit-details-marker]:hidden"
        >
          <span class="font-display text-lg font-bold text-cacao-900">Crear cuenta</span>
          <span aria-hidden="true" class="text-piel-700 transition-transform group-open:rotate-180">▾</span>
        </summary>

        <form class="card mt-3 p-5 lg:mt-0" @submit.prevent="crearCuenta">
          <h3 class="font-display hidden text-xl font-bold text-cacao-900 lg:block">Crear cuenta</h3>
          <p class="mt-1 text-sm text-piel-700">
            Quien la reciba podrá entrar y vender. Solo quien administra ve esta pantalla.
          </p>

          <div class="mt-5 space-y-4">
            <div>
              <label class="label" for="admin-name">Nombre</label>
              <input id="admin-name" v-model="nuevo.name" class="field" placeholder="Cómo se llama" required />
            </div>
            <div>
              <label class="label" for="admin-user">Usuario</label>
              <input
                id="admin-user"
                v-model="nuevo.username"
                class="field"
                autocapitalize="none"
                spellcheck="false"
                placeholder="Con qué entra"
                required
              />
            </div>
            <div>
              <label class="label" for="admin-pass">Contraseña</label>
              <input
                id="admin-pass"
                v-model="nuevo.password"
                class="field"
                type="password"
                autocomplete="new-password"
                placeholder="Al menos 4 caracteres"
                required
              />
            </div>
            <!-- La fila entera es el blanco: una casilla de 16 px no se acierta con el dedo. -->
            <label class="flex cursor-pointer items-center gap-2.5 py-2 text-sm text-piel-800">
              <input
                v-model="nuevo.admin"
                type="checkbox"
                class="h-5 w-5 rounded border-arena-300 accent-piel-700"
              />
              También administra usuarios
            </label>
          </div>

          <p v-if="crear.error.value" class="mt-4 text-sm text-quemado">{{ crear.error.value }}</p>

          <button class="btn-primary mt-5 w-full" type="submit" :disabled="crear.pending.value">
            Crear cuenta
          </button>
        </form>
      </details>
    </aside>
  </div>
</template>
