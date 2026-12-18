import { verifyRestore } from './backup'
import { createClient } from '@supabase/supabase-js'
import { apply, conflict, id, zoneHere, type State, type Change } from './domain'
import { sample } from './demo'
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const db = url && key ? createClient(url, key) : null
export const demoKey = 'macrotrack.sandbox.v1'
function readDemo(): State {
  const data = localStorage.getItem(demoKey)
  if (data) return JSON.parse(data)
  const init = sample()
  localStorage.setItem(demoKey, JSON.stringify(init))
  return init
}
function local<T>(work: () => T) {
  if (navigator.locks) return navigator.locks.request(demoKey, work)
  return Promise.resolve(work())
}
export async function readState(user: string): Promise<State> {
  if (user === 'demo') return local(readDemo)
  if (!db) throw Error('Compte non configuré.')
  const { data, error } = await db.rpc('mt_read', { initial_zone: zoneHere() })
  if (error || !data)
    throw Error('Lecture impossible. Vérifie la connexion, la session et la migration Supabase.')
  return data
}
export function writer(user: string) {
  let prior = '',
    token = id()
  return async (state: State, action: Change): Promise<State> => {
    if (user === 'demo')
      return local(() => {
        if (readDemo().revision !== state.revision) throw Error(conflict)
        const next = apply(state, action)
        localStorage.setItem(demoKey, JSON.stringify(next))
        return next
      })
    if (!db) throw Error('Compte non configuré.')
    const signature = JSON.stringify([state.revision, action])
    if (signature !== prior) {
      prior = signature
      token = id()
    }
    const { error, data } = await db.rpc('mt_apply', {
      expected: state.revision,
      request_id: token,
      action: { ...action, actor: user },
    })
    if (error || !data) {
      if (error?.message.includes('CONFLICT')) throw Error(conflict)
      if (error?.message.includes('LOCAL_DAY'))
        throw Error('La journée a changé. Recharge les objectifs.')
      if (error?.message.includes('ZONE')) throw Error('Fuseau horaire inconnu.')
      if (error?.code === '23505') throw Error('Une mesure existe déjà pour cette journée.')
      if (error?.code === 'PGRST301' || error?.code === '42501')
        throw Error('Session expirée. Reconnecte-toi.')
      throw Error(
        'Enregistrement non confirmé. Vérifie les champs et ta connexion puis réessaie sans quitter cet écran.',
      )
    }
    return data
  }
}

export async function restoreJournal(user: string, source: State) {
  if (!db || user === 'demo') throw Error('Connexion requise.')
  const session = await db.auth.getUser()
  if (session.data.user?.id !== user) throw Error('Session expirée. Reconnecte-toi.')
  const { error } = await db.rpc('mt_restore', { actor: user, payload: source })
  if (error?.message.includes('NONEMPTY_JOURNAL'))
    throw Error('Ce compte contient déjà des données. Aucun remplacement effectué.')
  if (error)
    throw Error(
      'Import non confirmé. Recharge le journal et vérifie ta sauvegarde avant de réessayer.',
    )
  const restored = await readState(user)
  verifyRestore(source, restored)
  return restored
}
