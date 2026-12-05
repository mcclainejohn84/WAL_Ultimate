// ============================================================================
// Capa de negocio — validaciones de dominio.
//
// Todas las reglas del juego deben vivir aquí (o en módulos hermanos dentro
// de domain/), nunca en los componentes de UI ni duplicadas entre features.
// De momento solo cubre la integridad de la ficha maestra de una unidad
// (lo que necesita el módulo de Administración); las validaciones de lista
// de ejército (límite de puntos, mínimos/máximos al añadir unidades,
// mejoras incompatibles, personajes obligatorios...) se añadirán aquí mismo
// cuando se construya el módulo "Ejércitos", reutilizando estas mismas
// funciones sobre los datos de units/equipment/upgrades.
// ============================================================================
import type { UnitScalarInput } from '@/data/repositories/unitRepository'

export interface ValidationIssue {
  field: string
  message: string
}

export function validateUnitScalarInput(input: UnitScalarInput): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  if (!input.name.trim()) {
    issues.push({ field: 'name', message: 'El nombre no puede estar vacío.' })
  }
  if (input.baseCost < 0) {
    issues.push({ field: 'baseCost', message: 'El coste no puede ser negativo.' })
  }
  if (input.baseCost > 999) {
    issues.push({ field: 'baseCost', message: 'El coste no puede ser mayor de 999.' })
  }
  issues.push(...validarTamanos(input.minSize, input.maxSize, input.defaultSize))
  // 0-6, donde 0 = sin salvación por armadura (se muestra como "—").
  // Antes el rango era 2-7 con el 7 como "sin salvación"; ver la migración de
  // ese 7 a 0 en catalogMaintenance.
  if (input.armorSave !== null && (input.armorSave < 0 || input.armorSave > 6)) {
    issues.push({ field: 'armorSave', message: 'La salvación por armadura debe estar entre 0 (—) y 6+.' })
  }

  return issues
}

/**
 * LOS TAMAÑOS de una unidad (o de una tropa, que no tiene inicial): nunca
 * negativos —0 o más—, el mínimo no por encima del máximo, y el inicial
 * dentro de los dos: es con lo que arranca la unidad al meterla en una lista,
 * y arrancar fuera de lo permitido sería arrancar mal.
 *
 * Vacío (null) es "sin definir" y siempre vale.
 */
export function validarTamanos(
  min: number | null,
  max: number | null,
  inicial: number | null = null,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (min !== null && min < 0) issues.push({ field: 'minSize', message: 'El mínimo no puede ser negativo.' })
  if (max !== null && max < 0) issues.push({ field: 'maxSize', message: 'El máximo no puede ser negativo.' })
  if (inicial !== null && inicial < 0)
    issues.push({ field: 'defaultSize', message: 'El inicial no puede ser negativo.' })
  if (min !== null && min > 99) issues.push({ field: 'minSize', message: 'El mínimo no puede ser mayor de 99.' })
  if (max !== null && max > 99) issues.push({ field: 'maxSize', message: 'El máximo no puede ser mayor de 99.' })
  if (inicial !== null && inicial > 99)
    issues.push({ field: 'defaultSize', message: 'El inicial no puede ser mayor de 99.' })
  if (min !== null && max !== null && min > max) {
    issues.push({ field: 'minSize', message: 'El mínimo no puede ser mayor que el máximo.' })
  }
  if (inicial !== null && min !== null && inicial < min) {
    issues.push({ field: 'defaultSize', message: 'El inicial no puede ser menor que el mínimo.' })
  }
  if (inicial !== null && max !== null && inicial > max) {
    issues.push({ field: 'defaultSize', message: 'El inicial no puede ser mayor que el máximo.' })
  }
  return issues
}

/** Un tamaño escrito en un campo: vacío es null, y nunca por debajo de 0. */
export function leerTamano(texto: string): number | null {
  if (texto.trim() === '') return null
  const n = Math.round(Number(texto))
  return Number.isFinite(n) ? Math.max(0, n) : null
}
