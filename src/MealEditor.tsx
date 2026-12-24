import { useEffect, useState } from 'react'
import { ArrowLeftRight, Camera, Plus, Trash2, FileJson, Check } from 'lucide-react'
import {
  id,
  parseAmount,
  decimal,
  macros,
  normalize,
  totals,
  categories,
  entryLabel,
  fmt,
  unusual,
  type Entry,
  type Food,
  type Meal,
} from './domain'
import { Dialog, Field, Summary, useApp, useTask } from './ui'
import { Finder, FoodForm } from './Library'
import { parseMeal, example } from './import'
import { MealPhotoImport } from './MealPhotoImport'

function Quantity({
  food,
  previous,
  done,
}: {
  food: Food
  previous?: Entry
  done: (entry: Entry) => void
}) {
  const [unit, setUnit] = useState<Entry['unit']>(previous?.unit ?? food.unit)
  const [amount, setAmount] = useState(String(previous?.amount ?? 100))
  const [portionId, selectPortion] = useState(previous?.portionId ?? food.portions[0]?.id)
  const [ratio, setRatio] = useState(
    previous && previous.unit !== food.unit && previous.unit !== 'portion'
      ? String(previous.ratio)
      : '',
  )
  const [uid] = useState(() => previous?.id ?? id())
  const portion = food.portions.find((p) => p.id === portionId)
  const converting = unit !== food.unit && unit !== 'portion'
  let entry: Entry | undefined,
    error = ''
  try {
    const quantity = parseAmount(amount, unit)
    const factor = converting ? decimal(ratio, 100000, 0.1) : unit === 'portion' ? portion?.size : 1
    if (!factor) throw Error('Sélectionne une portion.')
    entry = {
      id: uid,
      amount: quantity,
      unit,
      portionId: unit === 'portion' ? portionId : null,
      food,
      ratio: factor,
    }
  } catch (e) {
    error = (e as Error).message
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (entry) done(entry)
      }}
    >
      <h3>{food.name}</h3>
      <p className="muted">
        {food.kcal} kcal pour 100 {food.unit}
        {previous && ' · Valeurs historiques'}
      </p>
      <Field
        label="Quantité"
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        required
      />
      <div className="tabs">
        {(['g', 'ml', 'portion'] as const).map((u) => (
          <button
            type="button"
            key={u}
            className={u === unit ? 'selected' : ''}
            disabled={u === 'portion' && !food.portions.length}
            onClick={() => {
              if (u !== unit) {
                setUnit(u)
                setAmount(u === 'portion' ? '1' : '100')
              }
            }}
          >
            {u === 'portion' ? 'Portions' : u}
          </button>
        ))}
      </div>
      {unit === 'portion' && (
        <label className="field">
          Portion
          <select value={portionId} onChange={(e) => selectPortion(e.target.value)}>
            {food.portions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.size} {food.unit}
              </option>
            ))}
          </select>
        </label>
      )}
      {converting && (
        <>
          <p className="notice">
            Aucune conversion automatique entre grammes et millilitres. Indique l’équivalence de cet
            aliment.
          </p>
          <Field
            label={'Pour 1 ' + unit + ', combien de ' + food.unit + ' ?'}
            inputMode="decimal"
            value={ratio}
            readOnly={previous?.unit === unit}
            onChange={(e) => setRatio(e.target.value)}
            required
          />
        </>
      )}
      {error && (
        <p role="alert" className="warning">
          {error}
        </p>
      )}
      {entry && (
        <>
          <Summary totals={totals([entry])} label={'Pour ' + entryLabel(entry)} />
          {unusual(entry) && (
            <p className="notice warning">Quantité inhabituelle. Vérifie la valeur et l’unité.</p>
          )}
        </>
      )}
      <button disabled={!entry} className="primary">
        {previous ? 'Appliquer la quantité' : 'Ajouter au repas'}
      </button>
    </form>
  )
}

function ImportMeal({ done }: { done: (entries: Entry[], category: number) => void }) {
  const { state } = useApp()
  const [raw, setRaw] = useState(''),
    [result, setResult] = useState<ReturnType<typeof parseMeal>>()
  const [choices, setChoices] = useState<string[]>([]),
    [creating, setCreating] = useState<number>()
  const task = useTask()
  function choose(i: number, value: string) {
    setChoices(choices.map((x, j) => (j === i ? value : x)))
  }
  if (result && creating !== undefined) {
    const row = result.rows[creating]
    return (
      <FoodForm
        initial={{ name: row.name, unit: row.unit }}
        done={(food) => {
          choose(creating, food.id)
          setCreating(undefined)
        }}
        cancel={() => setCreating(undefined)}
      />
    )
  }
  return (
    <div className="stack">
      {!result ? (
        <>
          <label className="field">
            Repas au format JSON
            <textarea
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={10}
              placeholder={example}
              maxLength={64000}
            />
          </label>
          <small>Copie le JSON fourni par ChatGPT. Aucun envoi à un service d’IA.</small>
          <button onClick={() => setRaw(example)}>Charger un exemple</button>
          <button
            className="primary"
            onClick={() =>
              task.run(() => {
                const doc = parseMeal(raw)
                setChoices(
                  doc.rows.map((row) => {
                    const match = state.foods.filter(
                      (f) => normalize(f.name) === normalize(row.name) && f.unit === row.unit,
                    )
                    return match.length === 1 ? match[0].id : ''
                  }),
                )
                setResult(doc)
              })
            }
          >
            Vérifier les données
          </button>
        </>
      ) : (
        <>
          <h3>
            {categories[result.category]} · {result.rows.length} aliment(s)
          </h3>
          {result.rows.map((row, i) => (
            <div className="card stack" key={i}>
              <label className="field">
                {row.name} · {row.amount} {row.unit}
                <select value={choices[i]} onChange={(e) => choose(i, e.target.value)}>
                  <option value="">Choisir une fiche</option>
                  {state.foods
                    .filter((f) => f.unit === row.unit)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} · {f.kcal} kcal / 100 {f.unit}
                      </option>
                    ))}
                </select>
              </label>
              {!choices[i] && (
                <button className="link" onClick={() => setCreating(i)}>
                  Créer une fiche
                </button>
              )}
            </div>
          ))}
          <button
            className="primary"
            disabled={choices.includes('')}
            onClick={() =>
              task.run(() => {
                const entries = result.rows.map((row, i) => {
                  const food = state.foods.find((f) => f.id === choices[i])
                  if (!food || food.unit !== row.unit)
                    throw Error(
                      'Unité différente à la ligne ' + (i + 1) + '. Choisis la bonne fiche.',
                    )
                  return {
                    id: id(),
                    food,
                    unit: row.unit,
                    amount: row.amount,
                    ratio: 1,
                    portionId: null,
                  }
                })
                done(entries, result.category)
              })
            }
          >
            Ajouter au brouillon
          </button>
          <button onClick={() => setResult(undefined)}>Corriger le JSON</button>
        </>
      )}
      {task.alert}
    </div>
  )
}
type Step =
  | { view: 'meal' }
  | { view: 'find'; index?: number }
  | { view: 'qty'; food: Food; index?: number; previous?: Entry }
  | { view: 'import' }
  | { view: 'photo' }
export function MealEditor({
  initial,
  importing,
  food,
  close,
}: {
  importing?: boolean
  initial: Meal
  food?: Food
  close: () => void
}) {
  const { today, save, go, busy } = useApp()
  const [meal, setMeal] = useState(initial)
  const [step, setStep] = useState<Step>(
    importing ? { view: 'import' } : food ? { view: 'qty', food } : { view: 'meal' },
  )
  const task = useTask()
  const existing = initial.version > 0
  const dirty = meal !== initial || step.view !== 'meal'
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    if (dirty) window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function quit() {
    if (!busy && (!dirty || confirm('Quitter le brouillon et perdre les modifications ?'))) close()
  }
  const back = () => setStep({ view: 'meal' })
  const patch = (update: Partial<Meal>) => setMeal({ ...meal, ...update })
  const entries = meal.entries
  async function submit() {
    if (!meal.day || meal.day > today) throw Error('Choisis aujourd’hui ou une date passée.')
    if (entries.length > 200) throw Error('200 aliments maximum par repas.')
    if (!entries.length && !confirm('Enregistrer un repas vide ?')) return
    if (
      entries.some(unusual) &&
      !confirm('Une ou plusieurs quantités sont inhabituelles. Confirmer le repas ?')
    )
      return
    await save({ type: 'meal', data: meal, confirmed: !entries.length || entries.some(unusual) })
    close()
    go('Journal', meal.day)
  }
  const titles = {
    meal: existing ? 'Modifier le repas' : 'Nouveau repas',
    qty: 'Quantité',
    find: 'Choisir un aliment',
    import: 'Importer un repas',
    photo: 'Estimer depuis une photo',
  }
  return (
    <Dialog
      key={step.view}
      title={titles[step.view]}
      close={quit}
      back={step.view === 'meal' ? undefined : back}
    >
      {step.view === 'find' && (
        <Finder choose={(f) => setStep({ view: 'qty', food: f, index: step.index })} />
      )}
      {step.view === 'qty' && (
        <Quantity
          food={step.food}
          previous={step.previous}
          done={(entry) => {
            patch({
              entries:
                step.index === undefined
                  ? [...entries, entry]
                  : entries.map((e, i) => (i === step.index ? entry : e)),
            })
            back()
          }}
        />
      )}
      {step.view === 'import' && (
        <ImportMeal
          done={(items, category) => {
            patch({ entries: items, category })
            back()
          }}
        />
      )}
      {step.view === 'photo' && (
        <MealPhotoImport
          done={(items, category) => {
            patch({
              entries: [...entries, ...items],
              ...(category !== undefined ? { category } : {}),
            })
            back()
          }}
          fallbackManual={back}
        />
      )}
      {step.view === 'meal' && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            task.run(submit)
          }}
        >
          <label className="field">
            Catégorie
            <select
              value={meal.category}
              onChange={(e) => patch({ category: Number(e.target.value) })}
            >
              {categories.map((s, i) => (
                <option key={s} value={i}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className="two">
            <Field
              label={existing ? 'Date · déplacer' : 'Date'}
              type="date"
              required
              max={today}
              value={meal.day}
              onChange={(e) => patch({ day: e.target.value })}
            />
            <Field
              label="Heure facultative"
              type="time"
              value={meal.time}
              onChange={(e) => patch({ time: e.target.value })}
            />
          </div>
          {meal.day > today && (
            <p role="alert" className="warning">
              Les dates futures sont interdites.
            </p>
          )}
          <h3>Aliments</h3>
          {entries.map((entry, i) => (
            <div className="inline divided" key={entry.id}>
              <button
                type="button"
                className="grow text-left"
                onClick={() =>
                  setStep({ view: 'qty', food: entry.food, previous: entry, index: i })
                }
              >
                <b>{entry.food.name}</b>
                <small>
                  {entryLabel(entry)} · {fmt(totals([entry]).kcal)} kcal
                </small>
                {macros.some((k) => entry.food[k] === null) && <small>Valeurs partielles</small>}
              </button>
              <button
                type="button"
                className="icon"
                aria-label={'Remplacer ' + entry.food.name}
                onClick={() => setStep({ view: 'find', index: i })}
              >
                <ArrowLeftRight size={17} />
              </button>
              <button
                type="button"
                className="icon danger"
                aria-label={'Retirer ' + entry.food.name}
                onClick={() => patch({ entries: entries.filter((_, idx) => idx !== i) })}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
          <button type="button" className="secondary" onClick={() => setStep({ view: 'find' })}>
            <Plus size={18} />
            Ajouter un aliment
          </button>
          <button type="button" className="secondary" onClick={() => setStep({ view: 'photo' })}>
            <Camera size={18} />
            Estimer depuis une photo
          </button>
          {!entries.length && !existing && (
            <button type="button" className="link" onClick={() => setStep({ view: 'import' })}>
              <FileJson size={18} />
              Importer depuis ChatGPT
            </button>
          )}
          {entries.length > 0 && (
            <>
              <small>
                Touche une ligne pour modifier la quantité. Les changements seront enregistrés
                ensemble.
              </small>
              <Summary totals={totals(entries)} />
            </>
          )}
          {task.alert}
          <button className="primary" disabled={task.pending}>
            <Check size={18} />
            {existing ? 'Enregistrer les modifications' : 'Enregistrer le repas'}
          </button>
          {existing && (
            <button
              className="link danger"
              type="button"
              disabled={task.pending}
              onClick={() =>
                task.run(async () => {
                  if (!confirm('Supprimer ce repas du journal et toutes ses entrées ?')) return
                  await save({ type: 'deleteMeal', data: { id: meal.id, version: meal.version } })
                  close()
                  go('Journal', initial.day)
                })
              }
            >
              Supprimer le repas
            </button>
          )}
          <button type="button" onClick={quit}>
            Quitter le brouillon
          </button>
        </form>
      )}
    </Dialog>
  )
}
