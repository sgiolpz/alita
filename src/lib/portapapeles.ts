/**
 * Copia un texto para pegarlo en otra aplicación. El portapapeles moderno solo existe
 * en páginas seguras y con permiso; si falla, se copia a la antigua con un área de
 * texto escondida, que sigue funcionando en los navegadores de teléfono más viejos.
 */
export async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}
