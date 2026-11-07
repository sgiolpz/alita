/*
 * Fotos y comprobantes. Una foto del teléfono pesa varios megas y de ella solo hace
 * falta poder leer una boleta, así que antes de subirla se achica a un lado de 1600 px.
 * Los PDF van tal cual.
 */

const MAX_BYTES = 10 * 1024 * 1024;
const LADO = 1600;

/** Lo que se acepta en el selector de archivos. */
export const ACEPTA = "image/*,application/pdf";

export class ArchivoInvalido extends Error {}

/** Deja el archivo listo para subir, o explica por qué no se puede. */
export async function preparar(archivo: File): Promise<Blob> {
  if (archivo.type === "application/pdf") return dentroDelLimite(archivo);
  if (!archivo.type.startsWith("image/")) {
    throw new ArchivoInvalido(`${archivo.name} no es una foto ni un PDF.`);
  }

  try {
    return await achicar(archivo);
  } catch {
    // Un formato que el navegador no sabe dibujar se sube como vino, si no es enorme.
    return dentroDelLimite(archivo);
  }
}

/** Sube un archivo a la dirección que dio Convex y devuelve con qué nombre quedó guardado. */
export async function subir(url: string, archivo: Blob): Promise<string> {
  const respuesta = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": archivo.type },
    body: archivo,
  });
  if (!respuesta.ok) throw new Error("No se pudo subir el archivo. Inténtalo otra vez.");
  const { storageId } = (await respuesta.json()) as { storageId: string };
  return storageId;
}

function dentroDelLimite(archivo: Blob & { name?: string }) {
  if (archivo.size > MAX_BYTES) {
    throw new ArchivoInvalido(`${archivo.name ?? "El archivo"} pesa más de 10 MB.`);
  }
  return archivo;
}

async function achicar(archivo: File): Promise<Blob> {
  // createImageBitmap respeta la orientación que guardó la cámara.
  const imagen = await createImageBitmap(archivo);
  const escala = Math.min(1, LADO / Math.max(imagen.width, imagen.height));
  const ancho = Math.round(imagen.width * escala);
  const alto = Math.round(imagen.height * escala);

  const lienzo = document.createElement("canvas");
  lienzo.width = ancho;
  lienzo.height = alto;
  lienzo.getContext("2d")!.drawImage(imagen, 0, 0, ancho, alto);
  imagen.close();

  const jpg = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, "image/jpeg", 0.82));
  if (!jpg) throw new Error("No se pudo preparar la foto.");
  // Si achicarla no ganó nada, mejor la original.
  return jpg.size < archivo.size ? jpg : dentroDelLimite(archivo);
}
