import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { db } from './store'
import { Brand, Field, useTask } from './ui'
export function Auth({
  demo,
  recovery = false,
  done,
}: {
  demo: () => void
  recovery?: boolean
  done: () => void
}) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset'>(
    recovery ? 'reset' : 'login',
  )
  const [message, setMessage] = useState('')
  const task = useTask()
  const change = (x: typeof mode) => {
    setMode(x)
    setMessage('')
  }
  const title = {
    login: 'Bon retour',
    signup: 'Créer un compte',
    forgot: 'Accès oublié ?',
    reset: 'Nouveau mot de passe',
  }[mode]
  const action = {
    login: 'Se connecter',
    signup: 'Créer mon compte',
    forgot: 'Envoyer le lien',
    reset: 'Enregistrer le mot de passe',
  }[mode]
  return (
    <main className="auth">
      <section className="stack card">
        <Brand />
        <h1>{title}</h1>
        {db ? (
          <form
            key={mode}
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget),
                email = String(data.get('email')).trim(),
                password = String(data.get('password') ?? '')
              task.run(async () => {
                setMessage('')
                if (!db) return
                if ((mode === 'reset' || mode === 'signup') && password !== data.get('confirm'))
                  throw Error('Les mots de passe diffèrent.')
                const redirectTo = location.origin + '/'
                if (mode === 'forgot') {
                  const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo })
                  if (error) throw Error('Demande impossible pour le moment.')
                  setMessage('Si un compte existe, un lien a été envoyé.')
                  return
                }
                if (mode === 'reset') {
                  const { error } = await db.auth.updateUser({ password })
                  if (error) throw Error('Vérifie ton lien et choisis un nouveau mot de passe.')
                  done()
                  return
                }
                const { error } =
                  mode === 'login'
                    ? await db.auth.signInWithPassword({ email, password })
                    : await db.auth.signUp({
                        email,
                        password,
                        options: { emailRedirectTo: redirectTo },
                      })
                if (error)
                  throw Error(
                    mode === 'login'
                      ? 'Connexion impossible. Vérifie ton adresse et ton mot de passe.'
                      : 'Inscription impossible. Vérifie tes informations et réessaie.',
                  )
                if (mode === 'signup')
                  setMessage('Vérifie ta messagerie pour confirmer ton adresse.')
              })
            }}
          >
            {mode !== 'reset' && (
              <Field
                name="email"
                label="Adresse e-mail"
                type="email"
                autoComplete="email"
                required
              />
            )}
            {mode !== 'forgot' && (
              <Field
                name="password"
                label="Mot de passe"
                type="password"
                minLength={mode === 'login' ? 1 : 10}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
            )}
            {(mode === 'signup' || mode === 'reset') && (
              <>
                <small>10 caractères minimum</small>
                <Field
                  name="confirm"
                  label="Confirmer le mot de passe"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </>
            )}
            {task.alert}
            {message && (
              <p role="status" className="notice">
                {message}
              </p>
            )}
            <button className="primary" disabled={task.pending}>
              {action}
              <ArrowRight size={18} />
            </button>
            {mode === 'login' && (
              <>
                <button className="link" type="button" onClick={() => change('forgot')}>
                  Mot de passe oublié ?
                </button>
                <button className="secondary" type="button" onClick={() => change('signup')}>
                  Créer un compte
                </button>
              </>
            )}
            {mode !== 'login' && !recovery && (
              <button type="button" onClick={() => change('login')}>
                Retour à la connexion
              </button>
            )}
          </form>
        ) : (
          <p>
            Les comptes privés nécessitent une configuration Supabase. Tu peux explorer le journal
            local avec des exemples fictifs.
          </p>
        )}
        {!recovery && (
          <>
            <button className="link" onClick={demo}>
              Essayer la démo locale
            </button>
            <small>
              Stockée sur ce navigateur, sans protection par mot de passe. Utilise uniquement des
              données fictives.
            </small>
          </>
        )}
      </section>
    </main>
  )
}
