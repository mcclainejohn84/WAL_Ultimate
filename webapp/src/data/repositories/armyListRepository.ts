// ============================================================================
// Constructor de listas ("Ejércitos"): CRUD de listas guardadas y de sus
// entradas. Cada entrada lleva la unidad completa resuelta (UnitDetail) —
// reutiliza UnitRepository.getDetailById en vez de duplicar esas consultas,
// porque tanto el coste como la validación de legalidad (domain/
// armyValidation.ts) necesitan las reglas completas de la unidad, no solo
// su id.
// ============================================================================
import { exec, execBatch, query, queryOne, type BatchStatement } from '@/data/sqlite/client'
import { queryLocal } from '@/data/sqlite/localCatalog'
import { UnitRepository } from '@/data/repositories/unitRepository'
import { FactionRepository } from '@/data/repositories/factionRepository'
import { computeCategoryInsertIndex, type UnidadConPuesto } from '@/domain/armyValidation'
import type {
  ArmyList,
  ArmyListDetail,
  ArmyListEntry,
  ArmyListEntryInput,
  EntryMagicPath,
  LadoDeDespliegue,
} from '@/domain/types'
import { MESA_ALTO_CM, MESA_ANCHO_CM, type DeploymentPosition } from '@/domain/deployment'
import { getCurrentUser } from '@/shared/session/useSession'

function mapArmyList(row: Record<string, unknown>): ArmyList {
  return {
    id: row.id as number,
    factionId: row.faction_id as number,
    name: row.name as string,
    pointsLimit: (row.points_limit as number) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    userId: (row.user_id as number) ?? null,
    // `?? 180/120` para que una migración a medias no deje la mesa en NaN.
    tableWidthCm: (row.table_width_cm as number) ?? MESA_ANCHO_CM,
    tableHeightCm: (row.table_height_cm as number) ?? MESA_ALTO_CM,
    battleMapId: (row.battle_map_id as number) ?? null,
    // La columna puede no existir todavía si la D1 no se ha migrado. En ese
    // caso la lista SÍ ofrece Personajes de Renombre: es el valor por defecto
    // de la columna y el que se pidió, y ante la duda es mejor ofrecer de más
    // que esconder una sección entera sin que nadie lo haya decidido.
    showSpecialCharacters: row.show_special_characters == null ? true : Boolean(row.show_special_characters),
    // Las tres pueden no venir todavía si la D1 no se ha migrado. Sin ellas la
    // lista se comporta como siempre: abierta, desplegando desde el sur y sin
    // imagen de fondo. Nunca al revés — una lista que se abre bloqueada porque
    // falta una columna es una lista que nadie puede desbloquear.
    ready: Boolean(row.ready),
    deploymentSide: row.deployment_side === 'norte' ? 'norte' : 'sur',
    deploymentImageKey: (row.deployment_image_key as string) ?? null,
    // Igual que las anteriores: sin columna, null, que es "el de su facción".
    emblemFactionId: (row.emblem_faction_id as number) ?? null,
    emblemKey: (row.emblem_key as string) ?? null,
    // Sin la columna (Worker sin desplegar), no consta quién la tocó.
    updatedBy: (row.updated_by as number) ?? null,
  }
}

export interface ArmyListSummary extends ArmyList {
  factionName: string
  entryCount: number
  /**
   * La lista es de OTRO y la estás viendo porque te la han compartido. Solo se
   * puede mirar y exportar.
   */
  shared: boolean
  /** Quién te la compartió; null si es tuya. */
  ownerName: string | null
  /**
   * CUÁNTAS DE SUS UNIDADES ESTÁN YA COLOCADAS sobre la mesa (ver
   * army_list_deployments). Con `entryCount` al lado dice si el despliegue
   * está hecho, a medias o sin empezar, que es justo lo que hay que saber
   * ANTES de dar la lista por completada: una lista cerrada cierra también su
   * despliegue, y descubrir que estaba a medias cuando ya no se puede tocar es
   * tarde.
   *
   * 0 si la tabla todavía no existe (Worker sin desplegar), que es la lectura
   * prudente: "no consta que esté desplegado" y no "está desplegado".
   *
   * EN UNA LISTA AJENA SIN DESPLIEGUE COMPARTIDO VIENE SIEMPRE 0, y no porque
   * esté vacío: es que no se cuenta. Ver `deploymentVisible`.
   */
  deployedCount: number
  /**
   * SI SE PUEDE VER EL DESPLIEGUE DE ESTA LISTA. En las tuyas, siempre. En una
   * que te han compartido, solo si quien la compartió marcó también el
   * despliegue (`army_list_shares.share_deployment`), que es una casilla
   * aparte justamente porque dónde pone uno sus unidades sobre la mesa es
   * media partida.
   *
   * Cuando es `false` no se enseña la marca NI SE CUENTA en la consulta: un
   * "0/12" en gris se lee como "no ha desplegado nada", que es información que
   * no te han dado y además puede ser mentira.
   */
  deploymentVisible: boolean
  /**
   * SI LA PUEDES CAMBIAR. Las tuyas, siempre; una que te han compartido, solo
   * si te la compartieron CON EDICIÓN (`army_list_shares.can_edit`). Quien
   * puede editarla puede también darla por completada y reabrirla. Compartirla
   * y borrarla siguen siendo cosa de su dueño.
   */
  canEdit: boolean
  /**
   * Quién la tocó por última vez, si no fuiste tú. Solo tiene sentido en las
   * listas que cambian varios, y es lo que el listado enseña al lado.
   */
  editorName: string | null
  /** En las tuyas: a cuántos se la has compartido CON EDICIÓN. */
  editoresCount: number
}

/** Una persona con la que está compartida una lista. */
export interface ArmyListShare {
  userId: number
  /** Si además de la lista ve el despliegue sobre la mesa. */
  shareDeployment: boolean
  /** Si la puede cambiar (y marcar como completada). */
  canEdit: boolean
}

/** Qué puede ver —y hacer— alguien de una lista que no es suya. */
export interface ShareAccess {
  compartida: boolean
  conDespliegue: boolean
  /** Te la compartieron con edición: la cambias como si fuera tuya. */
  puedeEditar: boolean
}

/**
 * Cómo está una lista AHORA MISMO en la base, para saber si alguien la ha
 * cambiado mientras uno la tenía abierta (ver ArmyListBuilderPage).
 */
export interface EstadoDeLista {
  updatedAt: string
  updatedBy: number | null
  /** Nombre de quien la tocó por última vez; null si no consta. */
  editorName: string | null
  ready: boolean
}

export interface ArmyListCreateInput {
  factionId: number
  name: string
  pointsLimit: number | null
  /** Dueño de la lista. Cada usuario ve solo las suyas (ver listAll). */
  userId: number
}

/**
 * Lo que cuelga de cada entrada de UNA lista (equipo, opciones, sendas y el
 * desglose por tropa), de una vez: cuatro consultas para la lista entera en
 * vez de cuatro POR ENTRADA. Con quince unidades eran sesenta peticiones a la
 * red cada vez que se abría un ejército, y era lo que más tardaba.
 */
interface RelacionesDeEntradas {
  equipo: Map<number, number[]>
  opciones: Map<number, number[]>
  sendas: Map<number, EntryMagicPath[]>
  tropas: Map<number, Array<{ profileId: number; quantity: number }>>
}

function agrupar<T>(filas: Array<{ entryId: number; valor: T }>): Map<number, T[]> {
  const m = new Map<number, T[]>()
  for (const f of filas) {
    const ya = m.get(f.entryId)
    if (ya) ya.push(f.valor)
    else m.set(f.entryId, [f.valor])
  }
  return m
}

async function relacionesDeLaLista(armyListId: number): Promise<RelacionesDeEntradas> {
  const deLaLista = 'entry_id IN (SELECT id FROM army_list_entries WHERE army_list_id = ?)'
  const [equipo, opciones, sendas, tropas] = await Promise.all([
    query(`SELECT entry_id, equipment_id FROM army_list_entry_equipment WHERE ${deLaLista}`, [armyListId], (r) => ({
      entryId: r.entry_id as number,
      valor: r.equipment_id as number,
    })),
    query(`SELECT entry_id, upgrade_id FROM army_list_entry_upgrades WHERE ${deLaLista}`, [armyListId], (r) => ({
      entryId: r.entry_id as number,
      valor: r.upgrade_id as number,
    })),
    // Las sendas llevan su NIVEL: Fuego a 2 y Bestias a 1 en la misma entrada.
    query(`SELECT entry_id, path_id, level FROM army_list_entry_magic_paths WHERE ${deLaLista}`, [armyListId], (r) => ({
      entryId: r.entry_id as number,
      valor: { pathId: r.path_id as number, level: (r.level as number) ?? 1 },
    })).catch(() => []),
    // El desglose de una unidad compuesta. `.catch` como las sendas: sin la
    // tabla, la entrada se lee como la de una unidad normal en vez de no leerse.
    query(
      `SELECT entry_id, profile_id, quantity FROM army_list_entry_profiles WHERE ${deLaLista}`,
      [armyListId],
      (r) => ({
        entryId: r.entry_id as number,
        valor: { profileId: r.profile_id as number, quantity: (r.quantity as number) ?? 0 },
      }),
    ).catch(() => []),
  ])
  return { equipo: agrupar(equipo), opciones: agrupar(opciones), sendas: agrupar(sendas), tropas: agrupar(tropas) }
}

async function resolveEntry(row: Record<string, unknown>, rel: RelacionesDeEntradas): Promise<ArmyListEntry | null> {
  const entryId = row.id as number
  // La unidad sale de la copia local del catálogo: no cruza la red.
  const unit = await UnitRepository.getDetailById(row.unit_id as number)
  const equipmentIds = rel.equipo.get(entryId) ?? []
  const upgradeIds = rel.opciones.get(entryId) ?? []
  const magicPaths = rel.sendas.get(entryId) ?? []
  const troopRows = rel.tropas.get(entryId) ?? []
  if (!unit) return null // unidad borrada después de añadirla a la lista: se omite en vez de romper la carga

  return {
    id: row.id as number,
    armyListId: row.army_list_id as number,
    unit,
    quantity: row.quantity as number,
    troopQuantities: Object.fromEntries(troopRows.map((r) => [r.profileId, r.quantity])),
    mountProfileId: (row.mount_profile_id as number) ?? null,
    chariotProfileId: (row.chariot_profile_id as number) ?? null,
    hasStandardBearer: Boolean(row.has_standard_bearer),
    hasMusician: Boolean(row.has_musician),
    hasChampion: Boolean(row.has_champion),
    championName: (row.champion_name as string) ?? null,
    alias: (row.alias as string) ?? null,
    // `?? null` y no `|| null`: un coste de 0 es válido y no debe convertirse
    // en "sin retocar".
    costOverride: (row.cost_override as number) ?? null,
    magicPaths,
    sortOrder: row.sort_order as number,
    equipmentIds,
    upgradeIds,
    // Sin columna todavía (D1 sin migrar) = visible. Nunca al revés: una lista
    // que aparece medio vacía porque falta una migración es indistinguible de
    // una lista a la que le han borrado unidades.
    hidden: Boolean(row.hidden),
  }
}

async function touchList(armyListId: number): Promise<void> {
  await exec('UPDATE army_lists SET updated_at = ? WHERE id = ?', [new Date().toISOString(), armyListId])
  await apuntarEditor(armyListId)
}

/**
 * Apunta QUIÉN acaba de tocar la lista (ver army_lists.updated_by). Va en una
 * sentencia aparte y se traga el fallo: con el Worker sin desplegar la columna
 * no existe, y no saber quién fue no puede impedir guardar el ejército.
 */
async function apuntarEditor(armyListId: number): Promise<void> {
  const yo = getCurrentUser()?.id
  if (yo == null) return
  try {
    await exec('UPDATE army_lists SET updated_by = ? WHERE id = ?', [yo, armyListId])
  } catch {
    // Sin columna todavía: no consta.
  }
}

async function replaceEntryRelations(
  entryId: number,
  equipmentIds: number[],
  upgradeIds: number[],
  magicPaths: EntryMagicPath[] = [],
): Promise<void> {
  const statements: BatchStatement[] = [
    { sql: 'DELETE FROM army_list_entry_equipment WHERE entry_id = ?', params: [entryId] },
    ...equipmentIds.map((equipmentId) => ({
      sql: 'INSERT OR IGNORE INTO army_list_entry_equipment (entry_id, equipment_id) VALUES (?, ?)',
      params: [entryId, equipmentId],
    })),
    { sql: 'DELETE FROM army_list_entry_upgrades WHERE entry_id = ?', params: [entryId] },
    ...upgradeIds.map((upgradeId) => ({
      sql: 'INSERT OR IGNORE INTO army_list_entry_upgrades (entry_id, upgrade_id) VALUES (?, ?)',
      params: [entryId, upgradeId],
    })),
    { sql: 'DELETE FROM army_list_entry_magic_paths WHERE entry_id = ?', params: [entryId] },
    ...magicPaths.map((path) => ({
      sql: 'INSERT OR IGNORE INTO army_list_entry_magic_paths (entry_id, path_id, level) VALUES (?, ?, ?)',
      params: [entryId, path.pathId, path.level],
    })),
  ]
  await execBatch(statements)
}

export const ArmyListRepository = {
  /**
   * Listas del usuario indicado, y SOLO las suyas: los ejércitos son privados
   * de cada uno (es el concepto central de la sección). Las que quedaran sin
   * dueño de antes de existir los usuarios se asignan al usuario "admin" con
   * una corrección de datos, en vez de mostrarse a todo el mundo.
   *
   * ORDEN: por FECHA DE CREACIÓN, de la más nueva a la más vieja. Antes iban
   * por `updated_at`, y eso hacía que la lista se reordenara sola: tocabas un
   * ejército y saltaba al principio, así que el sitio donde estaba cada uno no
   * significaba nada y había que volver a buscarlo cada vez. La fecha de
   * creación no cambia nunca, y un listado estable se aprende de memoria.
   */
  async listAll(userId: number): Promise<ArmyListSummary[]> {
    // Dos orígenes en una sola consulta: las TUYAS y las que te han
    // COMPARTIDO. Las tuyas primero (`es_mia` primero en el ORDER BY) porque
    // son con las que se trabaja; las compartidas son de consulta.
    //
    // Si la tabla de compartidos todavía no existe (Worker sin desplegar), la
    // consulta entera fallaría y te quedarías sin ver ni tus propias listas.
    // Por eso se intenta primero la completa y, si falla, se cae a la de
    // siempre.
    const conCompartidas = `
       SELECT al.*, f.name AS faction_name,
              (SELECT COUNT(*) FROM army_list_entries e WHERE e.army_list_id = al.id) AS entry_count,
              -- EL DESPLIEGUE SOLO SE CUENTA SI SE PUEDE VER: la tuya siempre,
              -- la de otro solo si te compartió también el despliegue. Si no,
              -- ni se cuenta: así el dato no sale de la base, en vez de salir
              -- y que la pantalla se acuerde de no pintarlo.
              CASE WHEN al.user_id = ?1
                    OR COALESCE((SELECT s2.share_deployment FROM army_list_shares s2
                                  WHERE s2.army_list_id = al.id AND s2.user_id = ?1), 0) <> 0
                   THEN (SELECT COUNT(*) FROM army_list_deployments d
                           JOIN army_list_entries e2 ON e2.id = d.entry_id
                          WHERE e2.army_list_id = al.id)
                   ELSE 0 END AS deployed_count,
              CASE WHEN al.user_id = ?1
                    OR COALESCE((SELECT s3.share_deployment FROM army_list_shares s3
                                  WHERE s3.army_list_id = al.id AND s3.user_id = ?1), 0) <> 0
                   THEN 1 ELSE 0 END AS ve_despliegue,
              CASE WHEN al.user_id = ?1 THEN 1 ELSE 0 END AS es_mia,
              (SELECT u.username FROM users u WHERE u.id = al.user_id) AS owner_name
              /*EDICION*/
       FROM army_lists al
       JOIN factions f ON f.id = al.faction_id
       WHERE al.user_id = ?1
          OR EXISTS (SELECT 1 FROM army_list_shares s WHERE s.army_list_id = al.id AND s.user_id = ?1)
       ORDER BY es_mia DESC, al.created_at DESC, al.id DESC`

    // CON EDICIÓN: quién puede cambiarla, quién la tocó por última vez y a
    // cuántos se la has dado para editar. Son las columnas más nuevas, así que
    // van en un trozo que se quita si fallan (ver abajo).
    const columnasDeEdicion = `,
              CASE WHEN al.user_id = ?1
                    OR COALESCE((SELECT s4.can_edit FROM army_list_shares s4
                                  WHERE s4.army_list_id = al.id AND s4.user_id = ?1), 0) <> 0
                   THEN 1 ELSE 0 END AS puede_editar,
              CASE WHEN al.updated_by IS NOT NULL AND al.updated_by <> ?1
                   THEN (SELECT u2.username FROM users u2 WHERE u2.id = al.updated_by) END AS editor_name,
              (SELECT COUNT(*) FROM army_list_shares s5
                WHERE s5.army_list_id = al.id AND s5.can_edit <> 0) AS editores`

    const mapear = (row: Record<string, unknown>): ArmyListSummary => {
      const mia = (row.es_mia as number) !== 0
      return {
        ...mapArmyList(row),
        factionName: row.faction_name as string,
        entryCount: row.entry_count as number,
        shared: !mia,
        ownerName: mia ? null : ((row.owner_name as string) ?? null),
        deployedCount: (row.deployed_count as number) ?? 0,
        // Sin la columna (la consulta de respaldo, que solo trae las tuyas) se
        // ve el despliegue: son todas propias.
        deploymentVisible: mia || ((row.ve_despliegue as number) ?? 1) !== 0,
        // Sin las columnas de edición, se edita solo lo tuyo: lo de antes.
        canEdit: mia || ((row.puede_editar as number) ?? 0) !== 0,
        editorName: (row.editor_name as string) ?? null,
        editoresCount: (row.editores as number) ?? 0,
      }
    }

    // TRES INTENTOS, de la consulta más nueva a la de siempre: si falta una
    // columna reciente (Worker sin desplegar), se pierde solo lo nuevo, no las
    // listas compartidas ni —en el último caso— las tuyas.
    try {
      return await query(conCompartidas.replace('/*EDICION*/', columnasDeEdicion), [userId], mapear)
    } catch {
      // Sin can_edit / updated_by: como antes de la edición compartida.
    }
    try {
      return await query(conCompartidas.replace('/*EDICION*/', ''), [userId], mapear)
    } catch {
      return await query(
        `SELECT al.*, f.name AS faction_name,
                (SELECT COUNT(*) FROM army_list_entries e WHERE e.army_list_id = al.id) AS entry_count,
                1 AS es_mia, NULL AS owner_name
         FROM army_lists al
         JOIN factions f ON f.id = al.faction_id
         WHERE al.user_id = ?
         ORDER BY al.created_at DESC, al.id DESC`,
        [userId],
        mapear,
      )
    }
  },

  /**
   * TODAS las listas COMPLETADAS, sean de quien sean. Es lo que se ofrece al
   * montar una batalla.
   *
   * Y sí, se salta la regla de que los ejércitos son privados — a propósito y
   * solo aquí. Una batalla se juega contra alguien, y exigir que el rival te
   * compartiera antes su ejército convertía "montar la partida del sábado" en
   * un trámite de dos pasos con dos personas delante del ordenador. Lo que se
   * enseña además es poco y es justo lo que hace falta para elegir: nombre,
   * facción, lado y dueño. El ejército entero solo se destapa cuando alguien lo
   * mete en una batalla, que es el momento en el que los dos quieren verlo.
   *
   * COMPLETADAS y no todas: una batalla no guarda copia de nada, así que solo
   * puede enseñar listas que ya no pueden cambiar (ver ArmyList.ready).
   *
   * `shared` aquí significa "no es tuya", que es lo que necesita el desplegable
   * para escribir "(de Fulano)" al lado.
   */
  async listCompletadas(userId: number): Promise<ArmyListSummary[]> {
    return query(
      `SELECT al.*, f.name AS faction_name,
              (SELECT COUNT(*) FROM army_list_entries e WHERE e.army_list_id = al.id) AS entry_count,
              (SELECT u.username FROM users u WHERE u.id = al.user_id) AS owner_name,
              al.user_id AS dueno
       FROM army_lists al
       JOIN factions f ON f.id = al.faction_id
       WHERE al.ready = 1
       ORDER BY CASE WHEN al.user_id = ? THEN 0 ELSE 1 END, al.created_at DESC, al.id DESC`,
      [userId],
      (row) => {
        const mia = (row.dueno as number | null) === userId
        return {
          ...mapArmyList(row),
          factionName: row.faction_name as string,
          entryCount: row.entry_count as number,
          shared: !mia,
          ownerName: mia ? null : ((row.owner_name as string) ?? null),
          // Aquí no se cuenta el despliegue de nadie (esto es el desplegable de
          // montar una batalla, que solo necesita nombre, facción y dueño), así
          // que tampoco hay nada que enseñar de las ajenas.
          deployedCount: 0,
          deploymentVisible: mia,
          canEdit: mia,
          editorName: null,
          editoresCount: 0,
        }
      },
    )
  },

  // ---- Compartir --------------------------------------------------------

  /** Con quién está compartida una lista, y si a cada uno se le enseña el despliegue. */
  async getShares(armyListId: number): Promise<ArmyListShare[]> {
    const mapear = (r: Record<string, unknown>): ArmyListShare => ({
      userId: r.user_id as number,
      shareDeployment: (r.share_deployment as number) !== 0,
      canEdit: ((r.can_edit as number) ?? 0) !== 0,
    })
    try {
      return await query(
        'SELECT user_id, share_deployment, can_edit FROM army_list_shares WHERE army_list_id = ?',
        [armyListId],
        mapear,
      )
    } catch {
      try {
        return await query(
          'SELECT user_id, share_deployment FROM army_list_shares WHERE army_list_id = ?',
          [armyListId],
          mapear,
        )
      } catch {
        return []
      }
    }
  },

  /** Sustituye entera la lista de destinatarios. */
  async setShares(armyListId: number, shares: ArmyListShare[]): Promise<void> {
    try {
      await execBatch([
        { sql: 'DELETE FROM army_list_shares WHERE army_list_id = ?', params: [armyListId] },
        ...shares.map((share) => ({
          sql: `INSERT OR IGNORE INTO army_list_shares (army_list_id, user_id, share_deployment, can_edit)
                VALUES (?, ?, ?, ?)`,
          params: [armyListId, share.userId, share.shareDeployment ? 1 : 0, share.canEdit ? 1 : 0],
        })),
      ])
    } catch (err) {
      // Sin la columna can_edit (Worker sin desplegar) se puede seguir
      // compartiendo como antes, pero NO con edición: eso no se finge.
      if (shares.some((s) => s.canEdit)) {
        throw new Error(
          'Para compartir con edición hay que desplegar antes el Worker (falta la columna can_edit). ' +
            (err instanceof Error ? err.message : String(err)),
        )
      }
      await execBatch([
        { sql: 'DELETE FROM army_list_shares WHERE army_list_id = ?', params: [armyListId] },
        ...shares.map((share) => ({
          sql: 'INSERT OR IGNORE INTO army_list_shares (army_list_id, user_id, share_deployment) VALUES (?, ?, ?)',
          params: [armyListId, share.userId, share.shareDeployment ? 1 : 0],
        })),
      ])
    }
  },

  /**
   * DEJA DE VER una lista que te han compartido.
   *
   * Borra UNA fila de `army_list_shares`: la tuya. Ni la lista, que no es
   * tuya y no te corresponde, ni el reparto a los demás, que tampoco. Para
   * quien la compartió no cambia nada visible, y puede volver a enviártela
   * cuando quiera — por eso no hay aviso de "esto es irreversible": no lo es.
   *
   * Existe porque compartir es cosa de uno solo y la bandeja la sufre el otro:
   * sin esto, un ejército que te mandaron para una partida de hace tres meses
   * se queda en tu listado para siempre, y el único que puede quitarlo de ahí
   * es alguien que ni lo ve.
   */
  async dejarDeVerCompartida(armyListId: number, userId: number): Promise<void> {
    await exec('DELETE FROM army_list_shares WHERE army_list_id = ? AND user_id = ?', [armyListId, userId])
  },

  /** Carga un mapa en el despliegue de una lista, o lo quita (null = mesa libre). */
  async setBattleMap(armyListId: number, battleMapId: number | null): Promise<void> {
    await exec('UPDATE army_lists SET battle_map_id = ? WHERE id = ?', [battleMapId, armyListId])
  },

  /** Cambia las medidas de la mesa de una lista (ver Despliegue). */
  async setTableSize(armyListId: number, anchoCm: number, altoCm: number): Promise<void> {
    await exec('UPDATE army_lists SET table_width_cm = ?, table_height_cm = ? WHERE id = ?', [
      anchoCm,
      altoCm,
      armyListId,
    ])
  },

  // ---- Despliegue -------------------------------------------------------

  /**
   * Dónde está colocada cada entrada de la lista sobre la mesa. Las entradas
   * SIN fila no están desplegadas: siguen en la reserva del lateral.
   */
  async getDeployment(armyListId: number): Promise<DeploymentPosition[]> {
    try {
      return await query<DeploymentPosition>(
        `SELECT d.entry_id, d.x_cm, d.y_cm, d.w_cm, d.h_cm
           FROM army_list_deployments d
           JOIN army_list_entries e ON e.id = d.entry_id
          WHERE e.army_list_id = ?`,
        [armyListId],
        (r) => ({
          entryId: r.entry_id as number,
          xCm: r.x_cm as number,
          yCm: r.y_cm as number,
          anchoCm: (r.w_cm as number) ?? null,
          altoCm: (r.h_cm as number) ?? null,
        }),
      )
    } catch {
      return []
    }
  },

  /**
   * Sustituye entero el despliegue de una lista.
   *
   * Se borra por LISTA y no por entrada porque quitar una unidad de la mesa es
   * borrar su fila: si solo se insertara lo que hay colocado, lo retirado se
   * quedaría clavado en la mesa para siempre.
   */
  /**
   * Cuántas peanas tiene desplegadas cada una de estas listas, en UNA consulta.
   *
   * Lo usa el alta de una batalla para poder avisar de que a un ejército le
   * falta el despliegue. Una consulta por lista serían tantos viajes a la red
   * como listas completadas tenga el usuario, y todos para contar enteros.
   */
  async contarDespliegues(armyListIds: number[]): Promise<Map<number, number>> {
    const total = new Map<number, number>()
    if (armyListIds.length === 0) return total
    // OJO: `army_list_deployments` NO tiene columna `army_list_id`. Una peana
    // se guarda por ENTRADA (entry_id) y a la lista se llega por
    // `army_list_entries`, igual que hace `getDeployment` un poco más arriba.
    // Contarlas por una columna que no existe fue justo el fallo que hacía que
    // el formulario de Batallas avisara de "no tiene despliegue creado" para
    // los DOS ejércitos aunque los dos lo tuvieran: la consulta reventaba, el
    // recuento se quedaba vacío, y "sin dato" y "cero peanas" se estaban
    // tratando como lo mismo.
    const marcas = armyListIds.map(() => '?').join(',')
    const filas = await query(
      `SELECT e.army_list_id AS army_list_id, COUNT(*) AS n
         FROM army_list_deployments d
         JOIN army_list_entries e ON e.id = d.entry_id
        WHERE e.army_list_id IN (${marcas})
        GROUP BY e.army_list_id`,
      armyListIds,
      (r) => ({ id: r.army_list_id as number, n: r.n as number }),
    )
    for (const f of filas) total.set(f.id, f.n)
    return total
  },

  async saveDeployment(armyListId: number, posiciones: DeploymentPosition[]): Promise<void> {
    await execBatch([
      {
        sql: `DELETE FROM army_list_deployments
               WHERE entry_id IN (SELECT id FROM army_list_entries WHERE army_list_id = ?)`,
        params: [armyListId],
      },
      ...posiciones.map((p) => ({
        sql: 'INSERT OR REPLACE INTO army_list_deployments (entry_id, x_cm, y_cm, w_cm, h_cm) VALUES (?, ?, ?, ?, ?)',
        params: [p.entryId, p.xCm, p.yCm, p.anchoCm, p.altoCm],
      })),
    ])
  },

  /**
   * Qué puede ver este usuario de una lista que no es suya. Decide si la abre
   * (en solo lectura) y si además ve su despliegue.
   *
   * Devuelve las DOS cosas de una vez porque el despliegue se comparte aparte:
   * se puede tener acceso a la lista y no a su despliegue. Si la columna
   * todavía no existe (Worker sin desplegar), se responde que sí al despliegue,
   * que es como se comportaba antes de que esto se pudiera elegir: quitar
   * acceso por una migración a medias sería un fallo desconcertante.
   */
  async getShareAccess(armyListId: number, userId: number): Promise<ShareAccess> {
    try {
      const filas = await query(
        'SELECT share_deployment, can_edit FROM army_list_shares WHERE army_list_id = ? AND user_id = ?',
        [armyListId, userId],
        (r) => ({ despliegue: (r.share_deployment as number) !== 0, editar: (r.can_edit as number) !== 0 }),
      )
      return {
        compartida: filas.length > 0,
        conDespliegue: filas[0]?.despliegue === true,
        puedeEditar: filas[0]?.editar === true,
      }
    } catch {
      // Sin can_edit todavía: solo lectura, como siempre.
    }
    try {
      const filas = await query<boolean>(
        'SELECT share_deployment FROM army_list_shares WHERE army_list_id = ? AND user_id = ?',
        [armyListId, userId],
        (r) => (r.share_deployment as number) !== 0,
      )
      return { compartida: filas.length > 0, conDespliegue: filas[0] === true, puedeEditar: false }
    } catch {
      try {
        const filas = await query<number>(
          'SELECT user_id FROM army_list_shares WHERE army_list_id = ? AND user_id = ?',
          [armyListId, userId],
          (r) => r.user_id as number,
        )
        return { compartida: filas.length > 0, conDespliegue: filas.length > 0, puedeEditar: false }
      } catch {
        return { compartida: false, conDespliegue: false, puedeEditar: false }
      }
    }
  },

  /**
   * CÓMO ESTÁ LA LISTA AHORA en la base: cuándo y quién la tocó por última vez
   * y si está completada. Es lo que el constructor pregunta antes de guardar y
   * al volver a la pestaña, para no pisar lo que otro haya guardado entretanto.
   */
  async getEstado(armyListId: number): Promise<EstadoDeLista | null> {
    const mapear = (r: Record<string, unknown>): EstadoDeLista => ({
      updatedAt: r.updated_at as string,
      updatedBy: (r.updated_by as number) ?? null,
      editorName: (r.editor_name as string) ?? null,
      ready: Boolean(r.ready),
    })
    try {
      return await queryOne(
        `SELECT al.updated_at, al.updated_by, al.ready,
                (SELECT u.username FROM users u WHERE u.id = al.updated_by) AS editor_name
           FROM army_lists al WHERE al.id = ?`,
        [armyListId],
        mapear,
      )
    } catch {
      return queryOne('SELECT updated_at, ready FROM army_lists WHERE id = ?', [armyListId], mapear)
    }
  },

  async create(input: ArmyListCreateInput): Promise<number> {
    const now = new Date().toISOString()
    return exec(
      'INSERT INTO army_lists (faction_id, name, points_limit, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [input.factionId, input.name.trim(), input.pointsLimit, now, now, input.userId],
    )
  },

  async rename(id: number, name: string): Promise<void> {
    await exec('UPDATE army_lists SET name = ?, updated_at = ? WHERE id = ?', [
      name.trim(),
      new Date().toISOString(),
      id,
    ])
    await apuntarEditor(id)
  },

  async setPointsLimit(id: number, pointsLimit: number | null): Promise<void> {
    await exec('UPDATE army_lists SET points_limit = ?, updated_at = ? WHERE id = ?', [
      pointsLimit,
      new Date().toISOString(),
      id,
    ])
    await apuntarEditor(id)
  },

  /** Enciende o apaga los Personajes de Renombre en esta lista (ver ArmyList.showSpecialCharacters). */
  async setShowSpecialCharacters(id: number, mostrar: boolean): Promise<void> {
    await exec('UPDATE army_lists SET show_special_characters = ?, updated_at = ? WHERE id = ?', [
      mostrar ? 1 : 0,
      new Date().toISOString(),
      id,
    ])
    await apuntarEditor(id)
  },

  /**
   * Marca o desmarca la lista como COMPLETADA (ver ArmyList.ready).
   *
   * REABRIR UNA LISTA METIDA EN UNA BATALLA NO SE PUEDE. Una batalla no guarda
   * copia de nada: enseña el despliegue y las unidades tal y como están, y puede
   * permitírselo precisamente porque sus dos listas están cerradas. Si se
   * pudiera reabrir una, la batalla cambiaría a espaldas de quien la creó — y de
   * su rival. Para poder reabrirla hay que borrar antes la batalla.
   *
   * La comprobación va AQUÍ, en el único sitio por el que se pasa, y no en cada
   * botón: son tres (el sello del listado y los "Reabrir" del constructor y del
   * despliegue) y el cuarto que se añada se olvidaría. La consulta se hace a
   * mano en vez de llamar a BattleRepository para no montar un círculo de
   * importaciones entre los dos repositorios.
   *
   * No toca `updated_at`: cerrar una lista no es editarla, y si lo tocara, el
   * orden del listado —que va por fecha— bailaría cada vez que alguien abre y
   * cierra el candado.
   */
  async setReady(id: number, ready: boolean): Promise<void> {
    if (!ready) {
      let enBatallas = 0
      try {
        const filas = await query<number>(
          'SELECT COUNT(*) AS n FROM battles WHERE army_list_a_id = ? OR army_list_b_id = ?',
          [id, id],
          (r) => r.n as number,
        )
        enBatallas = filas[0] ?? 0
      } catch {
        // Sin tabla de batallas todavía: no hay ninguna que proteger.
      }
      if (enBatallas > 0) {
        throw new Error(
          enBatallas === 1
            ? 'Este ejército está en una batalla. Bórrala o cámbiale el ejército para poder reabrirlo.'
            : `Este ejército está en ${enBatallas} batallas. Bórralas o cámbiales el ejército para poder reabrirlo.`,
        )
      }
    }
    await exec('UPDATE army_lists SET ready = ? WHERE id = ?', [ready ? 1 : 0, id])
  },

  /** Lado del tablero desde el que despliega (ver ArmyList.deploymentSide). */
  async setDeploymentSide(id: number, lado: LadoDeDespliegue): Promise<void> {
    await exec('UPDATE army_lists SET deployment_side = ? WHERE id = ?', [lado, id])
  },

  /** Clave en R2 de la imagen de fondo del despliegue; null la quita. */
  async setDeploymentImageKey(id: number, key: string | null): Promise<void> {
    await exec('UPDATE army_lists SET deployment_image_key = ? WHERE id = ?', [key, id])
  },

  /**
   * El emblema de ESTA lista. Los dos a null = el de su facción, que es el caso
   * normal (ver domain/armyEmblem).
   *
   * Se escriben las dos columnas de una vez, aunque solo se cambie una: son
   * excluyentes —imagen propia o facción ajena, no las dos— y guardarlas por
   * separado dejaría estados en los que la anterior sigue puesta y sigue
   * mandando. Un ajuste que no se puede deshacer del todo no es un ajuste.
   */
  async setEmblem(id: number, emblemFactionId: number | null, emblemKey: string | null): Promise<void> {
    await exec('UPDATE army_lists SET emblem_faction_id = ?, emblem_key = ? WHERE id = ?', [
      emblemKey != null ? null : emblemFactionId,
      emblemKey,
      id,
    ])
  },

  /**
   * Marca o desmarca una unidad como OCULTA (ver ArmyListEntry.hidden).
   *
   * Se guarda EN EL ACTO, sin pasar por el "Guardar despliegue". No es una
   * posición sobre la mesa: es una decisión sobre qué se le enseña al rival, y
   * mezclarla con el guardado del plan significaba que cerrar la pantalla sin
   * guardar destapaba unidades que creías escondidas.
   *
   * Y se permite con la lista COMPLETADA, que es donde de verdad hace falta:
   * para entrar en una batalla la lista tiene que estar cerrada, así que si
   * cerrarla bloqueara esto, ocultar una unidad sería imposible justo en el
   * único sitio donde ocultarla significa algo. No cambia la composición del
   * ejército —ni una unidad, ni un punto—, solo quién la ve.
   */
  async setEntryHidden(entryId: number, hidden: boolean): Promise<void> {
    await exec('UPDATE army_list_entries SET hidden = ? WHERE id = ?', [hidden ? 1 : 0, entryId])
  },

  async remove(id: number): Promise<void> {
    await exec('DELETE FROM army_lists WHERE id = ?', [id])
  },

  /**
   * Copia una lista entera —cabecera y todas sus entradas con su equipo,
   * opciones, montura y grupo de mando— en una lista nueva. Para probar
   * variaciones de un mismo ejército sin perder el original.
   *
   * La copia se hace LEYENDO Y REESCRIBIENDO, no con un `INSERT ... SELECT`.
   * Es más código, pero cada entrada tiene tres tablas satélite colgando
   * (equipo, opciones y su propia fila), y reutilizar `getDetailById` +
   * `replaceAllEntries` garantiza que la copia pase por exactamente el mismo
   * camino que un guardado normal: si mañana una entrada gana un campo nuevo,
   * la duplicación lo hereda sola en vez de quedarse muda perdiendo ese dato.
   */
  async duplicate(id: number, newName: string, userId: number): Promise<number> {
    const source = await ArmyListRepository.getDetailById(id)
    if (!source) throw new Error('No se encontró la lista que se quiere copiar.')
    // Los ejércitos son privados de cada usuario (ver listAll). La interfaz
    // solo ofrece duplicar las propias, pero el repositorio no debe dar por
    // hecho quién le llama: sin esta comprobación, bastaría pedir un id ajeno
    // para llevarse la lista de otro.
    if (source.userId != null && source.userId !== userId) {
      throw new Error('Esa lista no es tuya.')
    }

    const newId = await ArmyListRepository.create({
      factionId: source.factionId,
      name: newName,
      pointsLimit: source.pointsLimit,
      userId,
    })

    if (source.entries.length === 0) return newId

    try {
      await ArmyListRepository.replaceAllEntries(
        newId,
        source.entries.map((e) => ({
          unitId: e.unit.id,
          quantity: e.quantity,
          troopQuantities: e.troopQuantities,
          mountProfileId: e.mountProfileId,
          chariotProfileId: e.chariotProfileId,
          hasStandardBearer: e.hasStandardBearer,
          hasMusician: e.hasMusician,
          hasChampion: e.hasChampion,
          championName: e.championName,
          alias: e.alias,
          costOverride: e.costOverride,
          magicPaths: e.magicPaths,
          equipmentIds: e.equipmentIds,
          upgradeIds: e.upgradeIds,
          hidden: e.hidden,
        })),
      )
    } catch (err) {
      // La cabecera ya está creada, pero las entradas no. Sin esto, un fallo
      // de red dejaría al usuario con el mensaje de error Y una lista vacía
      // llamada "X (copia)" en el listado, sin ninguna pista de que hay que
      // borrarla a mano. Se deshace y se propaga el error original.
      await ArmyListRepository.remove(newId).catch(() => undefined)
      throw err
    }
    return newId
  },

  async getDetailById(id: number): Promise<ArmyListDetail | null> {
    // La query de filas de entradas solo necesita `id` (ya conocido), no el
    // resultado de `list`, así que se lanza en paralelo con ella en vez de
    // esperar a que `list` resuelva primero.
    // TODO lo que va por red sale a la vez y de una sola tanda: la lista, sus
    // entradas y lo que cuelga de ellas (ver relacionesDeLaLista). Seis
    // peticiones, tenga el ejército tres unidades o treinta.
    const [list, entryRows, relaciones] = await Promise.all([
      queryOne('SELECT * FROM army_lists WHERE id = ?', [id], mapArmyList),
      query('SELECT * FROM army_list_entries WHERE army_list_id = ? ORDER BY sort_order, id', [id], (row) => row),
      relacionesDeLaLista(id),
    ])
    if (!list) return null

    const [faction, resolved] = await Promise.all([
      FactionRepository.getById(list.factionId),
      Promise.all(entryRows.map((row) => resolveEntry(row, relaciones))),
    ])
    if (!faction) return null

    const entries = resolved.filter((e): e is ArmyListEntry => e !== null)

    return { ...list, faction, entries }
  },

  /**
   * Añade una unidad a la lista como una nueva entrada. Devuelve el id de la
   * entrada creada.
   *
   * La posición por defecto de la entrada nueva no es simplemente "al final":
   * se agrupa junto a las de su mismo puesto (Básicas, Especiales, Singulares,
   * Personajes, Renombre, y el resto al final — ver
   * domain/armyValidation.ts#computeCategoryInsertIndex), respetando el orden
   * en el que ya estuvieran las demás entradas (incluida cualquier
   * reordenación manual previa del usuario, ver `reorderEntries`). Para eso
   * hace falta conocer la categoría de la unidad de cada entrada existente Y
   * de la nueva ANTES de decidir su `sort_order`, así que estos pasos van
   * secuenciales entre sí (cada uno depende del anterior); solo al final se
   * hace el `UPDATE` en batch de todos los `sort_order` afectados de una vez.
   */
  async addEntry(armyListId: number, input: ArmyListEntryInput): Promise<number> {
    const existingRows = await query<{ id: number; unitId: number }>(
      'SELECT id, unit_id FROM army_list_entries WHERE army_list_id = ? ORDER BY sort_order, id',
      [armyListId],
      (row) => ({ id: row.id as number, unitId: row.unit_id as number }),
    )

    // Categoría de cada unidad implicada (las de las entradas ya presentes +
    // la que se va a añadir), consultada de una sola vez contra el catálogo
    // local (sql.js) — no hace falta ir al Worker para esto.
    const unitIds = [...new Set([...existingRows.map((r) => r.unitId), input.unitId])]
    const puestoDe = new Map<number, UnidadConPuesto>()
    if (unitIds.length > 0) {
      const categoryRows = await queryLocal<{ unitId: number; puesto: UnidadConPuesto }>(
        `SELECT u.id AS unit_id, u.is_special_character, uc.code AS code FROM units u
         LEFT JOIN unit_categories uc ON uc.id = u.category_id
         WHERE u.id IN (${unitIds.map(() => '?').join(',')})`,
        unitIds,
        (row) => ({
          unitId: row.unit_id as number,
          puesto: {
            // Renombre va por delante de los Personajes (ver unitInsertRank).
            isSpecialCharacter: Boolean(row.is_special_character),
            category: row.code ? { code: row.code as string } : null,
          },
        }),
      )
      for (const r of categoryRows) puestoDe.set(r.unitId, r.puesto)
    }
    const categoryOf = (unitId: number): UnidadConPuesto => puestoDe.get(unitId) ?? { category: null }

    const insertIndex = computeCategoryInsertIndex(
      existingRows.map((r) => ({ unit: categoryOf(r.unitId) })),
      categoryOf(input.unitId),
    )

    const entryId = await exec(
      `INSERT INTO army_list_entries
         (army_list_id, unit_id, quantity, mount_profile_id, chariot_profile_id,
          has_standard_bearer, has_musician, has_champion, champion_name, alias, cost_override, sort_order)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        armyListId,
        input.unitId,
        input.quantity,
        input.mountProfileId,
        input.chariotProfileId,
        input.hasStandardBearer ? 1 : 0,
        input.hasMusician ? 1 : 0,
        input.hasChampion ? 1 : 0,
        input.championName,
        input.alias,
        input.costOverride,
        existingRows.length, // provisional (al final); se corrige justo debajo
      ],
    )
    await replaceEntryRelations(entryId, input.equipmentIds, input.upgradeIds, input.magicPaths)

    const orderedIds = existingRows.map((r) => r.id)
    orderedIds.splice(insertIndex, 0, entryId)
    await execBatch(
      orderedIds.map((id, i) => ({ sql: 'UPDATE army_list_entries SET sort_order = ? WHERE id = ?', params: [i, id] })),
    )

    await touchList(armyListId)
    return entryId
  },

  /**
   * Reordena a mano las entradas de una lista: `orderedEntryIds` es el orden
   * completo deseado (todas las entradas de la lista, no un subconjunto).
   * Usado por los botones subir/bajar de "Unidades en la lista" — a
   * diferencia de `addEntry`, aquí no se aplica ningún criterio de
   * categoría: es el usuario quien decide el orden explícitamente.
   */
  async reorderEntries(armyListId: number, orderedEntryIds: number[]): Promise<void> {
    await execBatch(
      orderedEntryIds.map((id, i) => ({
        sql: 'UPDATE army_list_entries SET sort_order = ? WHERE id = ?',
        params: [i, id],
      })),
    )
    await touchList(armyListId)
  },

  async updateEntry(entryId: number, armyListId: number, input: ArmyListEntryInput): Promise<void> {
    await exec(
      `UPDATE army_list_entries
       SET unit_id = ?, quantity = ?, mount_profile_id = ?, chariot_profile_id = ?,
           has_standard_bearer = ?, has_musician = ?, has_champion = ?, champion_name = ?, alias = ?,
           cost_override = ?
       WHERE id = ?`,
      [
        input.unitId,
        input.quantity,
        input.mountProfileId,
        input.chariotProfileId,
        input.hasStandardBearer ? 1 : 0,
        input.hasMusician ? 1 : 0,
        input.hasChampion ? 1 : 0,
        input.championName,
        input.alias,
        input.costOverride,
        entryId,
      ],
    )
    await replaceEntryRelations(entryId, input.equipmentIds, input.upgradeIds, input.magicPaths)
    await touchList(armyListId)
  },

  async removeEntry(entryId: number, armyListId: number): Promise<void> {
    await exec('DELETE FROM army_list_entries WHERE id = ?', [entryId])
    await touchList(armyListId)
  },

  /**
   * Guarda de una sola vez TODAS las entradas de una lista, sustituyendo por
   * completo lo que hubiera. Es lo que usa el botón "Guardar ejército" del
   * constructor: mientras el usuario añade/edita/reordena unidades, todo vive
   * en memoria (sin tocar la red — antes cada añadir era una escritura + una
   * recarga completa, de ahí la lentitud); solo al pulsar Guardar se persiste
   * aquí, en bloque.
   *
   * Estrategia "borrar y reinsertar": se borran todas las entradas de la lista
   * (el ON DELETE CASCADE del esquema se lleva por delante su equipo/opciones)
   * y se reinsertan todas en el orden recibido, con `sort_order` = índice. Para
   * poder insertar el equipo/opciones de cada entrada en el MISMO lote sin
   * depender del id que autogeneraría la BBDD, se eligen ids EXPLÍCITOS a
   * partir de `MAX(id)+1` (por encima de cualquier id existente, así que no
   * colisionan con los de otras listas ni con los recién borrados).
   *
   * El Worker limita cada batch a 50 sentencias (ver worker/src/index.ts:
   * MAX_MUTATE_STATEMENTS), así que las sentencias se envían en trozos de
   * como mucho 45. Como los ids son explícitos, el resultado no depende de
   * dónde caigan los cortes entre trozos; lo único que debe ir primero es el
   * DELETE (primer trozo) y el UPDATE de `updated_at` al final.
   */
  async replaceAllEntries(armyListId: number, entries: ArmyListEntryInput[]): Promise<string> {
    const maxId =
      (await queryOne<number>('SELECT COALESCE(MAX(id), 0) AS m FROM army_list_entries', [], (r) => r.m as number)) ?? 0

    const statements: BatchStatement[] = [
      { sql: 'DELETE FROM army_list_entries WHERE army_list_id = ?', params: [armyListId] },
    ]

    entries.forEach((entry, index) => {
      const entryId = maxId + 1 + index
      statements.push({
        sql: `INSERT INTO army_list_entries
                (id, army_list_id, unit_id, quantity, mount_profile_id, chariot_profile_id,
                 has_standard_bearer, has_musician, has_champion, champion_name, alias, cost_override,
                 sort_order, hidden)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        params: [
          entryId,
          armyListId,
          entry.unitId,
          entry.quantity,
          entry.mountProfileId,
          entry.chariotProfileId,
          entry.hasStandardBearer ? 1 : 0,
          entry.hasMusician ? 1 : 0,
          entry.hasChampion ? 1 : 0,
          entry.championName,
          entry.alias,
          entry.costOverride,
          index,
          entry.hidden ? 1 : 0,
        ],
      })
      // El desglose por tropa, solo si lo hay: en una unidad normal no se
      // escribe ni una fila y la entrada se guarda exactamente como siempre.
      for (const [profileId, cantidad] of Object.entries(entry.troopQuantities)) {
        statements.push({
          sql: 'INSERT OR IGNORE INTO army_list_entry_profiles (entry_id, profile_id, quantity) VALUES (?, ?, ?)',
          params: [entryId, Number(profileId), cantidad],
        })
      }
      for (const equipmentId of entry.equipmentIds) {
        statements.push({
          sql: 'INSERT OR IGNORE INTO army_list_entry_equipment (entry_id, equipment_id) VALUES (?, ?)',
          params: [entryId, equipmentId],
        })
      }
      for (const upgradeId of entry.upgradeIds) {
        statements.push({
          sql: 'INSERT OR IGNORE INTO army_list_entry_upgrades (entry_id, upgrade_id) VALUES (?, ?)',
          params: [entryId, upgradeId],
        })
      }
      for (const path of entry.magicPaths) {
        statements.push({
          sql: 'INSERT OR IGNORE INTO army_list_entry_magic_paths (entry_id, path_id, level) VALUES (?, ?, ?)',
          params: [entryId, path.pathId, path.level],
        })
      }
    })

    const ahora = new Date().toISOString()
    // Cuándo y QUIÉN, en el mismo lote: una petición menos que apuntarlo aparte.
    statements.push({
      sql: 'UPDATE army_lists SET updated_at = ?, updated_by = ? WHERE id = ?',
      params: [ahora, getCurrentUser()?.id ?? null, armyListId],
    })

    // Trozos de <=45 sentencias para no superar el límite del Worker (50).
    const CHUNK = 45
    for (let i = 0; i < statements.length; i += CHUNK) {
      await execBatch(statements.slice(i, i + CHUNK))
    }
    // La marca que queda escrita: el constructor la guarda como "lo último que
    // vi" para saber, al guardar otra vez, si alguien ha tocado la lista entre medias.
    return ahora
  },
}
