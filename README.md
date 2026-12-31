# Dayblock

Application web personnelle pour organiser un emploi du temps gamifié.

## Étape 1 — Base

Cette étape contient uniquement :

- la structure HTML ;
- la navigation responsive ;
- les écrans provisoires “Aujourd'hui”, “Semaine”, “Progression” et “Réglages” ;
- le thème sombre initial ;
- la préparation minimale du déploiement Vercel.

Les données, Supabase, les cours, les notifications, le hors ligne et la PWA ne sont pas encore implémentés.

## Étape 2 — Planning

Cette étape ajoute :

- la création, modification, duplication et suppression de blocs ;
- les répétitions par semaine type ou par date unique ;
- les exceptions pouvant modifier ou supprimer un bloc pour un jour précis ;
- une grille hebdomadaire responsive ;
- le déplacement par glisser-déposer sur PC et appui long sur mobile ;
- le stockage local dans le navigateur ;
- l'affichage des blocs du jour.

Les données ne sont pas encore synchronisées avec Supabase.

## Étape 4 — Cours

Cette étape ajoute :

- l'API `/api/courses`, qui lit l'iCal Pronote côté serveur ;
- un cache d'une heure dans Supabase ;
- l'affichage des cours en lecture seule ;
- la détection des conflits avec les blocs locaux ;
- la proposition du prochain créneau libre.

Variables d'environnement Vercel à configurer :

- `SUPABASE_URL` ;
- `SUPABASE_ANON_KEY` ;
- `SUPABASE_SERVICE_ROLE_KEY` ;
- `ICAL_URL`.

Exécuter à nouveau [supabase/schema.sql](./supabase/schema.sql) pour créer `courses_cache`.

## Étape 5 — XP

Cette étape ajoute :

- les états À faire, Fait, Partiel et Passé ;
- la validation des tâches dans leur fenêtre horaire ;
- l'annulation d'une validation ;
- le report vers un créneau libre ;
- l'XP, les niveaux, la série et les statistiques par catégorie ;
- une animation de validation ;
- la table Supabase `completions`.

Les valeurs XP sont centralisées dans [gamification-config.js](./gamification-config.js).

## Étape 6 — PWA et notifications

Cette étape ajoute :

- le manifeste et les icônes PWA ;
- un service worker pour consulter le planning hors ligne ;
- la file locale des validations hors ligne ;
- les notifications Web Push au début des tâches ;
- un cron Supabase toutes les minutes ;
- une seule notification par tâche et par jour.

Variables d'environnement Vercel à ajouter :

- `VAPID_PUBLIC_KEY` ;
- `VAPID_PRIVATE_KEY` ;
- `CRON_SECRET`.

Exécuter à nouveau [supabase/schema.sql](./supabase/schema.sql) pour créer `push_subscriptions`,
`notification_log` et `settings`.

Pour planifier les notifications toutes les minutes dans Supabase :

1. Activer l'extension `pg_cron` dans Supabase.
2. Activer l'extension `pg_net`.
3. Exécuter dans SQL Editor, en remplaçant l'URL Vercel et le secret :

```sql
select cron.schedule(
  'dayblock-notify-every-minute',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://VOTRE-PROJET.vercel.app/api/notify',
    headers := jsonb_build_object(
      'Authorization',
      'Bearer VOTRE_CRON_SECRET'
    )
  );
  $$
);
```

## Étape 3 — Synchronisation

Cette étape ajoute :

- la connexion par e-mail et mot de passe ;
- la synchronisation des blocs et exceptions avec Supabase ;
- les règles RLS limitant les données au compte connecté ;
- le stockage local conservé comme copie de secours ;
- un indicateur de synchronisation.

Avant le déploiement, exécuter [supabase/schema.sql](./supabase/schema.sql) dans l'éditeur SQL Supabase.
Créer ensuite uniquement le compte `clemv490@gmail.com` dans Authentication.
Désactiver les inscriptions publiques dans Supabase.

## Tester localement

Depuis ce dossier, lancer :

```powershell
python -m http.server 8000
```

Puis ouvrir <http://localhost:8000>.

## Déployer sur Vercel

1. Créer un dépôt GitHub vide pour ce projet.
2. Ajouter ce dossier au dépôt et pousser la branche principale.
3. Importer ce dépôt depuis le tableau de bord Vercel.
4. Conserver les paramètres statiques sans commande de build.
5. Déployer.

Aucune variable d'environnement n'est nécessaire à cette étape.
