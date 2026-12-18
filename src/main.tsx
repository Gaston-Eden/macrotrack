import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  House,
  NotebookText,
  Apple,
  Target,
  UserRound,
  Scale,
  ChartColumn,
  ScanBarcode,
} from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { db, readState, restoreJournal, writer } from './store'
import { dateIn, displayDay, draft, type State, type Meal, type Change, type Food } from './domain'
import { AppContext, Brand, type Page } from './ui'
import { Home, Journal } from './Dashboard'
import { Library, Finder } from './Library'
import { Profile, Goals, Tools } from './Settings'
import { Stats, Weight } from './Trends'
import { MealEditor } from './MealEditor'
import { Auth } from './Auth'
import '@fontsource-variable/inter'
import '@fontsource-variable/space-grotesk'
import './styles.css'
const nav = {
  Accueil: House,
  Journal: NotebookText,
  Aliments: Apple,
  Objectifs: Target,
  Profil: UserRound,
  Statistiques: ChartColumn,
  Poids: Scale,
  Outils: ScanBarcode,
}
const titles = {
  Accueil: 'Aujourd’hui',
  Journal: 'Journal',
  Aliments: 'Aliments',
  Objectifs: 'Objectifs',
  Profil: 'Profil',
  Statistiques: 'Statistiques',
  Poids: 'Suivi du poids',
  Outils: 'Scanner et importer',
}

function Workspace({ user, email, exit }: { user: string; email: string; exit: () => void }) {
  const demo = user === 'demo'
  const [state, set] = useState<State>(),
    [error, fail] = useState(''),
    [page, show] = useState<Page>('Accueil')
  const [selected, select] = useState(''),
    [now, tick] = useState(() => new Date())
  const [editor, open] = useState<{ meal: Meal; food?: Food; importing?: boolean }>()
  const [busy, wait] = useState(false),
    locked = useRef(false)
  const write = useMemo(() => writer(user), [user])
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let live = true
    readState(user)
      .then((s) => {
        if (live) set(s)
      })
      .catch((e) => {
        if (live) fail(e.message)
      })
    const timer = setInterval(() => tick(new Date()), 15000)
    function resume() {
      tick(new Date())
    }
    window.addEventListener('focus', resume)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('focus', resume)
    }
  }, [user])
  async function logout() {
    if (!demo && db) {
      const result = await db.auth.signOut({ scope: 'local' })
      if (result.error) throw Error('Déconnexion impossible. Réessaie.')
    }
    exit()
  }
  if (error)
    return (
      <main className="auth">
        <section className="card stack">
          <Brand />
          <p role="alert">{error}</p>
          <button className="primary" onClick={() => location.reload()}>
            Réessayer
          </button>
          <button onClick={() => logout().catch((e) => fail(e.message))}>Me déconnecter</button>
        </section>
      </main>
    )
  if (!state)
    return (
      <p className="auth" role="status">
        Chargement du journal…
      </p>
    )
  const today = dateIn(state.zone, now),
    day = selected && selected < today ? selected : today
  function go(p: Page, date?: string) {
    show(p)
    select(date ?? '')
    window.scrollTo(0, 0)
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }))
  }
  function edit(meal: Meal, food?: Food) {
    open({ meal, food })
  }
  async function commit(operation: () => Promise<State>) {
    if (locked.current) throw Error('Une sauvegarde est déjà en cours.')
    locked.current = true
    wait(true)
    try {
      set(await operation())
    } finally {
      locked.current = false
      wait(false)
    }
  }
  return (
    <AppContext.Provider
      value={{
        demo,
        state,
        today,
        day,
        email,
        go,
        save: (change: Change) => commit(() => write(state, change)),
        restore: (source) => commit(() => restoreJournal(user, source)),
        fresh: () => readState(user),
        edit,
        busy,
        logout,
        importMeal: () => open({ meal: draft(today), importing: true }),
      }}
    >
      <div className="shell">
        <nav aria-label="Navigation principale">
          <Brand />
          {(Object.keys(nav) as Page[]).map((name, i) => {
            const Icon = nav[name]
            return (
              <button
                key={name}
                onClick={() => go(name)}
                className={i > 4 ? 'more' : ''}
                aria-current={page === name ? 'page' : undefined}
              >
                <span>
                  <Icon size={21} />
                </span>
                {name}
              </button>
            )
          })}
          <small>{demo ? 'Démo locale' : state.zone}</small>
        </nav>
        <main className={page === 'Accueil' ? 'home' : ''}>
          <header className="row">
            <div>
              <h1 ref={title} tabIndex={-1}>
                {titles[page]}
              </h1>
              <small>
                {displayDay(today, true)}
                {demo && (
                  <button className="badge" onClick={() => go('Profil')}>
                    Démo locale
                  </button>
                )}
              </small>
            </div>
            <button className="avatar" aria-label="Mon profil" onClick={() => go('Profil')}>
              {demo ? 'MT' : email.slice(0, 2).toUpperCase() || <UserRound />}
            </button>
          </header>
          {page === 'Accueil' && <Home />}
          {page === 'Journal' && <Journal />}
          {page === 'Aliments' && <Library />}
          {page === 'Objectifs' && <Goals />}
          {page === 'Profil' && <Profile />}
          {page === 'Poids' && <Weight />}
          {page === 'Statistiques' && <Stats />}
          {page === 'Outils' && (
            <div className="columns">
              <Finder start="search" choose={(f) => edit(draft(today), f)} />
              <Tools />
            </div>
          )}
        </main>
      </div>
      {editor && (
        <MealEditor
          initial={editor.meal}
          food={editor.food}
          importing={editor.importing}
          close={() => {
            if (!locked.current) open(undefined)
          }}
        />
      )}
    </AppContext.Provider>
  )
}
function App() {
  const [user, set] = useState<User | null>(),
    [recovery, recover] = useState(false)
  const [demo, enter] = useState(() =>
    !db ? sessionStorage.getItem('mt.exit') !== '1' : sessionStorage.getItem('mt.demo') === '1',
  )
  useEffect(() => {
    if (!db) return
    const { data } = db.auth.onAuthStateChange((event, session) => {
      set(session?.user ?? null)
      if (event === 'PASSWORD_RECOVERY') {
        recover(true)
        enter(false)
      }
      if (event === 'SIGNED_OUT') recover(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  const exit = () => {
    sessionStorage.removeItem('mt.demo')
    sessionStorage.setItem('mt.exit', '1')
    enter(false)
  }
  if (demo) return <Workspace key="demo" user="demo" email="" exit={exit} />
  if (db && user === undefined)
    return (
      <p className="auth" role="status">
        Connexion…
      </p>
    )
  if (!user || recovery)
    return (
      <Auth
        key={String(recovery)}
        recovery={recovery}
        done={() => recover(false)}
        demo={() => {
          sessionStorage.removeItem('mt.exit')
          sessionStorage.setItem('mt.demo', '1')
          enter(true)
        }}
      />
    )
  return <Workspace key={user.id} user={user.id} email={user.email ?? ''} exit={exit} />
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .catch(() => console.warn('Installation PWA indisponible.'))
  })
}
