import {
  ALLOWED_PHOTO_MIME_TYPES,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_NOTE_LENGTH,
  type AnalyzeErrorBody,
  type AnalyzeMealResponse,
} from './mealPhotoTypes'

export interface CompressedPhoto {
  file: File
  width: number
  height: number
  originalBytes: number
  compressedBytes: number
}

export interface CompressOptions {
  maxDimension?: number
  quality?: number
}

function loadHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Photo illisible. Essaie une autre image.'))
    }
    img.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Impossible de préparer la photo.'))
        else resolve(blob)
      },
      mime,
      quality,
    )
  })
}

/**
 * Redimensionne et compresse une photo de repas côté navigateur avant l'envoi.
 * Aucune image n'est stockée durablement ; le résultat reste un `File` en mémoire.
 */
export async function compressMealPhoto(
  file: File,
  { maxDimension = 1280, quality = 0.8 }: CompressOptions = {},
): Promise<CompressedPhoto> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Sélectionne une image (JPEG, PNG ou WebP).')
  }
  if (file.size === 0) {
    throw new Error('Le fichier image est vide.')
  }

  let width = 0
  let height = 0
  let bitmap: ImageBitmap | null = null
  let htmlImage: HTMLImageElement | null = null

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file)
      width = bitmap.width
      height = bitmap.height
    } else {
      htmlImage = await loadHtmlImage(file)
      width = htmlImage.naturalWidth
      height = htmlImage.naturalHeight
    }

    if (!width || !height) {
      throw new Error('Dimensions de l’image invalides.')
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height))
    const targetWidth = Math.max(1, Math.round(width * scale))
    const targetHeight = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Compression indisponible sur cet appareil.')
    }

    ctx.drawImage(bitmap ?? htmlImage!, 0, 0, targetWidth, targetHeight)

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality)
    const isAllowedOriginal = (ALLOWED_PHOTO_MIME_TYPES as readonly string[]).includes(file.type)
    const useOriginal = scale === 1 && isAllowedOriginal && file.size <= blob.size
    const finalFile = useOriginal
      ? file
      : new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', {
          type: 'image/jpeg',
          lastModified: Date.now(),
        })

    if (finalFile.size > MAX_PHOTO_BYTES) {
      throw new Error('La photo reste trop lourde après compression (max 4 Mo).')
    }

    return {
      file: finalFile,
      width: targetWidth,
      height: targetHeight,
      originalBytes: file.size,
      compressedBytes: finalFile.size,
    }
  } finally {
    bitmap?.close()
  }
}

export class MealPhotoClientError extends Error {
  readonly status?: number
  readonly code?: string
  readonly aborted: boolean

  constructor(
    message: string,
    options: { status?: number; code?: string; aborted?: boolean } = {},
  ) {
    super(message)
    this.name = 'MealPhotoClientError'
    this.status = options.status
    this.code = options.code
    this.aborted = Boolean(options.aborted)
  }
}

function fallbackMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'La requête photo est incomplète. Choisis à nouveau une image.'
    case 404:
      return 'Le service d’analyse photo n’est pas disponible sur cet environnement.'
    case 413:
      return 'La photo est trop lourde pour être analysée (4 Mo maximum).'
    case 415:
      return 'Format d’image non pris en charge. Utilise JPEG, PNG ou WebP.'
    case 504:
      return 'L’analyse a pris trop de temps. Réessaie ou passe en saisie manuelle.'
    default:
      return 'Impossible d’analyser la photo pour le moment. Tu peux continuer manuellement.'
  }
}

export async function analyzeMealPhoto({
  image,
  note,
  signal,
  timeoutMs = 20000,
}: {
  image: File
  note?: string
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<AnalyzeMealResponse> {
  const form = new FormData()
  form.append('image', image, image.name || 'repas.jpg')

  const trimmedNote = note?.trim().slice(0, MAX_PHOTO_NOTE_LENGTH)
  if (trimmedNote) {
    form.append('note', trimmedNote)
  }

  const controller = new AbortController()
  let timedOut = false
  const onParentAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) {
      throw new MealPhotoClientError('Analyse annulée.', { aborted: true })
    }
    signal.addEventListener('abort', onParentAbort, { once: true })
  }
  const timer = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await fetch('/api/meals/analyze', {
      method: 'POST',
      body: form,
      signal: controller.signal,
    })

    if (!response.ok) {
      let body: AnalyzeErrorBody | undefined
      try {
        body = (await response.json()) as AnalyzeErrorBody
      } catch {
        body = undefined
      }
      throw new MealPhotoClientError(
        body?.error?.message || fallbackMessageForStatus(response.status),
        { status: response.status, code: body?.error?.code },
      )
    }

    return (await response.json()) as AnalyzeMealResponse
  } catch (err) {
    if (err instanceof MealPhotoClientError) throw err
    if (controller.signal.aborted) {
      if (timedOut) {
        throw new MealPhotoClientError(
          'L’analyse a expiré. Réessaie ou passe en saisie manuelle.',
          { status: 504, code: 'PROVIDER_TIMEOUT' },
        )
      }
      throw new MealPhotoClientError('Analyse annulée.', { aborted: true })
    }
    throw new MealPhotoClientError(
      'Connexion impossible avec le service d’analyse. Vérifie ta connexion ou saisis le repas manuellement.',
    )
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', onParentAbort)
  }
}

export function formatKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`
  return `${Math.round(bytes / 1024)} Ko`
}
