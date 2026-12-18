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
