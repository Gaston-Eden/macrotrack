import { useState } from 'react'
import { Download, ShieldCheck } from 'lucide-react'
import { exportBackup, parseBackup } from './backup'
import { useApp, useTask } from './ui'
import { type State } from './domain'

export function Backups() {
  const { state, today, email, busy, restore, fresh } = useApp()
  const task = useTask()
  const [backup, setBackup] = useState<State>()
  const [message, setMessage] = useState('')
  const disabled = busy || task.pending
  return (
    <section className="card stack">
      <h3 className="inline">
        <ShieldCheck size={19} />
        Sauvegardes
      </h3>
      <small>
        Ce fichier contient ton journal et tes mesures. Conserve-le dans un espace privé.
      </small>
      {state.revision > 0 ? (
        <button
          className="secondary"
          disabled={disabled}
          onClick={() =>
            task.run(async () => {
              setMessage('')
              const snapshot = await fresh()
              const url = URL.createObjectURL(
                new Blob([exportBackup(snapshot)], { type: 'application/json' }),
              )
              const a = document.createElement('a')
              a.href = url
              a.download = 'MacroTrack-' + today + '-r' + snapshot.revision + '.json'
              a.click()
              setTimeout(() => URL.revokeObjectURL(url), 60000)
            })
          }
        >
          <Download size={18} />
          Exporter mon journal
        </button>
      ) : (
        <>
          <p>Récupère ton journal depuis une sauvegarde MacroTrack avant ta première saisie.</p>
          <label className="field">
            Choisir une sauvegarde JSON
            <input
              type="file"
              accept=".json,application/json"
              disabled={disabled}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                setBackup(undefined)
                if (file)
                  task.run(async () => {
                    if (file.size > 32 * 1024 * 1024) throw Error('Fichier trop volumineux.')
                    setBackup(parseBackup(await file.text()))
                  })
              }}
            />
          </label>
          {backup && (
            <div className="stack">
              <p>
                {backup.meals.length} repas · {backup.foods.length} aliments · {backup.goals.length}{' '}
                objectifs · {backup.measures.length} mesures
              </p>
              <small>
                Compte de destination
                <br />
                {email}
              </small>
              <button
                className="primary"
                disabled={disabled}
                onClick={() =>
                  task.run(async () => {
                    await restore(backup)
                    setBackup(undefined)
                    setMessage('Import terminé. Le journal et les totaux ont été vérifiés.')
                  })
                }
              >
                Restaurer dans ce compte
              </button>
              <button className="link" disabled={disabled} onClick={() => setBackup(undefined)}>
                Annuler
              </button>
            </div>
          )}
        </>
      )}
      {task.alert}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
    </section>
  )
}
