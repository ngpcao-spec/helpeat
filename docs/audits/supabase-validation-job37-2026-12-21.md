# HOME Reviews et Helpeat — Validation du rattrapage autonome du job 37

Le 21 décembre 2026, le rattrapage autonome a été activé sous le nom `home-reviews-targeted-corpus-repair-v1`. Le balayage complet reste actif toutes les six minutes avec une transaction par établissement. Le job 53 conserve sa cadence de six minutes. Les heures du rapport sont en heure du Vietnam, UTC+7. [Rapport de référence d75fdbf](https://github.com/ngpcao-spec/helpeat/commit/d75fdbf50f1bfb9fa96f532625c7f4cdcb0960df)

## Incident JEV du 21 décembre à 10 h 27

Le verrou consultatif de corpus détenu par le balayage complet du job 37 a bloqué `private.guard_review_reload_generation`, appelé par `jev_shared_normalize_auto`. PostgreSQL a annulé la normalisation avec `57014` à 10 h 27 min 17,946 s. Le job 37 s'est terminé à 10 h 27 min 18,159 s. Le passage du job 53 de 10 h 26 était terminé. Le lot est toujours bloqué en `auto_prepare` avec `JEV_SHARED_NORMALIZE_AUTO_FAILED` et zéro tâche fournisseur. [Rapport initial et preuves](https://github.com/ngpcao-spec/helpeat/blob/d75fdbf50f1bfb9fa96f532625c7f4cdcb0960df/docs/audits/supabase-jobs-37-53-2026-12-21.md)

## Correctif activé

Les 17 déclencheurs différés cernent les états de corpus, compteurs, traductions FR et VI, sources de rapport, publications et changements de politique. Ils mettent les anomalies en file par établissement. Une nouvelle anomalie peut avancer l'échéance d'une entrée réservée. Le consommateur vérifie la réservation au moment de la clôture pour préserver un signal arrivé durant la réparation. Au démarrage, un passage unique recense les anomalies déjà présentes.

Le consommateur sort dès que sa sélection de la file ne renvoie aucune entrée. Il traite jusqu'à 20 établissements, valide les verrous et les réservations établissement par établissement, et vérifie deux fois la disponibilité du verrou de corpus sans attendre. Chaque réservation expirera en cas d'interruption. La transaction de réparation est plafonnée à 1,5 s et les verrous relationnels à 300 ms côté maintenance. Les délais SQL de l'application restent à 8 s. Le balayage complet utilise les mêmes transactions courtes, conserve le parcours de tous les établissements admissibles et la rétention actuelle du journal. [Documentation de PostgreSQL 17 sur les délais de transaction](https://www.postgresql.org/docs/17/runtime-config-client.html#GUC-TRANSACTION-TIMEOUT)

Le code d'import et la règle des 150 derniers avis ont été conservés. Les mises à jour de corpus déjà garanties par l'import synchrone ne déclenchent pas de capture redondante. Les signaux provenant des sources de rapports suivent leurs propres déclencheurs. Le correctif est interne à PostgreSQL et n'introduit aucun appel fournisseur.

## Rejeu isolé avec la version déployée

Les **neuf contrôles avant le déploiement** ont réussi. Un dixième contrôle réalisé ensuite sur le même SQL a vérifié la concurrence avec la RPC d'import. Les résultats ci-dessous proviennent du passage final sur PostgreSQL isolé. Le scénario reproduit le garde SQL JEV de production et ses deux délais de 8 s, avec vingt établissements synthétiques et un retard de 500 ms volontaire à chaque réparation. Aucun appel fournisseur réel. Les durées de verrou correspondent à l'intervalle entre le marqueur placé dans la section verrouillée et la validation de sa transaction.

| Scénario | Validations pour 20 établissements | Plus long intervalle sous verrou | Résultat JEV |
| --- | ---: | ---: | --- |
| Balayage historique | 1 | 10,230 s | Abandon `57014` après 8,086 s |
| Rattrapage autonome | 20 | 522,5 ms | Réussi en 418 ms pendant le lot |
| Balayage complet avec transactions courtes | 20 | 523,6 ms | Réussi en 315 ms pendant le balayage |

- **JEV détient déjà le verrou.** Le consommateur et le balayage laissent passer JEV. L'événement en attente est repris après libération.
- **Interruption.** Un retard synthétique de 3 s déclenche la limite de transaction à 1,5 s. JEV réussit en 1,373 s. L'événement reste en file et un autre établissement avance au passage suivant.
- **Arrivée d'un deuxième signal.** L'événement est enregistré en 98 ms pendant la réparation en cours. Une entrée reste après le premier passage et est résolue au passage suivant.
- **Import.** Un import de 151 avis sur le corpus en cours de réparation réussit en 765 ms et conserve immédiatement les 150 derniers avis. Sur six paires d'imports identiques en alternance, la médiane est de 348,4 ms sans les nouveaux déclencheurs et de 350,8 ms avec eux. Aucun appel du déclencheur de capture ni écriture dans la file sur ces 12 imports synchrones. La mesure en production dépend de l'observation d'imports ordinaires.
- **Retour arrière.** Le rejeu restaure la commande Cron précédente, retire les déclencheurs ajoutés et conserve les événements en attente.

## Contrôles en production

La migration `20261221073951_home_reviews_job37_autonomous_short_transactions` a été appliquée à 14 h 39 min 51 s. PostgreSQL 17.6 et pg_cron 1.6.4 ont exécuté les procédures via leurs commandes Cron natives. Les 17 déclencheurs sont actifs. Les procédures de maintenance restent privées.

| Traitement | Horaire Cron GMT | Résultat observé |
| --- | --- | --- |
| Balayage complet 37 | `3-59/6 * * * *` | Premier passage à 14 h 45, 12,758 s, 244 établissements visités sur 244, zéro verrou occupé ou réparation reportée |
| Consommateur autonome 56 | `4-59/6 * * * *` | Passages à 14 h 40 et 14 h 46, 23,4 et 64,2 ms, file vide les deux fois |
| Nettoyage JEV 53 | `2-59/6 * * * *` | 21 passages réussis sur 21 depuis 12 h 40 |

Sur les deux passages à vide, `pg_stat_statements` comptabilise 73,960 ms d'exécution SQL au total, 960 blocs trouvés dans le cache partagé, zéro lecture de blocs, zéro bloc temporaire écrit et zéro WAL attribué au consommateur. Ces compteurs mesurent les passages sans réparation. La file est restée vide et le contrôle d'activité a recensé zéro session en attente de verrou. Le coût d'un passage avec des réparations à traiter reste à mesurer en production.

Le balayage historique a réussi 20 passages sur 20 entre 12 h 40 et le déploiement, avec une médiane de 11,859 s et un maximum de 34,889 s. Le nouveau balayage a un seul passage observé. La comparaison du verrouillage repose sur le rejeu contrôlé du même lot de 20.

Aucun événement naturel de réparation ni nouvel import ou synchronisation n'a été observé après le déploiement dans la fenêtre vérifiée. La réparation autonome de bout en bout et son coût avec une file non vide restent à constater en production. Le rejeu isolé vérifie ces chemins avec leurs fonctions SQL réelles. Aucune anomalie artificielle n'a été introduite.

Les réglages et les commandes des jobs 7, 8, 9, 36, 38, 49, 51, 53 et 55 correspondent aux empreintes précédentes. Les autres jobs surveillés ont terminé 34 passages sur 34 sans échec. Les règles d'E Medium, Daily, HOME AI, des rapports et des notifications restent en vigueur. Le lot de 10 h 27 n'a pas été relancé. Aucun appel IA payant ni test de charge. La dernière réinitialisation de `pg_stat_statements` reste le 15 décembre à 08 h 15 min 19 s.

## Qualification du job 53

Les contrôles ordinaires du 21 décembre, de 12 h 40 à 14 h 46, n'ont relevé aucun nouveau lot JEV, bail actif, reçu fournisseur ou réemploi démontré. 79 liens vers un résultat prêt sont toujours actifs. Le relevé précédent documente trois chevauchements avec des baux actifs et la conservation des trois reçus, durant des fenêtres où les lots n'atteignaient pas leur échéance. La réutilisation réelle par un nouveau consommateur et la protection d'un lot arrivant à expiration sous bail restent à observer. [Mesures JEV du rapport précédent](https://github.com/ngpcao-spec/helpeat/blob/d75fdbf50f1bfb9fa96f532625c7f4cdcb0960df/docs/audits/supabase-jobs-37-53-2026-12-21.md#job-53--traitements-ordinaires-observés)

## Retour arrière et suite

Le retour arrière testé désactive le consommateur 56, restaure la commande historique du job 37 à son horaire actuel et retire les déclencheurs et procédures ajoutés. La file et ses événements sont conservés. Son application doit être effectuée hors d'un passage actif pour éviter d'attendre les verrous de DDL.

Le balayage complet et le nettoyage JEV restent programmés toutes les six minutes. Le passage aux horaires quotidiens de 03 h 20 et 04 h 00 dépend des observations fonctionnelles indiquées ci-dessus et d'une validation séparée.

- [Migration SQL appliquée](./supabase-validation-job37/job37-deploiement.sql)
- [SQL de retour arrière](./supabase-validation-job37/job37-rollback.sql)
- [Résultats du rejeu isolé](./supabase-validation-job37/rejeu-verrous-job37.json)
- [Mesures de production et empreintes Cron](./supabase-validation-job37/mesures-production-job37.json)
