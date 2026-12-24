import { handleAnalyzeMealRequest } from '../_lib/mealAnalyzeService'

/**
 * Route Vercel Serverless `POST /api/meals/analyze`.
 * Reçoit une photo de repas en `multipart/form-data` (champ `image` + champ
 * optionnel `note`), n'écrit rien sur disque et renvoie une estimation JSON
 * prête à pré-remplir `MealEditor`.
 */
export async function POST(request: Request): Promise<Response> {
  return handleAnalyzeMealRequest(request)
}
