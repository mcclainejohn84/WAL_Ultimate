// ============================================================================
// El diseñador de emblemas: figura, contorno, campo y colores.
//
// TODO SE VE MIENTRAS SE ELIGE. El emblema grande se repinta en cada clic —es
// SVG, no cuesta nada— y las miniaturas del catálogo se pintan con los colores
// que están puestos en ese momento, no con unos de muestra. Elegir a ciegas y
// descubrir el resultado al guardar es justo lo que no queremos: un emblema es
// una decisión estética y las decisiones estéticas se toman mirando.
//
// LAS 120 CABEN TODAS, SIN SCROLL. Elegir un emblema es comparar, y no se
// compara lo que no se ve a la vez: con la rejilla desplazable había que
// recordar la mitad de arriba mientras se miraba la de abajo. Doce columnas de
// casillas pequeñas entran de sobra, y la casilla pequeña no estorba porque
// estas figuras son siluetas — se reconocen a 40 px, que es justo el tamaño al
// que van a acabar saliendo en el listado de Ejércitos.
//
// CADA CASILLA LLEVA SU NÚMERO. Es lo que permite hablar de una figura sin
// describirla: "la 65 está rota", "quita la 93". Va en la propia casilla y no
// solo en el tooltip porque el tooltip hay que ir a buscarlo de una en una.
//
// El buscador y los grupos siguen: con todo a la vista, filtrar deja de ser una
// necesidad y pasa a ser una comodidad, que es como tiene que ser.
//
// SUBIR, SOLO AL GUARDAR. Mientras se diseña no se toca la red (salvo el
// catálogo de figuras, que se pide una vez). Al aceptar, el SVG se convierte en
// imagen de 480 px y se sube, y a partir de ahí es un emblema normal y
// corriente (ver domain/emblemaDeEjercito).
// ============================================================================
import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import {
  CONTORNOS,
  PALETA_FIGURA,
  PALETA_FONDO,
  PARTICIONES,
  urlDeEmblema,
  urlDeMuestraDeCampo,
  urlDeMuestraDeMueble,
  type DisenoDeEmblema,
} from '@/domain/emblemaDeEjercito'
import { GRUPOS_DE_FIGURAS } from '@/domain/emblemaFiguras'
import { useFigurasDeEmblema } from '@/shared/hooks/useFigurasDeEmblema'
import { Modal } from '@/shared/ui/Modal'
import { Button } from '@/shared/ui/Button'
import { Spinner } from '@/shared/ui/Spinner'

/** Rótulo de sección: versalita fina con su filete, como el resto del programa. */
function Rotulo({ children, extra }: { children: React.ReactNode; extra?: React.ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center gap-2">
      <span className="text-micro font-semibold tracking-[0.18em] text-ink-soft uppercase">{children}</span>
      <span aria-hidden className="h-px flex-1 bg-rule-dark/25" />
      {extra}
    </div>
  )
}

function Muestra({
  activa,
  onClick,
  title,
  children,
  className,
}: {
  activa: boolean
  onClick: () => void
  title: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={activa}
      onClick={onClick}
      className={clsx(
        'relative overflow-hidden rounded-sm transition-[box-shadow,transform] duration-150',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze/60 focus-visible:ring-offset-1 focus-visible:ring-offset-parchment',
        activa
          ? 'shadow-[0_0_0_2px_var(--color-parchment),0_0_0_4px_var(--color-maroon)]'
          : 'shadow-[0_0_0_1px_rgba(138,113,63,.4)] hover:-translate-y-px hover:shadow-[0_0_0_1px_var(--color-bronze),0_2px_6px_rgba(20,14,6,.2)]',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** El emblema en su recuadro, como sale en el resto del programa: sombra fuera y dentro. */
function Vista({ url, className }: { url: string; className?: string }) {
  return (
    <span className={clsx('relative block shrink-0 overflow-hidden rounded-sm shadow-md shadow-black/30', className)}>
      <img src={url} alt="" className="h-full w-full" draggable={false} />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-sm"
        style={{ boxShadow: 'inset 0 0 10px rgba(20,14,6,0.3)' }}
      />
    </span>
  )
}

/** Una paleta de colores, más uno libre (el de la facción no tiene por qué estar en la lista). */
function Colores({
  paleta,
  valor,
  onChange,
  arcoiris,
}: {
  paleta: { nombre: string; color: string }[]
  valor: string
  onChange: (color: string) => void
  arcoiris: string
}) {
  const libre = !paleta.some((c) => c.color.toLowerCase() === valor.toLowerCase())
  return (
    <div className="grid grid-cols-8 gap-1.5">
      {paleta.map((c) => (
        <Muestra
          key={c.color}
          activa={valor.toLowerCase() === c.color.toLowerCase()}
          onClick={() => onChange(c.color)}
          title={c.nombre}
          className="aspect-square w-full"
        >
          <span className="block h-full w-full" style={{ backgroundColor: c.color }} />
        </Muestra>
      ))}
      <label
        title="Otro color"
        className={clsx(
          'relative aspect-square w-full cursor-pointer overflow-hidden rounded-sm',
          libre
            ? 'shadow-[0_0_0_2px_var(--color-parchment),0_0_0_4px_var(--color-maroon)]'
            : 'shadow-[0_0_0_1px_rgba(138,113,63,.4)]',
        )}
      >
        <span
          className="block h-full w-full"
          style={{ backgroundImage: libre ? undefined : arcoiris, backgroundColor: valor }}
        />
        <input
          type="color"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Otro color"
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  )
}

/** Quita tildes y baja a minúsculas: buscar "aguila" tiene que encontrar "Águila". */
function normalizar(t: string): string {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

export function EmblemaDesignerModal({
  inicial,
  onCancel,
  onAceptar,
  guardando,
}: {
  inicial: DisenoDeEmblema
  onCancel: () => void
  /** Devuelve el diseño elegido; quien llama se encarga de subirlo. */
  onAceptar: (d: DisenoDeEmblema) => void
  guardando: boolean
}) {
  const [d, setD] = useState<DisenoDeEmblema>(inicial)
  const cambiar = (parche: Partial<DisenoDeEmblema>) => setD((v) => ({ ...v, ...parche }))
  const figuras = useFigurasDeEmblema()
  const [grupo, setGrupo] = useState<string>('todas')
  const [busca, setBusca] = useState('')

  /**
   * Las figuras que se enseñan ahora. El buscador MANDA sobre el grupo: quien
   * escribe "dragón" quiere todos los dragones, no los dragones de la pestaña
   * en la que estaba.
   */
  const visibles = useMemo(() => {
    // Por número, siempre: es el orden que el usuario tiene delante en la hoja
    // de referencia, y un catálogo que se reordena solo no se aprende nunca.
    const todas = Object.entries(figuras ?? {}).sort((a, b) => a[1].i - b[1].i)
    const q = normalizar(busca.trim())
    // Se busca también por NÚMERO: escribir "65" lleva a la 65.
    if (q) return todas.filter(([clave, f]) => normalizar(f.n).includes(q) || clave.includes(q) || String(f.i) === q)
    if (grupo === 'todas') return todas
    return todas.filter(([, f]) => f.g === grupo)
  }, [figuras, grupo, busca])

  return (
    <Modal
      title="Diseñar el emblema"
      onClose={onCancel}
      widthClassName="max-w-6xl"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={guardando}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => onAceptar(d)} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Usar este emblema'}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 md:grid-cols-[15.5rem_minmax(0,1fr)]">
        {/* ---------- LA VISTA: el emblema en grande, en su peana, y cómo
            queda a los tamaños a los que de verdad se ve (cabecera, listado,
            línea de texto). Si a 24 px no se reconoce, no sirve. ---------- */}
        <aside className="space-y-4 md:sticky md:top-0 md:self-start">
          <div className="rounded-sm border border-rule-dark/30 bg-gradient-to-b from-parchment-dark/30 to-parchment-dark/55 px-4 pt-5 pb-4 shadow-[inset_0_1px_0_rgba(255,255,255,.4)]">
            <Vista url={urlDeEmblema(d, figuras)} className="mx-auto h-48 w-48" />
            <div className="mt-4 flex items-end justify-center gap-3 border-t border-rule-dark/20 pt-3">
              <Vista url={urlDeEmblema(d, figuras)} className="h-14 w-14" />
              <Vista url={urlDeEmblema(d, figuras)} className="h-10 w-10" />
              <Vista url={urlDeEmblema(d, figuras)} className="h-6 w-6" />
            </div>
          </div>

          {/* El CONTORNO va pegado a la vista: decide la silueta del emblema
              entero, así que se elige mirándola. */}
          <div>
            <Rotulo>Contorno</Rotulo>
            <div className="grid grid-cols-5 gap-2">
              {Object.entries(CONTORNOS).map(([clave, c]) => (
                <Muestra
                  key={clave}
                  activa={d.contorno === clave}
                  onClick={() => cambiar({ contorno: clave })}
                  title={c.nombre}
                  className="aspect-square w-full"
                >
                  <img src={urlDeEmblema({ ...d, contorno: clave }, figuras)} alt="" className="h-full w-full" />
                </Muestra>
              ))}
            </div>
          </div>
        </aside>

        {/* ---------- LOS MANDOS ---------- */}
        <div className="min-w-0 space-y-5">
          <section>
            <Rotulo
              extra={
                <input
                  type="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar figura o nº…"
                  aria-label="Buscar figura"
                  className="h-7 w-40 rounded-sm border border-rule-dark/40 bg-parchment/80 px-2 text-xs text-ink placeholder:text-ink-soft/50 focus:border-bronze focus:ring-2 focus:ring-bronze/25 focus:outline-none"
                />
              }
            >
              Figura
            </Rotulo>

            {/* Los grupos se apagan mientras se busca: el buscador ya manda. */}
            <div
              role="radiogroup"
              aria-label="Grupo de figuras"
              className={clsx(
                'mb-2.5 flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-sm border border-rule-dark/40 bg-parchment/70 p-0.5',
                busca.trim() && 'pointer-events-none opacity-40',
              )}
            >
              {[{ clave: 'todas', nombre: 'Todas' }, ...GRUPOS_DE_FIGURAS].map((g) => {
                const activo = grupo === g.clave && !busca.trim()
                return (
                  <button
                    key={g.clave}
                    type="button"
                    role="radio"
                    aria-checked={activo}
                    onClick={() => setGrupo(g.clave)}
                    className={clsx(
                      'shrink-0 rounded-[2px] px-2.5 py-0.5 text-xs whitespace-nowrap transition-colors',
                      activo
                        ? 'bg-maroon font-semibold text-parchment shadow-sm shadow-black/20'
                        : 'text-ink-soft hover:bg-parchment-dark hover:text-ink',
                    )}
                  >
                    {g.nombre}
                  </button>
                )
              })}
            </div>

            {figuras == null ? (
              <div className="flex h-48 items-center justify-center rounded-sm border border-rule-dark/25 bg-parchment/40">
                <Spinner />
              </div>
            ) : visibles.length === 0 ? (
              <p className="rounded-sm border border-rule-dark/25 bg-parchment/40 px-3 py-8 text-center text-xs text-ink-soft italic">
                Ninguna figura se llama así.
              </p>
            ) : (
              <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10 lg:grid-cols-12">
                {visibles.map(([clave, f]) => (
                  <Muestra
                    key={clave}
                    activa={d.mueble === clave}
                    onClick={() => cambiar({ mueble: clave })}
                    title={`${f.i} · ${f.n}`}
                    className="aspect-square w-full"
                  >
                    <img
                      src={urlDeMuestraDeMueble(clave, d.fondo, d.figura, figuras)}
                      alt=""
                      loading="lazy"
                      className="h-full w-full"
                      draggable={false}
                    />
                    {/* El número, abajo a la derecha sobre una pastilla de
                        pergamino: encima del dibujo, a secas, se perdía. */}
                    <span
                      aria-hidden
                      className="pointer-events-none absolute right-0 bottom-0 rounded-tl-[3px] bg-parchment/90 px-[3px] text-[8px] leading-[1.25] font-semibold text-ink/70 tabular-nums"
                    >
                      {f.i}
                    </span>
                  </Muestra>
                ))}
              </div>
            )}
          </section>

          <section>
            <Rotulo>Campo</Rotulo>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
              {Object.entries(PARTICIONES).map(([clave, nombre]) => (
                <Muestra
                  key={clave}
                  activa={d.particion === clave}
                  onClick={() => cambiar({ particion: clave })}
                  title={nombre}
                  className="aspect-square w-full"
                >
                  {/* Solo el campo: ni adorno ni figura. Con un escudo y un
                      dragón delante, las diez muestras se parecían mucho más de
                      lo que se parecen los diez campos. */}
                  <img src={urlDeMuestraDeCampo(clave, d.fondo, d.figura)} alt="" className="h-full w-full" />
                </Muestra>
              ))}
            </div>
          </section>

          <div className="grid gap-5 sm:grid-cols-2">
            <section>
              <Rotulo>Color del campo</Rotulo>
              <Colores
                paleta={PALETA_FONDO}
                valor={d.fondo}
                onChange={(fondo) => cambiar({ fondo })}
                arcoiris="conic-gradient(#8c2f2f,#c9a227,#3f7a45,#2f5d8c,#5a3a63,#8c2f2f)"
              />
            </section>
            <section>
              <Rotulo>Color de la figura</Rotulo>
              <Colores
                paleta={PALETA_FIGURA}
                valor={d.figura}
                onChange={(figura) => cambiar({ figura })}
                arcoiris="conic-gradient(#f6efdc,#e8c565,#a83a34,#2b2013,#d8dde2,#f6efdc)"
              />
            </section>
          </div>
        </div>
      </div>
    </Modal>
  )
}
