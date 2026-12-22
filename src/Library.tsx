import { useEffect, useRef, useState } from 'react'
import { Apple, ChevronRight, Plus, ScanBarcode, Search, Trash2, Camera } from 'lucide-react'
import { decimal, fmt, id, macros, names, normalize, draft, type Food, type Unit } from './domain'
import { useApp, Dialog, Field, fieldData, useTask } from './ui'
import { codeOf, lookup, type Product } from './products'

function Scanner({ found, stop }: { found: (code: string) => void; stop: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const callback = useRef(found)
  useEffect(() => {
    callback.current = found
  }, [found])
  useEffect(() => {
    const video = ref.current!
    let closed = false,
      stream: MediaStream | undefined,
      timer: number | undefined
    const help = window.setTimeout(() => {
      if (!closed)
        setError(
          (previous) =>
            previous || 'Recule un peu le téléphone, évite les reflets ou choisis une photo.',
        )
    }, 5500)
    function release() {
      clearTimeout(help)
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      video.srcObject = null
    }
    async function start() {
      const { makeReader, unsupported } = await import('./scan')
      if (closed) return
      const read = makeReader()
      const media = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      })
      if (closed) {
        media.getTracks().forEach((t) => t.stop())
        return
      }
      stream = media
      video.muted = true
      video.playsInline = true
      video.srcObject = media
      await video.play()
      let pass = 0
      function frame() {
        if (closed) return
        if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
          try {
            const code = read(video, pass++)
            if (code) {
              closed = true
              release()
              callback.current(code)
              return
            }
            if (code === null) setError(unsupported)
          } catch {
            setError(
              'Lecture vidéo perturbée. Nouvelle tentative en cours. Tu peux aussi choisir une photo.',
            )
          }
        }
        timer = window.setTimeout(frame, 180)
      }
      frame()
    }
    start().catch(() => {
      if (closed) return
      release()
      setError('Caméra indisponible. Vérifie les autorisations ou choisis une photo.')
    })
    return () => {
      closed = true
      release()
    }
  }, [])
  return (
    <div className="stack">
      <video ref={ref} muted playsInline autoPlay aria-label="Scanner le produit" />
      <p role="status">{error || 'Centre le code-barres ou le QR du produit.'}</p>
      <button className="secondary" onClick={stop}>
        Arrêter la caméra
      </button>
    </div>
  )
}

export function FoodForm({
  initial = {},
  done,
  cancel,
}: {
  initial?: Partial<Food>
  done: (f: Food) => void
  cancel: () => void
}) {
  const { state, save } = useApp()
  const task = useTask()
  const [uid] = useState(() => initial.id ?? id())
  const [unit, setUnit] = useState<Unit>(initial.unit ?? 'g')
  const [name, setName] = useState(initial.name ?? '')
  const [portions, setPortions] = useState(
    () => initial.portions?.map((p) => ({ ...p, size: String(p.size) })) ?? [],
  )
  const duplicate = state.foods.filter((f) => f.id !== uid && normalize(f.name) === normalize(name))
  function portion(index: number, change: Partial<(typeof portions)[number]>) {
    setPortions(portions.map((p, i) => (i === index ? { ...p, ...change } : p)))
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const get = fieldData(e.currentTarget)
        task.run(async () => {
          if (!name.trim()) throw Error('Indique un nom.')
          const value = (k: string) => (get(k) === '' ? null : decimal(get(k), 100000, 0, 3))
          const kcal = value('kcal')
          if (kcal === null) throw Error('Les calories sont obligatoires.')
          const data: Food = {
            id: uid,
            name: name.trim(),
            code: initial.code ?? null,
            kcal,
            p: value('p'),
            c: value('c'),
            f: value('f'),
            unit,
            portions: portions.map((p) => {
              if (!p.name.trim()) throw Error('Nomme chaque portion.')
              return { ...p, name: p.name.trim(), size: decimal(p.size, 100000, 0.1) }
            }),
          }
          if (
            duplicate.length &&
            !confirm('Un aliment porte déjà ce nom. Enregistrer quand même ?')
          )
            return
          if (
            initial.unit &&
            initial.unit !== unit &&
            !confirm('As-tu vérifié les valeurs et les portions dans la nouvelle unité ?')
          )
            return
          await save({ type: 'food', data })
          done(data)
        })
      }}
    >
      {initial.code && (
        <div className="notice">
          Code {initial.code}. Vérifie les valeurs sur l’étiquette, notamment la référence en g ou
          ml.
        </div>
      )}
      <Field
        label="Nom de l’aliment"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        maxLength={100}
      />
      {duplicate.length > 0 && (
        <div className="notice warning">
          Nom déjà utilisé · {duplicate.map((d) => d.kcal + ' kcal / 100 ' + d.unit).join(', ')}
        </div>
      )}
      <label className="field">
        Référence
        <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
          <option value="g">Pour 100 g</option>
          <option value="ml">Pour 100 ml</option>
        </select>
      </label>
      <div className="two">
        {(['kcal', ...macros] as const).map((k) => (
          <Field
            key={k}
            label={names[k] + (k === 'kcal' ? ' (kcal) *' : ' (g)')}
            name={k}
            required={k === 'kcal'}
            inputMode="decimal"
            defaultValue={initial[k] ?? ''}
            placeholder={k === 'kcal' ? 'Obligatoire' : 'Inconnu'}
          />
        ))}
      </div>
      <small>Laisse une macro vide si elle est inconnue. Zéro est une valeur connue.</small>
      <h3>Mes portions</h3>
      {portions.map((p, i) => (
        <div className="inline" key={p.id}>
          <Field
            label="Nom"
            required
            maxLength={60}
            value={p.name}
            onChange={(e) => portion(i, { name: e.target.value })}
          />
          <Field
            label={'Taille (' + unit + ')'}
            required
            inputMode="decimal"
            value={p.size}
            onChange={(e) => portion(i, { size: e.target.value })}
          />
          <button
            type="button"
            className="icon danger"
            onClick={() => setPortions(portions.filter((x) => x.id !== p.id))}
            aria-label="Retirer la portion"
          >
            <Trash2 />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => setPortions([...portions, { id: id(), name: '', size: '' }])}
      >
        <Plus size={18} />
        Ajouter une portion
      </button>
      {task.alert}
      <button className="primary" disabled={task.pending}>
        Enregistrer l’aliment
      </button>
      <button type="button" onClick={cancel}>
        Annuler
      </button>
    </form>
  )
}
type Mode = 'list' | 'search' | 'new'
export function Finder({ choose, start = 'list' }: { choose: (f: Food) => void; start?: Mode }) {
  const { state } = useApp()
  const [mode, setMode] = useState<Mode>(start),
    [q, setQ] = useState(''),
    [scanning, scan] = useState(false)
  const photo = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const scanVersion = useRef(0)
  useEffect(
    () => () => {
      scanVersion.current++
    },
    [],
  )
  async function fromPhoto(file: File) {
    const version = ++scanVersion.current
    scan(false)
    setReading(true)
    setPhotoError('')
    setProducts(null)
    try {
      const { readPhoto } = await import('./scan')
      const result = await readPhoto(file)
      if (scanVersion.current !== version) return
      if (result.code) search(result.code)
      else setPhotoError(result.message ?? 'Code illisible.')
    } catch {
      if (scanVersion.current === version) setPhotoError('Photo illisible. Essaie une autre image.')
    } finally {
      if (scanVersion.current === version) setReading(false)
    }
  }
  const [products, setProducts] = useState<Product[] | null>(null)
  const [initial, setInitial] = useState<Partial<Food>>({})
  const task = useTask(),
    controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const foods = state.foods.filter(
    (f) => normalize(f.name).includes(normalize(q)) || f.code?.includes(q.trim()),
  )
  function search(query: string) {
    setPhotoError('')
    setQ(query)
    scan(false)
    setProducts(null)
    task.run(async () => {
      const c = new AbortController()
      controller.current = c
      const timer = setTimeout(() => c.abort(), 12000)
      try {
        setProducts(await lookup(query, c.signal))
      } catch (e) {
        if (e instanceof TypeError || c.signal.aborted)
          throw Error('Recherche indisponible. Vérifie ta connexion.')
        throw e
      } finally {
        clearTimeout(timer)
      }
    })
  }
  function create(seed: Partial<Food>) {
    scan(false)
    scanVersion.current++
    setReading(false)
    setInitial(seed)
    setMode('new')
  }
  if (mode === 'new')
    return <FoodForm initial={initial} done={choose} cancel={() => setMode('list')} />
  return (
    <div className="stack">
      <div className="tabs">
        <button
          className={mode === 'list' ? 'selected' : ''}
          onClick={() => {
            scan(false)
            scanVersion.current++
            setReading(false)
            setPhotoError('')
            setMode('list')
          }}
        >
          Mes aliments
        </button>
        <button className={mode === 'search' ? 'selected' : ''} onClick={() => setMode('search')}>
          <ScanBarcode size={17} />
          Produit
        </button>
      </div>
      {mode === 'list' ? (
        <Field
          type="search"
          label="Rechercher un aliment"
          placeholder="Nom ou code-barres"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      ) : (
        <>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault()
              search(q)
            }}
          >
            <Field
              label="Nom ou code-barres"
              value={q}
              required
              disabled={reading}
              maxLength={100}
              onChange={(e) => {
                setQ(e.target.value)
                setProducts(null)
              }}
            />
            <button
              className="icon self-end"
              disabled={task.pending || reading}
              aria-label="Rechercher sur Open Food Facts"
            >
              <Search />
            </button>
          </form>
          {scanning ? (
            <Scanner found={search} stop={() => scan(false)} />
          ) : (
            <button
              className="secondary"
              disabled={task.pending || reading}
              onClick={() => {
                setPhotoError('')
                setProducts(null)
                scan(true)
              }}
            >
              <Camera size={19} />
              Scanner un produit
            </button>
          )}
          <input
            ref={photo}
            type="file"
            accept="image/*"
            hidden
            aria-label="Photo du code"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void fromPhoto(file)
            }}
          />
          <button
            type="button"
            className="secondary"
            disabled={task.pending || reading}
            onClick={() => photo.current?.click()}
          >
            {reading ? 'Lecture de la photo…' : 'Lire un code sur une photo'}
          </button>
          {photoError && <p role="alert">{photoError}</p>}
          <small>
            Recherche envoyée uniquement sur demande à{' '}
            <a href="https://world.openfoodfacts.org/" target="_blank" rel="noreferrer">
              Open Food Facts
            </a>{' '}
            · ODbL. Les photos et la vidéo restent sur l’appareil.
          </small>
          {task.pending && <p role="status">Recherche…</p>}
          {task.alert}
          {products?.length === 0 && <p>Produit introuvable. Tu peux saisir ses valeurs.</p>}
          {products?.map((p, i) => {
            const match = state.foods.find((f) => p.code && p.code === f.code)
            return (
              <div className="card stack" key={i}>
                <b>{p.name || 'Sans nom'}</b>
                <small>
                  {p.kcal ?? 'Calories inconnues'} {p.kcal != null && 'kcal pour 100 g ou ml'}
                </small>
                {match && (
                  <button className="secondary" onClick={() => choose(match)}>
                    Utiliser « {match.name} »
                  </button>
                )}
                <button className="link" onClick={() => create(p)}>
                  Vérifier et compléter la fiche
                </button>
              </div>
            )
          })}
        </>
      )}
      <button
        className="primary"
        onClick={() => create(codeOf(q) ? { code: codeOf(q) } : { name: q })}
      >
        <Plus size={18} />
        Créer un aliment
      </button>
      {mode === 'list' &&
        (foods.length ? (
          <div className="card">
            {foods.map((f) => (
              <button className="item" key={f.id} onClick={() => choose(f)}>
                <span className="symbol tile1">
                  <Apple size={20} />
                </span>
                <span>
                  <b>{f.name}</b>
                  <small>
                    {f.kcal} kcal / 100 {f.unit} · {f.portions.length} portion(s)
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">Aucun aliment trouvé.</p>
        ))}
    </div>
  )
}
export function Library() {
  const { save, edit, today } = useApp()
  const [food, setFood] = useState<Food>(),
    [editing, setEditing] = useState(false)
  const task = useTask()
  function close() {
    setFood(undefined)
    setEditing(false)
  }
  return (
    <>
      <Finder choose={setFood} />
      {food && (
        <Dialog close={close} title={editing ? 'Modifier la fiche' : food.name}>
          {editing ? (
            <FoodForm
              initial={food}
              done={(f) => {
                setFood(f)
                setEditing(false)
              }}
              cancel={() => setEditing(false)}
            />
          ) : (
            <>
              <h3>
                {food.kcal} kcal pour 100 {food.unit}
              </h3>
              <div className="trio">
                {macros.map((k) => (
                  <div key={k}>
                    <small>{names[k]}</small>
                    <b className={k}>{food[k] === null ? 'Inconnu' : fmt(food[k], 1) + ' g'}</b>
                  </div>
                ))}
              </div>
              {food.portions.map((p) => (
                <div className="row" key={p.id}>
                  <span>{p.name}</span>
                  <b>
                    {p.size} {food.unit}
                  </b>
                </div>
              ))}
              <button
                className="primary"
                onClick={() => {
                  close()
                  edit(draft(today), food)
                }}
              >
                Ajouter au repas
              </button>
              <button className="secondary" onClick={() => setEditing(true)}>
                Modifier l’aliment et ses portions
              </button>
              {task.alert}
              <button
                className="link danger"
                onClick={() =>
                  task.run(async () => {
                    if (
                      confirm(
                        'Retirer cet aliment de la bibliothèque ? Les repas passés resteront inchangés.',
                      )
                    ) {
                      await save({ type: 'deleteFood', data: food.id })
                      close()
                    }
                  })
                }
              >
                Retirer de la bibliothèque
              </button>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}
