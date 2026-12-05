// ============================================================================
// Las figuras del emblema, pedidas cuando hacen falta y compartidas por todos.
//
// El catálogo son 650 kB que no tiene sentido descargar en cada visita (ver
// domain/emblemaFiguras). Este enlace lo pide al montar y devuelve null hasta
// que llega; quien lo use tiene que pintar bien con null, que es exactamente lo
// que hace svgDeEmblema: campo, partición y contorno, sin figura.
//
// Después de la primera vez ya está en memoria, así que el `null` inicial solo
// se ve una vez por pestaña.
// ============================================================================
import { useEffect, useState } from 'react'
import { cargarFiguras, figurasEnMemoria, type CatalogoDeFiguras } from '@/domain/emblemaFiguras'

/**
 * `necesarias` en false no pide nada (y devuelve las que haya en memoria): el
 * selector de emblema no las necesita mientras no se esté enseñando un diseño,
 * y descargar 700 kB al abrir "Nuevo ejército" solo por si acaso se notaba.
 */
export function useFigurasDeEmblema(necesarias = true): CatalogoDeFiguras | null {
  const [figuras, setFiguras] = useState<CatalogoDeFiguras | null>(figurasEnMemoria)

  useEffect(() => {
    if (figuras || !necesarias) return
    let vivo = true
    void cargarFiguras().then((f) => {
      if (vivo) setFiguras(f)
    })
    return () => {
      vivo = false
    }
  }, [figuras, necesarias])

  return figuras
}
