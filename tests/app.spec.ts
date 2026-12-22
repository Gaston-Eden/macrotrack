import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
import { expect, test, type Page } from '@playwright/test'
const click = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true }).first().click()
test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  await click(page, 'Essayer la démo locale')
  await expect(page.getByText('660 kcal', { exact: true })).toBeVisible()
})
test('ajouter, corriger, retirer une ligne et supprimer un repas', async ({ page: p }) => {
  await click(p, 'Ajouter un repas')
  await p.getByLabel('Catégorie').selectOption('3')
  await click(p, 'Ajouter un aliment')
  await p.getByText('Riz cuit', { exact: true }).click()
  await click(p, 'Portions')
  await click(p, 'Ajouter au repas')
  await click(p, 'Enregistrer le repas')
  await expect(p.getByText('Riz cuit · 1 Bol')).toBeVisible()
  await p.reload()
  await expect(p.getByText('390 kcal', { exact: true })).toBeVisible()
  await p.getByRole('button', { name: 'Dîner 270 kcal' }).click()
  await p.getByText('Modifier le repas').last().click()
  await p.getByText('Riz cuit', { exact: true }).click()
  await p.getByRole('textbox', { name: 'Quantité', exact: true }).fill('1,25')
  await expect(p.getByRole('alert')).toBeVisible()
  await p.getByRole('textbox', { name: 'Quantité', exact: true }).fill('2')
  await click(p, 'Appliquer la quantité')
  await click(p, 'Enregistrer les modifications')
  await expect(p.getByText('Riz cuit · 2 Bol')).toBeVisible()
  await p.getByText('Modifier le repas').last().click()
  await click(p, 'Retirer Riz cuit')
  await click(p, 'Enregistrer les modifications')
  await click(p, 'Compléter le repas')
  await click(p, 'Supprimer le repas')
  await click(p, 'Accueil')
  await expect(p.getByText('660 kcal', { exact: true })).toBeVisible()
})
test('créer depuis le journal, préserver un total partiel après archivage', async ({ page: p }) => {
  await click(p, 'Ajouter un repas')
  await click(p, 'Ajouter un aliment')
  await click(p, 'Créer un aliment')
  await p.getByLabel('Nom de l’aliment').fill('Potage')
  await p.getByLabel('Calories (kcal)').fill('60')
  await click(p, 'Enregistrer l’aliment')
  await expect(p.getByRole('textbox', { name: 'Quantité', exact: true })).toBeVisible()
  await click(p, 'Ajouter au repas')
  await click(p, 'Enregistrer le repas')
  await expect(p.getByText(/Somme partielle/)).toBeVisible()
  await click(p, 'Aliments')
  await p.getByText('Potage', { exact: true }).click()
  await click(p, 'Retirer de la bibliothèque')
  await click(p, 'Journal')
  await expect(p.getByText(/Potage · 100 g/)).toBeVisible()
})
test('données importées seulement après validation du brouillon', async ({ page: p }) => {
  await click(p, 'Ajouter un repas')
  await click(p, 'Importer depuis ChatGPT')
  await click(p, 'Charger un exemple')
  await click(p, 'Vérifier les données')
  await click(p, 'Ajouter au brouillon')
  await click(p, 'Enregistrer le repas')
  await click(p, 'Accueil')
  await expect(p.getByText('66 kcal', { exact: true })).toBeVisible()
})
test('objectifs, mensurations et statistiques', async ({ page: p }) => {
  await click(p, 'Objectifs')
  await p.getByLabel('Calories (kcal)').fill('2500')
  await click(p, 'Enregistrer mes objectifs')
  await expect(p.getByText('Objectifs enregistrés.')).toBeVisible()
  await click(p, 'Profil')
  await click(p, 'Poids et mensurations')
  await click(p, 'Activer le suivi')
  await click(p, 'Nouvelle pesée')
  await p.getByLabel('Poids (kg)').fill('72,5')
  await click(p, 'Enregistrer la pesée')
  await expect(p.getByText('72,5 kg').first()).toBeVisible()
  await click(p, 'Profil')
  await click(p, 'Moyennes et statistiques')
  await click(p, 'Mois')
  await expect(p.getByText(/j. renseignés/)).toBeVisible()
})
test('deux onglets, refus d’un écrasement', async ({ page: p, context }) => {
  const other = await context.newPage()
  other.on('dialog', (d) => d.accept())
  await other.goto('/')
  await click(other, 'Essayer la démo locale')
  await click(other, 'Ajouter un repas')
  await click(p, 'Ajouter un repas')
  await click(p, 'Enregistrer le repas')
  await expect(p.getByText('Compléter le repas')).toBeVisible()
  await click(other, 'Enregistrer le repas')
  await expect(other.getByRole('alert')).toContainText('modifiées ailleurs')
  await other.close()
})
test('navigation à 320 et 1280 pixels sans débordement', async ({ page: p }) => {
  for (const width of [320, 1280]) {
    await p.setViewportSize({ width, height: 800 })
    for (const name of ['Accueil', 'Journal', 'Aliments', 'Objectifs', 'Profil']) {
      await p.getByRole('navigation').getByRole('button', { name, exact: true }).click()
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      )
    }
  }
})
test('lecture EAN-13 dans un flux vidéo synthétique et confirmation du produit', async ({
  page,
}) => {
  await page.route('https://world.openfoodfacts.org/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/api/v2/product/4006381333931.json') return route.abort()
    await route.fulfill({
      json: {
        product: {
          code: '4006381333931',
          product_name: 'Céréales test',
          nutriments: { 'energy-kcal_100g': 350, proteins_100g: 10 },
        },
      },
    })
  })
  await page.evaluate(() => {
    // EAN 4006381333931. Alternance LGLLGG à gauche.
    const bits =
      '101' +
      '0001101' +
      '0100111' +
      '0101111' +
      '0111101' +
      '0001001' +
      '0110011' +
      '01010' +
      '1000010'.repeat(3) +
      '1110100' +
      '1000010' +
      '1100110' +
      '101'
    const canvas = document.createElement('canvas')
    canvas.width = 500
    canvas.height = 280
    const ctx = canvas.getContext('2d')!
    function draw() {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 500, 280)
      ctx.fillStyle = 'black'
      Array.from(bits).forEach((b, i) => {
        if (b === '1') ctx.fillRect(60 + i * 4, 40, 4, 200)
      })
    }
    draw()
    const stream = canvas.captureStream(12)
    const timer = setInterval(() => {
      if (!stream.active) clearInterval(timer)
      else draw()
    }, 100)
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => stream },
      configurable: true,
    })
  })
  await click(page, 'Aliments')
  await click(page, 'Produit')
  await click(page, 'Scanner un produit')
  await expect(page.getByText('Céréales test')).toBeVisible({ timeout: 9500 })
  await click(page, 'Vérifier et compléter la fiche')
  await expect(page.getByLabel('Calories (kcal)')).toHaveValue('350')
  await expect(page.getByLabel('Lipides (g)')).toHaveValue('')
})
test('conversion explicite, refus du futur, remplacement et déplacement', async ({ page: p }) => {
  await click(p, 'Ajouter un repas')
  await click(p, 'Ajouter un aliment')
  await p.getByText('Riz cuit', { exact: true }).click()
  await click(p, 'ml')
  await expect(p.getByRole('button', { name: 'Ajouter au repas', exact: true })).toBeDisabled()
  await p.getByLabel('Pour 1 ml').fill('1,5')
  await click(p, 'Ajouter au repas')
  await click(p, 'Remplacer Riz cuit')
  await p.getByText('Poulet grillé', { exact: true }).click()
  await click(p, 'Ajouter au repas')
  await p.getByLabel('Date', { exact: true }).fill('2099-01-03')
  await expect(p.getByRole('alert')).toContainText('futures')
  await p.getByLabel('Date', { exact: true }).fill('2020-05-10')
  await click(p, 'Enregistrer le repas')
  await expect(p.getByLabel('Date du journal')).toHaveValue('2020-05-10')
  await expect(p.getByText(/Poulet grillé · 100 g/)).toBeVisible()
  await click(p, 'Modifier le repas')
  await p.getByLabel('Date · déplacer').fill('2020-05-09')
  await click(p, 'Enregistrer les modifications')
  await expect(p.getByLabel('Date du journal')).toHaveValue('2020-05-09')
})

function qr(text: string) {
  const matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, new Map())
  return Array.from({ length: matrix.getHeight() }, (_, y) =>
    Array.from({ length: matrix.getWidth() }, (_, x) => matrix.get(x, y)),
  )
}

test('QR en vidéo après une image indisponible, puis arrêt de la caméra', async ({ page }) => {
  const calls: string[] = []
  await page.route('https://world.openfoodfacts.org/**', (r) => {
    calls.push(r.request().url())
    return r.fulfill({ json: { product: { product_name: 'Produit QR' } } })
  })
  await page.evaluate((rows) => {
    const canvas = document.createElement('canvas')
    canvas.width = 720
    canvas.height = 1280
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(12)
    const draw = CanvasRenderingContext2D.prototype.drawImage
    let failed = false
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof draw>
    ) {
      if (!failed && args[0] instanceof HTMLVideoElement) {
        failed = true
        throw new DOMException('Image indisponible', 'InvalidStateError')
      }
      return draw.apply(this, args)
    } as typeof draw
    const timer = setInterval(() => {
      if (!stream.active) {
        clearInterval(timer)
        document.body.dataset.stopped = 'yes'
        return
      }
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 720, 1280)
      ctx.fillStyle = 'black'
      if (failed)
        rows.forEach((row, y) =>
          row.forEach((b, x) => {
            if (b) ctx.fillRect(200 + x * 8, 480 + y * 8, 8, 8)
          }),
        )
    }, 90)
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => stream },
      configurable: true,
    })
  }, qr('https://example.org/01/04006381333931/10/lot?ref=secret'))
  await click(page, 'Aliments')
  await click(page, 'Produit')
  await click(page, 'Scanner un produit')
  await expect(page.getByText('Produit QR')).toBeVisible({ timeout: 9500 })
  await expect(page.locator('body')).toHaveAttribute('data-stopped', 'yes')
  expect(calls).toHaveLength(1)
  expect(new URL(calls[0]).pathname).toBe('/api/v2/product/4006381333931.json')
  expect(calls[0]).not.toContain('secret')
})
test('lecture locale de photo, QR sans produit puis code valide', async ({ page }) => {
  const calls: string[] = []
  await page.route('https://world.openfoodfacts.org/**', (r) => {
    calls.push(r.request().url())
    return r.fulfill({ json: { product: { product_name: 'Photo reconnue' } } })
  })
  await click(page, 'Aliments')
  await click(page, 'Produit')
  async function upload(value: string) {
    const data = await page.evaluate((rows) => {
      const c = document.createElement('canvas')
      c.width = c.height = rows.length * 8
      const ctx = c.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.fillStyle = 'black'
      rows.forEach((row, y) =>
        row.forEach((b, x) => {
          if (b) ctx.fillRect(x * 8, y * 8, 8, 8)
        }),
      )
      return c.toDataURL().split(',')[1]
    }, qr(value))
    const selection = page.waitForEvent('filechooser')
    await click(page, 'Lire un code sur une photo')
    await (
      await selection
    ).setFiles({ name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') })
  }
  await upload('https://example.com/promo')
  await expect(page.getByText(/QR lu sans identifiant/)).toBeVisible()
  expect(calls).toHaveLength(0)
  await upload('4006381333931')
  await expect(page.getByText('Photo reconnue')).toBeVisible()
  expect(calls).toHaveLength(1)
})
