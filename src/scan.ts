import { BrowserMultiFormatReader } from '@zxing/browser'
import {
  BarcodeFormat,
  DecodeHintType,
  NotFoundException,
  ChecksumException,
  FormatException,
} from '@zxing/library'
import { codeOf } from './products'

export const unsupported =
  'QR lu sans identifiant produit. Essaie le code-barres près des chiffres.'

export function makeReader() {
  const hints = new Map()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.DATA_MATRIX,
    BarcodeFormat.ITF,
  ])
  const reader = new BrowserMultiFormatReader(hints)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('Canvas indisponible')
  // Recalculer les dimensions pour chaque image, notamment après une rotation du téléphone.
  return (source: HTMLVideoElement | HTMLImageElement, pass: number) => {
    const video = source instanceof HTMLVideoElement
    const width = video ? source.videoWidth : source.naturalWidth
    const height = video ? source.videoHeight : source.naturalHeight
    if (!width || !height) return
    const square = Math.min(width, height)
    const w = pass % 2 ? square : width,
      h = pass % 2 ? square : height
    const rotate = pass % 4 >= 2
    const scale = Math.min(1, (pass % 2 ? 1280 : 960) / Math.max(w, h))
    const x = Math.round(w * scale),
      y = Math.round(h * scale)
    canvas.width = rotate ? y : x
    canvas.height = rotate ? x : y
    if (rotate) ctx.setTransform(0, 1, -1, 0, y, 0)
    ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h, 0, 0, x, y)
    try {
      const text = reader.decodeFromCanvas(canvas).getText()
      return codeOf(text) ?? null
    } catch (e) {
      if (
        e instanceof NotFoundException ||
        e instanceof ChecksumException ||
        e instanceof FormatException
      )
        return
      throw e
    }
  }
}

export async function readPhoto(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const read = makeReader()
    let message = 'Aucun code lisible. Essaie une photo nette, bien éclairée, avec le code entier.'
    for (let i = 0; i < 4; i++) {
      const code = read(img, i)
      if (code) return { code }
      if (code === null) message = unsupported
    }
    return { message }
  } finally {
    URL.revokeObjectURL(url)
  }
}
