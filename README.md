# MacroTrack

Journal alimentaire personnel en français, utilisable sur téléphone et ordinateur. Les anneaux montrent les protéines, les glucides et les lipides. La barre d’énergie et les quatre cartes de repas reprennent la palette Sauge et la disposition Nébuleuse.

## Démarrer en local

Utiliser Node.js 24 et npm. Depuis la racine du dépôt, sur Windows ou Linux, exécuter les commandes suivantes.

```sh
npm ci
npm run dev
```

Ouvrir l’adresse locale annoncée par Vite, généralement [localhost:5173](http://localhost:5173). Sans configuration, l’application démarre avec une **démo locale fictive**. Le stockage du navigateur est partagé avec les autres utilisateurs du même profil. Réserver la démo aux essais. Depuis le profil, on peut vider les données ou restaurer les exemples.

### Parcours de découverte

1. Sur l’accueil, ouvrir le dîner puis ajouter du riz en choisissant la portion « Bol ».
2. Enregistrer et vérifier le nouveau solde. Depuis le journal, changer la quantité ou déplacer le repas.
3. Modifier une portion dans Aliments. Revenir au journal pour vérifier que les anciennes quantités restent inchangées.
4. Dans Profil, ouvrir Statistiques, Poids et mensurations ou Import de repas. Sur grand écran, les raccourcis sont aussi dans la barre latérale.

## Comptes privés

Le projet utilise Supabase Auth par e-mail et PostgreSQL. Il faut configurer une instance avant de stocker des données privées.

1. Préparer un projet Supabase de développement vide. Appliquer les [migrations](supabase/migrations) dans leur ordre chronologique une seule fois. Pour une instance locale avec Docker et la CLI Supabase, lancer `supabase start` à la racine afin de créer les services et d’appliquer les migrations.
2. Copier [.env.example](.env.example) en `.env.local`, puis renseigner l’URL et la clé **publiable** du projet. Les valeurs `VITE_` sont incluses dans le navigateur. Ne jamais saisir de secret ou de clé `service_role` ici.
3. Activer l’inscription par e-mail et configurer les URL de redirection Auth, dont `http://localhost:5173/` en développement. Configurer l’envoi des e-mails pour la confirmation et la récupération du compte.
4. Redémarrer Vite. Créer un compte, confirmer le lien reçu et choisir son fuseau. Le premier journal privé est vide. Les données de démonstration restent séparées.
5. Avant toute ouverture à d’autres utilisateurs, vérifier l’isolation avec deux vrais comptes sur l’instance cible et tester la déconnexion ainsi que le lien de récupération sur les appareils visés.

## Fonctionnalités

- Aliments personnels pour 100 g ou 100 ml, portions multiples, avertissement en cas de doublon et archivage. Les macronutriments inconnus restent distincts de zéro.
- Journal par journée et catégorie, heures facultatives, brouillon, déplacement, remplacement, suppression et repas vides. Les anciennes valeurs sont conservées lors des modifications de la bibliothèque.
- Objectifs facultatifs datés, contrôle de cohérence, synthèse quotidienne, moyennes hebdomadaires et mensuelles. Une journée sans entrée alimentaire est exclue des moyennes.
- Mesures et poids facultatifs, consentement réversible, historique et courbe. Une mesure par jour. Désactiver le suivi conserve l’historique.
- Scanner via la caméra ou une photo, saisie du code et recherche par nom. Les QR acceptés contiennent un identifiant numérique, une URL produit Open Food Facts ou un lien HTTPS GS1 avec un GTIN valide dans le chemin `/01/`. Le scanner analyse les images localement et ne suit aucun lien du QR. Pour un QR promotionnel, utiliser le code-barres du produit. La consultation externe envoie le code ou le terme recherché. La caméra est arrêtée à la fermeture du scanner.
- Import manuel d’un repas JSON avec vérification de chaque correspondance. Aucun appel à une API d’IA.
- Installation sur l’écran d’accueil et page d’aide hors connexion. Le journal distant nécessite le réseau. Il n’y a pas de file d’attente d’écritures hors ligne.

Le suivi d’entraînement et les pas des captures de référence sont hors du périmètre nutritionnel.

## Import JSON

Depuis Profil → Import de repas, coller un objet de version 1. Les catégories sont `petit_dejeuner`, `dejeuner`, `collation` et `diner`. Chaque ligne porte un nom et une quantité positive en `g` ou `ml`, avec une décimale au maximum. Le document accepte jusqu’à 200 lignes et 64 000 caractères.

```json
{
  "version": 1,
  "categorie": "dejeuner",
  "aliments": [
    { "nom": "Poulet grillé", "g": 150 },
    { "nom": "Riz cuit", "g": 200 },
    { "nom": "Huile d’olive", "g": 10 }
  ]
}
```

Les fiches en double ou absentes nécessitent un choix. Les nouvelles fiches sont enregistrées explicitement dans la bibliothèque. Le repas est créé uniquement après confirmation du brouillon.

## Vérifications

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
npm run preview
```

Vitest teste les calculs et applique la migration dans PostgreSQL embarqué via PGlite avec des rôles Auth simulés. Playwright utilise Chromium avec des données fictives, une caméra synthétique et des réponses HTTP simulées pour Supabase et Open Food Facts. Ces tests sont indépendants des clés de développement. Un binaire Chromium existant peut être sélectionné via `CHROMIUM_PATH`.

## Publication du site

Pour un hébergement Vite à la racine du domaine, utiliser `npm run build` et servir `dist/` en HTTPS. Définir les deux variables d’environnement avant la compilation et ajouter l’URL du site dans les redirections Auth. Le déploiement Vercel de production impose les deux variables. Une prévisualisation sans configuration ne présente que la démo. Consulter le [guide de migration et de déploiement](docs/migration.md). Pour installer sur iPhone, ouvrir l’URL HTTPS dans Safari, utiliser Partager puis Sur l’écran d’accueil. Vérifier la caméra, les e-mails et l’installation sur appareil réel.

## Architecture et contributions

Le [contrat des données](docs/architecture.md) décrit les tables, les instantanés, les droits et les transactions. Le code métier se trouve dans `src/domain.ts`, les entrées externes dans `src/import.ts` et `src/products.ts`, les écritures dans `src/store.ts`. Les vues React sont regroupées par parcours.

Pour une évolution, ouvrir une branche `feat/nom-court` ou `fix/nom-court`, ajouter les tests associés puis proposer une pull request vers `main`. Toute évolution du modèle passe par une migration supplémentaire.

Sources externes utilisées par l’application et repères techniques

- [Open Food Facts](https://world.openfoodfacts.org/) fournit les données produit sous [licence ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Vérifier les informations sur l’emballage avant de les enregistrer.
- [Documentation de l’API Open Food Facts](https://openfoodfacts.github.io/openfoodfacts-server/api/). La recherche textuelle passe par le point d’accès historique, déclenché uniquement à la validation.
- [Supabase Auth](https://supabase.com/docs/guides/auth) et [politiques de lecture PostgreSQL](https://supabase.com/docs/guides/database/postgres/row-level-security).
