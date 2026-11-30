# Notifications des repas Helpeat

L’installation garde son abonnement Web Push et le compte garde un interrupteur général et trois horaires. Les réglages initiaux sont 06:00, 10:00 et 16:30, heure du Vietnam. L’invitation s’affiche après une connexion authentifiée à Helpeat. Une autorisation Google ne crée aucun abonnement Web Push.

Le worker `helpeat-meal-notifications` réserve les envois avec une contrainte unique par compte, installation, date et repas. Une réservation reste définitive en cas de résultat incertain. Le worker vérifie à nouveau le réglage, l’horaire et l’absence de confirmation juste avant l’envoi. Les résultats de livraison sont conservés sept jours. Les clés de navigateur restent dans le schéma privé et les secrets VAPID dans les secrets des Edge Functions.

Le job Cron s’exécute chaque minute. Les trois index partiels limitent la recherche aux horaires dus lors des dix dernières minutes. Cron invoque le worker uniquement s’il existe un rappel à traiter. La limite de 60 réservations par appel protège le projet partagé et la fenêtre de dix minutes permet de répartir un pic sur plusieurs exécutions. Les erreurs incertaines peuvent faire manquer un rappel si le worker s’arrête après réservation. Cette réserve empêche un deuxième envoi.

Le worker ne contacte que Supabase et les fournisseurs Web Push autorisés. Un clic ouvre la PWA, reprend le repas concerné tant qu’il est pertinent et réutilise le cache des recommandations. Les horaires par défaut suivent les fins de créneau existantes. Un rappel personnalisé envoyé après la fin habituelle garde son repas pendant 90 minutes, jusqu’au changement de date au plus tard.

## Validation sur iPhone ou iPad

1. Ouvrir [Helpeat](https://ngpcao-spec.github.io/helpeat/) dans Safari sur iOS ou iPadOS 16.4 ou ultérieur.
2. Toucher **Partager**, puis **Sur l’écran d’accueil**. Ouvrir Helpeat depuis son icône.
3. Se connecter avec un des deux comptes Google autorisés pour les tests Helpeat.
4. Toucher **Activer les notifications** dans l’invitation ou dans **Mon compte → Notifications des repas**, puis **Autoriser** dans la fenêtre iOS.
5. Dans **Mon compte → Notifications des repas**, toucher **Envoyer une notification de test**. Verrouiller aussitôt l’iPhone. Vérifier que la notification HELPEAT apparaît sur l’écran verrouillé ou dans le centre de notifications.
6. Toucher la notification. Vérifier l’ouverture de la PWA sur l’accueil et la présence de la session. Refaire le test après une minute si le premier envoi est arrivé avant le verrouillage.

Une acceptation par le fournisseur Web Push est distincte de l’affichage sur un appareil. Les modes de concentration et les réglages de notifications iOS influent sur la réception visible.

## Mise en service et pause

Après confirmation du premier test réel, activer ensemble la configuration et le job dans une transaction.

```sql
begin;
update private.helpeat_push_runtime set enabled = true where singleton;
select cron.alter_job(jobid, active := true)
  from cron.job where jobname = 'helpeat-meal-notifications';
commit;
```

Pour suspendre les envois automatiques, conserver les abonnements et les horaires en inversant les deux valeurs.

```sql
begin;
update private.helpeat_push_runtime set enabled = false where singleton;
select cron.alter_job(jobid, active := false)
  from cron.job where jobname = 'helpeat-meal-notifications';
commit;
```

Le bouton de test est réservé aux comptes de `private.helpeat_push_test_accounts`. Pour le retirer après validation, effacer les entrées de cette liste de test. Cron et l’Edge Function partagent une clé de signature stockée dans Vault et dans les secrets Edge. La file HTTP reçoit une signature valable 90 secondes. Postgres accepte chaque horodatage une seule fois. Conserver la paire VAPID pendant les mises à jour afin que les abonnements existants restent utilisables.
