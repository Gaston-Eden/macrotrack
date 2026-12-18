import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Scale } from 'lucide-react'
import {
  displayDay,
  fmt,
  addDays,
  period,
  average,
  totals,
  decimal,
  id,
  type Measure,
} from './domain'
import { useApp, Summary, Field, Dialog, fieldData, useTask } from './ui'
export function Stats() {
  const { today, day, go, state } = useApp()
  const [month, monthly] = useState(false)
  const days = period(day, month),
    start = days[0],
    end = days.at(-1)!
  const { values, count } = average(state.meals, days)
  const points = days.map((d) => {
    const entries = state.meals.filter((m) => m.day === d).flatMap((m) => m.entries)
    return entries.length ? totals(entries).kcal : null
  })
  const max = Math.max(1, ...points.map((x) => x ?? 0))
  return (
    <div className="stack">
      <div className="tabs">
        <button className={month ? '' : 'selected'} onClick={() => monthly(false)}>
          Semaine
        </button>
        <button className={month ? 'selected' : ''} onClick={() => monthly(true)}>
          Mois
        </button>
      </div>
      <div className="row">
        <button
          className="icon"
          aria-label="Période précédente"
          onClick={() => go('Statistiques', addDays(start, -1))}
        >
          <ChevronLeft />
        </button>
        <b className="text-center">
          {displayDay(start)} – {displayDay(end)}
        </b>
        <button
          className="icon"
          aria-label="Période suivante"
          disabled={end >= today}
          onClick={() => go('Statistiques', addDays(end, 1))}
        >
          <ChevronRight />
        </button>
      </div>
      {count ? (
        <Summary totals={values} label={'Moyenne · ' + count + ' j. renseignés'} />
      ) : (
        <p className="notice">Aucune saisie sur cette période.</p>
      )}
      <div className="card stack">
        <h2>Apports par jour</h2>
        <div className="chart" style={{ minWidth: 0 }}>
          {days.map((d, i) => (
            <div
              className="bar"
              key={d}
              title={
                displayDay(d) +
                ' · ' +
                (points[i] === null ? 'Aucune saisie' : fmt(points[i]) + ' kcal')
              }
            >
              {!month && <small>{points[i] === null ? '—' : fmt(points[i])}</small>}
              <span
                style={{
                  height: points[i] === null ? '1px' : (points[i] / max) * 125 + 3 + 'px',
                  background: d === today ? '#1a4936' : points[i] === null ? '#ccc' : '#82a78d',
                }}
              />
              <small>{!month || i % 5 === 0 ? Number(d.slice(-2)) : ' '}</small>
            </div>
          ))}
        </div>
        <small>
          Seuls les jours avec au moins un aliment comptent. Les sommes partielles indiquent les
          apports connus.
        </small>
        {days
          .filter((d) => d <= today)
          .map((d, i) => (
            <button key={d} className="item" onClick={() => go('Journal', d)}>
              <span>{displayDay(d, true)}</span>
              <b>{points[i] === null ? '—' : fmt(points[i]) + ' kcal'}</b>
              <ChevronRight />
            </button>
          ))}
      </div>
    </div>
  )
}

const dims = ['Taille', 'Hanches', 'Poitrine', 'Bras', 'Cuisse']
function Measurement({ initial, close }: { initial: Measure; close: () => void }) {
  const { save, today, state } = useApp(),
    task = useTask()
  const exists = state.measures.some((m) => m.id === initial.id)
  return (
    <Dialog title={exists ? 'Modifier la pesée' : 'Nouvelle pesée'} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const get = fieldData(e.currentTarget)
          task.run(async () => {
            const day = get('day')
            if (day > today || state.measures.some((m) => m.day === day && m.id !== initial.id))
              throw Error('Date future ou déjà utilisée. Tu peux modifier une pesée existante.')
            const details = Object.fromEntries(
              dims.filter((k) => get(k)).map((k) => [k, decimal(get(k), 1000, 0.1)]),
            )
            await save({
              type: 'measure',
              data: {
                id: initial.id,
                day,
                kg: decimal(get('kg'), 1000, 0.1),
                note: get('note'),
                details,
              },
            })
            close()
          })
        }}
      >
        <Field
          type="date"
          name="day"
          label="Date"
          max={today}
          defaultValue={initial.day}
          required
        />
        <Field
          inputMode="decimal"
          name="kg"
          label="Poids (kg)"
          defaultValue={initial.kg || ''}
          required
        />
        <h3>Mensurations facultatives</h3>
        <div className="two">
          {dims.map((k) => (
            <Field
              key={k}
              label={k + ' (cm)'}
              name={k}
              inputMode="decimal"
              defaultValue={initial.details[k]}
            />
          ))}
        </div>
        <Field label="Note facultative" name="note" maxLength={500} defaultValue={initial.note} />
        {task.alert}
        <button className="primary" disabled={task.pending}>
          Enregistrer la pesée
        </button>
        {exists && (
          <button
            type="button"
            className="danger"
            onClick={() =>
              task.run(async () => {
                if (confirm('Supprimer cette pesée ?')) {
                  await save({ type: 'deleteMeasure', data: initial.id })
                  close()
                }
              })
            }
          >
            Supprimer cette pesée
          </button>
        )}
      </form>
    </Dialog>
  )
}
export function Weight() {
  const { save, state, today } = useApp(),
    task = useTask()
  const enabled = state.consents[0]?.enabled
  const [editing, edit] = useState<Measure>(),
    [months, setMonths] = useState(3)
  const all = [...state.measures].sort((a, b) => a.day.localeCompare(b.day))
  const cutoff = new Date(today + 'T12:00Z')
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months)
  const series = all.filter((m) => !months || m.day >= cutoff.toISOString().slice(0, 10))
  const weights = series.map((m) => m.kg),
    min = Math.min(...weights),
    max = Math.max(...weights)
  const pts = series.map((m) => [
    12 +
      ((Date.parse(m.day) - Date.parse(series[0].day)) /
        (Date.parse(series.at(-1)!.day) - Date.parse(series[0].day) || 1)) *
        306,
    124 - ((m.kg - min) / (max - min || 1)) * 104,
  ])
  return (
    <div className="stack">
      {!enabled ? (
        <div className="card stack">
          <Scale />
          <h2>Suivi facultatif</h2>
          <p>
            Le poids et les mensurations servent à tracer ton évolution. Ces données restent dans
            ton espace. Tu peux désactiver les prochaines saisies sans perdre les anciennes mesures.
          </p>
          <button
            className="primary"
            onClick={() => task.run(() => save({ type: 'consent', data: true }))}
          >
            Activer le suivi
          </button>
          {enabled === undefined && (
            <button onClick={() => task.run(() => save({ type: 'consent', data: false }))}>
              Laisser désactivé
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="card stack">
            <small>Dernière pesée</small>
            <h2>{all.length ? fmt(all.at(-1)!.kg, 1) + ' kg' : 'Aucune mesure'}</h2>
            <div className="tabs">
              {[1, 3, 6, 0].map((n) => (
                <button
                  key={n}
                  className={months === n ? 'selected' : ''}
                  onClick={() => setMonths(n)}
                >
                  {n ? n + ' mois' : 'Tout'}
                </button>
              ))}
            </div>
            {series.length >= 2 ? (
              <>
                <svg
                  role="img"
                  aria-label="Évolution du poids, valeurs détaillées dans l’historique"
                  viewBox="0 0 330 142"
                >
                  <polyline
                    points={pts.map((p) => p.join(',')).join(' ')}
                    stroke="#347057"
                    strokeWidth="3"
                    fill="none"
                  />
                  {pts.map(([x, y], i) => (
                    <circle
                      key={i}
                      cx={x}
                      cy={y}
                      r={4}
                      stroke="#347057"
                      strokeWidth={2}
                      fill="white"
                    >
                      <title>
                        {displayDay(series[i].day)} · {weights[i]} kg
                      </title>
                    </circle>
                  ))}
                </svg>
                <div className="row">
                  <small>{displayDay(series[0].day)}</small>
                  <b>{fmt(weights.at(-1)! - weights[0], 1)} kg</b>
                  <small>{displayDay(series.at(-1)!.day)}</small>
                </div>
              </>
            ) : (
              <p>Deux pesées sur la période permettent de tracer la courbe.</p>
            )}
          </div>
          <button
            className="primary"
            onClick={() => edit({ id: id(), day: today, kg: 0, details: {}, note: '' })}
          >
            <Plus />
            Nouvelle pesée
          </button>
          {!!series.length && (
            <section className="card">
              <h2>Historique</h2>
              {series
                .slice()
                .reverse()
                .map((m) => (
                  <button key={m.id} className="item" onClick={() => edit(m)}>
                    <span>
                      {displayDay(m.day)}
                      <small>{m.note}</small>
                    </span>
                    <b>{fmt(m.kg, 1)} kg</b>
                    <ChevronRight />
                  </button>
                ))}
            </section>
          )}
          <button
            className="link"
            onClick={() => {
              if (
                confirm(
                  'Désactiver les nouvelles mesures ? Les pesées existantes seront conservées.',
                )
              )
                task.run(() => save({ type: 'consent', data: false }))
            }}
          >
            Désactiver le suivi
          </button>
        </>
      )}
      {task.alert}
      {!!state.consents.length && (
        <details>
          <summary>Historique de mon choix</summary>
          {state.consents.map((c, i) => (
            <p key={i}>
              {new Date(c.date).toLocaleString('fr-FR')} · {c.enabled ? 'Activé' : 'Désactivé'} · v
              {c.version}
            </p>
          ))}
        </details>
      )}
      {editing && <Measurement initial={editing} close={() => edit(undefined)} />}
    </div>
  )
}
