import { ref } from "vue";

const CLAVE = "alita:sesion";

/**
 * El token de la sesión abierta. Vive en el navegador y viaja en cada llamada a Convex,
 * que es quien decide si sigue siendo válido.
 */
export const token = ref<string | null>(leer());

export function setToken(nuevo: string | null) {
  token.value = nuevo;
  try {
    if (nuevo) localStorage.setItem(CLAVE, nuevo);
    else localStorage.removeItem(CLAVE);
  } catch {
    // En navegación privada no se puede guardar; la sesión durará lo que dure la pestaña.
  }
}

function leer() {
  try {
    return localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}
