// ============================================================================
// LAS HOJAS DE UN ARCHIVO DE CODEXMAKER (el .json que guarda el programa de
// referencia de las hojas de unidad), para traer de él la PRESENTACIÓN: la
// ilustración, su encuadre y el alto de la tarjeta.
//
// SOLO LA PRESENTACIÓN. El archivo trae también nombre, puntos, atributos,
// reglas y opciones, pero eso es texto libre de una hoja impresa: los datos
// de la aplicación viven en el Editor y no se tocan desde aquí. Por eso solo
// se leen los campos `illu*` y `cardMaxHeight`, que son los mismos que guarda
// unit_sheets y significan lo mismo (WHArmy copió el encuadre de CodexMaker:
// ancho en % de la tarjeta, posición en px).
//
// EMPAREJAR por nombre. Los nombres de una hoja y los de la aplicación casi
// nunca coinciden letra a letra ("0-1 Horda de Ratas" / "Horda de ratas",
// "Portadores del Incensario" / "Portadores de incensario"), así que se
// comparan por una CLAVE que ignora mayúsculas, tildes, el "0-1", las
// palabras de enlace y los plurales. Lo que no empareja así lo elige quien
// importa, a mano.
// ============================================================================

export interface HojaDeCodexMaker {
  /** Posición en el archivo: es lo que identifica a la hoja (dos pueden llamarse igual). */
  indice: number
  titulo: string
  /** Nombre de la unidad en la hoja, a veces con su "0-1" delante. */
  nombre: string
  /** La ilustración como data: URL. null = la hoja no tiene. */
  imagen: string | null
  nombreDeArchivo: string | null
  anchoPct: number
  posX: number | null
  posY: number | null
  brillo: number
  volteada: boolean
  altoMaximo: number
}

function numero(valor: unknown, porDefecto: number): number {
  const n = typeof valor === 'number' ? valor : Number(valor)
  return Number.isFinite(n) ? n : porDefecto
}

function numeroONulo(valor: unknown): number | null {
  if (valor == null || valor === '') return null
  const n = typeof valor === 'number' ? valor : Number(valor)
  return Number.isFinite(n) ? n : null
}

/**
 * Lee el archivo. Lanza un error con un mensaje para quien importa si no es
 * un archivo de CodexMaker: es lo único que puede salir mal antes de empezar.
 */
export function leerArchivoDeCodexMaker(texto: string): HojaDeCodexMaker[] {
  let datos: unknown
  try {
    datos = JSON.parse(texto)
  } catch {
    throw new Error('El archivo no es un JSON válido.')
  }
  const hojas = (datos as { sheets?: unknown })?.sheets
  if (!Array.isArray(hojas)) throw new Error('El archivo no tiene hojas de CodexMaker.')
  return hojas.map((bruta, indice) => {
    const h = (bruta ?? {}) as Record<string, unknown>
    const titulo = String(h.title ?? '').trim()
    const imagen = typeof h.illuData === 'string' && h.illuData.startsWith('data:image/') ? h.illuData : null
    return {
      indice,
      titulo,
      nombre: String(h.uname ?? h.title ?? '').trim(),
      imagen,
      nombreDeArchivo: typeof h.illuOriginalName === 'string' && h.illuOriginalName ? h.illuOriginalName : null,
      anchoPct: Math.round(numero(h.illuWidthPct, 34)),
      posX: numeroONulo(h.illuPosX),
      posY: numeroONulo(h.illuPosY),
      brillo: Math.round(numero(h.illuBrightness, 100)),
      volteada: h.illuFlipped === true,
      altoMaximo: Math.round(numero(h.cardMaxHeight, 800)),
    }
  })
}

/** Las palabras que no distinguen una unidad de otra. */
const DE_ENLACE = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y'])

/**
 * La clave con la que se comparan los nombres: "0-1 Portadores del
 * Incensario" y "Portadores de incensario" dan las dos "portadore incensario".
 */
export function claveDeNombre(nombre: string): string {
  return (
    nombre
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/^\s*0\s*-\s*1\s+/, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((p) => p && !DE_ENLACE.has(p))
      // El plural: "Ratas" y "Rata", "Grupos" y "Grupo". Basta con quitar la
      // ese final, porque se le quita a los dos lados por igual.
      .map((p) => (p.length > 3 && p.endsWith('s') ? p.slice(0, -1) : p))
      .join(' ')
  )
}

/**
 * Las claves por las que puede reconocerse un destino. La segunda es para las
 * opciones con ficha, que se llaman "Grupo de apoyo: Amerratadora": en
 * CodexMaker hay UNA hoja de "Grupos de Apoyo" para todas ellas.
 */
function clavesDeDestino(nombre: string): string[] {
  const claves = [claveDeNombre(nombre)]
  const dosPuntos = nombre.indexOf(':')
  if (dosPuntos > 0) claves.push(claveDeNombre(nombre.slice(0, dosPuntos)))
  return claves
}

/**
 * Qué hoja le corresponde a cada destino (por su clave, "u:12", "m:3"…),
 * o null si ninguna. Solo se proponen hojas CON imagen: sin ella no hay nada
 * que traer.
 */
export function emparejarHojas(
  destinos: { clave: string; nombre: string }[],
  hojas: HojaDeCodexMaker[],
): Map<string, number | null> {
  const porClave = new Map<string, number>()
  for (const hoja of hojas) {
    if (!hoja.imagen) continue
    for (const nombre of [hoja.nombre, hoja.titulo]) {
      const clave = claveDeNombre(nombre)
      if (clave && !porClave.has(clave)) porClave.set(clave, hoja.indice)
    }
  }
  const resultado = new Map<string, number | null>()
  for (const destino of destinos) {
    const encontrada = clavesDeDestino(destino.nombre)
      .map((c) => porClave.get(c))
      .find((i) => i != null)
    resultado.set(destino.clave, encontrada ?? null)
  }
  return resultado
}

/** Los bytes de una data: URL, para subirlos como cualquier otra imagen. */
export function bytesDeDataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const coma = dataUrl.indexOf(',')
  const cabecera = dataUrl.slice(0, coma)
  const mime = cabecera.slice(5).split(';')[0] || 'application/octet-stream'
  const binario = atob(dataUrl.slice(coma + 1))
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return { bytes, mime }
}
