import process from 'node:process'
const {
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_PUBLISHABLE_KEY: key,
  VERCEL_ENV: stage,
} = process.env
const isolatedPreview = stage === 'preview' && !url && !key
if (
  !isolatedPreview &&
  (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url ?? '') ||
    !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key ?? ''))
) {
  throw Error(
    'Configuration Supabase manquante ou invalide. Vérifie le domaine HTTPS du projet et sa clé publiable.',
  )
}
