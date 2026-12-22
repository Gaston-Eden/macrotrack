import { expect, test } from 'vitest'
import {
  apply,
  average,
  parseAmount,
  dateIn,
  period,
  goalAt,
  mealsAt,
  unusual,
  totals,
  draft,
  decimal,
} from '../src/domain'
import { sample } from '../src/demo'
import { parseMeal, example } from '../src/import'
import { codeOf, product } from '../src/products'
test('fuseau du profil, année bissextile et semaine à cheval sur deux mois', () => {
  const at = new Date('2026-01-01T01:00Z')
  expect(dateIn('America/Toronto', at)).toBe('2025-12-31')
  expect(dateIn('Europe/Paris', at)).toBe('2026-01-01')
  expect(period('2024-02-01', true)).toHaveLength(29)
  expect(period('2026-01-01', false)[0]).toBe('2025-12-29')
})
test('objectif applicable et remplacement le même jour', () => {
  const s = sample(),
    g = s.goals[0]
  expect(goalAt(s.goals, '2020-01-01')).toBeUndefined()
  const s2 = apply(s, { type: 'goal', data: { ...g, kcal: 2000, f: 0 } })
  expect(s2.goals).toHaveLength(1)
  expect(goalAt(s2.goals, g.day)?.f).toBe(0)
})
test('total du tableau de bord et absence d’arrondi intermédiaire', () => {
  const s = sample()
  expect(totals(mealsAt(s.meals, dateIn(s.zone)).flatMap((m) => m.entries))).toMatchObject({
    kcal: 1540,
    p: 110,
    c: 167,
    f: 48,
  })
  const e = { ...s.meals[0].entries[0], food: s.foods[0], amount: 150 }
  expect(totals([e, e]).kcal).toBe(405)
  expect(totals([e]).kcal).toBe(202.5)
})
test('partiel, zéro et jours sans saisie', () => {
  const m = sample().meals[0],
    e = m.entries[0]
  const data = average(
    [{ ...m, entries: [e, { ...e, food: { ...e.food, p: 0, f: null } }] }, draft('2000-01-01')],
    [m.day, '2000-01-01'],
  )
  expect(data.count).toBe(1)
  expect(data.values.partial).toEqual(new Set(['f']))
  expect(data.values.f).toBe(12)
})
test('heures avant les repas sans heure en ordre de création', () => {
  const base = draft('2026-01-01')
  const rows = ['', '12:00', '08:00', ''].map((time, i) => ({ ...base, time, id: String(i) }))
  expect(mealsAt(rows, base.day).map((x) => x.id)).toEqual(['2', '1', '0', '3'])
})
test.each(['1.25', '100000,1', '-1', '0', '0.0', '', '2e3', '1,2.3'])(
  'quantité refusée %s',
  (x) => {
    expect(() => parseAmount(x, 'g')).toThrow()
  },
)
test('limites et seuils', () => {
  expect(parseAmount('1,5', 'portion')).toBe(1.5)
  expect(parseAmount('100000', 'ml')).toBe(100000)
  expect(() => parseAmount('1000.1', 'portion')).toThrow()
  expect(() => decimal('0', 100000, 0.1)).toThrow()
  const entry = sample().meals[0].entries[0]
  expect(unusual({ ...entry, amount: 2000 })).toBe(false)
  expect(unusual({ ...entry, amount: 2000.1 })).toBe(true)
  expect(unusual({ ...entry, unit: 'portion', amount: 10.1 })).toBe(true)
})
test('import borné et erreurs localisées', () => {
  expect(parseMeal(example).rows).toHaveLength(3)
  expect(() => parseMeal(example.replace('"g": 200', '"ml": 5, "g": 200'))).toThrow('Ligne 2')
  expect(() => parseMeal(example.replace('150', '-1'))).toThrow('Ligne 1')
  expect(() => parseMeal('[]')).toThrow()
})
test('la recherche externe ne déduit pas de zéro et le QR ne déclenche aucune navigation', () => {
  expect(product({ nutriments: { 'energy-kcal_100g': 123, proteins_100g: 0 } })).toMatchObject({
    p: 0,
    kcal: 123,
    c: null,
    f: null,
  })
  expect(codeOf('https://fr.openfoodfacts.org/produit/12345678/riz')).toBe('12345678')
  expect(codeOf('https://example.com/produit/12345678')).toBeUndefined()
})

test('QR produit, lien GS1 et refus des liens sans identifiant valide', () => {
  expect(codeOf('https://fr.openfoodfacts.org/produit/4006381333931?ref=mobile')).toBe(
    '4006381333931',
  )
  expect(codeOf('https://example.org/01/04006381333931/10/lot?ref=secret')).toBe('4006381333931')
  expect(codeOf('https://example.org/01/04006381333932')).toBeUndefined()
  expect(codeOf('https://example.org/?url=/01/04006381333931')).toBeUndefined()
  expect(codeOf('https://openfoodfacts.org.example.org/product/4006381333931')).toBeUndefined()
})
