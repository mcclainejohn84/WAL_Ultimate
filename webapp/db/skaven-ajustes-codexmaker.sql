-- ===========================================================================
-- SKAVEN: ajustes tras comparar con el archivo de CodexMaker (30/11/2026).
--
-- YA ESTÁN APLICADOS en la base de producción (D1), a petición de mcclaine, y
-- dejaron su línea en el Log. Este archivo es el registro de lo que se hizo:
-- NO hay que volver a ejecutarlo (los INSERT duplicarían el equipo "Redes",
-- la opción de la Rata Ogro y fallarían en las reglas, que tienen nombre único).
--
-- Ids en producción: Redes = equipo 203; Rata Ogro (Campana Gritona) =
-- opción 111 con perfil 683; reglas 396, 397 y 398.
-- ===========================================================================

-- Tamaños
UPDATE units SET min_size = 20 WHERE id = 413;                               -- Guerreros Skaven 20+
UPDATE units SET min_size = 10 WHERE id = 414;                               -- Alimañas 10+
UPDATE units SET min_size = 1, max_size = 5 WHERE id = 416;                  -- Horda de ratas 1-5
UPDATE units SET min_size = 5, max_size = 20, default_size = 5 WHERE id = 423; -- Ratas lobo 5-20 (empezaba en 4)
UPDATE units SET min_size = 5, max_size = 20 WHERE id = 418;                 -- Corredores de sombras 5-20
UPDATE units SET min_size = 2, max_size = 10 WHERE id = 419;                 -- Lanzadores de viento envenenado 2-10
UPDATE units SET min_size = 5, max_size = 15 WHERE id = 420;                 -- Acechantes nocturnos 5-15
UPDATE units SET min_size = 10 WHERE id = 425;                               -- Monjes de plaga 10+
UPDATE units SET min_size = 3, max_size = 10 WHERE id = 422;                 -- Mosquetes Jezzail 3-10
UPDATE units SET min_size = 5, max_size = 10 WHERE id = 428;                 -- Portadores de incensario 5-10

-- Equipo
INSERT OR IGNORE INTO unit_equipment_options (unit_id, equipment_id, is_default) VALUES (447, 199, 0); -- Señor de la Plaga: Mayal (+6)
DELETE FROM unit_equipment_options WHERE unit_id = 454 AND equipment_id = 148;                       -- Sacerdote: fuera Arma a dos manos (+4)
INSERT OR IGNORE INTO unit_equipment_options (unit_id, equipment_id, is_default) VALUES (454, 7, 0);   -- Sacerdote: Dos armas de mano (+4)
INSERT INTO equipment_options (name, cost, category) VALUES ('Redes', 2, NULL);
INSERT OR IGNORE INTO unit_equipment_options (unit_id, equipment_id, is_default)
  SELECT 420, MAX(id), 0 FROM equipment_options WHERE name = 'Redes' AND cost = 2;                    -- Acechantes: Redes (+2)
INSERT OR IGNORE INTO unit_equipment_options (unit_id, equipment_id, is_default) VALUES (420, 5, 0);   -- Acechantes: Dos armas de mano (+2)

-- Campana Gritona: la Rata Ogro (+45) como opción del Vidente Gris, con su perfil
INSERT INTO attribute_profiles (name, profile_kind, m, ha, hp, f, r, h, i, a, l)
  VALUES (NULL, 'unidad', '-', '3', '-', '5', '-', '-', '3', '3', '-');
INSERT INTO upgrades (name, cost, profile_id, include_in_sheets)
  VALUES ('Rata Ogro (Campana Gritona)', 45, (SELECT MAX(id) FROM attribute_profiles), 0);
INSERT INTO unit_upgrade_options (unit_id, upgrade_id, max_per_unit, is_default)
  VALUES (445, (SELECT MAX(id) FROM upgrades), 1, 0);

-- Señor de las alimañas: tres reglas nuevas
INSERT INTO special_rules (name, description) VALUES ('Aura demoníaca', 'Sigue la regla Aura demoníaca de los Demonios (ver Demonio).');
INSERT INTO special_rules (name, description) VALUES ('Inestabilidad demoníaca', 'Sigue la regla Inestabilidad demoníaca de los Demonios (ver Demonio).');
INSERT INTO special_rules (name, description) VALUES ('Hechicero de nivel 4', 'Es un hechicero de nivel 4 y usa la lista de hechizos Skaven.');
INSERT OR IGNORE INTO unit_special_rules (unit_id, rule_id)
  SELECT 434, id FROM special_rules WHERE name IN ('Aura demoníaca', 'Inestabilidad demoníaca', 'Hechicero de nivel 4');
