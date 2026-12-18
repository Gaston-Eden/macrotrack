# Contrat de données

React et TypeScript séparent les formulaires du calcul pur. Vite produit un site statique. Tailwind fournit les utilitaires et la feuille de style porte la palette Sauge, les anneaux de Nébuleuse et les deux formats d’écran. Le service distant repose sur Supabase Auth et PostgreSQL. Le mode de démonstration est un espace local indépendant.

## Tables du journal

| Relation | Identité et contenu | Règle |
| --- | --- | --- |
| profiles | owner lié à auth.users, zone IANA, revision | Le premier accès crée le profil. Le fuseau initial est celui du navigateur. |
| goals | owner et day, kcal, p, c, f | Une ligne par date d’effet locale. Dernière ligne antérieure ou égale au jour consulté. |
| foods | owner et id, nom, unité de base, valeurs pour 100, code, archived | Les homonymes sont permis. La suppression archive la fiche. |
| portions | owner, aliment et id, nom, taille | La taille s’exprime dans l’unité de base. |
| meals | owner et id, jour, heure facultative, catégorie, version, ordre | Le déplacement modifie la date. La suppression entraîne celle des lignes. |
| entries | owner, repas et id, position, référence, snapshot, quantité, unité, facteur et portion | Une ligne garde ses valeurs et sa conversion. Remplacer un aliment crée un nouvel identifiant de ligne. |

Les identifiants sont des UUID. Les références composites incluent le propriétaire. Les FK et index par propriétaire et date sont définis dans la migration. Les autres tables séparent mesures, historique du consentement et reçus de requête. La suppression du compte Auth supprime les données associées.

## Écritures

Les colonnes numeric sans échelle imposée permettent de vérifier la précision avant tout arrondi. Les quantités ont une décimale, les nutriments en ont au plus trois. Une valeur inconnue est NULL. Les calculs utilisent des décimaux et le formatage arrondit à la fin. Un facteur vaut 1 pour l’unité native, la taille pour une portion ou l’équivalence renseignée pour une unité différente.

Les rôles clients ne modifient jamais directement les tables. Les fonctions publiques vérifient auth.uid(), fixent le chemin de recherche et qualifient chaque table. Les droits de lecture ont une politique RLS par propriétaire. Le client transmet une commande à mt_apply avec un UUID et la révision lue. Le verrou du profil sérialise les validations. Une commande déjà traitée avec la même empreinte ne duplique pas le repas. Les repas ont en plus leur propre version. Une exception annule toute la transaction, y compris les mises à jour de portions.

Une révision globale privilégie la détection des conflits, même si deux modifications concernent des objets différents. Le document complet est relu à chaque écriture. C’est adapté au volume personnel initial. Pour de grands historiques, prévoir des lectures paginées et des révisions par ressource avant d’élargir le public.

