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

export function dayRange(date = new Date()) {
  const since = new Date(date);
  since.setHours(0, 0, 0, 0);
  const until = new Date(since);
  until.setDate(until.getDate() + 1);
  return { since: since.getTime(), until: until.getTime() };
}

export function portionLabel(type: "gramos" | "unidad", size: number) {
  if (type === "gramos") return `${size} g`;
  return size === 1 ? "1 unidad" : `${size} unidades`;
}
