import { type State, totals } from './domain'

const kinds = ['meals', 'foods', 'goals', 'measures', 'consents'] as const
const invalid = () => Error('Sauvegarde MacroTrack incomplète ou invalide.')

type Dump = {
  profiles: { owner: string; revision: number; zone: string }[]
  journal_records: {
    owner: string
    kind: (typeof kinds)[number]
    seq: number
    body: string
    entity_key: string
  }[]
}

function decodeD1(source: Dump): State {
  const rows = source.journal_records
  const owners = new Set(rows.map((r) => r.owner))
  if (owners.size !== 1) throw invalid()
  const matching = source.profiles.filter((p) => owners.has(p.owner))
  if (
    matching.length !== 1 ||
    source.profiles.some((p) => !owners.has(p.owner) && p.revision !== 0)
  )
    throw invalid()
  const { revision, zone } = matching[0]
  const state: State = {
    revision,
    zone,
    foods: [],
    goals: [],
    meals: [],
    consents: [],
    measures: [],
  }
  const keys = new Set<string>()
  const seq = new Set<number>()
  for (const r of rows.sort((a, b) => a.seq - b.seq)) {
    const key = r.kind + '/' + r.entity_key
    if (
      !kinds.includes(r.kind) ||
      keys.has(key) ||
      !r.entity_key ||
      !Number.isSafeInteger(r.seq) ||
      seq.has(r.seq)
    )
      throw invalid()
    keys.add(key)
    seq.add(r.seq)
    const item = JSON.parse(r.body)
    if (r.kind !== 'consents' && (r.kind === 'goals' ? item.day : item.id) !== r.entity_key)
      throw invalid()
    state[r.kind].push(item)
  }
  state.consents.reverse()
  return state
}

export function parseBackup(text: string): State {
  try {
    const data = JSON.parse(text)
    const s: State =
      data.format === 'macrotrack-d1-v1'
        ? decodeD1(data)
        : data.format === 'macrotrack-v1'
          ? data.state
          : null
    if (
      !s ||
      !Number.isSafeInteger(s.revision) ||
      s.revision < 1 ||
      typeof s.zone !== 'string' ||
      kinds.some((k) => !Array.isArray(s[k]))
    )
      throw invalid()
    new Intl.DateTimeFormat('fr-FR', { timeZone: s.zone })
    digest(s)
    return s
  } catch {
    throw invalid()
  }
}

export function exportBackup(s: State) {
  return JSON.stringify({ format: 'macrotrack-v1', state: s })
}

// Les repas restent dans leur ordre d'origine. Les autres listes sont
// réordonnées par la base lors de la lecture.
function digest(s: State) {
  const normalized = {
    ...s,
    foods: [...s.foods].sort((a, b) => a.id.localeCompare(b.id)),
    goals: [...s.goals].sort((a, b) => a.day.localeCompare(b.day)),
    measures: [...s.measures].sort((a, b) => a.day.localeCompare(b.day)),
    consents: s.consents.map((c) => ({ ...c, date: new Date(c.date).toISOString() })),
  }
  return JSON.stringify(normalized, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  )
}

export function dailyTotals(s: State) {
  return [...new Set(s.meals.map((m) => m.day))].sort().map((day) => {
    const { partial, ...values } = totals(
      s.meals.filter((m) => m.day === day).flatMap((m) => m.entries),
    )
    return { day, ...values, partial: [...partial].sort() }
  })
}

export function verifyRestore(source: State, target: State) {
  if (
    digest(source) !== digest(target) ||
    JSON.stringify(dailyTotals(source)) !== JSON.stringify(dailyTotals(target))
  )
    throw Error(
      'Les contrôles après import ont échoué. Conserve ta sauvegarde et vérifie les deux journaux.',
    )
}
