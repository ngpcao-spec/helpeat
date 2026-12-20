# HOME Reviews et Helpeat — Stabilisation finale de Supabase

**20 décembre 2026, heure du Vietnam.** L’audit identifie la requête et le déclencheur actifs lors de l’échec JEV de 16 h 26. Le job 53 tournait en parallèle. La part du coût propre à la requête, des attentes et du stockage reste indéterminée. La minute 42 sépare les démarrages du job 38 de ceux des jobs 37 et 55. Son étude est détaillée ci-dessous. [Bilan de référence au commit `3b26099`](https://github.com/ngpcao-spec/helpeat/blob/3b26099a39782ce07017f3d6752db72062ab0f01/docs/audits/supabase-phase-finale-2026-12-20.md)

## Incident JEV de 16 h 26

| Heure | Trace de production |
| --- | --- |
| 16 h 21 min 08,537 s | Fin du balayage précédent du job 37. |
| 16 h 24 min 47,828 s | Début du rapport manuel, première tentative. |
| 16 h 25 min 26,054 s | Fin du job 55, après 23,183 s. |
| 16 h 26 min 04,023 s | Début du nettoyage JEV du job 53. |
| 16 h 26 min 04,317 s | Fin d’une tâche JEV avec un reçu conservé dans le registre. |
| 16 h 26 min 19,836 s | Annulation d’une lecture par identifiant de `analysis_parallel_reports` sur le même processus PostgREST. |
| 16 h 26 min 27,961 s | Réponse HTTP 500 de la RPC `jev_shared_refresh`, `PostgREST; error=57014`, 9,220 s côté passerelle. |
| 16 h 26 min 36,846 s | PostgreSQL annule la RPC à nouveau. La pile désigne l’avancement du lot manuel. |
| 16 h 26 min 37,282 s | Le rapport est marqué `JEV_SHARED_REFRESH_FAILED`. |
| 16 h 26 min 45,522 s | La procédure ordinaire de clôture a consigné le nettoyage du rapport manuel. |
| 16 h 27 min 01,040 s | Début du job 37 suivant. Il dure 41,406 s. |
| 16 h 27 min 27,938 s | Fin du job 53, après 83,916 s. |

**Instruction annulée.** L’identifiant de requête `-1787386092487482392` correspond à la requête PostgREST qui enveloppe `public.jev_shared_refresh(uuid)`. À la ligne 61, la fonction exécute `UPDATE public.analysis_jev_batch_runs SET stage='prepare_evidence' WHERE id=p_run`, après la disponibilité des résultats JEV pour le lot. Le déclencheur de ligne `recent_text_sol_attempt` est défini après insertion et après toute mise à jour de cette table. Il appelle `private.capture_retention_attempt_trigger()`, qui transmet `to_jsonb(NEW)` à `private.record_retention_attempt(text,jsonb)`. L’annulation est signalée à la ligne 2 de cette dernière fonction, à l’entrée du bloc. La pile n’identifie pas un `INSERT` ou un `ON CONFLICT` du registre comme l’opération qui a consommé le délai.

| Facteur | Ce que les preuves permettent de conclure |
| --- | --- |
| Attente de verrou | Aucun message de verrou, délai de verrou ou interblocage ne figure dans la fenêtre 16 h 24–16 h 28 pour cette requête. Les réglages lus sont `log_lock_waits=on` avec un seuil de 1 s. Le rôle PostgREST a un délai de requête et de verrou de 8 s. Le code `57014` établit l’annulation de la requête et ne ventile pas ses éventuelles attentes. |
| Coût intrinsèque | La RPC affiche **307,8 ms en moyenne**, maximum **7,229 s**, sur **1 106 exécutions SQL réussies**. Les quatre dernières réponses HTTP réussies autour de l’incident allaient de **0,990 à 6,651 s**. Une lecture simple du même processus PostgREST a aussi échoué, alors que ses 59 exécutions SQL réussies prennent **8,5 ms** en moyenne. Le suivi SQL s’arrête aux instructions de premier niveau, donc le temps du déclencheur et celui de la RPC annulée ne sont pas isolables. |
| Saturation disque | Le tableau Database indique **41 % de CPU moyen entre 16 h 24 et 16 h 28**. Les courbes d’IOPS et de débit restent indisponibles sur cette fenêtre. `track_io_timing` est désactivé. Le solde Disk I/O de **58 % sur 24 h**, relevé vers 18 h 23, ne mesure pas le solde de 16 h 26. |
| Traitement concurrent | Le job 53 recouvre l’incident. Il peut intervenir sur les analyses et consommateurs partagés et écrit le suivi des tâches expirées de nouveaux avis. Le déclencheur en échec appartient au lot manuel et la clé du registre inclut la table source. Une contention sur la même entrée de registre n’est donc pas établie. Le job 37 peut prendre le même verrou de corpus pour un établissement, mais les deux passages observés sont en dehors du créneau de l’annulation. Le job 55 s’était terminé avant les délais constatés. |

Le registre du rapport indique une seule tentative et zéro reprise de bail. Le lot détaillé de la tentative manuelle est absent après son nettoyage. Les deux reçus enregistrés autour de l’incident sont toujours attestés par le registre. Au relevé de 18 h 29, le reçu de 16 h 25 min 38,885 s correspond à **50 résultats partagés prêts**. Le reçu de 16 h 26 min 04,317 s n’a plus de résultat partagé associé dans le catalogue JEV consultable. Les traces ne permettent pas d’établir si ce dernier résultat a été matérialisé puis retiré ou si la matérialisation n’a pas abouti. Une piste ciblée est de vérifier en isolation le déclenchement du suivi SOL seulement lorsqu’un appel SOL est enregistré. La fonction actuelle sort sans écriture si le compteur d’appels vaut zéro. Le test doit couvrir la réservation, le reçu, la clôture et le résultat inconnu. Cette piste réduit un travail identifiable sans expliquer à elle seule l’incident. [Délais PostgreSQL](https://www.postgresql.org/docs/17/runtime-config-client.html) · [Journal des attentes de verrou](https://www.postgresql.org/docs/17/runtime-config-logging.html) · [Compteurs SQL](https://www.postgresql.org/docs/17/pgstatstatements.html)

## Job 53 · Expiration logique JEV

- **Retours réels vérifiés.** Depuis l’activation de 13 h 07, le registre contient cinq reçus distincts, chacun lié à une réservation. Le lot de nouveaux avis de **18 h 07** a conservé le reçu et son état terminé. Les identifiants de requête du fournisseur sont absents sur ces cinq entrées. La vérification des doublons porte sur les compteurs de réservation et les reçus enregistrés.
- **Bail et nettoyage.** Une réservation réelle a eu lieu à **16 h 25 min 52,453 s**. La fonction de réservation attribue un bail de **150 s**. Le job 53 a commencé à **16 h 26 min 04,023 s**. Le reçu de la tâche est daté de **16 h 26 min 04,317 s**, soit environ **294 ms** après le démarrage du nettoyage. La tâche a conservé une seule réservation. Cette chronologie recoupe un retour pendant la fenêtre du bail. La tâche détaillée a ensuite été retirée par la clôture normale du rapport. Aucun bail encore actif n’était visible au relevé suivant.
- **Réutilisation réelle en attente.** Le relevé de 18 h 34 montre **109 liens consommateurs actifs**, dont **100 prêts** et **3 liens créés sur un parcours récent**. Il n’a retrouvé aucune preuve qu’un nouveau consommateur ait utilisé un résultat prêt avant sa demande. Les contrôles isolés et les lectures précédentes couvrent les candidats valides et le refus d’un orphelin. Ils ne remplacent pas la trace d’une réutilisation réelle.

La fréquence reste **six minutes**. Le passage à **04 h 00** reste conditionné à la trace d’une réutilisation réelle et, pour couvrir la purge de bout en bout, à la présence de la tâche et de son bail pendant un passage ordinaire puis à l’enregistrement de son reçu. Le marqueur idempotent doit rester à une seule réservation.

## Job 37 · Rattrapage ciblé et règle des 150

La politique `latest_reviews_150_v1` est active avec un plafond de **150 avis** et les imports autorisés. Le parcours de synchronisation passe par `ingest_recent_reviews`. Les modifications ordinaires d’avis passent aussi par le déclencheur synchrone `recent_text_refresh`. Le relevé de production n’a trouvé **aucun corpus au-delà de 150**. La définition du traitement de rétention précédemment contrôlée a gardé son empreinte.

Le balayage appelle l’observateur. Il peut alimenter la file à partir d’un état manquant, d’une dérive de compteur, d’une source périmée ou d’une source remplacée. L’inspection du code SQL actif montre que le point d’entrée d’ajout administratif n’est relié à aucun appel métier ordinaire. Le consommateur `private.run_review_corpus_repairs(integer)` reste accessible au propriétaire de la base. Aucun job Cron ne l’appelle. Les **29 passages tracés jusqu’à 18 h 33** n’ont ajouté, confirmé ou reporté aucun événement. Le relevé de 18 h 23 n’a trouvé ni signal restant, ni source marquée périmée, ni retrait durable attribuable au pilote.

Le rejeu de référence a vérifié le signal de source remplacée, la conservation d’une source protégée et sa reprise après libération. En production, la procédure de retrait vérifie les baux. Pour passer à **03 h 20**, il faut relier les changements hors import à une alimentation de file indépendante du balayage, qualifier le consommateur autonome et observer une vraie source obsolète reportée puis retirée. Le balayage reste **toutes les six minutes**.

## Job 38 · Nettoyage Cron

Les deux dépassements de référence ont la même origine SQL. PostgreSQL annule `private.purge_cron_job_run_details(10000)` à la ligne 10, dans l’instruction qui matérialise les lignes du journal, calcule les quotas, trie les candidats, puis verrouille et supprime les lots. Le journal de l’annulation ne distingue pas l’étape précise du CTE. Une exclusion de ligne verrouillée est prévue par `SKIP LOCKED`. Le verrou anti-exécution simultanée du job est non bloquant. Le délai SQL est de **30 s** et le délai de verrou de **2 s**.

| Passage | Job 37 en parallèle | Job 55 en parallèle | Job 38 |
| --- | ---: | ---: | --- |
| 15 h 33 | 34,143 s | 12,075 s | Délai SQL en 30,605 s |
| 16 h 33 | 18,368 s | 10,338 s | 1 103 reçus supprimés en 1,136 s, zéro éligible restant |
| 17 h 33 | 21,323 s | 31,477 s | Délai SQL en 30,418 s |

Les deux échecs et le succès de 16 h 33 ont eu lieu pendant des traitements concurrents. Le succès a rattrapé le volume dû avec les mêmes règles. Sur les **26 passages entre le 19 décembre à 16 h 33 et le 20 décembre à 17 h 33**, **6** ont dépassé le délai SQL et **5** ont dépassé le délai de démarrage Cron. La requête parcourt l’ensemble du journal pour établir les compteurs avant de borner les suppressions. Le relevé estimait **81 026 lignes vivantes et 14 989 lignes mortes** dans le journal, avec un unique index sur `runid`. Sur **110 requêtes réussies** depuis le 15 décembre, le temps SQL moyen était de **12,888 s**. Le changement d’horaire vise la concurrence. Le coût de balayage subsiste.

Le passage **naturel de 18 h 33** a rattrapé **1 110 reçus en 6,994 s**, dont 1 109 succès et un échec, avec zéro ligne éligible restante. Le journal confirme la conservation de deux passages anciens non terminés. Le job 37 a duré 10,412 s et le 55 a duré 0,078 s sur le même créneau.

### Étude de la minute 42

L’inventaire des **20 jobs actifs** et les six heures complètes de **12 h 00 à 18 h 00** confirment que le job 37 démarre aux minutes 39 et 45, le 55 aux minutes 41 et 43, et le 53 aux minutes 38 et 44. Dans les six fenêtres, aucun de leurs passages précédents n’a débordé sur la minute 42. Leurs maxima respectifs avant 42 étaient **9,818 s**, **0,118 s** pour le passage du 55 à 41, et **12,977 s** pour le 53 à 38.

À **42**, les sept jobs à la minute sont présents, ainsi que le **job 8 d’import initial** et le **job 36 de récupération JEV**. Le maximum SQL des six passages concernés était respectivement **100 ms** et **110 ms**. Le job 8 a placé six appels Edge en file. Les lignes métier ne montrent aucun import initial actif dans les six minutes 42 observées. Le job 52 de rattrapage du nettoyage manuel, lancé à 41, a duré au plus **91 ms** dans la fenêtre. Le travail asynchrone et un futur import réel peuvent augmenter le recouvrement.

La minute 42 est le créneau étudié pour espacer les trois démarrages. Le job 38 continue à **33** dans cette intervention de qualification. Le changement isolé, lorsqu’il est appliqué, est `cron.alter_job(38, schedule => '42 * * * *')`. Le retour consiste à remettre `33 * * * *` via la même fonction. Un changement de cadence garde le même job et les mêmes règles de rétention. Les seuils d’âge sont de sept jours pour les succès et de trente jours pour les échecs, avec plafonds respectifs de 95 000 et 5 000 lignes terminales. Les passages non terminés sont préservés. Vérifier le premier passage naturel et comparer des volumes de purge et d’import proches. [Planification Supabase Cron](https://supabase.com/docs/guides/cron)

## État final

| Job | Cadence active | Décision |
| --- | --- | --- |
| 7 et 9 | 1 min | Contrôles SQL d’éligibilité en place |
| 36 | 6 min pour les rapports manuels et 30 min pour la récupération des nouveaux avis | Déclenchement immédiat conservé |
| 37 | 6 min | Autonomie de la réparation hors import à qualifier |
| 38 | Toutes les heures à la minute 33 | Minute 42 étudiée |
| 53 | 6 min | Réutilisation réelle et preuve de bout en bout à compléter |
| 55 | 2 min | Lots de 16 dans une instruction SQL |

Au relevé final de **18 h 34**, les files de rattrapage du 37 et d’import ne signalaient aucun travail actif, aucun établissement ne dépassait 150 avis et aucune attente de verrou n’était visible. Le Cron travaille en GMT. Les horaires quotidiens cibles au Vietnam correspondent à **20 h 20 GMT** pour le 37 et **21 h 00 GMT** pour le 53, la veille de la date locale.

Les commandes et cadences des jobs **7, 9, 36 et 55**, ainsi que les commandes des notifications et de la préparation Daily, correspondent aux empreintes du rapport de référence. L’intervention est restée en lecture seule sur Supabase. Aucun rapport relancé, appel IA ajouté, test de charge, nouvel index ou changement du délai SQL. Les compteurs `pg_stat_statements` conservent leur réinitialisation du **15 décembre à 08 h 15 min 19 s**.
