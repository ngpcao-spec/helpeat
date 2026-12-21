# HOME Reviews et Helpeat — Pilote quotidien du job 37

**Pilote en cours.** Le job 37 est passé à `20 20 * * *` le **21 décembre 2026 à 15 h 03 min 51 s**, heure du Vietnam. La fenêtre se termine le **22 décembre à 15 h 03 min 51 s**. Le premier balayage quotidien est prévu le **22 décembre à 03 h 20** au Vietnam, soit le 21 décembre à 20 h 20 GMT. À la clôture du pilote, le retour à six minutes est prévu pendant l’examen du bilan. [Rapport de référence 34daebad](https://github.com/ngpcao-spec/helpeat/blob/34daebad5df4a265be2af814ffbd379831a7c1af/docs/audits/supabase-validation-job37-2026-12-21.md) · [Documentation Supabase Cron](https://supabase.com/docs/guides/cron/quickstart)

## Contrôles avant activation

| Contrôle | Résultat |
| --- | --- |
| Capture et consommateur [du déploiement précédent](./supabase-validation-job37-2026-12-21.md) | 17 déclencheurs actifs. Quatre passages naturels du job 56 réussis avant activation. Les journaux disponibles montrent une file vide. |
| Rétention | 244 établissements et 28 030 avis lus en base, maximum de 150 par établissement. Aucun écart entre l’effectif réel et l’état du corpus. Politique `latest_reviews_150_v1` active. |
| Anomalies | Aucune entrée en file, aucun signal de réparation sans entrée et aucune empreinte de source active divergente. |
| Verrouillage | Procédures conformes aux empreintes du déploiement précédent. Le délai des transactions de maintenance reste de 1,5 s. Les contrôles JEV et import emploient le SQL existant. |
| Retour arrière | Trois tests dans PostgreSQL isolé avec un registre Cron simulé. L’horaire initial est restauré, les autres lignes sont préservées et la commande refuse une révision imprévue du job 37. |

Le balayage de **14 h 57** a été interrompu avec le SQLSTATE `25P04` après **4,606 s**. La transaction s’est terminée sur sa limite de durée pendant `retained_review_ids`. Le relevé identifie le backend Cron et la pile SQL, sans établir de verrou bloquant. Le job 56 de **14 h 58** a réussi. Le balayage naturel suivant, à **15 h 03**, a visité **244 établissements sur 244** en **12,488 s**, sans établissement verrouillé ni réparation reportée. La file était vide après ce passage. Cet incident est antérieur au changement d’horaire.

Au relevé du tableau de bord de **15 h 02**, le CPU affichait **11 %** et le solde Disk I/O **70 %**. Les compteurs PostgreSQL d’exécution, de blocs, de WAL et d’écritures temporaires sont enregistrés dans le [JSON de lancement](./supabase-pilote-job37/lancement.json). Le relevé proche du départ a été pris à **15 h 04 min 52 s** et inclut le premier passage à vide du job 56. [Observabilité Supabase du projet](https://supabase.com/dashboard/project/ihuztjkblywzjdruusdj/observability)

## Changement appliqué et première observation

L’audit des **40 définitions Cron** avant et après confirme que seul l’horaire du job 37 a changé. La commande du balayage, les procédures, les 17 déclencheurs, les rôles et les autres horaires ont gardé leurs empreintes. Le job 56 reste sur `4-59/6 * * * *` et le job 53 sur `2-59/6 * * * *`.

Les deux premiers passages du job 56 ont réussi à **15 h 04** et **15 h 10**, en **16,378 et 22,682 ms**, avec une file vide dans les deux cas. Le job 53 a réussi à **15 h 08** en **12,411 s**. Le contrôle de production a retrouvé zéro dépassement, zéro écart de corpus, zéro signal sans file et zéro session en attente de verrou. Aucun nouvel import ni lot JEV ordinaire n’est apparu jusqu’au relevé de 15 h 10. Le lot de 10 h 27 est resté bloqué en `auto_prepare` avec zéro tâche fournisseur. Aucun appel IA et aucun test de charge n’ont été lancés.

## Observations restant à faire pendant la fenêtre

- Vérifier le passage de **03 h 20**. Le job 53 est programmé à la même minute, avec un dernier passage comparable de **11,481 s** la veille à cet horaire. Un contrôle est programmé à **03 h 25** pour le balayage, le nettoyage JEV et la file. La fréquence du job 53 reste celle de six minutes.
- Suivre, sur l’activité ordinaire, les plafonds des corpus, les délais de file, la conservation des sources encore actives, le retrait des sources obsolètes et les résultats des imports et des analyses JEV. Lorsqu’aucun événement ne se produit, consigner le contrôle comme non observé.
- Comparer le temps SQL, les blocs modifiés, les écritures temporaires, le WAL et les relevés CPU et Disk I/O à la clôture. Les compteurs globaux couvrent tous les traitements de la base. La comparaison des procédures Cron utilise leurs propres statistiques.
- Rétablir le balayage de six minutes en cas de régression démontrée, puis vérifier qu’il s’exécute. Le suivi local horaire couvre la fenêtre de 24 h et doit publier le bilan. La décision de pérennisation vient après ce bilan.

## Reprise et fichiers

Le [retour arrière du pilote](./supabase-pilote-job37/retour-six-minutes.sql) change seulement l’horaire du job 37 vers `3-59/6 * * * *`. Le code de transactions courtes, le job 56 et sa file restent en place. Ce retour d’horaire diffère de la désinstallation complète décrite dans le rapport précédent.

- [SQL d’amorçage](./supabase-pilote-job37/activer-job37.sql)
- [Contrôles d’intégrité et de Cron](./supabase-pilote-job37/controle-pilote.sql)
- [Mesures des traitements métier](./supabase-pilote-job37/mesurer-activite.sql)
- [Mesures SQL, WAL et écritures](./supabase-pilote-job37/mesurer-charge.sql)
- [Résultat des tests de retour arrière](./supabase-pilote-job37/test-retour-pilote.json)
