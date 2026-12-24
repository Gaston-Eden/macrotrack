import Decimal from 'decimal.js'
import type { Unit } from './domain'

export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number]

export const MAX_PHOTO_BYTES = 4 * 1024 * 1024 // 4 Mo (plafond de payload Vercel ~4,5 Mo)
export const MAX_PHOTO_NOTE_LENGTH = 300

export type MealCategoryIndex = 0 | 1 | 2 | 3
export type ItemConfidence = 'low' | 'medium' | 'high'

export interface AnalyzedFoodItem {
  name: string
  unit: Unit
  /** Quantité estimée dans `unit` (g ou ml), strictement positive. */
  amount: number
  /** Apports estimés pour cette quantité `amount` (pas pour 100 g). */
  kcal: number
  p: number
  c: number
  f: number
  confidence?: ItemConfidence
}

export interface AnalyzedMealTotals {
  kcal: number
  p: number
  c: number
  f: number
}

export interface AnalyzeMealResponse {
  category: MealCategoryIndex | null
  items: AnalyzedFoodItem[]
  /** Totaux recalculés côté serveur à partir de `items`. */
  totals: AnalyzedMealTotals
  warnings: string[]
}

export type AnalyzeErrorCode =
  | 'METHOD_NOT_ALLOWED'
  | 'BAD_REQUEST'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_AI_RESPONSE'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_ERROR'
  | 'SERVER_MISCONFIGURED'

export interface AnalyzeErrorBody {
  error: {
    code: AnalyzeErrorCode
    message: string
  }
}

/**
 * Convertit les apports estimés d'une portion en valeurs pour 100 g / 100 ml
 * afin de pré-remplir `FoodForm` sans perdre en précision.
 */
export function per100Nutrients(item: AnalyzedFoodItem) {
  const factor = new Decimal(100).div(item.amount)
  const scale = (value: number) => new Decimal(value).times(factor).toDecimalPlaces(3).toNumber()
  return {
    kcal: scale(item.kcal),
    p: scale(item.p),
    c: scale(item.c),
    f: scale(item.f),
  }
}
