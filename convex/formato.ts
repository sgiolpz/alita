/**
 * Cómo se escriben las cosas. Vive en `convex/` porque lo comparten los dos lados:
 * el servidor lo usa en sus mensajes y el navegador en pantalla, y así una porción o
 * un monto se leen igual vengan de donde vengan. No importa nada del servidor.
 */

/** La porción de un producto dicha como se lee: "250 g", "1 unidad", "3 unidades". */
export function portionLabel(type: "gramos" | "unidad", size: number) {
  if (type === "gramos") return `${size} g`;
  return size === 1 ? "1 unidad" : `${size} unidades`;
}

/** Pesos escritos como se leen en Chile: $12.500. */
export function pesos(monto: number) {
  return `$${Math.round(monto)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}
