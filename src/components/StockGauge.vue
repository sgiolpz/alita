<script setup lang="ts">
import { computed, useId } from "vue";
import { plural } from "../lib/format";

const props = defineProps<{
  /** Porciones disponibles. */
  stock: number;
  /** Nivel al que conviene reponer. */
  minStock: number;
  /** Stock del producto más surtido: da la escala de llenado. */
  scale: number;
}>();

// El círculo va de borde a borde: lleno lo cubre entero, vacío no pinta nada.
const CENTRO = 35;
const RADIO = 31;
const TOPE = CENTRO - RADIO;
const FONDO = CENTRO + RADIO;

const clipId = useId();
const nivel = computed(() => alto(props.stock));
const aviso = computed(() => alto(props.minStock));
const tone = computed(() => {
  if (props.stock <= 0) return "#c4532b";
  if (props.stock <= props.minStock) return "#b9853f";
  return "#7a4726";
});

function alto(valor: number) {
  const proporcion = valor / Math.max(props.scale, 1);
  const acotada = Math.min(1, Math.max(0, Number.isFinite(proporcion) ? proporcion : 0));
  return FONDO - (FONDO - TOPE) * acotada;
}
</script>

<template>
  <!-- El círculo se llena con lo que queda; la línea punteada es el nivel de reposición. -->
  <svg viewBox="0 0 70 70" class="h-auto w-full" role="img" :aria-label="`${stock} ${plural(stock, 'porción', 'porciones')}`">
    <defs>
      <clipPath :id="clipId">
        <circle :cx="CENTRO" :cy="CENTRO" :r="RADIO" />
      </clipPath>
    </defs>

    <g :clip-path="`url(#${clipId})`">
      <rect x="0" y="0" width="70" height="70" fill="#f7e9d2" />
      <rect
        x="0"
        :y="nivel"
        width="70"
        :height="70 - nivel"
        :fill="tone"
        class="transition-all duration-500"
      />
      <line
        v-if="minStock > 0 && minStock < scale"
        x1="0"
        x2="70"
        :y1="aviso"
        :y2="aviso"
        stroke="#33200f"
        stroke-width="1.6"
        stroke-dasharray="3.5 2.5"
        opacity=".45"
      />
    </g>

    <circle :cx="CENTRO" :cy="CENTRO" :r="RADIO" fill="none" stroke="#7a4726" stroke-width="3" />
  </svg>
</template>
