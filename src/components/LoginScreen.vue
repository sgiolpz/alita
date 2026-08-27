<script setup lang="ts">
import { ref } from "vue";
import { api } from "../../convex/_generated/api";
import { useAction } from "../lib/convex";
import { setToken } from "../lib/session";

const emit = defineEmits<{ entro: [name: string] }>();

// Entrar es lo único que no lleva token: es justamente lo que viene a buscar.
const signIn = useAction(api.auth.signIn, { auth: false });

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
  <div class="flex min-h-screen items-center justify-center px-4 py-10">
    <form class="card w-full max-w-sm p-7" @submit.prevent="entrar">
      <div class="flex flex-col items-center text-center">
        <img src="/alita.png" alt="" class="h-16 w-auto" />
        <h1 class="font-display mt-2 text-3xl leading-none font-extrabold text-cacao-900">Alita</h1>
        <p class="mt-2 text-sm text-piel-700">Entra para registrar ventas y ver el inventario.</p>
      </div>

      <div class="mt-6 space-y-4">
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
    </form>
  </div>
</template>
