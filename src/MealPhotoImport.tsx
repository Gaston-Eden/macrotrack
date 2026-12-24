import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  ImagePlus,
  LoaderCircle,
  Sparkles,
  Trash2,
  TriangleAlert,
  RotateCcw,
  PenLine,
} from 'lucide-react'
import { categories, fmt, id, macros, names, normalize, type Entry, type Food } from './domain'
import { Field, useApp, useTask } from './ui'
import { FoodForm } from './Library'
import {
  MAX_PHOTO_NOTE_LENGTH,
  per100Nutrients,
  type AnalyzedFoodItem,
  type AnalyzeMealResponse,
  type ItemConfidence,
} from './mealPhotoTypes'
import {
  analyzeMealPhoto,
  compressMealPhoto,
  formatKb,
  MealPhotoClientError,
  type CompressedPhoto,
} from './mealPhoto'

const confidenceLabel: Record<ItemConfidence, string> = {
  high: 'Fiable',
  medium: 'Approximatif',
  low: 'À vérifier',
}

type ReviewRow = {
  key: string
  item: AnalyzedFoodItem
  foodId: string
}

function autoMatchFoodId(foods: Food[], item: AnalyzedFoodItem): string {
  const matches = foods.filter(
    (f) => normalize(f.name) === normalize(item.name) && f.unit === item.unit,
  )
  return matches.length === 1 ? matches[0].id : ''
}

export function MealPhotoImport({
  done,
  fallbackManual,
}: {
  done: (entries: Entry[], category?: number) => void
  fallbackManual: () => void
}) {
  const { state } = useApp()
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const pickVersion = useRef(0)

  const [photo, setPhoto] = useState<CompressedPhoto | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [note, setNote] = useState('')
  const [compressing, setCompressing] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState('')

  const [analysis, setAnalysis] = useState<AnalyzeMealResponse | null>(null)
  const [rows, setRows] = useState<ReviewRow[]>([])
  const [creatingIndex, setCreatingIndex] = useState<number>()
  const applyTask = useTask()

  useEffect(() => {
    if (!photo) {
      setPreviewUrl('')
      return
    }
    const url = URL.createObjectURL(photo.file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  useEffect(
    () => () => {
      pickVersion.current++
      abortRef.current?.abort()
    },
    [],
  )

  async function handlePickedFile(file: File | undefined) {
    if (!file) return
    const version = ++pickVersion.current
    abortRef.current?.abort()
    setAnalyzing(false)
    setError('')
    setAnalysis(null)
    setRows([])
    setCompressing(true)
    try {
      const prepared = await compressMealPhoto(file)
      if (pickVersion.current !== version) return
      setPhoto(prepared)
    } catch (err) {
      if (pickVersion.current !== version) return
      setPhoto(null)
      setError(err instanceof Error ? err.message : 'Photo illisible. Essaie une autre image.')
    } finally {
      if (pickVersion.current === version) setCompressing(false)
    }
  }

  async function runAnalysis() {
    if (!photo || analyzing || compressing) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setAnalyzing(true)
    setError('')
    try {
      const response = await analyzeMealPhoto({
        image: photo.file,
        note,
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setAnalysis(response)
      setRows(
        response.items.map((item) => ({
          key: id(),
          item,
          foodId: autoMatchFoodId(state.foods, item),
        })),
      )
    } catch (err) {
      if (err instanceof MealPhotoClientError && err.aborted) return
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible d’analyser la photo. Tu peux continuer en saisie manuelle.',
      )
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setAnalyzing(false)
      }
    }
  }

  function cancelAnalysis() {
    abortRef.current?.abort()
    abortRef.current = null
    setAnalyzing(false)
  }

  function clearPhoto() {
    pickVersion.current++
    cancelAnalysis()
    setPhoto(null)
    setAnalysis(null)
    setRows([])
    setError('')
  }

  function chooseFood(index: number, foodId: string) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, foodId } : row)))
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, i) => i !== index))
  }

  if (analysis && creatingIndex !== undefined) {
    const target = rows[creatingIndex]
    if (!target) {
      setCreatingIndex(undefined)
      return null
    }
    const per100 = per100Nutrients(target.item)
    return (
      <FoodForm
        initial={{
          name: target.item.name,
          unit: target.item.unit,
          kcal: per100.kcal,
          p: per100.p,
          c: per100.c,
          f: per100.f,
        }}
        done={(food) => {
          chooseFood(creatingIndex, food.id)
          setCreatingIndex(undefined)
        }}
        cancel={() => setCreatingIndex(undefined)}
      />
    )
  }

  if (analysis) {
    const allMatched = rows.length > 0 && rows.every((r) => Boolean(r.foodId))
    return (
      <div className="stack">
        <div className="card stack">
          <div className="row">
            <span className="muted">
              Estimation IA
              {analysis.category !== null ? ` · ${categories[analysis.category]}` : ''}
            </span>
            <strong>{fmt(analysis.totals.kcal)} kcal</strong>
          </div>
          <div className="trio">
            {macros.map((k) => (
              <div key={k}>
                <small>{names[k]}</small>
                <b className={k}>{fmt(analysis.totals[k], 1)} g</b>
              </div>
            ))}
          </div>
        </div>

        {analysis.warnings.map((warning, i) => (
          <div className="notice" role="status" key={i}>
            <TriangleAlert size={18} />
            <div>{warning}</div>
          </div>
        ))}

        <small>
          Associe chaque aliment estimé à une fiche de ta bibliothèque (ou crée la fiche
          pré-remplie) pour pré-remplir le brouillon du repas.
        </small>

        {rows.length === 0 ? (
          <p className="muted">
            Aucun aliment sélectionné. Tu peux revenir à la photo ou saisir manuellement.
          </p>
        ) : (
          rows.map((row, i) => (
            <div className="card stack" key={row.key}>
              <div className="row">
                <div>
                  <b>{row.item.name}</b>
                  <small>
                    {fmt(row.item.amount, Number(!Number.isInteger(row.item.amount)))}{' '}
                    {row.item.unit} · {fmt(row.item.kcal)} kcal (P {fmt(row.item.p, 1)} · G{' '}
                    {fmt(row.item.c, 1)} · L {fmt(row.item.f, 1)})
                  </small>
                </div>
                <div className="inline">
                  {row.item.confidence && (
                    <span className="chip">{confidenceLabel[row.item.confidence]}</span>
                  )}
                  <button
                    type="button"
                    className="icon danger"
                    aria-label={'Retirer ' + row.item.name}
                    onClick={() => removeRow(i)}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
              <label className="field">
                Fiche aliment ({row.item.unit})
                <select value={row.foodId} onChange={(e) => chooseFood(i, e.target.value)}>
                  <option value="">Choisir une fiche</option>
                  {state.foods
                    .filter((f) => f.unit === row.item.unit)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} · {f.kcal} kcal / 100 {f.unit}
                      </option>
                    ))}
                </select>
              </label>
              {!row.foodId && (
                <button type="button" className="link" onClick={() => setCreatingIndex(i)}>
                  Créer la fiche pré-remplie
                </button>
              )}
            </div>
          ))
        )}

        {applyTask.alert}

        <button
          type="button"
          className="primary"
          disabled={!allMatched || applyTask.pending}
          onClick={() =>
            applyTask.run(() => {
              const entries: Entry[] = rows.map((row, i) => {
                const food = state.foods.find((f) => f.id === row.foodId)
                if (!food || food.unit !== row.item.unit) {
                  throw Error(
                    'Unité différente à la ligne ' +
                      (i + 1) +
                      '. Choisis ou crée une fiche adaptée.',
                  )
                }
                return {
                  id: id(),
                  food,
                  unit: row.item.unit,
                  amount: row.item.amount,
                  ratio: 1,
                  portionId: null,
                }
              })
              done(entries, analysis.category ?? undefined)
            })
          }
        >
          Pré-remplir le repas
        </button>

        <div className="two">
          <button type="button" className="secondary" onClick={() => setAnalysis(null)}>
            Modifier la photo
          </button>
          <button type="button" onClick={fallbackManual}>
            Saisie manuelle
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="stack">
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        aria-label="Prendre une photo du repas"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void handlePickedFile(file)
        }}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        aria-label="Choisir une photo dans la galerie"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void handlePickedFile(file)
        }}
      />

      <div className="two">
        <button
          type="button"
          className="secondary"
          disabled={compressing || analyzing}
          onClick={() => cameraInput.current?.click()}
        >
          <Camera size={18} />
          Prendre une photo
        </button>
        <button
          type="button"
          className="secondary"
          disabled={compressing || analyzing}
          onClick={() => galleryInput.current?.click()}
        >
          <ImagePlus size={18} />
          Galerie
        </button>
      </div>

      {compressing && (
        <p className="notice" role="status">
          <LoaderCircle size={18} className="spin" />
          Compression de la photo…
        </p>
      )}

      {photo && previewUrl && (
        <div className="card stack">
          <img src={previewUrl} alt="Aperçu du repas sélectionné" className="photoPreview" />
          <div className="row">
            <small>
              {photo.width}×{photo.height} · {formatKb(photo.compressedBytes)}
              {photo.compressedBytes < photo.originalBytes
                ? ` (avant : ${formatKb(photo.originalBytes)})`
                : ''}
            </small>
            <button type="button" className="link danger" disabled={analyzing} onClick={clearPhoto}>
              Retirer
            </button>
          </div>
        </div>
      )}

      <Field
        label="Précision facultative"
        placeholder="Ex. 1 càs d’huile d’olive, sauce à part…"
        maxLength={MAX_PHOTO_NOTE_LENGTH}
        value={note}
        disabled={analyzing}
        onChange={(e) => setNote(e.target.value)}
      />
      <small>
        La photo est compressée puis envoyée uniquement pour cette estimation ; aucune image n’est
        conservée sur le serveur.
      </small>

      {analyzing && (
        <div className="notice" role="status">
          <LoaderCircle size={18} className="spin" />
          <div className="grow">Estimation des aliments et des macros en cours…</div>
        </div>
      )}

      {error && (
        <div role="alert" className="notice warning">
          <TriangleAlert size={18} />
          <div className="stack">
            <span>{error}</span>
            <div className="inline">
              {photo && (
                <button type="button" className="link" onClick={() => void runAnalysis()}>
                  <RotateCcw size={15} />
                  Réessayer
                </button>
              )}
              <button type="button" className="link" onClick={fallbackManual}>
                <PenLine size={15} />
                Continuer manuellement
              </button>
            </div>
          </div>
        </div>
      )}

      {analyzing ? (
        <button type="button" className="secondary" onClick={cancelAnalysis}>
          Annuler l’analyse
        </button>
      ) : (
        <button
          type="button"
          className="primary"
          disabled={!photo || compressing}
          onClick={() => void runAnalysis()}
        >
          <Sparkles size={18} />
          Estimer les macros
        </button>
      )}

      <button type="button" className="link" onClick={fallbackManual}>
        Passer à la saisie manuelle
      </button>
    </div>
  )
}
