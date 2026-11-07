import { v } from "convex/values";

/*
 * Lo que se le anota a un vehículo. Las mantenciones y las reparaciones pasan por un
 * taller y desglosan mano de obra y repuestos; las compras y los otros gastos llevan
 * una categoría que dice en qué fue.
 *
 * Este archivo no tiene funciones: lo comparten el esquema, el servidor y la pantalla,
 * para que los nombres y las reglas vivan en un solo lugar.
 */
export const tipoDeMovimiento = v.union(
  v.literal("mantencion"),
  v.literal("reparacion"),
  v.literal("compra"),
  v.literal("gasto"),
);

export type Tipo = "mantencion" | "reparacion" | "compra" | "gasto";

export const NOMBRE_DE_TIPO: Record<Tipo, string> = {
  mantencion: "Mantención",
  reparacion: "Reparación",
  compra: "Compra",
  gasto: "Otro gasto",
};

/*
 * Una línea de un movimiento: qué se hizo o se compró y cuánto costó. En el taller
 * además dice de qué es, para saber cuánto fue mano de obra y cuánto repuestos.
 */
export const claseDeItem = v.union(v.literal("obra"), v.literal("repuesto"), v.literal("insumo"));
export type ClaseDeItem = "obra" | "repuesto" | "insumo";

export const NOMBRE_DE_CLASE: Record<ClaseDeItem, string> = {
  obra: "Mano de obra",
  repuesto: "Repuesto",
  insumo: "Insumo",
};

export const itemDeVehiculo = v.object({
  type: v.optional(claseDeItem), // solo en mantenciones y reparaciones
  description: v.string(),
  amount: v.number(),
});

export type Item = { type?: ClaseDeItem; description: string; amount: number };

/** Cuántas líneas caben en un movimiento. */
export const MAX_ITEMS = 50;

/** Cada categoría sabe si es una compra o un gasto: elegirla decide el tipo. */
export const CATEGORIAS = {
  aceite: { nombre: "Aceite de motor", tipo: "compra" },
  filtros: { nombre: "Filtros", tipo: "compra" },
  neumaticos: { nombre: "Neumáticos", tipo: "compra" },
  bateria: { nombre: "Batería", tipo: "compra" },
  repuestos: { nombre: "Repuestos", tipo: "compra" },
  accesorios: { nombre: "Accesorios", tipo: "compra" },
  otraCompra: { nombre: "Otra compra", tipo: "compra" },
  combustible: { nombre: "Combustible", tipo: "gasto" },
  permiso: { nombre: "Permiso de circulación", tipo: "gasto" },
  seguro: { nombre: "Seguro", tipo: "gasto" },
  revision: { nombre: "Revisión técnica", tipo: "gasto" },
  peajes: { nombre: "Peajes y TAG", tipo: "gasto" },
  otroGasto: { nombre: "Otro gasto", tipo: "gasto" },
} as const satisfies Record<string, { nombre: string; tipo: "compra" | "gasto" }>;

export type Categoria = keyof typeof CATEGORIAS;

export const categoriaDeVehiculo = v.union(
  ...(Object.keys(CATEGORIAS) as Categoria[]).map((categoria) => v.literal(categoria)),
);

/** Cada cuántos km toca mantención cuando no se dice otra cosa. */
export const INTERVALO = 10_000;

/** Hasta dónde llega un cuentakilómetros: más que eso es un número mal escrito. */
export const KM_MAXIMO = 2_000_000;

/**
 * La pauta que más se parece a un kilometraje: el auto que entró con 73.000 km iba a
 * la de los 70.000. Es solo una sugerencia, que se corrige si el taller dice otra.
 */
export function pautaCercana(km: number, intervalo: number) {
  const pauta = Math.round(km / intervalo) * intervalo;
  return pauta > 0 ? pauta : intervalo;
}

/**
 * La próxima mantención se cuenta desde el kilometraje en que de verdad se hizo la
 * última, no desde su pauta: la de los 70.000 hecha a los 73.000 deja la siguiente
 * a los 83.000. La pauta avanza aparte, para saber cuál le toca: la de los 80.000.
 */
export function proximaMantencion(
  ultima: { km: number; milestone?: number } | null,
  intervalo: number,
) {
  if (!ultima) return null;
  return {
    km: ultima.km + intervalo,
    pauta: ultima.milestone === undefined ? undefined : ultima.milestone + intervalo,
  };
}

/** La patente como se guarda: en mayúsculas y sin espacios, puntos ni guiones. */
export function patenteLimpia(patente: string) {
  return patente.toUpperCase().replace(/[\s.·-]/g, "");
}
