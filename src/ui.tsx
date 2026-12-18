import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type InputHTMLAttributes,
} from 'react'
import { X, ArrowLeft, TriangleAlert } from 'lucide-react'
import {
  fmt,
  macros,
  names,
  conflict,
  type Change,
  type Totals,
  type State,
  type Meal,
  type Food,
} from './domain'
export type Page =
  'Accueil' | 'Journal' | 'Aliments' | 'Objectifs' | 'Profil' | 'Statistiques' | 'Poids' | 'Outils'
interface Context {
  state: State
  today: string
  day: string
  email: string
  demo: boolean
  busy: boolean
  go: (page: Page, day?: string) => void
  edit: (meal: Meal, food?: Food) => void
  importMeal: () => void
  save: (action: Change) => Promise<void>
  restore: (source: State) => Promise<void>
  fresh: () => Promise<State>
  logout: () => Promise<void>
}
export const AppContext = createContext<Context | null>(null)
export function useApp() {
  const c = useContext(AppContext)
  if (!c) throw Error('Contexte requis')
  return c
}
export function fieldData(form: HTMLFormElement) {
  const data = new FormData(form)
  return (k: string) => String(data.get(k) ?? '').trim()
}
export function useTask() {
  const [error, setError] = useState(''),
    [pending, set] = useState(false)
  const lock = useRef(false)
  async function run(task: () => void | Promise<void>) {
    if (lock.current) return
    lock.current = true
    set(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action impossible, réessaie.')
    } finally {
      set(false)
      lock.current = false
    }
  }
  return {
    pending,
    run,
    alert: error ? (
      <div role="alert" className="notice warning">
        <TriangleAlert size={18} />
        <div>
          {error}
          {error === conflict && (
            <button
              type="button"
              className="link"
              onClick={() => {
                if (confirm('Recharger et abandonner les modifications en cours ?'))
                  location.reload()
              }}
            >
              Recharger
            </button>
          )}
        </div>
      </div>
    ) : null,
  }
}
export function Field({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="field">
      {label}
      <input {...props} />
    </label>
  )
}
export function Dialog({
  title,
  children,
  close,
  back,
}: {
  title: string
  children: ReactNode
  close: () => void
  back?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null),
    label = useId()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      onCancel={(e) => {
        e.preventDefault()
        ;(back ?? close)()
      }}
    >
      <div className="dialogHead">
        {back && (
          <button type="button" className="icon" aria-label="Retour" onClick={back}>
            <ArrowLeft />
          </button>
        )}
        <h2 id={label}>{title}</h2>
        <button className="icon" type="button" aria-label="Fermer" onClick={close}>
          <X />
        </button>
      </div>
      <div className="stack content">{children}</div>
    </dialog>
  )
}
export function Summary({
  totals: t,
  label = 'Total du repas',
}: {
  totals: Totals
  label?: string
}) {
  return (
    <div className="card stack">
      <div className="row">
        <span className="muted">{label}</span>
        <strong>{fmt(t.kcal)} kcal</strong>
      </div>
      <div className="trio">
        {macros.map((k) => (
          <div key={k}>
            <small>{names[k]}</small>
            <b className={k}>{fmt(t[k], 1)} g</b>
            {t.partial.has(k) && <small>Partiel</small>}
          </div>
        ))}
      </div>
    </div>
  )
}
export function Brand() {
  return (
    <span className="brand">
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path d="M4 23V8l12 14L28 8v15 M11 6l5 6 5-6" />
      </svg>
      MacroTrack
    </span>
  )
}
