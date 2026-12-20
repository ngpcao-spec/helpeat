# HOME Reviews / Helpeat — Principales sources de saturation Supabase

**Audit du 20 décembre 2026, heure du Vietnam.** Les dix requêtes les plus coûteuses représentent **76,86 % du temps SQL mesuré**. Les jobs **53, 37 et 55** en représentent **49,68 %**. Le nettoyage JEV et le contrôle des corpus dominent le relevé récent. Le catalogue Helpeat domine les écritures temporaires historiques.

## Périmètre des mesures

La dernière réinitialisation de `pg_stat_statements` date du **15 décembre 2026 à 08 h 15 min 19 s**. Le classement s’arrête au relevé du **20 décembre à 11 h 41 min 03 s**. Les parts sont calculées sur **51 426,45 s** de temps SQL cumulé, toutes les requêtes suivies confondues. Certaines requêtes sont apparues après la réinitialisation. Les observations de passages à vide proviennent d’échantillons distincts, datés du 20 décembre ou de l’audit V2.

Les blocs font 8 Kio. Les lectures sont comptées hors du cache PostgreSQL et les écritures sont celles comptabilisées par la requête. Les colonnes ne mesurent pas directement les IOPS du périphérique. Le temps SQL inclut les attentes. Le suivi des temps d’I/O était désactivé. [Documentation PostgreSQL](https://www.postgresql.org/docs/17/pgstatstatements.html)

## Les dix requêtes les plus coûteuses

| # | Requête et rôle métier | Appels | Moyenne | Cumul (s) | Part SQL | Blocs lus / écrits |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | `cleanup_shared_jev()` · nettoyage physique JEV, job 53 | 1 178 | 10,037 s | 11 823,43 | 22,99 % | 6 068 / 0 |
| 2 | `maintain_recent_review_corpora()` · contrôle des 150 avis et retrait des sources obsolètes, job 37 | 582 | 12,222 s | 7 112,93 | 13,83 % | 340 / 3 178 |
| 3 | `helpeat_common_tick()` · catalogue commun Helpeat, job 55 | 3 520 | 1,878 s | 6 610,81 | 12,85 % | 43 261 / 5 058, temp. 737 005 / 574 336 |
| 4 | `realtime.list_changes()` · lecture des changements pour Supabase Realtime | 253 845 | 16,95 ms | 4 301,81 | 8,36 % | 68 / 0 |
| 5 | `net.http_post()` · déclenchements HTTP de plusieurs jobs | 17 125 | 127,88 ms | 2 189,95 | 4,26 % | 65 / 687 |
| 6 | `helpeat_daily_prep_tick()` · précalcul Daily et rétention technique, job 51 | 7 139 | 269,37 ms | 1 923,03 | 3,74 % | 159 / 0 |
| 7 | `helpeat_push_tick()` · rappels de repas, job 49 | 7 140 | 253,54 ms | 1 810,24 | 3,52 % | 124 / 1 |
| 8 | `INSERT INTO cron.job_run_details` · reçus d’exécution pg_cron | 64 835 | 22,19 ms | 1 438,93 | 2,80 % | 838 / 0 |
| 9 | `purge_cron_job_run_details()` · purge des reçus terminaux, job 38 | 106 | 13,018 s | 1 379,86 | 2,68 % | 34 486 / 2 |
| 10 | `commit_incremental_review_sync()` · enregistrement des avis et clôture de l’import, parcours du job 7 | 653 | 1,430 s | 933,93 | 1,82 % | 53 533 / 3 072, temp. 695 / 695 |

## Travail à vide, verrouillages et options

1. **Job 53.** Deux passages sur deux sans modification mesurée pendant le relevé court, pour **21,46 s** cumulées. Le total historique des passages à vide reste indéterminé. Les reçus historiques montrent des délais SQL sans conflit de verrou attribué. L’expiration logique suivie d’une purge quotidienne pourrait retirer **environ 40 min SQL par jour** au rythme observé, avant le coût des contrôles déplacés. La validation doit couvrir la réutilisation de résultats orphelins, les consommateurs actifs et les baux.

2. **Job 37.** Le total des passages à vide reste indéterminé. Le garde V2 a stoppé les réécritures observées de publications déjà périmées. Trois balayages ont encore occasionné **645 mises à jour** de suivi des corpus. Le parcours prend des verrous par établissement et l’historique comporte des délais SQL. Espacer le balayage complet pourrait retirer **près de 49 min SQL par jour** au rythme historique. Un rattrapage hors import pourrait alors attendre presque 24 h.

3. **Job 55.** Cinq passages du relevé court ont été effectués sans bloc modifié, écriture ni WAL. Le nombre historique de passages à vide reste indéterminé. L’audit de référence attribue **4 délais de verrou et 3 interblocages** à ce job. Le correctif local permet de publier les rapports sains lorsqu’une entrée en erreur est verrouillée. Le gain de fiabilité est démontré en local. Le gain disque reste à mesurer sur les réconciliations lourdes. La dernière version valide du catalogue et la reprise des entrées doivent être préservées.

4. **Realtime.** Les lectures sans changement utile et les conflits de verrou par requête ne sont pas dénombrés. Les deux slots observés retenaient très peu de WAL. Vérifier les abonnements redondants pourrait réduire le polling. Le gain reste indéterminé et le risque porte sur la fraîcheur des écrans abonnés.

5. **Déclenchements pg_net.** Le nombre d’appels sans travail utile et les conflits par job sont indéterminés pour cette requête mutualisée. Des reçus HTTP distincts montrent **285 réponses sans réclamation sur 356** pour le worker de synchronisation et **356 sur 368** pour celui des rapports historiques. Vérifier le travail dû avant de réveiller un worker pourrait réduire les appels. La reprise après expiration des baux doit être préservée pour éviter de retarder un import ou un rapport.

6. **Préparation Daily.** Les **120 succès Cron** du relevé ne distinguent pas précalcul, purge et contrôle sans effet. Aucun conflit de verrou n’a été attribué à cette requête dans l’archive. Mesurer séparément les créneaux dus et les purges permettrait d’estimer le travail évitable. Le gain est indéterminé et le précalcul doit rester disponible à l’heure du repas.

7. **Notifications de repas.** Les **120 succès Cron** ne donnent pas le nombre d’envois ni de passages à vide. Aucun conflit de verrou n’a été attribué à cette requête dans l’archive. Un contrôle peu coûteux des notifications dues peut réduire le coût d’un passage sans envoi. Le gain reste à mesurer. La cadence à la minute protège la ponctualité.

8. **Reçus pg_cron.** Les **64 835 appels ont inséré chacun un reçu**. Le nombre de reçus associés à un job sans travail utile reste indéterminé. Les échecs de démarrage sont comptés au niveau des jobs et leur attribution à cette insertion reste indéterminée. Supprimer des déclenchements redondants réduit le volume en amont. La conservation des reçus reste nécessaire pour l’audit.

9. **Job 38.** **Zéro passage à vide sur les 15 purges réussies documentées**. Des délais SQL historiques sont confirmés. Aucun délai de verrou n’a été attribué au job dans les reçus examinés. Un index partiel et une sélection bornée des lignes terminales restent à qualifier. Le correctif déjà déployé gagne **55,8 % en local** à exactement 563 suppressions. En production, il a pris **28,524 s pour 563 lignes**, contre **10,462 s pour 561 lignes** avant correction. Le gain en production reste à établir. Les règles de rétention et les lignes inachevées doivent être préservées.

10. **Fin de synchronisation.** Les commits sans nouvel avis et les conflits imputables à cette RPC restent indéterminés. C’est la requête la plus consommatrice de lectures partagées et de WAL parmi celles identifiées. Mesurer les écritures de données inchangées pourrait dégager un gain. Toute modification de ce parcours affecterait un chemin critique pour l’exactitude des avis, l’archivage et les imports actifs.

## CPU et Disk I/O

**CPU.** Sur le relevé de 11 min 40 s, le job 53 a cumulé **21,46 s**, le job 37 **19,29 s** et Realtime **15,86 s**. Ces trois parcours travaillent principalement sur des blocs en cache. Ils constituent les premières pistes pour la charge de calcul. Il manque une ventilation CPU par requête. Le rapport Database affichait **12 % de CPU moyen sur la dernière heure** et le panneau Infrastructure **98 %** sur sa propre période.

**Disk I/O.** Les principales lectures au niveau des requêtes sont la fin de synchronisation, le catalogue commun et la purge Cron. La table `cron.job_run_details` totalise **3,20 millions de blocs lus** selon ses propres compteurs. Le catalogue du job 55 a généré **4,38 Gio d’écritures temporaires**, soit **75,8 %** du total SQL suivi. Le panneau Infrastructure affichait **0 % de solde Disk I/O**. Les courbes détaillées de débit et d’IOPS étaient indisponibles.

## Cinq optimisations prioritaires

1. **Job 53.** Qualifier l’expiration logique à cadence actuelle, puis évaluer séparément le nettoyage quotidien. C’est le premier poste de temps SQL, avec un coût mesuré même pendant les passages qui ne retirent rien.
2. **Job 38 et journaux Cron.** Rejouer l’index et la sélection bornée des lignes terminales hors production. Comparer la durée des passages naturels sur des volumes proches et vérifier les entrées conservées.
3. **Job 37.** Rejouer les chemins de rattrapage hors import avant d’espacer le balayage. Mesurer les mises à jour des états de corpus et les autovacuum après changement de cadence.
4. **Job 55.** Valider isolément le correctif de reprise face aux verrous. Mesurer les écritures temporaires des réconciliations en préservant la fraîcheur et le dernier catalogue valide.
5. **Workers HTTP des jobs 7 et 9.** Cibler les réveils sans travail dû établis par les reçus, avec des tests sur les baux et les reprises. Le job 36 relève surtout de la fiabilité du rattrapage et a pris **0,091 s par passage** dans le relevé récent.

## État des jobs au dernier relevé archivé

| Job | En production et cadence active | Test local et validation restante |
| --- | --- | --- |
| **36** | Logique historique, toutes les **6 min**. | Nouvelle logique approuvée et rejouée localement, avec récupération des rapports manuels toutes les **6 min** et des nouveaux avis toutes les **30 min**. Déploiement séparé reporté dans l’attente d’une fenêtre dont la marge disque est confirmée. |
| **37** | Garde contre les réécritures déployé, limite de **150 avis** préservée. Toutes les **6 min**, à partir de la minute **03**. | Passage quotidien à **03 h 20** à qualifier sur les cas hors import. |
| **38** | Requête optimisée déployée à la minute **33** de chaque heure. Lot de **10 000** et délai SQL de **30 s**. | Parité et gain local vérifiés. Gain en production et piste d’index à qualifier. |
| **53** | Nettoyage physique historique. Toutes les **6 min**, à partir de la minute **02**. | Expiration logique testée localement. Valider la cadence actuelle avant tout passage quotidien à **04 h 00**. |
| **55** | Filtrage des changements sans effet et acquittement par version déployés. Toutes les **2 min**, à partir de la minute **01**. | Correctif complémentaire sur les erreurs de rapport combinées aux verrous testé localement. Validation avant activation. |

La synthèse repose sur le rapport d’audit, le CSV des vingt requêtes et les relevés archivés du 20 décembre 2026. Sa préparation n’a déclenché aucun appel IA, aucune intervention Supabase et aucun test de charge.
