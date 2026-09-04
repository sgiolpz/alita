<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { api } from "../../convex/_generated/api";
import { useQuery } from "../lib/convex";
import { nombreDeCliente } from "../../convex/formato";
import { money } from "../lib/format";

type Customer = { name: string; key: string };

const model = defineModel<string>({ required: true });

const customers = useQuery(api.customers.list, {});
const debts = useQuery(api.sales.debts, {});

const inputId = useId();
const listId = useId();
const abierto = ref(false);
const marcado = ref(-1);

// Cuánto debe cada persona hoy: verlo al elegir el nombre evita fiarle de nuevo a ciegas.
const deudas = computed(() => {
  const clientes =
    (debts.data.value as { clientes: { customer: string; total: number }[] } | undefined)
      ?.clientes ?? [];
  return new Map(clientes.map((c) => [c.customer.toLocaleLowerCase("es"), c.total]));
});

const sugerencias = computed<Customer[]>(() => {
  const lista = (customers.data.value as Customer[] | undefined) ?? [];
  const escrito = model.value.trim().toLocaleLowerCase("es");
  return lista
    .filter((c) => (escrito ? c.key.includes(escrito) : true))
    // Si ya está escrito completo, ofrecerlo no aporta nada.
    .filter((c) => c.key !== escrito)
    .slice(0, 6);
});

const visible = computed(() => abierto.value && sugerencias.value.length > 0);

/**
 * Cada tecla actualiza el nombre, componga el teclado o no, y lo deja en mayúsculas:
 * así se guarda, y verlo tal cual mientras se escribe evita la sorpresa después.
 */
function alEscribir(evento: Event) {
  const campo = evento.target as HTMLInputElement;
  const enMayusculas = campo.value.toLocaleUpperCase("es");
  if (campo.value !== enMayusculas) campo.value = enMayusculas;
  model.value = enMayusculas;
  marcado.value = -1;
}

function mover(paso: number) {
  if (!visible.value) {
    abierto.value = true;
    return;
  }
  const ultimo = sugerencias.value.length - 1;
  const siguiente = marcado.value + paso;
  marcado.value = siguiente < 0 ? ultimo : siguiente > ultimo ? 0 : siguiente;
}

function elegir(nombre: string) {
  model.value = nombre;
  abierto.value = false;
  marcado.value = -1;
}

function confirmar(event: KeyboardEvent) {
  const elegido = sugerencias.value[marcado.value];
  if (!visible.value || !elegido) return;
  event.preventDefault();
  elegir(elegido.name);
}

function cerrar() {
  abierto.value = false;
  marcado.value = -1;
}
</script>

<template>
  <div class="relative">
    <label class="label" :for="inputId">Fiado a</label>
    <!--
      El valor se asigna a mano en vez de con v-model: v-model ignora lo que se
      escribe mientras el teclado está componiendo una palabra, y los teclados de
      Android componen todas. Con v-model la lista no se filtraba hasta el espacio.
    -->
    <input
      :id="inputId"
      :value="model"
      class="field"
      placeholder="Nombre o apodo"
      autocomplete="off"
      autocapitalize="characters"
      autocorrect="off"
      spellcheck="false"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="visible"
      :aria-controls="listId"
      :aria-activedescendant="visible && marcado >= 0 ? `${listId}-${marcado}` : undefined"
      @focus="abierto = true"
      @blur="cerrar"
      @input="alEscribir"
      @keydown.down.prevent="mover(1)"
      @keydown.up.prevent="mover(-1)"
      @keydown.enter="confirmar"
      @keydown.esc="cerrar"
    />

    <ul
      v-if="visible"
      :id="listId"
      role="listbox"
      class="absolute inset-x-0 z-20 mt-1 overflow-hidden rounded-xl border border-arena-300 bg-hueso py-1 shadow-[0_14px_34px_-18px_rgb(51_32_15/0.7)]"
    >
      <li
        v-for="(cliente, i) in sugerencias"
        :id="`${listId}-${i}`"
        :key="cliente.key"
        role="option"
        :aria-selected="i === marcado"
        class="flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 text-sm"
        :class="i === marcado ? 'bg-arena-100 text-cacao-900' : 'text-piel-800'"
        @mousedown.prevent="elegir(nombreDeCliente(cliente.name))"
        @mouseenter="marcado = i"
      >
        <span class="truncate font-medium">{{ nombreDeCliente(cliente.name) }}</span>
        <span v-if="deudas.get(cliente.key)" class="tabular shrink-0 text-xs text-tostado-600">
          debe {{ money(deudas.get(cliente.key)!) }}
        </span>
      </li>
    </ul>

    <p class="mt-1.5 text-xs text-piel-700">
      Déjalo en blanco si te pagan ahora. Con un nombre, la venta queda anotada como fiada.
    </p>
  </div>
</template>
