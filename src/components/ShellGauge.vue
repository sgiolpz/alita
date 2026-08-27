<script setup lang="ts">
import { computed, useId } from "vue";

const props = defineProps<{
  /** Porciones disponibles. */
  stock: number;
  /** Nivel al que conviene reponer. */
  minStock: number;
  /** Stock del producto más surtido: da la escala de llenado. */
  scale: number;
}>();

const clipId = useId();
const fill = computed(() => clamp(props.stock / Math.max(props.scale, 1)));
const threshold = computed(() => clamp(props.minStock / Math.max(props.scale, 1)));
const tone = computed(() => {
  if (props.stock <= 0) return "#c4532b";
  if (props.stock <= props.minStock) return "#b9853f";
  return "#7a4726";
});

function clamp(n: number) {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
}
</script>

<template>
  <!-- La cáscara se llena con lo que queda; la línea punteada es el nivel de reposición. -->
  <svg viewBox="0 0 100 52" class="h-auto w-full" role="img" :aria-label="`${stock} porciones`">
    <defs>
      <clipPath :id="clipId">
        <path
          d="M6 26C6 12 20 4 32 8c8 3 12 8 18 8s10-5 18-8c12-4 26 4 26 18s-14 22-26 18c-8-3-12-8-18-8s-10 5-18 8C20 48 6 40 6 26Z"
        />
      </clipPath>
    </defs>

    <g :clip-path="`url(#${clipId})`">
      <rect x="0" y="0" width="100" height="52" fill="#f7e9d2" />
      <rect
        x="0"
        :y="52 - 52 * fill"
        width="100"
        :height="52 * fill"
        :fill="tone"
        class="transition-all duration-500"
      />
      <path
        d="M50 14v24M31 15c3 5 3 17 0 22M69 15c-3 5-3 17 0 22"
        stroke="#33200f"
        stroke-width="2"
        stroke-linecap="round"
        opacity=".18"
        fill="none"
      />
      <line
        v-if="threshold > 0 && threshold < 1"
        x1="0"
        x2="100"
        :y1="52 - 52 * threshold"
        :y2="52 - 52 * threshold"
        stroke="#33200f"
        stroke-width="1.5"
        stroke-dasharray="4 3"
        opacity=".45"
      />
    </g>

    <path
      d="M6 26C6 12 20 4 32 8c8 3 12 8 18 8s10-5 18-8c12-4 26 4 26 18s-14 22-26 18c-8-3-12-8-18-8s-10 5-18 8C20 48 6 40 6 26Z"
      fill="none"
      stroke="#7a4726"
      stroke-width="3.5"
    />
  </svg>
</template>
