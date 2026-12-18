import { id, type Food } from './domain'
export const codeOf = (text: string) => {
  const s = text.trim()
  return (
    s.match(/^(?:\d{8}|\d{12,14})$/)?.[0] ??
    s.match(
      /^https:\/\/(?:[\w-]+\.)?openfoodfacts\.org\/(?:product|produit)\/(\d{8}|\d{12,14})(?:\/|$)/i,
    )?.[1]
  )
}
export type Product = Partial<Food> & { name: string }
interface OFF {
  code?: string
  product_name?: string
  brands?: string
  nutriments?: Record<string, unknown>
}
export function product(p: OFF): Product {
  const num = (key: string) => {
    const v = p.nutriments?.[key + '_100g']
    if ((typeof v !== 'number' && typeof v !== 'string') || String(v).trim() === '') return null
    const n = Number(v)
    return Number.isFinite(n) && n >= 0 && n <= 100000 ? n : null
  }
  return {
    id: id(),
    name: [p.product_name, p.brands].filter(Boolean).join(' · ').slice(0, 100),
    code: codeOf(String(p.code)) ?? null,
    unit: 'g',
    kcal: num('energy-kcal') ?? undefined,
    p: num('proteins'),
    c: num('carbohydrates'),
    f: num('fat'),
  }
}
let nextSearch = 0
export async function lookup(query: string, signal: AbortSignal) {
  const q = query.trim(),
    code = codeOf(q)
  if (!code && (/^\d+$/.test(q) || q.length < 2))
    throw Error('Indique un nom ou un code de 8, 12, 13 ou 14 chiffres.')
  const fields = 'code,product_name,brands,nutriments'
  const url = new URL(
    code ? '/api/v2/product/' + code + '.json' : '/cgi/search.pl',
    'https://world.openfoodfacts.org',
  )
  if (!code) {
    if (Date.now() < nextSearch)
      throw Error('Patiente quelques secondes avant une nouvelle recherche par nom.')
    nextSearch = Date.now() + 6100
    url.search = new URLSearchParams({
      search_terms: q,
      search_simple: '1',
      json: '1',
      action: 'process',
      page_size: '10',
    }).toString()
  }
  url.searchParams.set('fields', fields)
  const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (res.status === 404) return []
  if (!res.ok) throw Error('Service indisponible. Réessaie plus tard ou crée la fiche.')
  const data = (await res.json()) as { product?: OFF; products?: OFF[] }
  const items = code ? (data.product ? [data.product] : []) : (data.products ?? [])
  return items.map(product)
}
