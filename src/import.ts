import { normalize, parseAmount, type Unit } from './domain'
export const example = JSON.stringify(
  {
    version: 1,
    categorie: 'dejeuner',
    aliments: [
      { nom: 'Poulet grillé', g: 150 },
      { nom: 'Riz cuit', g: 200 },
      { nom: 'Huile d’olive', g: 10 },
    ],
  },
  null,
  2,
)
export function parseMeal(raw: string) {
  if (raw.length > 64000) throw Error('64 000 caractères maximum.')
  let doc
  try {
    doc = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  } catch {
    throw Error('JSON illisible. Vérifie les guillemets, virgules et accolades.')
  }
  if (
    doc?.version !== 1 ||
    !Array.isArray(doc.aliments) ||
    !doc.aliments.length ||
    doc.aliments.length > 200
  )
    throw Error('Indique la version 1 et entre 1 et 200 aliments.')
  const category = ['petitdejeuner', 'dejeuner', 'collation', 'diner'].indexOf(
    normalize(String(doc.categorie)).replace(/[-_ ]/g, '').replace(/s$/, ''),
  )
  if (category < 0) throw Error('Catégorie de repas inconnue.')
  const rows = doc.aliments.map((r: { nom?: unknown; g?: unknown; ml?: unknown }, i: number) => {
    try {
      if (typeof r?.nom !== 'string' || !r.nom.trim() || r.nom.length > 100)
        throw Error('Nom manquant ou trop long.')
      if ('g' in r === 'ml' in r) throw Error('Précise une seule unité, g ou ml.')
      const unit: Unit = 'g' in r ? 'g' : 'ml'
      if (typeof r[unit] !== 'number') throw Error('Quantité numérique requise.')
      return { name: r.nom.trim(), unit, amount: parseAmount(String(r[unit]), unit) }
    } catch (e) {
      throw Error('Ligne ' + (i + 1) + ' · ' + (e as Error).message)
    }
  }) as { name: string; unit: Unit; amount: number }[]
  return { category, rows }
}
