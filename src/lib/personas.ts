/**
 * Un color por persona, el mismo en toda la aplicación: así se reconoce de quién es
 * un gasto o un pesaje sin tener que leer el nombre.
 *
 * El orden lo fija el servidor, que siempre manda a la gente ordenada por nombre, de
 * modo que a cada quien le toca siempre el mismo color en todas las pantallas.
 */
export type Tono = {
  /** Para una píldora con el nombre adentro. */
  chip: string;
  /** Para un punto al lado del nombre. */
  punto: string;
  /** Para una línea o un texto de ese color. */
  linea: string;
};

const TONOS: Tono[] = [
  { chip: "bg-brote/15 text-brote", punto: "bg-brote", linea: "text-brote" },
  {
    chip: "bg-tostado-500/20 text-tostado-600",
    punto: "bg-tostado-500",
    linea: "text-tostado-500",
  },
  { chip: "bg-cacao-900/10 text-cacao-900", punto: "bg-cacao-900", linea: "text-cacao-900" },
  { chip: "bg-quemado/12 text-quemado", punto: "bg-quemado", linea: "text-quemado" },
];

/** El color de cada quien, por identificador, en el orden en que vino la gente. */
export function tonosDe(personas: { _id: string }[]) {
  return new Map(personas.map((persona, i) => [persona._id, TONOS[i % TONOS.length]]));
}

/** Con quién no esté en la lista —una cuenta borrada— se usa un tono neutro. */
export const TONO_NEUTRO: Tono = {
  chip: "bg-piel-700/12 text-piel-800",
  punto: "bg-piel-700",
  linea: "text-piel-700",
};
