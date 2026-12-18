import { id, addDays, dateIn, zoneHere, draft, type State, type Food, type Entry } from './domain'
export function blank(zone = zoneHere()): State {
  return { revision: 0, zone, foods: [], goals: [], meals: [], measures: [], consents: [] }
}
export function sample() {
  const s = blank(),
    today = dateIn(s.zone)
  const food = (
    name: string,
    kcal: number,
    p: number,
    c: number,
    f: number | null,
    portion: string,
    size: number,
  ): Food => ({
    id: id(),
    name,
    kcal,
    p,
    c,
    f,
    unit: 'g',
    code: null,
    portions: [{ id: id(), name: portion, size }],
  })
  s.foods = [
    food('Riz cuit', 135, 3, 24, 3, 'Bol', 200),
    food('Poulet grillé', 156, 30, 0, 4, 'Filet', 150),
    food('Huile d’olive', 900, 0, 0, 100, 'Cuillère', 10),
    food('Muesli au yaourt', 200, 10, 26.5, 6, 'Bol', 200),
    food('Tartines aux amandes', 273, 19.5, 33, 7, 'Tartine', 100),
    food('Soupe maison', 60, 2, 8, null, 'Assiette', 300),
  ]
  const item = (index: number, amount: number): Entry => ({
    food: s.foods[index],
    amount,
    unit: 'g',
    ratio: 1,
    id: id(),
    portionId: null,
  })
  s.goals = [{ day: addDays(today, -21), kcal: 2200, p: 150, c: 220, f: 80 }]
  for (let i = 6; i >= 0; i--) {
    const meal = (category: number, time: string, ...entries: Entry[]) => ({
      ...draft(addDays(today, -i), category),
      time,
      entries,
      version: 1,
    })
    s.meals.push(
      meal(0, '07:30', item(3, 200)),
      meal(1, '12:45', item(1, 150), item(0, 200), item(2, 10)),
      meal(2, '16:30', item(4, 200 - i * 10)),
    )
    if (i) s.meals.push(meal(3, '20:00', item(i === 1 ? 5 : 0, 180 + i * 45)))
  }
  return s
}
