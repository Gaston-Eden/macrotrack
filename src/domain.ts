import Decimal from 'decimal.js'

export const categories = ['Petit-déjeuner', 'Déjeuner', 'Collations', 'Dîner'] as const
export const names = { kcal: 'Calories', p: 'Protéines', c: 'Glucides', f: 'Lipides' }
export const macros = ['p', 'c', 'f'] as const
export const nutrients = ['kcal', ...macros] as const
export type Nutrient = (typeof nutrients)[number]
export type Macro = (typeof macros)[number]
export type Basics = { kcal: number } & Record<Macro, number | null>
export type Goal = Record<Nutrient, number> & { day: string }
export type Unit = 'g' | 'ml'
export interface Portion {
  id: string
  name: string
  size: number
}
export interface Food extends Basics {
  id: string
  name: string
  unit: Unit
  portions: Portion[]
  code: string | null
}
export interface Entry {
  id: string
  food: Food
  amount: number
  unit: Unit | 'portion'
  portionId: string | null
  ratio: number
}
export interface Meal {
  id: string
  day: string
  time: string
  category: number
  entries: Entry[]
  version: number
}
export interface Measure {
  id: string
  day: string
  kg: number
  note: string
  details: Record<string, number>
}
export interface Consent {
  date: string
  enabled: boolean
  version: 1
}
export interface State {
  revision: number
  zone: string
  goals: Goal[]
  foods: Food[]
  meals: Meal[]
  measures: Measure[]
  consents: Consent[]
}
export type Change =
  | { type: 'zone'; data: string }
  | { type: 'goal'; data: Goal }
  | { type: 'food'; data: Food }
  | { type: 'deleteFood'; data: string }
  | { type: 'meal'; data: Meal; confirmed: boolean }
  | { type: 'deleteMeal'; data: { id: string; version: number } }
  | { type: 'measure'; data: Measure }
  | { type: 'deleteMeasure'; data: string }
  | { type: 'consent'; data: boolean }
export const id = () => crypto.randomUUID()
export const normalize = (text: string) =>
  text
    .trim()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
export function dateIn(zone: string, date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}
export const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export function addDays(day: string, steps: number) {
  const d = new Date(day + 'T12:00Z')
  d.setUTCDate(d.getUTCDate() + steps)
  return d.toISOString().slice(0, 10)
}
export function displayDay(day: string, full = false) {
  return new Date(day + 'T12:00Z')
    .toLocaleDateString('fr-FR', {
      weekday: full ? 'long' : undefined,
      day: 'numeric',
      month: full ? 'long' : 'short',
      year: full ? undefined : 'numeric',
      timeZone: 'UTC',
    })
    .replace(/^./, (s) => s.toUpperCase())
}
export const fmt = (n: number, digits = 0) =>
  new Decimal(n)
    .toDecimalPlaces(digits)
    .toNumber()
    .toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
export function decimal(input: string, limit = 100000, min = 0, places = 1) {
  const s = input.trim().replace(',', '.')
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`).test(s))
    throw Error(`Nombre attendu avec ${places} décimale(s) maximum.`)
  const n = Number(s)
  if (n < min || n > limit)
    throw Error(`Valeur attendue entre ${fmt(min, min % 1 ? 1 : 0)} et ${fmt(limit)}.`)
  return n
}
export function parseAmount(raw: string, unit: Entry['unit']) {
  return decimal(raw, unit === 'portion' ? 1000 : 100000, 0.1)
}
export const unusual = (e: Entry) => e.amount > (e.unit === 'portion' ? 10 : 2000)
export function totals(entries: Entry[]) {
  const sum = { kcal: new Decimal(0), p: new Decimal(0), c: new Decimal(0), f: new Decimal(0) }
  const partial = new Set<Nutrient>()
  for (const e of entries) {
    const scale = new Decimal(e.amount).times(e.ratio).div(100)
    for (const key of nutrients) {
      const val = e.food[key]
      if (val === null) partial.add(key)
      else sum[key] = sum[key].plus(scale.times(val))
    }
  }
  return {
    kcal: sum.kcal.toNumber(),
    p: sum.p.toNumber(),
    c: sum.c.toNumber(),
    f: sum.f.toNumber(),
    partial,
  }
}
export type Totals = ReturnType<typeof totals>
export function goalAt(goals: Goal[], day: string) {
  return goals
    .filter((g) => g.day <= day)
    .sort((a, b) => b.day.localeCompare(a.day))
    .at(0)
}
export const mealsAt = (ms: Meal[], day: string) =>
  ms
    .filter((m) => m.day === day)
    .sort((a, b) => a.category - b.category || (a.time || '99').localeCompare(b.time || '99'))
export function period(day: string, monthly: boolean) {
  const date = new Date(day + 'T12:00Z')
  const start = monthly ? day.slice(0, 8) + '01' : addDays(day, -((date.getUTCDay() + 6) % 7))
  const length = monthly
    ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    : 7
  return Array.from({ length }, (_, i) => addDays(start, i))
}
export function average(meals: Meal[], days: string[]) {
  const logged = meals.filter((m) => days.includes(m.day) && m.entries.length)
  const count = new Set(logged.map((m) => m.day)).size
  const values = totals(logged.flatMap((m) => m.entries))
  if (count) for (const k of nutrients) values[k] /= count
  return { values, count }
}
export const entryLabel = (e: Entry) =>
  `${fmt(e.amount, Number(!Number.isInteger(e.amount)))} ${e.food.portions.find((p) => p.id === e.portionId)?.name ?? e.unit}`
export function draft(day: string, category = 1): Meal {
  return { id: id(), day, time: '', category, entries: [], version: 0 }
}
export const conflict = 'Données modifiées ailleurs. Recharge les données avant de recommencer.'
export function apply(state: State, action: Change): State {
  const s = { ...state, revision: state.revision + 1 }
  const d = action.data
  switch (action.type) {
    case 'zone':
      s.zone = action.data
      break
    case 'goal':
      s.goals = [action.data, ...s.goals.filter((x) => x.day !== action.data.day)]
      break
    case 'food':
      s.foods = [action.data, ...s.foods.filter((x) => x.id !== action.data.id)]
      break
    case 'deleteFood':
      s.foods = s.foods.filter((x) => x.id !== action.data)
      break
    case 'deleteMeal':
    case 'meal': {
      const m = action.data,
        old = s.meals.find((x) => x.id === m.id)
      if ((old?.version ?? 0) !== m.version) throw Error(conflict)
      if (action.type === 'deleteMeal') {
        s.meals = s.meals.filter((x) => x.id !== m.id)
        break
      }
      const next = { ...action.data, version: m.version + 1 }
      if (next.day > dateIn(s.zone)) throw Error('Date future interdite.')
      if (!action.confirmed && (!next.entries.length || next.entries.some(unusual)))
        throw Error('Confirmation requise.')
      s.meals = old ? s.meals.map((x) => (x.id === m.id ? next : x)) : [...s.meals, next]
      break
    }
    case 'measure':
      s.measures = [action.data, ...s.measures.filter((x) => x.id !== action.data.id)]
      break
    case 'deleteMeasure':
      s.measures = s.measures.filter((x) => x.id !== action.data)
      break
    case 'consent':
      s.consents = [
        { date: new Date().toISOString(), version: 1, enabled: Boolean(d) },
        ...s.consents,
      ]
      break
  }
  return s
}
