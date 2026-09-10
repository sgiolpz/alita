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

/**
 * Un texto escrito por alguien, listo para guardar: sin espacios de más y con la
 * primera letra en mayúscula. El resto queda tal como se escribió, porque "PC" o
 * "TAG" van así a propósito.
 */
export function conMayusculaInicial(texto: string) {
  const limpio = texto.trim().replace(/\s+/g, " ");
  return limpio ? limpio[0].toLocaleUpperCase("es") + limpio.slice(1) : "";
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

/*
 * El período financiero del hogar no es el mes del calendario: va del 25 al 25, y se
 * llama como el mes en que termina. El período "febrero" corre del 25 de enero al 25
 * de febrero, así que el 25 ya cuenta para el mes siguiente y el 24 todavía no.
 * Se escribe AAAA-MM, que ordena solo como texto.
 */

/** A qué período cae ese instante, en la hora de quien lo anota. */
export function periodoDe(ms: number, tzOffsetMinutes: number) {
  const [year, month, day] = diaLocal(ms, tzOffsetMinutes).split("-").map(Number);
  return periodoDesde(year * 12 + (month - 1) + (day >= 25 ? 1 : 0));
}

/** El período como número corrido de meses, para sumarle cuotas y compararlo. */
export function indiceDePeriodo(periodo: string) {
  const [year, month] = periodo.split("-").map(Number);
  return year * 12 + (month - 1);
}

export function periodoDesde(indice: number) {
  return `${Math.floor(indice / 12)}-${String((indice % 12) + 1).padStart(2, "0")}`;
}

/** Un período bien escrito, para no confiar en lo que llegue del navegador. */
export function esPeriodo(periodo: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo);
}

/**
 * Lo que toca pagar en una cuota. El resto de la división se le carga a la primera,
 * así las cuotas suman exactamente el total y no se pierde ni un peso.
 */
export function montoDeCuota(total: number, cuotas: number, cuota: number) {
  const base = Math.floor(total / cuotas);
  return cuota === 1 ? base + (total - base * cuotas) : base;
}

/** Un día bien escrito y que exista en el calendario: "2026-02-30" no pasa. */
export function esDia(dia: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
  const [year, month, day] = dia.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === dia;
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
