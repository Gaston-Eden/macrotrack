import { describe, expect, test, vi } from 'vitest'
import {
  AnalyzeServiceError,
  callVisionProvider,
  handleAnalyzeMealRequest,
  normalizeAndRecalculateMealAnalysis,
  type AnalyzeMealHandlerDeps,
  type VisionProviderConfig,
} from '../api/_lib/mealAnalyzeService'
import {
  MAX_PHOTO_BYTES,
  type AnalyzeErrorBody,
  type AnalyzeMealResponse,
} from '../src/mealPhotoTypes'

const testConfig: VisionProviderConfig = {
  provider: 'openai',
  apiKey: 'sk-test-secret-do-not-leak',
  model: 'gpt-4o-mini',
  timeoutMs: 50,
}

function makePhotoRequest({
  file,
  note,
  method = 'POST',
}: {
  file?: File
  note?: string
  method?: string
} = {}): Request {
  if (method !== 'POST') {
    return new Request('http://localhost/api/meals/analyze', { method })
  }
  const form = new FormData()
  if (file) form.append('image', file)
  if (note !== undefined) form.append('note', note)
  return new Request('http://localhost/api/meals/analyze', {
    method: 'POST',
    body: form,
  })
}

function fakeJpegFile(size = 64, name = 'dejeuner.jpg'): File {
  const bytes = new Uint8Array(Math.max(size, 4))
  // Magic bytes JPEG (FFD8FFE0)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  bytes[3] = 0xe0
  return new File([bytes], name, { type: 'image/jpeg' })
}

describe('normalizeAndRecalculateMealAnalysis', () => {
  test('réponse nominale : valide les aliments et calcule les totaux serveur', () => {
    const raw = JSON.stringify({
      category: 1,
      items: [
        {
          name: 'Poulet grillé',
          unit: 'g',
          amount: 150,
          kcal: 247.5,
          p: 46.5,
          c: 0,
          f: 5.4,
          confidence: 'high',
        },
        {
          name: 'Riz basmati cuit',
          unit: 'g',
          amount: 200,
          kcal: 260,
          p: 5.4,
          c: 56,
          f: 0.6,
          confidence: 'medium',
        },
        {
          name: 'Huile d’olive',
          unit: 'ml',
          amount: 10,
          kcal: 82.8,
          p: 0,
          c: 0,
          f: 9.2,
          confidence: 'low',
        },
      ],
      totals: { kcal: 590.3, p: 51.9, c: 56, f: 15.2 },
    })

    const result = normalizeAndRecalculateMealAnalysis(raw)

    expect(result.category).toBe(1)
    expect(result.items).toHaveLength(3)
    expect(result.items[0]).toMatchObject({
      name: 'Poulet grillé',
      unit: 'g',
      amount: 150,
      kcal: 247.5,
      p: 46.5,
      c: 0,
      f: 5.4,
    })
    expect(result.totals).toEqual({
      kcal: 590.3,
      p: 51.9,
      c: 56,
      f: 15.2,
    })
  })

  test('JSON malformé ou structure invalide : rejette avec INVALID_AI_RESPONSE', () => {
    for (const invalid of [
      '{ pas du json',
      'Voici mon estimation : environ 500 kcal',
      JSON.stringify({ category: 1, items: [] }),
      JSON.stringify({
        category: 1,
        items: [{ name: 'Poulet', unit: 'g', amount: -50, kcal: 100, p: 10, c: 0, f: 2 }],
      }),
    ]) {
      expect(() => normalizeAndRecalculateMealAnalysis(invalid)).toThrow(AnalyzeServiceError)
      try {
        normalizeAndRecalculateMealAnalysis(invalid)
      } catch (err) {
        expect(err).toBeInstanceOf(AnalyzeServiceError)
        expect((err as AnalyzeServiceError).code).toBe('INVALID_AI_RESPONSE')
        expect((err as AnalyzeServiceError).status).toBe(502)
      }
    }
  })

  test('totaux incohérents renvoyés par le modèle : recalcule côté serveur et ajoute un warning', () => {
    const rawWithWrongTotals = JSON.stringify({
      category: 3,
      items: [
        { name: 'Saumon cuit', unit: 'g', amount: 120, kcal: 249.6, p: 24.2, c: 0, f: 16.4 },
        { name: 'Brocolis vapeur', unit: 'g', amount: 150, kcal: 51, p: 4.2, c: 9.9, f: 0.6 },
      ],
      // Totaux volontairement faux renvoyés par le modèle
      totals: { kcal: 9999, p: 0.1, c: 500, f: 0 },
    })

    const result = normalizeAndRecalculateMealAnalysis(rawWithWrongTotals)

    expect(result.totals).toEqual({
      kcal: 300.6,
      p: 28.4,
      c: 9.9,
      f: 17,
    })
    expect(result.warnings.length).toBeGreaterThan(0)
  })
})

describe('callVisionProvider', () => {
  test('timeout fournisseur : rejette avec PROVIDER_TIMEOUT (504)', async () => {
    const hangingFetch: typeof fetch = vi.fn((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        })
      })
    })

    await expect(
      callVisionProvider(
        {
          imageBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
          mimeType: 'image/jpeg',
          note: "1 càs d'huile",
        },
        { ...testConfig, timeoutMs: 25 },
        hangingFetch,
      ),
    ).rejects.toMatchObject({
      code: 'PROVIDER_TIMEOUT',
      status: 504,
    })
    expect(hangingFetch).toHaveBeenCalledTimes(1)
  })

  test('erreur HTTP fournisseur (503) : rejette avec PROVIDER_ERROR (502) sans fuiter la clé API', async () => {
    const failingFetch: typeof fetch = vi.fn(async () => {
      return new Response('Upstream overloaded', { status: 503 })
    })

    try {
      await callVisionProvider(
        {
          imageBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
          mimeType: 'image/jpeg',
        },
        testConfig,
        failingFetch,
      )
      expect.unreachable('Une AnalyzeServiceError était attendue.')
    } catch (err) {
      expect(err).toBeInstanceOf(AnalyzeServiceError)
      const serviceErr = err as AnalyzeServiceError
      expect(serviceErr.code).toBe('PROVIDER_ERROR')
      expect(serviceErr.status).toBe(502)
      expect(serviceErr.message).not.toContain(testConfig.apiKey)
    }
    expect(failingFetch).toHaveBeenCalledTimes(1)
  })
})

describe('handleAnalyzeMealRequest (POST /api/meals/analyze)', () => {
  test('réponse nominale : transmet l’image + note en mémoire et retourne 200 avec totaux recalculés', async () => {
    const callVision = vi.fn<NonNullable<AnalyzeMealHandlerDeps['callVision']>>(async () =>
      JSON.stringify({
        category: 1,
        items: [
          { name: 'Œufs brouillés', unit: 'g', amount: 120, kcal: 178, p: 12.2, c: 1.8, f: 13.4 },
          { name: 'Pain complet', unit: 'g', amount: 60, kcal: 150, p: 6, c: 27, f: 1.8 },
        ],
        totals: { kcal: 328, p: 18.2, c: 28.8, f: 15.2 },
      }),
    )

    const response = await handleAnalyzeMealRequest(
      makePhotoRequest({ file: fakeJpegFile(), note: "1 càs d'huile d'olive" }),
      { config: testConfig, callVision },
    )

    expect(response.status).toBe(200)
    expect(callVision).toHaveBeenCalledTimes(1)
    expect(callVision.mock.calls[0]?.[0]).toMatchObject({
      mimeType: 'image/jpeg',
      note: "1 càs d'huile d'olive",
    })
    const body = (await response.json()) as AnalyzeMealResponse
    expect(body.items).toHaveLength(2)
    expect(body.totals).toEqual({ kcal: 328, p: 18.2, c: 28.8, f: 15.2 })
  })

  test('JSON malformé renvoyé par le fournisseur : retourne 502 INVALID_AI_RESPONSE', async () => {
    const callVision = vi.fn(async () => 'réponse non structurée {{{')

    const response = await handleAnalyzeMealRequest(makePhotoRequest({ file: fakeJpegFile() }), {
      config: testConfig,
      callVision,
    })

    expect(response.status).toBe(502)
    const body = (await response.json()) as AnalyzeErrorBody
    expect(body.error.code).toBe('INVALID_AI_RESPONSE')
  })

  test('fichier non-image : retourne 415 UNSUPPORTED_MEDIA_TYPE sans appeler le fournisseur', async () => {
    const callVision = vi.fn()
    const txtFile = new File(['hello world'], 'notes.txt', { type: 'text/plain' })

    const response = await handleAnalyzeMealRequest(makePhotoRequest({ file: txtFile }), {
      config: testConfig,
      callVision,
    })

    expect(response.status).toBe(415)
    expect(callVision).not.toHaveBeenCalled()
    const body = (await response.json()) as AnalyzeErrorBody
    expect(body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE')
  })

  test('fichier trop lourd (> 4 Mo) : retourne 413 PAYLOAD_TOO_LARGE sans appeler le fournisseur', async () => {
    const callVision = vi.fn()
    const oversized = fakeJpegFile(MAX_PHOTO_BYTES + 1, 'trop-lourd.jpg')

    const response = await handleAnalyzeMealRequest(makePhotoRequest({ file: oversized }), {
      config: testConfig,
      callVision,
    })

    expect(response.status).toBe(413)
    expect(callVision).not.toHaveBeenCalled()
    const body = (await response.json()) as AnalyzeErrorBody
    expect(body.error.code).toBe('PAYLOAD_TOO_LARGE')
  })

  test('timeout fournisseur : retourne 504 PROVIDER_TIMEOUT', async () => {
    const callVision = vi.fn(async () => {
      throw new AnalyzeServiceError('PROVIDER_TIMEOUT', 504, 'Délai dépassé.')
    })

    const response = await handleAnalyzeMealRequest(makePhotoRequest({ file: fakeJpegFile() }), {
      config: testConfig,
      callVision,
    })

    expect(response.status).toBe(504)
    const body = (await response.json()) as AnalyzeErrorBody
    expect(body.error.code).toBe('PROVIDER_TIMEOUT')
  })

  test('erreur réseau fournisseur : retourne 502 PROVIDER_ERROR', async () => {
    const callVision = vi.fn(async () => {
      throw new AnalyzeServiceError('PROVIDER_ERROR', 502, 'Fournisseur indisponible.')
    })

    const response = await handleAnalyzeMealRequest(makePhotoRequest({ file: fakeJpegFile() }), {
      config: testConfig,
      callVision,
    })

    expect(response.status).toBe(502)
    const body = (await response.json()) as AnalyzeErrorBody
    expect(body.error.code).toBe('PROVIDER_ERROR')
  })

  test('méthode non-POST et image manquante : 405 et 400', async () => {
    const callVision = vi.fn()

    const wrongMethod = await handleAnalyzeMealRequest(makePhotoRequest({ method: 'GET' }), {
      config: testConfig,
      callVision,
    })
    expect(wrongMethod.status).toBe(405)

    const missingFile = await handleAnalyzeMealRequest(makePhotoRequest({ note: 'sans photo' }), {
      config: testConfig,
      callVision,
    })
    expect(missingFile.status).toBe(400)
    expect(callVision).not.toHaveBeenCalled()
  })
})
