import { Backups } from './Backups'
import { useState } from 'react'
import {
  ChartColumn,
  ChevronRight,
  FileJson,
  Globe,
  LogOut,
  Scale,
  Smartphone,
  ScanBarcode,
} from 'lucide-react'
import { decimal, displayDay, fmt, goalAt, names, nutrients, zoneHere, type Goal } from './domain'
import { db, demoKey } from './store'
import { Field, fieldData, useApp, useTask } from './ui'
import { blank } from './demo'
export function Goals() {
  const { today, state, save } = useApp()
  const current = goalAt(state.goals, today)
  const task = useTask()
  const [saved, setSaved] = useState(false)
  return (
    <div className="columns">
      <form
        className="card stack"
        onChange={() => setSaved(false)}
        onSubmit={(e) => {
          e.preventDefault()
          const get = fieldData(e.currentTarget)
          task.run(async () => {
            const n = (key: keyof Goal) => decimal(get(key), 100000, key === 'kcal' ? 1 : 0)
            const goal = { day: today, kcal: n('kcal'), p: n('p'), c: n('c'), f: n('f') }
            const gap = Math.abs(goal.p * 4 + goal.c * 4 + goal.f * 9 - goal.kcal)
            const warnings = []
            if (gap >= 1)
              warnings.push('Écart de ' + fmt(gap) + ' kcal avec le calcul des macros (4 / 4 / 9).')
            if (goal.kcal > 10000 || Math.max(goal.p, goal.c, goal.f) > 1000)
              warnings.push('Valeur particulièrement élevée.')
            if (warnings.length && !confirm(warnings.join(' ') + ' Garder ces valeurs ?')) return
            await save({ type: 'goal', data: goal })
            setSaved(true)
          })
        }}
      >
        <h2>Cibles du jour</h2>
        <p className="muted">
          Les objectifs sont facultatifs. Une modification remplace celle du jour et préserve les
          jours précédents.
        </p>
        <div className="two">
          {nutrients.map((k) => (
            <Field
              key={k}
              label={names[k] + (k === 'kcal' ? ' (kcal)' : ' (g)')}
              name={k}
              inputMode="decimal"
              defaultValue={current?.[k]}
              required
            />
          ))}
        </div>
        {task.alert}
        {saved && (
          <p role="status" className="notice">
            Objectifs enregistrés.
          </p>
        )}
        <button disabled={task.pending} className="primary">
          Enregistrer mes objectifs
        </button>
      </form>
      <div className="stack">
        <h2>Historique</h2>
        {!state.goals.length && <p>Aucun objectif enregistré.</p>}
        {state.goals.map((g) => (
          <div key={g.day} className="card stack">
            <div className="row">
              <b>{displayDay(g.day)}</b>
              <strong>{fmt(g.kcal)} kcal</strong>
            </div>
            <div className="trio">
              {(['p', 'c', 'f'] as const).map((k) => (
                <div key={k}>
                  <small>{names[k]}</small>
                  <b className={k}>{fmt(g[k], 1)} g</b>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function Profile() {
  const { state, save, demo, logout, email, go, today, importMeal } = useApp()
  const task = useTask()
  const [msg, message] = useState('')
  const zones = [...new Set([state.zone, zoneHere(), 'UTC', ...Intl.supportedValuesOf('timeZone')])]
  return (
    <div className="columns">
      <div className="stack">
        <div className="card stack">
          <h2>{demo ? 'Démo locale' : 'Mon compte'}</h2>
          {demo ? (
            <p>
              Exemples fictifs stockés sur ce navigateur. Tous les utilisateurs de cet appareil
              peuvent les lire. N’y saisis aucune donnée personnelle.
            </p>
          ) : (
            <p>{email}</p>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const z = fieldData(e.currentTarget)('zone')
              task.run(async () => {
                await save({ type: 'zone', data: z })
                message('Fuseau enregistré.')
              })
            }}
          >
            <label className="field">
              Fuseau horaire
              <select name="zone" defaultValue={state.zone}>
                {zones.map((z) => (
                  <option key={z}>{z}</option>
                ))}
              </select>
            </label>
            <small>
              La date du journal et celle des nouveaux objectifs dépendent de ce fuseau.
            </small>
            <button className="secondary">
              <Globe size={17} />
              Enregistrer le fuseau
            </button>
          </form>
          {!demo && (
            <button
              className="link"
              onClick={() =>
                task.run(async () => {
                  const res = await db!.auth.resetPasswordForEmail(email, {
                    redirectTo: location.origin + '/',
                  })
                  if (res.error) throw Error('Envoi impossible. Réessaie plus tard.')
                  message('Consulte ta messagerie.')
                })
              }
            >
              Changer le mot de passe par e-mail
            </button>
          )}
          {demo && (
            <div className="two">
              {['Vider la démo', 'Restaurer les exemples'].map((t, i) => (
                <button
                  className="secondary"
                  key={t}
                  onClick={() => {
                    if (!confirm('Remplacer les données locales de démonstration ?')) return
                    if (i) localStorage.removeItem(demoKey)
                    else localStorage.setItem(demoKey, JSON.stringify(blank()))
                    location.reload()
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
          {task.alert}
          {msg && (
            <p className="notice" role="status">
              {msg}
            </p>
          )}
          <button className="primary" onClick={() => task.run(logout)}>
            <LogOut size={18} />
            {demo ? 'Quitter la démo' : 'Me déconnecter'}
          </button>
        </div>
      </div>
      <div className="stack">
        {!demo && <Backups />}
        <h2>Outils</h2>
        <div className="card">
          <button className="item" onClick={() => go('Statistiques', today)}>
            <ChartColumn />
            <span>Moyennes et statistiques</span>
            <ChevronRight />
          </button>
          <button className="item" onClick={() => go('Poids')}>
            <Scale />
            <span>Poids et mensurations</span>
            <ChevronRight />
          </button>
          <button className="item" onClick={() => go('Outils')}>
            <ScanBarcode />
            <span>Recherche et scanner</span>
            <ChevronRight />
          </button>
          <button className="item" onClick={importMeal}>
            <FileJson />
            <span>Import de repas</span>
            <ChevronRight />
          </button>
        </div>
        <div className="card stack">
          <h3 className="inline">
            <Smartphone size={20} />
            Installer sur iPhone
          </h3>
          <p>
            Ouvre MacroTrack dans Safari, touche Partager puis « Sur l’écran d’accueil ». Confirme
            avec Ajouter.
          </p>
          <small>La synchronisation du compte nécessite une connexion.</small>
        </div>
      </div>
    </div>
  )
}
export function Tools() {
  const { importMeal, go } = useApp()
  return (
    <div className="stack">
      <button className="card item" onClick={importMeal}>
        <FileJson />
        <span>
          Importer depuis ChatGPT<small>Coller un repas au format JSON</small>
        </span>
        <ChevronRight />
      </button>
      <button className="secondary" onClick={() => go('Aliments')}>
        Ouvrir ma bibliothèque
      </button>
    </div>
  )
}
