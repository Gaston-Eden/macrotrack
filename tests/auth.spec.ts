import { test, expect } from '@playwright/test'
import { blank } from '../src/demo'
test('connexion privée, lecture RPC et déconnexion avec Supabase simulé', async ({ page }) => {
  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated',
    email: 'journal@example.test',
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
  }
  let reads = 0
  await page.route('https://mt-test.supabase.invalid/**', async (route) => {
    const endpoint = new URL(route.request().url()).pathname
    if (endpoint === '/auth/v1/token')
      return route.fulfill({
        json: {
          access_token: 'test-session',
          expires_in: 3600,
          token_type: 'bearer',
          refresh_token: 'test-refresh',
          user,
        },
      })
    if (endpoint === '/auth/v1/user') return route.fulfill({ json: user })
    if (endpoint === '/rest/v1/rpc/mt_read') {
      reads++
      return route.fulfill({ json: blank('Europe/Paris') })
    }
    if (endpoint === '/auth/v1/logout') return route.fulfill({ status: 204 })
    return route.abort()
  })
  await page.goto('/')
  await expect(page.getByText('Bon retour')).toBeVisible()
  expect(reads).toBe(0)
  await page.getByLabel('Adresse e-mail').fill(user.email)
  await page.getByLabel('Mot de passe', { exact: true }).fill('valeur-fictive')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page.getByText('Sans objectif')).toBeVisible()
  expect(reads).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Mon profil' }).click()
  await page.getByRole('button', { name: 'Me déconnecter' }).click()
  await expect(page.getByText('Bon retour')).toBeVisible()
  await expect(page.getByText(user.email)).toHaveCount(0)
})

test('migration privée sur mobile, contrôle de la relecture et sauvegarde JSON', async ({
  page,
}) => {
  const user = {
    id: '00000000-0000-4000-8000-000000000002',
    aud: 'authenticated',
    email: 'migration@example.test',
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
  }
  let state = blank('Europe/Paris')
  let imports = 0
  const goal = { day: '2024-12-01', kcal: 2000, p: 120, c: 200, f: 80 }
  const file = {
    format: 'macrotrack-d1-v1',
    profiles: [{ owner: 'origine', revision: 3, zone: state.zone }],
    journal_records: [
      { seq: 5, owner: 'origine', kind: 'goals', entity_key: goal.day, body: JSON.stringify(goal) },
    ],
  }
  await page.route('https://mt-test.supabase.invalid/**', async (route) => {
    const endpoint = new URL(route.request().url()).pathname
    if (endpoint === '/auth/v1/token')
      return route.fulfill({
        json: {
          access_token: 'test-session',
          expires_in: 3600,
          token_type: 'bearer',
          refresh_token: 'test-refresh',
          user,
        },
      })
    if (endpoint === '/auth/v1/user') return route.fulfill({ json: user })
    if (endpoint === '/rest/v1/rpc/mt_read') return route.fulfill({ json: state })
    if (endpoint === '/rest/v1/rpc/mt_restore') {
      imports++
      const { actor, payload } = route.request().postDataJSON()
      expect(actor).toBe(user.id)
      expect(payload).toEqual({ ...state, goals: [goal], revision: 3 })
      state = payload
      return route.fulfill({ json: state })
    }
    return route.abort()
  })
  await page.goto('/')
  await page.getByLabel('Adresse e-mail').fill(user.email)
  await page.getByLabel('Mot de passe', { exact: true }).fill('valeur-fictive')
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('button', { name: 'Mon profil' }).click()
  const input = page.getByLabel('Choisir une sauvegarde JSON')
  const upload = (obj: unknown) =>
    input.setInputFiles({
      name: 'journal.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(obj)),
    })
  await upload({})
  await expect(page.getByRole('alert')).toContainText('incomplète ou invalide')
  await upload(file)
  await expect(page.getByText(/0 repas · 0 aliments/)).toBeVisible()
  expect(imports).toBe(0)
  await page.getByRole('button', { name: 'Restaurer dans ce compte' }).click()
  await expect(page.getByText(/Import terminé/)).toBeVisible()
  expect(imports).toBe(1)
  await expect(input).toHaveCount(0)
  const next = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exporter mon journal' }).click()
  const download = await next
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual({ format: 'macrotrack-v1', state })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
