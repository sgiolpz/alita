<script setup lang="ts">
import { ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useAction } from "../lib/convex";
import { setToken } from "../lib/session";

const emit = defineEmits<{ entro: [name: string] }>();

// Entrar es lo único que no lleva token: es justamente lo que viene a buscar.
const signIn = useAction(api.auth.signIn, { auth: false });

const version = __APP_VERSION__;

const username = ref("");
const password = ref("");

async function entrar() {
  const sesion = await signIn.run({ username: username.value, password: password.value });
  if (!sesion) return;
  setToken(sesion.token);
  password.value = "";
  emit("entro", sesion.name);
}
</script>

<template>
  <div class="safe-top safe-bottom flex min-h-svh items-center justify-center px-4 py-10">
    <form class="card w-full max-w-sm p-7" @submit.prevent="entrar">
      <div class="flex flex-col items-center text-center">
        <img src="/alita.png" alt="" class="h-20 w-auto" />

        <!-- Alita se presenta: el globo hace que la frase se lea como suya. -->
        <div class="relative mt-3 w-full rounded-2xl border border-arena-200 bg-arena-50 px-4 py-3">
          <span
            class="absolute -top-[7px] left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-t border-l border-arena-200 bg-arena-50"
            aria-hidden="true"
          ></span>
          <h1 class="font-display text-2xl leading-none font-extrabold text-cacao-900">Soy Alita</h1>
          <p class="mt-2 text-sm text-piel-700">Me encanta comer y dormir.</p>
        </div>

        <p class="font-display mt-5 text-lg leading-none font-bold text-cacao-900">
          Te doy la bienvenida
        </p>
      </div>

      <div class="mt-5 space-y-4">
        <div>
          <label class="label" for="login-user">Usuario</label>
          <input
            id="login-user"
            v-model="username"
            class="field"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            placeholder="Tu nombre de usuario"
            required
            autofocus
          />
        </div>
        <div>
          <label class="label" for="login-pass">Contraseña</label>
          <input
            id="login-pass"
            v-model="password"
            class="field"
            type="password"
            autocomplete="current-password"
            placeholder="Tu contraseña"
            required
          />
        </div>
      </div>

      <p
        v-if="signIn.error.value"
        class="mt-4 rounded-xl border border-quemado/30 bg-quemado/10 px-3 py-2 text-sm text-quemado"
        role="alert"
      >
        {{ signIn.error.value }}
      </p>

      <button class="btn-primary mt-6 w-full py-3" type="submit" :disabled="signIn.pending.value">
        {{ signIn.pending.value ? "Entrando…" : "Entrar" }}
      </button>

      <p class="mt-5 text-center text-xs text-piel-700">
        Asistente de Ivanna y Sergio · <span class="tabular">v{{ version }}</span>
      </p>
    </form>
  </div>
</template>
