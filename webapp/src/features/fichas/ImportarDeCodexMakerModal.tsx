// ============================================================================
// IMPORTAR LAS ILUSTRACIONES DE UN ARCHIVO DE CODEXMAKER a las hojas de una
// facción (ver domain/hojasDeCodexMaker).
//
// Solo la presentación —ilustración, encuadre, brillo, volteo y alto de la
// tarjeta—: los datos de las unidades no se tocan. Cada ficha de la facción
// sale con la hoja que le corresponde por nombre, y la que no empareje se
// elige a mano. Las que ya tienen ilustración se respetan salvo que se pida
// reemplazarlas.
// ============================================================================
import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { UnitSheetRepository, type SheetTarget } from '@/data/repositories/unitSheetRepository'
import {
  bytesDeDataUrl,
  emparejarHojas,
  leerArchivoDeCodexMaker,
  type HojaDeCodexMaker,
} from '@/domain/hojasDeCodexMaker'
import { compressImageFile, MAX_ILLUSTRATION_BYTES } from '@/shared/image'
import { useAsync } from '@/shared/hooks/useAsync'
import { Modal } from '@/shared/ui/Modal'
import { Button } from '@/shared/ui/Button'
import { ImageIcon } from '@/shared/ui/icons'

export interface DestinoDeHoja {
  /** "u:12", "m:3", "o:5", como en la página de Hojas. */
  clave: string
  nombre: string
  target: SheetTarget
}

/** Lo mismo que hace la página al subir una ilustración a mano: mismo tope de tamaño y de peso. */
async function prepararImagen(hoja: HojaDeCodexMaker): Promise<{ bytes: Uint8Array; mime: string }> {
  const { bytes, mime } = bytesDeDataUrl(hoja.imagen as string)
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  const archivo = new File([buffer], hoja.nombreDeArchivo ?? hoja.titulo, { type: mime })
  return compressImageFile(archivo, { maxSize: 1100, maxBytes: MAX_ILLUSTRATION_BYTES })
}

export function ImportarDeCodexMakerModal({
  factionId,
  destinos,
  onClose,
  onImportado,
}: {
  factionId: number
  destinos: DestinoDeHoja[]
  onClose: () => void
  onImportado: () => void
}) {
  const [hojas, setHojas] = useState<HojaDeCodexMaker[] | null>(null)
  const [nombreDelArchivo, setNombreDelArchivo] = useState<string | null>(null)
  const [eleccion, setEleccion] = useState<Map<string, number | null>>(new Map())
  const [reemplazar, setReemplazar] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progreso, setProgreso] = useState<{ hechas: number; total: number } | null>(null)
  const [fallos, setFallos] = useState<string[]>([])
  const [terminado, setTerminado] = useState(false)

  const { data: conImagen } = useAsync(() => UnitSheetRepository.getKeysWithIllustration(factionId), [factionId])
  const yaTiene = (clave: string) => conImagen?.has(clave) ?? false

  async function leer(archivo: File | undefined) {
    if (!archivo) return
    setError(null)
    try {
      const leidas = leerArchivoDeCodexMaker(await archivo.text())
      setHojas(leidas)
      setNombreDelArchivo(archivo.name)
      setEleccion(emparejarHojas(destinos, leidas))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const conIlustracion = useMemo(() => (hojas ?? []).filter((h) => h.imagen), [hojas])
  const aImportar = destinos.filter((d) => eleccion.get(d.clave) != null && (reemplazar || !yaTiene(d.clave)))
  const usadas = new Set([...eleccion.values()].filter((i): i is number => i != null))
  const sinUsar = conIlustracion.filter((h) => !usadas.has(h.indice))

  async function importar() {
    if (!hojas) return
    setProgreso({ hechas: 0, total: aImportar.length })
    setFallos([])
    const fallidas: string[] = []
    for (const [i, destino] of aImportar.entries()) {
      const hoja = hojas[eleccion.get(destino.clave) as number]
      try {
        const actual = await UnitSheetRepository.get(destino.target)
        const { bytes, mime } = await prepararImagen(hoja)
        // Lo demás de la ficha (anchos de apartado, perfiles ocultos,
        // completada, escudo) se queda como estaba.
        await UnitSheetRepository.save(
          destino.target,
          {
            ...actual,
            illuWidthPct: hoja.anchoPct,
            illuPosX: hoja.posX,
            illuPosY: hoja.posY,
            illuBrightness: hoja.brillo,
            illuFlipped: hoja.volteada,
            cardMaxHeight: hoja.altoMaximo,
          },
          { illu: { bytes, mime, originalName: hoja.nombreDeArchivo ?? hoja.titulo } },
        )
      } catch (err) {
        fallidas.push(`${destino.nombre}: ${err instanceof Error ? err.message : String(err)}`)
      }
      setProgreso({ hechas: i + 1, total: aImportar.length })
    }
    setFallos(fallidas)
    setTerminado(true)
    onImportado()
  }

  const ocupado = progreso != null && !terminado

  return (
    <Modal
      title="Importar de CodexMaker"
      onClose={ocupado ? () => {} : onClose}
      widthClassName="max-w-2xl"
      footer={
        terminado ? (
          <Button variant="primary" onClick={onClose}>
            Cerrar
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={ocupado}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={() => void importar()} disabled={ocupado || aImportar.length === 0}>
              {ocupado
                ? `Importando ${progreso.hechas} de ${progreso.total}…`
                : `Importar ${aImportar.length} ${aImportar.length === 1 ? 'ilustración' : 'ilustraciones'}`}
            </Button>
          </>
        )
      }
    >
      {!hojas ? (
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-sm border border-dashed border-rule-dark/50 bg-parchment/60 px-4 py-10 text-sm text-ink-soft transition-colors hover:border-bronze hover:text-ink">
          <ImageIcon className="h-6 w-6" />
          Elegir archivo .json
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => void leer(e.target.files?.[0])}
          />
        </label>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-ink-soft">
            <span className="truncate">
              <span className="font-medium text-ink">{nombreDelArchivo}</span> · {conIlustracion.length} con ilustración
            </span>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                className="accent-maroon"
                checked={reemplazar}
                disabled={ocupado || terminado}
                onChange={(e) => setReemplazar(e.target.checked)}
              />
              Reemplazar las que ya tienen ilustración
            </label>
          </div>

          <ul className="divide-y divide-rule-dark/20 rounded-sm border border-rule-dark/40 bg-parchment/70">
            {destinos.map((destino) => {
              const elegida = eleccion.get(destino.clave) ?? null
              const hoja = elegida != null ? hojas[elegida] : null
              const tiene = yaTiene(destino.clave)
              const seSalta = tiene && !reemplazar
              return (
                <li
                  key={destino.clave}
                  className={clsx('flex items-center gap-3 px-3 py-1.5', seSalta && hoja && 'opacity-55')}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[2px] border border-rule-dark/30 bg-parchment-dark/40">
                    {hoja?.imagen ? (
                      <img src={hoja.imagen} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <ImageIcon className="h-4 w-4 text-ink-soft/30" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-ink">{destino.nombre}</span>
                    {tiene && <span className="block text-micro text-ink-soft/70">Ya tiene ilustración</span>}
                  </span>
                  <select
                    aria-label={`Hoja de CodexMaker para ${destino.nombre}`}
                    value={elegida ?? ''}
                    disabled={ocupado || terminado}
                    onChange={(e) =>
                      setEleccion((m) =>
                        new Map(m).set(destino.clave, e.target.value === '' ? null : Number(e.target.value)),
                      )
                    }
                    className="w-36 shrink-0 rounded-sm border border-rule-dark/50 bg-parchment/70 px-2 py-1 text-xs text-ink outline-none focus:border-bronze focus:ring-2 focus:ring-bronze/25 sm:w-56"
                  >
                    <option value="">—</option>
                    {conIlustracion.map((h) => (
                      <option key={h.indice} value={h.indice}>
                        {h.titulo || h.nombre}
                      </option>
                    ))}
                  </select>
                </li>
              )
            })}
          </ul>

          {sinUsar.length > 0 && (
            <p className="text-xs text-ink-soft">
              <span className="font-medium">Sin usar:</span> {sinUsar.map((h) => h.titulo || h.nombre).join(', ')}
            </p>
          )}
        </div>
      )}

      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      {terminado && (
        <p className={clsx('mt-3 text-sm', fallos.length > 0 ? 'text-danger' : 'text-ink')}>
          {fallos.length === 0
            ? `${progreso?.total ?? 0} ilustraciones importadas.`
            : `Fallaron ${fallos.length}: ${fallos.join(' · ')}`}
        </p>
      )}
    </Modal>
  )
}
