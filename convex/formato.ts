/**
 * Cómo se escriben las cosas. Vive en `convex/` porque lo comparten los dos lados:
 * el servidor lo usa en sus mensajes y el navegador en pantalla, y así una porción o
 * un monto se leen igual vengan de donde vengan. No importa nada del servidor.
 */

/**
 * El nombre de un fiado, tal como se guarda y se muestra: en mayúsculas y sin
 * espacios de más. Una sola forma por persona, se escriba como se escriba, así
 * "doña marta" y "Doña  Marta" son la misma y no hay que confiar en el CSS.
 */
export function nombreDeCliente(nombre: string) {
  return nombre.trim().replace(/\s+/g, " ").toLocaleUpperCase("es");
}

/** La forma con la que se busca y se agrupa: la misma, en minúsculas. */
export function claveDeCliente(nombre: string) {
  return nombreDeCliente(nombre).toLocaleLowerCase("es");
}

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

/**
 * La fecha (AAAA-MM-DD) en la que cayó ese instante para quien está mirando. El
 * desfase lo manda el navegador: el servidor vive en UTC y ahí el día corta a otra
 * hora que en Chile.
 */
export function diaLocal(ms: number, tzOffsetMinutes: number) {
  return new Date(ms - tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** Un peso escrito como se lee: 72,45 kg — siempre con sus dos decimales. */
export function kilos(kg: number) {
  return `${numeroDeKilos(kg)} kg`;
}

/** El número solo, sin la unidad: para cuando la pantalla la escribe aparte. */
export function numeroDeKilos(kg: number) {
  return numeroConDecimal(kg);
}

/** Lo que subió o bajó, con su signo: +0,40 kg, −1,20 kg. */
export function variacion(kg: number) {
  return `${kg > 0 ? "+" : "−"}${kilos(Math.abs(kg))}`;
}

function numeroConDecimal(n: number) {
  return (Math.round(n * 100) / 100).toFixed(2).replace(".", ",");
}

/** Pesos escritos como se leen en Chile: $12.500. */
export function pesos(monto: number) {
  return `$${Math.round(monto)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}
