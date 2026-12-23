# Supabase Pro · Qualification des jobs 37 et 53

**23 décembre 2026, heure du Vietnam.** Audit de production du seul projet `ihuztjkblywzjdruusdj`, Supabase Pro, instance Nano. Les deux jobs restent à six minutes. Les contrôles qui conditionnent leur passage au quotidien restent ouverts. La dernière lecture des horaires et du code date de 08 h 45. [Bilan du pilote de 24 h](supabase-pilote-job37/bilan-24h-2026-12-22.md) · [Observabilité Supabase](https://supabase.com/dashboard/project/ihuztjkblywzjdruusdj/observability) · [Infrastructure Supabase](https://supabase.com/dashboard/project/ihuztjkblywzjdruusdj/settings/infrastructure)

## État et décisions

| Contrôle | Verdict | Résultat |
| --- | --- | --- |
| Job 37, limite des 150 avis et cohérence | **OK** | 256 établissements, 255 avec avis, 28 742 avis conservés. Maximum 150, zéro dépassement, zéro écart entre les comptes réels et les états et zéro empreinte divergente sur une source active. |
| Job 37, capture et rattrapage | **OK** | 17 déclencheurs actifs, fonctions et commandes conformes au pilote, file vide et zéro signal de réparation au relevé. Le job 56 reste à six minutes. |
| Job 37, retrait réel des sources obsolètes et délai individuel | **Non vérifié** | Aucun nouveau retrait dans le registre des sources et aucune nouvelle réparation autonome après le retour à six minutes sur la période observée. Les 12 réparations du pilote sont attestées par des journaux agrégés sans délai individuel. |
| Job 53, expiration logique | **OK** | Le code installé contrôle l’expiration à la lecture et à l’allocation. Le nettoyage physique reste indépendant de l’éligibilité des résultats. |
| Job 53, protection et réutilisation réelles | **Non vérifié** | Les reçus recoupant un nettoyage ont été conservés. La réutilisation effective par un autre consommateur, le cas d’un lot expiré sous bail et l’accumulation sur un cycle quotidien restent à qualifier en production. |
| Job 53, unicité des requêtes dans le registre | **KO** | Trois empreintes de requête répétées, chacune dans deux tâches avec deux reçus distincts. L’origine des répétitions reste indéterminée. |
| Job 59, catalogue actif et créneau | **OK** | Publication FR/VI complète, bucket privé, 36 fragments présents, 360 passages réussis pendant la fenêtre, zéro nouvelle invocation du préparateur la nuit observée. |
| Job 59, protection pendant un nouveau lot réel | **Non vérifié sur cette nuit** | La garde de charge installée couvre les jobs 37 et 53. Les chevauchements constatés ne comportent aucun lot Edge de préparation. |

| Job | Horaire actif en GMT | Horaire au Vietnam |
| --- | --- | --- |
| 37 | `3-59/6 * * * *` | Toutes les six minutes. Cible conditionnelle à 03 h 20 (`20 20 * * *`). |
| 53 | `2-59/6 * * * *` | Toutes les six minutes. Cible proposée à 04 h 00 (`0 21 * * *`), soumise à qualification et validation. |
| 56 | `4-59/6 * * * *` | Toutes les six minutes. |
| 59 | `* 17-22 * * *` | Une vérification par minute de 00 h 00 à 05 h 59. |

Le contrôle a été effectué en lecture seule. Les horaires, commandes et protections en production sont identiques aux références vérifiées. Aucun déploiement, appel IA, relancement JEV, test de charge, changement de puissance ou réinitialisation des statistiques. Helpeat-Test est resté hors de l’audit.

## Job 37 · Ce que le pilote a démontré

Le pilote de 24 heures a couvert le 21 décembre à 15 h 03 min 51 s jusqu’au 22 décembre à 15 h 03 min 51 s. Les douze réparations autonomes se sont produites avant le balayage de 03 h 20. Le pilote a enregistré un passage différé pour verrou occupé. Les journaux résument chaque passage du consommateur. L’entrée de file est supprimée à la clôture et aucun historique exploitable dans ces traces ne relie l’heure d’arrivée de chacun des 12 signaux à sa clôture. Le délai individuel reste donc inconnu. Lors du rejeu isolé, quatre sources obsolètes ont été retirées, dont une après réception du résultat qui la protégeait. [Pilote et preuves](supabase-pilote-job37/bilan-24h-2026-12-22.md) · [Rejeu du consommateur](supabase-jobs-37-53-2026-12-21.md)

Entre le retour à six minutes le 22 décembre à 15 h 04 et le relevé du 23 décembre vers 08 h 38, les 175 passages journalisés du job 56 sont sortis sur file vide. Les 38 opérations de rétention de la période ont purgé 133 avis. Aucune n’a laissé de corpus au-delà de 150. La dernière date de retrait disponible pour une source de rapport est le 17 décembre à 20 h 10. Le relevé trouve zéro nouvelle ligne de retrait depuis le retour à six minutes et zéro signal d’anomalie non traité. Les empreintes de la procédure de balayage et de son consommateur correspondent à celles du pilote.

Dans cette même fenêtre élargie, le balayage a enregistré 170 réussites et cinq échecs signalant une fermeture de connexion SSL, tous avant 00 h 00. La nuit examinée est à 60 réussites sur 60 pour le job 37. Les traces ne relient pas ces fermetures au rattrapage autonome. La qualification définitive attend un retrait de source constaté en exploitation et une réparation dont la mise en file et la clôture peuvent être rapprochées. [Contrôles de cohérence du pilote](supabase-pilote-job37/controle-pilote.sql)

## Job 53 · Expiration logique et nettoyage physique

Les gardes d’éligibilité restent actives quelle que soit la fréquence de nettoyage. L’état d’un résultat JEV en attente est évalué avec son échéance et sa tâche. Un reçu ou un bail encore valable peut protéger la tâche selon son état. L’éligibilité d’un résultat prêt dépend aussi d’un ancrage valide, par exemple un consommateur non expiré, une clé de réutilisation ou un avis compatible. Le nettoyage retire les liens expirés, réévalue les résultats prêts avant suppression et archive les traces fournisseur avant de retirer les lots expirés devenus éligibles à la purge. Le rejeu isolé avec un nettoyage différé de 24 h a préservé les résultats réutilisables et les reçus, et a supprimé les 24 orphelins de test. [Déploiement et rejeu du garde logique](supabase-deploiement-prioritaire-2026-12-20.md#job-53--résultats-jev-et-passage-quotidien)

Après le retour du job 37 à six minutes, le registre JEV examiné contient **145 tentatives pour 145 tâches** et **145 empreintes de reçu distinctes**. Le rapprochement des réservations et des dates de fin avec les nettoyages retrouve dix tâches dont l’intervalle chevauche le job 53, dont une déjà réservée au démarrage du nettoyage et sept avec une fin consignée pendant son passage. Ces recoupements attestent la conservation des traces. Ils ne démontrent pas qu’un lot a atteint son échéance alors que son bail était encore actif. Aucun bail de ce type n’était visible au relevé. Les **135 liens actifs** pointaient vers des résultats prêts appartenant à leur propre consommateur. Aucun réemploi réel entre consommateurs n’est ainsi établi par le relevé.

Le registre ne porte que **142 empreintes de requête distinctes**. Les trois paires concernent le même établissement et la même organisation à l’intérieur de chaque paire, avec deux tâches et deux reçus distincts par empreinte. Les deux séquences ont commencé le 22 décembre vers **21 h 22 et 22 h 35**. Les tâches détaillées ne sont plus disponibles et les identifiants fournisseur sont absents. Cela empêche d’établir le contexte des six tâches, une éventuelle facturation en double ou un lien avec le nettoyage. Chaque tâche a une tentative enregistrée.

Le relevé trouve un lot de nouveaux avis terminé au-delà de son échéance et un lien consommateur expiré. Ces chiffres décrivent le stock à cadence de six minutes. Ils ne mesurent pas l’accumulation sur 24 h. Les mesures ciblées précédentes du contrôle logique ont pris **8,572 à 132,230 ms pour 12 résultats**, avec un relevé à **618,380 ms**. Les séries SQL ci-dessous portent sur la purge et ne permettent pas d’en déduire un gain sur le temps de lecture JEV. [Mesures du contrôle logique](supabase-phase-finale-2026-12-20.md)

## Helpeat Storage et coexistence des jobs

Le job 59, sa commande et le créneau 00 h 00–06 h 00 sont conformes à la référence. La fonction de fenêtre renvoie le cycle à 00 h 00 et à 05 h 59 min 59 s, et le refuse à 23 h 59 min 59 s et à 06 h 00. Le coordinateur vérifie les attentes de verrou, les sessions actives et l’activité des jobs 37 et 53 avant d’admettre du travail.

La nuit du 23 décembre comporte 60 chevauchements brefs du Cron 59 avec le 37, et 60 avec le 53, avec un chevauchement maximal de 0,706 s et 0,386 s respectivement. Il s’agit de passages de coordination. Les journaux Edge et le compteur d’admissions, resté à **108**, concordent sur l’absence de nouvelle invocation de préparation. Le catalogue du cycle reste `5bcb0eea-e1a4-4806-9d9e-c71b7aef7daa`, complet avec **255 établissements dans chaque langue**, un seul événement publié et 36 références de fragments dont les objets sont présents. Le relevé de la file Storage trouve **102 entrées détectées**, zéro entrée dans la file de préparation, aucun ticket actif et aucun brouillon. Un passage quotidien du job 37 à 03 h 20 coïnciderait toujours avec la minute 20 du job 53 et avec le coordinateur. [Amorçage de référence et restauration du créneau](https://github.com/ngpcao-spec/home-reviews-demo/blob/834743d/docs/audits/helpeat-storage-initialisation-jour-2026-12-22.md)

## Mesures et limites d’attribution

| Mesure | Nuit du 22, 00 h–06 h | Nuit du 23, 00 h–06 h |
| --- | ---: | ---: |
| Job 37 · passages et temps Cron | 1 · 10,824 s | 60 · 691,794 s |
| Job 53 · passages et temps Cron | 60 · 574,335 s | 60 · 863,610 s |
| Job 56 · passages et temps Cron | 60 · 2,358 s | 60 · 3,859 s |
| Job 59 · passages et temps Cron | Aucun passage | 360 · 52,383 s |
| Opérations de rétention · avis purgés | 8 · 14 | 13 · 28 |
| Tentatives JEV du registre · heure de réservation | 7 | 12 |

La nuit du 23 totalise **3 573 réussites Cron, zéro échec**. Les deux fenêtres couvrent les mêmes heures, avec des volumes métier différents. Sur les deux fenêtres de 24 heures du rapport de pilote, le job 37 est passé de **2 829,790 s à 10,824 s**. Le gain Cron observé est de **2 818,966 s**, soit **99,62 %**, pour le balayage seul. Pendant le pilote, ce balayage a pris **10,796 s SQL** et produit **93 561 octets de WAL**. Le job 56 a pris **12,601 s SQL** sur la période comparable et produit **123 225 octets de WAL**. Les gains du passage quotidien définitif restent non mesurés. Pour le job 53, passer de 240 à un déclenchement planifié par jour éviterait **239 déclenchements**. Le temps, le WAL et le Disk I/O d’une purge quotidienne accumulée demeurent inconnus. [Compteurs du pilote](supabase-pilote-job37/bilan-24h-2026-12-22.json)

L’échantillon SQL naturel de **08 h 38 min 59 s à 08 h 44 min 46 s** enregistre une exécution par job 37, 53 et 56. Le delta est de **10,533 s SQL et 94 230 octets de WAL** pour le 37, **13,784 s et 26 456 octets** pour le 53, **0,042 s et zéro WAL** pour le 56. Le 59 est hors fenêtre à cette heure. Au niveau du projet, les compteurs ont ajouté **1 301 794 octets de WAL**, **4 099 blocs lus** et **30 494 872 octets temporaires**, sans nouveau deadlock dans cet intervalle. Le compteur d’attentes de verrou actives était à zéro au relevé, qui n’est pas un historique exhaustif. Les temps d’I/O PostgreSQL ne sont pas instrumentés. Les compteurs de `pg_stat_statements` conservent leur réinitialisation du **15 décembre à 08 h 15 min 19 s** au Vietnam.

| Observabilité du projet | CPU | Mémoire | Solde Disk I/O |
| --- | ---: | ---: | ---: |
| 24 h avant le pilote | 11 % | 64 % | 70 % |
| 24 h à la fin du pilote | 9 % | 64 % | 69 % |
| 24 h relevées le 23 à 08 h 40 | 12 % | 69 % | 58 % |
| Dernière heure du relevé du 23 | 10 % | 65 % | 20 % |

Ces séries couvrent le projet entier. Le transfert de Free à Pro pendant le pilote et les différences d’activité empêchent d’attribuer les variations de CPU, mémoire ou Disk I/O au seul horaire du job 37. Zéro appel Edge de préparation sur la nuit du 23 et zéro appel IA causé par l’audit. Les tentatives JEV du tableau sont celles des traitements métier ordinaires. [Observabilité du projet](https://supabase.com/dashboard/project/ihuztjkblywzjdruusdj/observability)

## Retour arrière et décisions restantes

Le job 37 est déjà à sa cadence de retour. Si un futur passage conditionnel à 03 h 20 introduit une régression, le script de rollback testé vérifie le nom, le rôle et la commande du job 37, puis rétablit `3-59/6 * * * *` en ne touchant qu’à son horaire. Après retour, contrôler le premier passage naturel, la file, la limite des 150 avis, les 17 déclencheurs et les horaires des jobs 53, 56 et 59. Le job 53 reste à `2-59/6 * * * *`. Une réutilisation interconsommateurs observable, le suivi d’un lot expirant sous bail jusqu’au reçu, l’étude des trois répétitions et une mesure du stock sur un cycle sont encore nécessaires pour qualifier sa cible quotidienne. [Rollback vérifié du job 37](supabase-pilote-job37/retour-six-minutes.sql)
