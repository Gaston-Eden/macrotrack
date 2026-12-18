# Mise en production et transfert du journal

## Publication

1. Sur un projet Supabase vide, appliquer dans l’ordre les fichiers de `supabase/migrations/`. Vérifier l’historique avant toute réexécution. Activer la confirmation des adresses e-mail. Garder `mt_internal` hors des schémas exposés par la Data API.
2. Relier le dépôt GitHub à Vercel, branche de production `main`. Les contrôles GitHub Actions couvrent compilation, analyse statique, PostgreSQL embarqué et parcours Chromium. Exiger leur réussite avant fusion. Sur Vercel, activer les contrôles de déploiement quand ils sont disponibles.
3. En production, renseigner uniquement `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY` avec le domaine HTTPS du projet et la clé publiable. Le dépôt ne contient aucune valeur de production. Les prévisualisations sans variables démarrent en démonstration isolée. Elles ne doivent jamais reprendre les données réelles.
4. Dans Supabase Auth, définir le domaine HTTPS de production dans Site URL et autoriser la redirection vers sa racine. Vérifier les envois de confirmation et de récupération. Configurer un expéditeur SMTP adapté avant d’accueillir des comptes externes. Tester une connexion, une déconnexion, le maintien de la session sur iPhone et un chargement depuis un autre appareil.

## Première connexion après transfert

Une sauvegarde D1 validée peut être placée par l’administrateur dans la table privée `mt_internal.pending_imports`. La clé correspond au SHA-256 de l’adresse de destination sans espaces périphériques et en minuscules. Le contenu est le journal normalisé produit par `parseBackup`. Ne jamais placer un fichier personnel dans le dépôt, une migration SQL, les journaux CI ou le site public.

Après confirmation de l’adresse, la première lecture vérifie l’utilisateur connecté dans Supabase Auth. Le serveur retire le dépôt, insère les lignes, reconstruit les anciennes fiches archivées et compare toutes les données dans une transaction. Une erreur annule tout, y compris le retrait. Une autre adresse ne donne aucun accès au dépôt. Le changement de fournisseur ne reprend pas les mots de passe ni les sessions.

## Export et récupération

Dans Profil → Sauvegardes, exporter le journal JSON et conserver le fichier dans un espace privé chiffré. L’export est manuel. Le fichier contient les données personnelles en clair. Il ne comprend aucun identifiant de session. Seuls les comptes vides acceptent une restauration, et l’import du même contenu est idempotent.

L’écran accepte un export `macrotrack-v1` ou un instantané `macrotrack-d1-v1` contenant les tableaux `profiles` et `journal_records`. Le lecteur refuse de fusionner plusieurs journaux. Les ID d’origine servent à vérifier les correspondances, pas à choisir le compte destinataire. Une sauvegarde de démonstration ne doit jamais être utilisée comme journal réel.

Pour tester une sauvegarde dans PostgreSQL embarqué, définir `MT_VERIFY_FILE` sur son chemin hors dépôt, puis lancer `npm test` en local. Sans cette variable, la CI emploie exclusivement des données de test. Vérifier la révision, le fuseau, les entrées, les montants, les valeurs inconnues, les dates de consentement et les totaux de chaque jour.

## Bascule et retour arrière

Suspendre les saisies sur la source pendant la copie finale. Vérifier que la révision D1 est restée identique au début et à la fin de la lecture, puis comparer la relecture Supabase. Si elle a changé, exporter les modifications avant d’ouvrir la destination. Ne jamais écraser un journal utilisé. Les deux applications ne se synchronisent pas.

Après la première connexion, vérifier l’historique et installer la nouvelle adresse depuis Safari. Conserver l’ancienne adresse en lecture seule par convention jusqu’à validation. En cas d’écart, suspendre les saisies, conserver les deux exports et rapprocher les modifications. Un retour à un déploiement Vercel antérieur ne restaure pas la base.
