// ============================================================================
// EL EMBLEMA ELEGIDO para un ejército, mientras se está eligiendo (al crearlo o
// al editarlo; ver SelectorDeEmblema), y cómo se guarda.
//
// Tres maneras de no tener imagen propia y una de tenerla:
//  - nada (las tres cosas a null): el de su facción, que sigue a la facción;
//  - `emblemFactionId`: el de otra facción;
//  - `diseno`: uno diseñado que todavía NO se ha subido (se previsualiza en
//    SVG y se sube al guardar, no en cada clic);
//  - `emblemKey`: una imagen ya subida (propia, o un diseño de antes).
// ============================================================================
import { ArmyListRepository } from '@/data/repositories/armyListRepository'
import { hashDeContenido, uploadImageAtKey } from '@/data/network/images'
import { claveDeDiseno, svgDeEmblema, type DisenoDeEmblema } from '@/domain/emblemaDeEjercito'
import { cargarFiguras } from '@/domain/emblemaFiguras'
import { rasterizarSvg } from '@/shared/image'

export interface EmblemaElegido {
  emblemFactionId: number | null
  emblemKey: string | null
  diseno: DisenoDeEmblema | null
}

export const EMBLEMA_DE_SU_FACCION: EmblemaElegido = { emblemFactionId: null, emblemKey: null, diseno: null }

/**
 * Rasteriza un emblema diseñado y lo sube. Devuelve su clave.
 *
 * AQUÍ SÍ SE ESPERA a las figuras: lo que se sube es la imagen definitiva, y
 * subirla sin la figura porque el catálogo no había llegado sería guardar un
 * escudo vacío para siempre. A 960 y no a 480: el emblema se mira en grande en
 * el diseñador y en la ficha del ejército, y en una pantalla de las de ahora
 * un cuadro de 180 puntos ya son 360 píxeles de verdad.
 */
async function subirDiseno(d: DisenoDeEmblema): Promise<string> {
  const imagen = await rasterizarSvg(svgDeEmblema(d, await cargarFiguras()), 960)
  const ext = imagen.mime === 'image/webp' ? 'webp' : imagen.mime === 'image/png' ? 'png' : 'jpg'
  const clave = claveDeDiseno(d, await hashDeContenido(imagen.bytes), ext)
  await uploadImageAtKey(clave, imagen.bytes, imagen.mime)
  return clave
}

/** Guarda el emblema elegido en la lista (subiendo antes el diseño, si lo hay). Devuelve lo que queda guardado. */
export async function guardarEmblema(
  listId: number,
  e: EmblemaElegido,
): Promise<{ emblemFactionId: number | null; emblemKey: string | null }> {
  const emblemKey = e.diseno != null ? await subirDiseno(e.diseno) : e.emblemKey
  const emblemFactionId = e.diseno != null ? null : e.emblemFactionId
  await ArmyListRepository.setEmblem(listId, emblemFactionId, emblemKey)
  return { emblemFactionId, emblemKey }
}
