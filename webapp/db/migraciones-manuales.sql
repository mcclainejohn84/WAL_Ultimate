-- ============================================================================
-- Salida de emergencia: migraciones aplicadas A MANO contra la D1 de verdad.
--
-- El camino normal NO es este. Las migraciones viven en el código del Worker
-- (worker/src/index.ts#MIGRATIONS) y se aplican solas en cada carga de la
-- aplicación. Este archivo existe para el día en que ese camino falla y hay
-- que salir del paso sin esperar a diagnosticarlo:
--
--   cd webapp/worker
--   npx wrangler d1 execute wharmy-db --remote --file=../db/migraciones-manuales.sql
--
-- Es idempotente (todo va con IF NOT EXISTS), así que ejecutarlo dos veces no
-- hace daño. Lo que se ponga aquí tiene que estar TAMBIÉN en MIGRATIONS y en
-- db/schema.sql: esto es un atajo, no una fuente de verdad.
--
-- Para ver qué tiene la base de datos ahora mismo:
--   npx wrangler d1 execute wharmy-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
--   npx wrangler d1 execute wharmy-db --remote --command "PRAGMA table_info(army_lists)"
-- ============================================================================

CREATE TABLE IF NOT EXISTS battles (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  user_id         INTEGER REFERENCES users(id) ON DELETE CASCADE,
  army_list_a_id  INTEGER NOT NULL REFERENCES army_lists(id) ON DELETE CASCADE,
  army_list_b_id  INTEGER NOT NULL REFERENCES army_lists(id) ON DELETE CASCADE,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_battles_user ON battles(user_id);

-- OJO: esta NO es idempotente. SQLite no tiene "ADD COLUMN IF NOT EXISTS", así
-- que si la columna ya está, esta línea falla con "duplicate column name" y
-- corta el archivo. Si eso pasa, bórrala y vuelve a lanzar el resto.
ALTER TABLE battle_maps ADD COLUMN image_key TEXT;
ALTER TABLE army_lists ADD COLUMN emblem_faction_id INTEGER REFERENCES factions(id);
ALTER TABLE army_lists ADD COLUMN emblem_key TEXT;

-- Finalizar una batalla: una firma por bando. Sin las dos, no se puede borrar.
ALTER TABLE battles ADD COLUMN finished_a INTEGER NOT NULL DEFAULT 0;
ALTER TABLE battles ADD COLUMN finished_b INTEGER NOT NULL DEFAULT 0;
-- Unidad oculta: no se le enseña al rival en la sección de Batallas.
ALTER TABLE army_list_entries ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;

-- Las contraseñas se mudan a su propia tabla, para que /query (público, admite
-- cualquier SELECT) deje de exponer la credencial con la que se escribe. En
-- este orden: crear, COPIAR, y solo entonces vaciar el original — vaciando solo
-- lo que se comprueba que está copiado. Al revés deja a todos sin contraseña.
CREATE TABLE IF NOT EXISTS user_secrets (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL
);
INSERT OR IGNORE INTO user_secrets (user_id, password_hash)
  SELECT id, password_hash FROM users WHERE password_hash <> '';
UPDATE users SET password_hash = ''
  WHERE password_hash <> '' AND id IN (SELECT user_id FROM user_secrets);

-- Habilidades de los Personajes de Renombre (el catálogo está en el código).
CREATE TABLE IF NOT EXISTS unit_skills (
  unit_id    INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  skill_key  TEXT NOT NULL,
  created_at TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (unit_id, skill_key)
);

-- El coste de un personaje de renombre no cuenta en los ejércitos salvo que se
-- active a mano. No borra nada: el coste sigue escrito, solo deja de sumar.
ALTER TABLE units ADD COLUMN hide_cost INTEGER NOT NULL DEFAULT 1;

-- Unidades compuestas: las tropas secundarias de una unidad y qué opción de
-- equipo lleva cada una. Sin filas, la unidad es normal.
CREATE TABLE IF NOT EXISTS unit_troop_profiles (
  unit_id            INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  profile_id         INTEGER NOT NULL REFERENCES attribute_profiles(id) ON DELETE CASCADE,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  cost               INTEGER NOT NULL DEFAULT 0,
  min_size           INTEGER,
  max_size           INTEGER,
  counts_toward_size INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (unit_id, profile_id)
);
ALTER TABLE unit_troop_profiles ADD COLUMN max_size INTEGER;
ALTER TABLE unit_troop_profiles ADD COLUMN counts_toward_size INTEGER NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS unit_equipment_profiles (
  unit_id      INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipment_options(id) ON DELETE CASCADE,
  profile_id   INTEGER NOT NULL REFERENCES attribute_profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (unit_id, equipment_id, profile_id)
);

-- Cuántas miniaturas de cada tropa lleva una entrada de una lista. Sin filas,
-- la entrada es de una unidad normal (army_list_entries.quantity es el total).
CREATE TABLE IF NOT EXISTS army_list_entry_profiles (
  entry_id   INTEGER NOT NULL REFERENCES army_list_entries(id) ON DELETE CASCADE,
  profile_id INTEGER NOT NULL REFERENCES attribute_profiles(id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (entry_id, profile_id)
);

-- Cicatrices de los Personajes de Renombre (el catálogo está en el código).
CREATE TABLE IF NOT EXISTS unit_scars (
  unit_id    INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  scar_key   TEXT NOT NULL,
  created_at TEXT NOT NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (unit_id, scar_key)
);

-- El nivel de cada senda conocida por una unidad: la magia de los Personajes
-- de Renombre, que es suya y no de la lista en la que entren.
ALTER TABLE unit_magic_paths ADD COLUMN level INTEGER NOT NULL DEFAULT 1;
ALTER TABLE unit_magic_paths ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

-- Los dos catálogos editables de los Personajes de Renombre. Se siembran solos
-- desde la aplicación (ver catalogMaintenance).
CREATE TABLE IF NOT EXISTS character_skills (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  skill_key   TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,
  cost        INTEGER,
  description TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS magic_skills (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  skill_key    TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL,
  cost         INTEGER NOT NULL DEFAULT 0,
  description  TEXT NOT NULL DEFAULT '',
  requires_key TEXT,
  level        INTEGER,
  difficulty   TEXT,
  building     TEXT,
  sort_order   INTEGER NOT NULL DEFAULT 0
);

-- Apéndices con dueño de cualquier tipo (ver appendices en schema.sql).
CREATE TABLE IF NOT EXISTS appendices (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_kind TEXT NOT NULL,
  owner_id   INTEGER NOT NULL,
  title      TEXT NOT NULL,
  body_html  TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_appendices_owner ON appendices(owner_kind, owner_id, sort_order);
INSERT INTO appendices (owner_kind, owner_id, title, body_html, sort_order)
  SELECT 'unidad', unit_id, title, body_html, sort_order FROM unit_appendices
   WHERE NOT EXISTS (SELECT 1 FROM appendices);

-- Un apéndice pegado dentro de la ficha: si está puesto, dónde y de qué ancho.
ALTER TABLE appendices ADD COLUMN in_sheet INTEGER NOT NULL DEFAULT 0;
ALTER TABLE appendices ADD COLUMN sheet_x INTEGER;
ALTER TABLE appendices ADD COLUMN sheet_y INTEGER;
ALTER TABLE appendices ADD COLUMN sheet_w INTEGER;

-- Qué secciones se imprimen en la hoja de ejército, por usuario (JSON).
ALTER TABLE users ADD COLUMN print_options TEXT;

-- El autor de los personajes de renombre que se crearon antes de que existiera
-- la columna (ver worker/src/index.ts). Sin autor, cualquiera podía editarlos.
UPDATE units SET user_id = (SELECT id FROM users WHERE username LIKE 'mcclaine')
  WHERE is_special_character = 1 AND user_id IS NULL AND name LIKE '%Armand%'
    AND EXISTS (SELECT 1 FROM users WHERE username LIKE 'mcclaine');
UPDATE units SET user_id = (SELECT id FROM users WHERE username LIKE 'Hudson228')
  WHERE is_special_character = 1 AND user_id IS NULL
    AND EXISTS (SELECT 1 FROM users WHERE username LIKE 'Hudson228');

-- ----------------------------------------------------------------------------
-- FORJA DE OBJETOS MÁGICOS (ver domain/objetosMagicos.ts)
--
-- Tres tablas: el catálogo de características y sellos (editable desde el
-- Editor, como las habilidades), los objetos forjados, y qué lleva grabado
-- cada objeto.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS magic_item_traits (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    trait_key   TEXT NOT NULL UNIQUE,
    -- 'arma' | 'armadura' | 'estandarte' | 'amuleto' | 'sello'
    kind        TEXT NOT NULL,
    name        TEXT NOT NULL,
    cost        INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_magic_item_traits_kind ON magic_item_traits(kind, sort_order);

CREATE TABLE IF NOT EXISTS magic_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    -- De qué tipo es: decide qué características admite y que su portador no
    -- pueda llevar dos del mismo tipo.
    kind       TEXT NOT NULL,
    -- Su historia, con formato (ver shared/richText).
    background TEXT,
    -- Quién lo forjó. Como en los personajes: se ve, pero solo lo toca su autor.
    --
    -- SIN "REFERENCES users(id)", por lo mismo que units.user_id: esta tabla es
    -- de CATÁLOGO y viaja en el snapshot, y la copia local del navegador tiene
    -- `users` vacía. Con la clave ajena puesta, forjar el primer objeto
    -- reventaba con "FOREIGN KEY constraint failed" en cuanto se escribía en la
    -- copia local.
    user_id    INTEGER,
    -- A quién se le ha asignado. NULL = sigue en la forja, y solo entonces se
    -- le pueden cambiar las características.
    unit_id    INTEGER REFERENCES units(id) ON DELETE SET NULL,
    -- LO QUE SE PAGÓ AL ASIGNARLO, no lo que costaría hoy. Si mañana se retoca
    -- el precio de una característica en el catálogo, quitarle el objeto tiene
    -- que devolver lo que de verdad salió de su experiencia. 0 mientras está
    -- en la forja.
    cost       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_magic_items_unit ON magic_items(unit_id);

CREATE TABLE IF NOT EXISTS magic_item_powers (
    item_id   INTEGER NOT NULL REFERENCES magic_items(id) ON DELETE CASCADE,
    -- Clave del catálogo (magic_item_traits.trait_key), no el nombre:
    -- renombrar una característica no puede cambiar lo que lleva un objeto.
    trait_key TEXT NOT NULL,
    PRIMARY KEY (item_id, trait_key)
);

-- ----------------------------------------------------------------------------
-- CAMPAÑAS. Se crean en el Editor y agrupan Personajes de Renombre: un
-- personaje puede estar en ninguna, en una o en varias. Son de catálogo
-- (viajan en el snapshot) porque se leen al filtrar la pantalla de personajes.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS campaigns (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    -- La historia de la campaña, con formato (ver shared/richText).
    history    TEXT,
    -- Las dos imágenes viven en R2, como los retratos: aquí solo la CLAVE.
    image_key  TEXT,
    map_key    TEXT,
    created_at TEXT NOT NULL
);

-- En qué campañas sale cada personaje de renombre: ninguna, una o varias.
CREATE TABLE IF NOT EXISTS unit_campaigns (
    unit_id     INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    PRIMARY KEY (unit_id, campaign_id)
);

CREATE INDEX IF NOT EXISTS idx_unit_campaigns_campaign ON unit_campaigns(campaign_id);

-- ----------------------------------------------------------------------------
-- EJÉRCITOS COMPARTIDOS CON EDICIÓN y quién tocó cada lista por última vez.
-- ----------------------------------------------------------------------------
ALTER TABLE army_list_shares ADD COLUMN can_edit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE army_lists ADD COLUMN updated_by INTEGER;

-- ----------------------------------------------------------------------------
-- EXPERIENCIA MÁGICA: cada apunte del libro dice de qué bolsa es.
-- ----------------------------------------------------------------------------
ALTER TABLE unit_experience_log ADD COLUMN kind TEXT NOT NULL DEFAULT 'normal';
