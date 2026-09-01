/**
 * Cómo se escriben las cosas. Vive en `convex/` porque lo comparten los dos lados:
 * el servidor lo usa en sus mensajes y el navegador en pantalla, y así una porción o
 * un monto se leen igual vengan de donde vengan. No importa nada del servidor.
 */

export type Medida = { portionType: "gramos" | "unidad"; portionSize: number };

/** Un elemento de una mezcla: qué es y cuánto va de eso en cada bolsa. */
export type Elemento = Medida & { name: string };

export type Porcion = Medida & { components?: Elemento[] };

/**
 * La porción de un producto dicha como se lee: "250 g", "1 unidad", "3 unidades".
 * Si el producto es una mezcla, la porción es lo que lleva dentro la bolsa:
 * "almendra 40 g + maní 35 g".
 */
export function portionLabel(porcion: Porcion) {
  if (porcion.components?.length) {
    return porcion.components.map((c) => `${c.name} ${medida(c)}`).join(" + ");
  }
  return medida(porcion);
}

function medida({ portionType, portionSize }: Medida) {
  if (portionType === "gramos") return `${portionSize} g`;
  return portionSize === 1 ? "1 unidad" : `${portionSize} unidades`;
}

/**
 * La medida de la bolsa entera cuando es una mezcla: la suma, si todo se pesa en
 * gramos. Con unidades de por medio no hay un número que sume, así que la porción
 * pasa a ser la bolsa: una.
 */
export function porcionDeMezcla(components: Medida[]): Medida {
  if (components.every((c) => c.portionType === "gramos")) {
    return {
      portionType: "gramos",
      portionSize: components.reduce((total, c) => total + c.portionSize, 0),
    };
  }
  return { portionType: "unidad", portionSize: 1 };
}

/** Pesos escritos como se leen en Chile: $12.500. */
export function pesos(monto: number) {
  return `$${Math.round(monto)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}
