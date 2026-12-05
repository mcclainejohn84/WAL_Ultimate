// ============================================================================
// CUÁNTAS: el número de miniaturas de una unidad (o de una de sus tropas) sin
// tener que teclearlo. El control se elige según lo que se pueda elegir:
//
//  - FIJO (mínimo = máximo): el número, apagado. No hay nada que decidir.
//  - POCAS OPCIONES (hasta 5 valores, p. ej. 1-4): una fila de botones, uno
//    por número; un clic y listo.
//  - MUCHAS, o SIN MÁXIMO: − y + a los lados del número (que también se puede
//    escribir) y un deslizador debajo. Sin máximo, el deslizador llega a 40:
//    nadie pone más de eso de nada, y una escala hasta el infinito no se
//    puede mover. Si alguien escribe más, el deslizador se estira hasta ahí.
// ============================================================================
import type { CSSProperties } from 'react'
import { clsx } from 'clsx'
import { EnteroInput } from '@/shared/ui/EnteroInput'
import { TOPE_SIN_MAXIMO, acotar, formaDelSelector } from '@/domain/cantidad'

const CAJA =
  'h-8 rounded-sm border border-rule-dark/50 bg-parchment/80 text-sm font-semibold tabular-nums text-ink ' +
  'transition-colors focus-visible:border-bronze focus-visible:ring-2 focus-visible:ring-bronze/25 focus-visible:outline-none'

export function SelectorDeCantidad({
  valor,
  onChange,
  min = 0,
  max = null,
  etiqueta,
  tono = 'maroon',
}: {
  valor: number
  onChange: (valor: number) => void
  min?: number
  max?: number | null
  /** Para los lectores de pantalla: de qué es la cantidad. */
  etiqueta: string
  /** El color de lo elegido. */
  tono?: 'maroon' | 'bronze'
}) {
  const forma = formaDelSelector(min, max)
  const color = tono === 'bronze' ? 'var(--color-bronze)' : 'var(--color-maroon)'

  if (forma === 'fijo') {
    return (
      <span
        aria-label={`${etiqueta}: ${min}, no se puede cambiar`}
        title="Mínimo y máximo coinciden"
        className={clsx(
          CAJA,
          'inline-flex w-12 cursor-not-allowed items-center justify-center bg-parchment-dark/40 text-ink-soft',
        )}
      >
        {min}
      </span>
    )
  }

  if (forma === 'botones') {
    const valores = Array.from({ length: (max as number) - min + 1 }, (_, i) => min + i)
    return (
      <div
        role="radiogroup"
        aria-label={etiqueta}
        className="inline-flex h-8 overflow-hidden rounded-sm border border-rule-dark/50 bg-parchment/80"
      >
        {valores.map((n, i) => {
          const activo = n === valor
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={activo}
              onClick={() => onChange(n)}
              className={clsx(
                'w-9 text-sm font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bronze/50',
                i > 0 && 'border-l border-rule-dark/25',
                activo
                  ? tono === 'bronze'
                    ? 'bg-bronze text-parchment'
                    : 'bg-maroon text-parchment'
                  : 'text-ink-soft hover:bg-parchment-dark hover:text-ink',
              )}
            >
              {n}
            </button>
          )
        })}
      </div>
    )
  }

  // Deslizador: hasta el máximo, o hasta 40 (o hasta lo escrito, si es más).
  const tope = max ?? Math.max(TOPE_SIN_MAXIMO, valor)
  const pct = tope > min ? ((Math.min(valor, tope) - min) / (tope - min)) * 100 : 0
  const boton =
    'flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-rule-dark/50 bg-parchment/80 text-base leading-none text-ink-soft transition-colors hover:border-bronze hover:text-ink disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze/40'
  // Si no cabe al lado, el deslizador baja a su propia línea en vez de
  // encogerse hasta no poder moverse.
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(acotar(valor - 1, min, max))}
          disabled={valor <= min}
          aria-label={`Una menos de ${etiqueta}`}
          className={boton}
        >
          −
        </button>
        <EnteroInput
          min={min}
          max={max ?? undefined}
          value={valor}
          aria-label={etiqueta}
          onChange={(e) => onChange(acotar(e.target.value === '' ? min : Number(e.target.value), min, max))}
          className={clsx(
            CAJA,
            'w-12 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none',
          )}
        />
        <button
          type="button"
          onClick={() => onChange(acotar(valor + 1, min, max))}
          disabled={max != null && valor >= max}
          aria-label={`Una más de ${etiqueta}`}
          className={boton}
        >
          +
        </button>
      </div>
      <div className="flex min-w-[9rem] flex-1 basis-36 items-center gap-2">
        <span className="w-4 shrink-0 text-right text-micro tabular-nums text-ink-soft/60">{min}</span>
        <input
          type="range"
          min={min}
          max={tope}
          step={1}
          value={Math.min(valor, tope)}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={etiqueta}
          className="wh-deslizador min-w-0 flex-1"
          style={{ '--pct': pct, '--tono': color } as CSSProperties}
        />
        <span className="w-6 shrink-0 text-micro tabular-nums text-ink-soft/60">{max == null ? `${tope}+` : tope}</span>
      </div>
    </div>
  )
}
