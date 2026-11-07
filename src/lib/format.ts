const hora = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit" });
const fechaLarga = new Intl.DateTimeFormat("es-CL", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

export {
  conMayusculaInicial,
  indiceDePeriodo,
  kilos,
  pesos as money,
  montoDeCuota,
  numeroDeKilos,
  periodoDesde,
  portionLabel,
  porcionDeMezcla,
  variacion,
} from "../../convex/formato";

/** La palabra que corresponde: uno o varios. `plural(1, "porción", "porciones")`. */
export const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);
export const time = (ms: number) => hora.format(new Date(ms));
/** El número del día. En un período del 25 al 25 no se repite, así que basta para ubicarlo. */
export const dayOfMonth = (ms: number) => new Date(ms).getDate();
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

const mesYAno = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" });
const mesCorto = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" });

/** El período dicho como se lee: "septiembre de 2026". */
export function periodLabel(periodo: string) {
  return mesYAno.format(finDePeriodo(periodo));
}

/** El mes solo, para las listas donde el año se repite: "septiembre". */
export function periodMonth(periodo: string) {
  return periodLabel(periodo).replace(/ de \d{4}$/, "");
}

/** Los bordes del ciclo, que no son los del mes: "25 ago al 25 sept". */
export function periodRange(periodo: string) {
  const fin = finDePeriodo(periodo);
  const inicio = new Date(fin.getFullYear(), fin.getMonth() - 1, 25);
  return `${mesCorto.format(inicio)} al ${mesCorto.format(fin)}`;
}

/** El día en que cierra el período: el 25 del mes que le da el nombre. */
function finDePeriodo(periodo: string) {
  const [year, month] = periodo.split("-").map(Number);
  return new Date(year, month - 1, 25);
}

/** Un número con sus miles marcados, como los montos: 73.000. */
export const miles = (n: number) =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Kilómetros como se leen en el tablero: 73.000 km. */
export const km = (n: number) => `${miles(n)} km`;

const fechaConAno = new Intl.DateTimeFormat("es-CL", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Un día con su año, para historias que cruzan años: "5 sept 2026". */
export const dayWithYear = (key: string) => fechaConAno.format(desdeClave(key));

/** El día de hoy escrito como se guarda: AAAA-MM-DD. */
export const todayKey = () => isoDay(new Date());
