// ============================================================================
// ELEGIR EL EMBLEMA DE UN EJÉRCITO: el de su facción, uno diseñado, el de otra
// facción o una imagen propia. El mismo al CREAR el ejército y al EDITARLO
// (ver emblemaElegido para lo que se guarda y cómo).
//
// A la izquierda, el emblema tal y como se va a ver —el mismo recuadro que los
// de facción—; a la derecha, las cuatro maneras de tenerlo, como botones que se
// ven todos a la vez, y debajo lo que pide la elegida.
// ============================================================================
import { useRef, useState } from 'react'
import { clsx } from 'clsx'
import { hashDeContenido, uploadImageAtKey } from '@/data/network/images'
import { urlDelEmblemaDeLista } from '@/domain/armyEmblem'
import { PREFIJO_DISENO, disenoDesdeClave, disenoPorDefecto, urlDeEmblema } from '@/domain/emblemaDeEjercito'
import { EmblemaDesignerModal } from '@/features/army-lists/EmblemaDesignerModal'
import type { EmblemaElegido } from '@/features/army-lists/emblemaElegido'
import { useFigurasDeEmblema } from '@/shared/hooks/useFigurasDeEmblema'
import { compressImageFile } from '@/shared/image'
import { Button } from '@/shared/ui/Button'
import { Select } from '@/shared/ui/Select'
import type { Faction } from '@/domain/types'

type Origen = 'faccion' | 'disenado' | 'otra' | 'imagen'

const ORIGENES: { valor: Origen; etiqueta: string }[] = [
  { valor: 'faccion', etiqueta: 'De su facción' },
  { valor: 'disenado', etiqueta: 'Diseñado' },
  { valor: 'otra', etiqueta: 'De otra facción' },
  { valor: 'imagen', etiqueta: 'Imagen propia' },
]

/** El emblema en su recuadro: cuadrado, esquina suave, sombra fuera y dentro, como los de facción. */
export function MarcoDeEmblema({ url, className }: { url: string | null; className?: string }) {
  return (
    <span
      className={clsx(
        'relative inline-block shrink-0 overflow-hidden rounded-sm bg-parchment-dark/50 shadow-md shadow-black/25',
        className,
      )}
    >
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <span className="grid h-full w-full place-items-center text-micro text-ink-soft/60">Sin emblema</span>
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-sm"
        style={{ boxShadow: 'inset 0 0 12px rgba(20,14,6,0.35)' }}
      />
    </span>
  )
}

export function SelectorDeEmblema({
  factionId,
  facciones,
  valor,
  onChange,
  onError,
}: {
  /** La facción del ejército (la del emblema por defecto y el color del diseño inicial). */
  factionId: number | null
  facciones: Faction[]
  valor: EmblemaElegido
  onChange: (valor: EmblemaElegido) => void
  onError: (mensaje: string | null) => void
}) {
  const [disenando, setDisenando] = useState(false)
  // Las figuras solo hacen falta para pintar un diseño sin subir todavía.
  const figuras = useFigurasDeEmblema(valor.diseno != null)
  const [subiendo, setSubiendo] = useState(false)
  const archivoRef = useRef<HTMLInputElement>(null)

  const faccion = facciones.find((f) => f.id === factionId) ?? null
  // Los diseñados se guardan con su diseño dentro del nombre (ver
  // claveDeDiseno), así que se reconocen y se pueden REABRIR.
  const disenoGuardado = disenoDesdeClave(valor.emblemKey)
  const origen: Origen =
    valor.diseno != null || (valor.emblemKey ?? '').startsWith(PREFIJO_DISENO)
      ? 'disenado'
      : valor.emblemKey
        ? 'imagen'
        : valor.emblemFactionId != null
          ? 'otra'
          : 'faccion'
  const url =
    valor.diseno != null
      ? urlDeEmblema(valor.diseno, figuras)
      : factionId != null
        ? urlDelEmblemaDeLista(
            { factionId, emblemFactionId: valor.emblemFactionId, emblemKey: valor.emblemKey },
            facciones,
          )
        : null

  function elegir(o: Origen) {
    onError(null)
    if (o === 'faccion') onChange({ emblemFactionId: null, emblemKey: null, diseno: null })
    else if (o === 'otra')
      onChange({ emblemFactionId: valor.emblemFactionId ?? factionId, emblemKey: null, diseno: null })
    else if (o === 'disenado') setDisenando(true)
    else archivoRef.current?.click()
  }

  async function subirImagen(file: File | undefined) {
    if (!file) return
    setSubiendo(true)
    onError(null)
    try {
      // Cuadrada y al tamaño de los emblemas de facción (480): el recuadro es
      // el mismo en todas partes.
      const comprimida = await compressImageFile(file, { maxSize: 480, keepAlpha: true })
      const ext = comprimida.mime === 'image/png' ? 'png' : comprimida.mime === 'image/jpeg' ? 'jpg' : 'webp'
      const key = `emblemas/${await hashDeContenido(comprimida.bytes)}.${ext}`
      await uploadImageAtKey(key, comprimida.bytes, comprimida.mime)
      onChange({ emblemFactionId: null, emblemKey: key, diseno: null })
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubiendo(false)
    }
  }

  return (
    <div className="flex items-start gap-4 rounded-sm border border-rule-dark/30 bg-parchment-dark/20 p-3">
      <MarcoDeEmblema url={url} className="h-20 w-20" />

      <div className="min-w-0 flex-1 space-y-2.5">
        <div role="radiogroup" aria-label="De dónde sale el emblema" className="grid grid-cols-2 gap-1">
          {ORIGENES.map((o) => {
            const activo = o.valor === origen
            return (
              <button
                key={o.valor}
                type="button"
                role="radio"
                aria-checked={activo}
                onClick={() => elegir(o.valor)}
                className={clsx(
                  'h-8 rounded-sm border px-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-bronze/50 focus-visible:outline-none',
                  activo
                    ? 'border-maroon bg-maroon text-parchment shadow-sm shadow-black/20'
                    : 'border-rule-dark/40 bg-parchment/70 text-ink-soft hover:border-bronze hover:text-ink',
                )}
              >
                {o.etiqueta}
              </button>
            )
          })}
        </div>

        {origen === 'disenado' && (
          <Button size="sm" className="h-8" onClick={() => setDisenando(true)}>
            Editar el diseño…
          </Button>
        )}
        {origen === 'otra' && (
          <Select
            label=""
            value={valor.emblemFactionId ?? ''}
            onChange={(e) =>
              onChange({ emblemFactionId: Number(e.target.value) || null, emblemKey: null, diseno: null })
            }
          >
            {facciones.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        )}
        {origen === 'imagen' && (
          <Button size="sm" className="h-8" disabled={subiendo} onClick={() => archivoRef.current?.click()}>
            {subiendo ? 'Subiendo…' : 'Cambiar la imagen…'}
          </Button>
        )}
        {origen === 'faccion' && faccion && <p className="text-xs text-ink-soft">El de {faccion.name}.</p>}
      </div>

      <input
        ref={archivoRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void subirImagen(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {/* Al aceptar NO se sube nada: el diseño queda apuntado y se sube al guardar el ejército. */}
      {disenando && (
        <EmblemaDesignerModal
          inicial={valor.diseno ?? disenoGuardado ?? disenoPorDefecto(faccion?.color ?? null)}
          guardando={false}
          onCancel={() => setDisenando(false)}
          onAceptar={(d) => {
            onChange({ emblemFactionId: null, emblemKey: null, diseno: d })
            setDisenando(false)
          }}
        />
      )}
    </div>
  )
}
