const hora = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit" });
const fechaLarga = new Intl.DateTimeFormat("es-CL", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

export {
  kilos,
  pesos as money,
  numeroDeKilos,
  portionLabel,
  porcionDeMezcla,
  variacion,
} from "../../convex/formato";

/** La palabra que corresponde: uno o varios. `plural(1, "porción", "porciones")`. */
export const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);
export const time = (ms: number) => hora.format(new Date(ms));
export const longDate = (ms: number) => fechaLarga.format(new Date(ms));

const fechaCorta = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" });
export const shortDate = (ms: number) => fechaCorta.format(new Date(ms));

/** Cómo se nombra un día en el historial: "Hoy", "Ayer" o su fecha completa. */
export function dayLabel(key: string) {
  return diaCercano(key) ?? fechaLarga.format(desdeClave(key));
}

/** El mismo día dicho en corto, para una fila: "Hoy", "Ayer" o "5 sept". */
export function shortDayLabel(key: string) {
  return diaCercano(key) ?? fechaCorta.format(desdeClave(key));
}

/** Los dos días que tienen nombre propio; el resto se dice con su fecha. */
function diaCercano(key: string) {
  const hoy = new Date();
  const ayer = new Date();
  ayer.setDate(ayer.getDate() - 1);

  if (key === isoDay(hoy)) return "Hoy";
  if (key === isoDay(ayer)) return "Ayer";
  return null;
}

function desdeClave(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function isoDay(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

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
