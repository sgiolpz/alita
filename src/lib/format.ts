const clp = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

const hora = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit" });
const fechaLarga = new Intl.DateTimeFormat("es-CL", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

export const money = (value: number) => clp.format(Math.round(value));
export const time = (ms: number) => hora.format(new Date(ms));
export const longDate = (ms: number) => fechaLarga.format(new Date(ms));

/** Cómo se nombra un día en el historial: "Hoy", "Ayer" o su fecha completa. */
export function dayLabel(key: string) {
  const hoy = new Date();
  const ayer = new Date();
  ayer.setDate(ayer.getDate() - 1);

  if (key === isoDay(hoy)) return "Hoy";
  if (key === isoDay(ayer)) return "Ayer";

  const [year, month, day] = key.split("-").map(Number);
  return fechaLarga.format(new Date(year, month - 1, day));
}

function isoDay(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function portionLabel(type: "gramos" | "unidad", size: number) {
  if (type === "gramos") return `${size} g`;
  return size === 1 ? "1 unidad" : `${size} unidades`;
}

const fechaCorta = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" });
export const shortDate = (ms: number) => fechaCorta.format(new Date(ms));

/** Cuánto lleva esperando una deuda, dicho como lo diría una persona. */
export function daysAgo(ms: number) {
  const inicio = new Date(ms);
  inicio.setHours(0, 0, 0, 0);
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const dias = Math.round((hoy.getTime() - inicio.getTime()) / 86_400_000);
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  if (dias < 31) return `hace ${dias} días`;
  return `desde el ${shortDate(ms)}`;
}
