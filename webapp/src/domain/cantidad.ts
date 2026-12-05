// ============================================================================
// Qué control de cantidad toca para un mínimo y un máximo, y cómo se acota un
// número a ellos. Lo pinta shared/ui/SelectorDeCantidad; aquí, sin pantalla,
// para poder probarlo.
// ============================================================================

/** Hasta dónde llega el deslizador cuando la unidad no tiene máximo. */
export const TOPE_SIN_MAXIMO = 40

/** Con cuántos valores posibles se pintan botones en vez de deslizador. */
const MAXIMO_DE_BOTONES = 5

export type FormaDelSelector = 'fijo' | 'botones' | 'deslizador'

/** Qué control toca para un mínimo y un máximo. Puro, para poder probarlo. */
export function formaDelSelector(min: number, max: number | null): FormaDelSelector {
  if (max != null && max <= min) return 'fijo'
  if (max != null && max - min + 1 <= MAXIMO_DE_BOTONES) return 'botones'
  return 'deslizador'
}

/** Lleva un número a lo permitido. Sin máximo, no hay techo (el deslizador sí lo tiene). */
export function acotar(valor: number, min: number, max: number | null): number {
  const n = Number.isFinite(valor) ? Math.round(valor) : min
  return Math.max(min, max != null ? Math.min(max, n) : n)
}
