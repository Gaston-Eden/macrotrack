import {
  Activity,
  Apple,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Moon,
  NotebookPen,
  Pencil,
  Plus,
  Utensils,
  ChartNoAxesColumn,
} from 'lucide-react'
import {
  addDays,
  displayDay,
  fmt,
  goalAt,
  macros,
  mealsAt,
  names,
  totals,
  categories,
  draft,
  entryLabel,
  type Totals,
  type Goal,
} from './domain'
import { useApp, Summary } from './ui'
const icons = [Coffee, Utensils, Apple, Moon]
function Rings({ sum, goal }: { sum: Totals; goal?: Goal }) {
  return (
    <div className="orbit">
      {goal ? (
        <div className="rings">
          <svg viewBox="0 0 176 176" aria-hidden="true">
            {macros.map((k, i) => {
              const r = 76 - i * 18,
                l = 2 * Math.PI * r
              const unknown = sum.partial.has(k) || goal[k] === 0
              const part = unknown ? 0 : Math.min(1, sum[k] / goal[k])
              return (
                <g key={k} transform="rotate(-90 88 88)" strokeWidth={12} fill="none">
                  <circle
                    cx="88"
                    cy="88"
                    r={r}
                    stroke={unknown ? '#b8bca9' : '#dfe4d8'}
                    strokeDasharray={unknown ? '3 5' : undefined}
                  />
                  {part > 0 && (
                    <>
                      <circle
                        cx="88"
                        cy="88"
                        r={r}
                        className={'ring ' + k}
                        strokeLinecap="round"
                        strokeDasharray={`${l * part} ${l}`}
                      />
                      <circle cx={88 + r} cy="88" r={2.5} fill="white" />
                    </>
                  )}
                </g>
              )
            })}
          </svg>
          <Activity size={26} />
        </div>
      ) : (
        <div className="untarget">
          <NotebookPen size={34} />
          <b>Mes apports</b>
          <small>Sans objectif</small>
        </div>
      )}
      <div className="legend">
        {macros.map((k) => (
          <div key={k}>
            <div className="key">
              <i className={k} />
              {names[k]}
              {sum.partial.has(k) && ' · partiel'}
            </div>
            <strong>{fmt(sum[k], 1)}</strong>
            <small>
              {sum.partial.has(k)
                ? ' g connus'
                : goal
                  ? ' / ' + fmt(goal[k], 1).replace(',0', '') + ' g'
                  : ' g'}
            </small>
          </div>
        ))}
      </div>
    </div>
  )
}
export function Home() {
  const { today, state, go, edit } = useApp()
  const todayMeals = mealsAt(state.meals, today),
    goal = goalAt(state.goals, today)
  const sum = totals(todayMeals.flatMap((m) => m.entries)),
    delta = goal ? goal.kcal - sum.kcal : sum.kcal
  const previous = state.meals
    .filter((m) => m.day < today)
    .map((m) => m.day)
    .sort()
    .at(-1)
  return (
    <div className="dashboard">
      <div className="balanceColumn">
        <Rings sum={sum} goal={goal} />
        <button className="balance" onClick={() => go('Objectifs')}>
          <span className="row">
            <span className="energy">
              {fmt(Math.abs(delta))}
              <span> kcal</span>
            </span>
            <span>
              {!goal
                ? 'consommées'
                : Math.round(delta) === 0
                  ? 'objectif atteint'
                  : delta > 0
                    ? 'restantes'
                    : 'au-dessus de l’objectif'}
            </span>
          </span>
          {goal ? (
            <>
              <span className="track">
                <span style={{ width: Math.min(100, (sum.kcal / goal.kcal) * 100) + '%' }} />
              </span>
              <span className="row info">
                <span>{fmt(sum.kcal)} kcal consommées</span>
                <span>sur {fmt(goal.kcal)} kcal</span>
              </span>
            </>
          ) : (
            <span className="row info">
              Définir mes objectifs
              <ArrowUpRight size={17} />
            </span>
          )}
        </button>
      </div>
      <div className="mealsColumn">
        <div className="row">
          <h2>Repas du jour</h2>
          <button className="link" onClick={() => go('Journal', today)}>
            Journal <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="mealgrid">
          {categories.map((name, i) => {
            const Icon = icons[i],
              list = todayMeals.filter((m) => m.category === i),
              amount = totals(list.flatMap((m) => m.entries))
            return (
              <button
                key={name}
                className={`food tile${i} ${list.length ? '' : 'empty'}`}
                onClick={() => (list.length ? go('Journal', today) : edit(draft(today, i)))}
              >
                <span className="row">
                  {name}
                  <Icon size={20} />
                </span>
                {list.length ? (
                  <span className="foodValue">
                    {fmt(amount.kcal)} <span>kcal</span>
                  </span>
                ) : (
                  <strong>À ajouter</strong>
                )}
              </button>
            )
          })}
        </div>
        <button className="primary addmeal" onClick={() => edit(draft(today))}>
          <Plus size={20} />
          Ajouter un repas
        </button>
      </div>
      <button
        className="card extra"
        onClick={() => (previous ? go('Journal', previous) : go('Journal', today))}
      >
        <CalendarDays />
        <span>
          <small>Historique</small>
          <b>{previous ? displayDay(previous) : 'Ouvrir mon journal'}</b>
        </span>
        <ChevronRight />
      </button>
      <button className="card extra" onClick={() => go('Statistiques', today)}>
        <ChartNoAxesColumn />
        <span>
          <small>Statistiques</small>
          <b>Semaine et mois</b>
        </span>
        <ChevronRight />
      </button>
    </div>
  )
}
export function DateBar() {
  const { go, day, today } = useApp()
  return (
    <div className="row">
      <button
        className="icon"
        aria-label="Jour précédent"
        onClick={() => go('Journal', addDays(day, -1))}
      >
        <ChevronLeft />
      </button>
      <div className="datepick">
        <input
          aria-label="Date du journal"
          type="date"
          max={today}
          value={day}
          onChange={(e) => {
            const d = e.target.value
            if (d && d <= today) go('Journal', d)
          }}
        />
        <button className="link" onClick={() => go('Journal', today)}>
          {day === today ? 'Aujourd’hui' : 'Revenir à aujourd’hui'}
        </button>
      </div>
      <button
        className="icon"
        aria-label="Jour suivant"
        disabled={day >= today}
        onClick={() => go('Journal', addDays(day, 1))}
      >
        <ChevronRight />
      </button>
    </div>
  )
}
export function Journal() {
  const { state, day, edit, go } = useApp()
  const list = mealsAt(state.meals, day),
    goal = goalAt(state.goals, day),
    s = totals(list.flatMap((m) => m.entries))
  return (
    <div className="stack">
      <DateBar />
      <Summary totals={s} label="Apports du jour" />
      {goal ? (
        <p className="muted">Objectif du jour · {fmt(goal.kcal)} kcal</p>
      ) : (
        <button className="notice" onClick={() => go('Objectifs')}>
          Aucun objectif à cette date. Gérer mes objectifs
        </button>
      )}
      {s.partial.size > 0 && (
        <p className="notice warning">
          Somme partielle pour{' '}
          {Array.from(s.partial)
            .map((k) => names[k].toLowerCase())
            .join(', ')}
          . Certains aliments ne précisent pas ces valeurs.
        </p>
      )}
      <div className="journalGrid">
        {categories.map((name, i) => {
          const group = list.filter((m) => m.category === i),
            Icon = icons[i]
          return (
            <section className="card stack" key={name}>
              <div className="row">
                <div className="inline">
                  <span className={'symbol tile' + i}>
                    <Icon size={20} />
                  </span>
                  <h3>{name}</h3>
                </div>
                <button
                  className="icon"
                  aria-label={'Ajouter · ' + name}
                  onClick={() => edit(draft(day, i))}
                >
                  <Plus />
                </button>
              </div>
              {!group.length && <p className="muted">Aucun repas</p>}
              {group.map((m) => (
                <div className="stack divided" key={m.id}>
                  <div className="row">
                    <b>{m.time || 'Sans heure'}</b>
                    <b>{fmt(totals(m.entries).kcal)} kcal</b>
                  </div>
                  {m.entries.map((e) => (
                    <div className="row" key={e.id}>
                      <span>
                        {e.food.name} · {entryLabel(e)}
                        {macros.some((k) => e.food[k] === null) && (
                          <small>Données partielles</small>
                        )}
                      </span>
                      <span>{fmt(totals([e]).kcal)} kcal</span>
                    </div>
                  ))}
                  <button className="secondary" onClick={() => edit(m)}>
                    <Pencil size={16} />
                    {m.entries.length ? 'Modifier le repas' : 'Compléter le repas'}
                  </button>
                </div>
              ))}
            </section>
          )
        })}
      </div>
      <button className="primary" onClick={() => edit(draft(day))}>
        <Plus />
        Ajouter un repas
      </button>
      <button className="link" onClick={() => go('Statistiques', day)}>
        Voir les statistiques
      </button>
    </div>
  )
}
