# HOME Reviews et Helpeat — Optimisations Supabase finales

**20 décembre 2026, heure du Vietnam.** Le traitement des rapports par lots du job 55, les contrôles d’éligibilité des jobs 7 et 9 et le rattrapage JEV du job 36 sont actifs. Le job 37 observe les événements de réparation tout en conservant son balayage. Les jobs **37 et 53 restent à six minutes**. [Rapport de déploiement de référence](https://github.com/ngpcao-spec/helpeat/blob/94170e237a62a61348755f40c36b4b55d466f91f/docs/audits/supabase-deploiement-prioritaire-2026-12-20.md)

## État des jobs

| Job | État en production | Migration de cette phase | Fréquence active |
| --- | --- | --- | --- |
| **7 · Synchronisation** | Vérification SQL avant réveil Edge | `20261220083127` | 1 min |
| **9 · Rapports historiques** | Vérification SQL avant réveil Edge | `20261220083229` | 1 min |
| **36 · Rattrapage JEV** | Échéance durable pour les nouveaux avis | `20261220083355` | Cron toutes les 6 min. Rapports manuels 6 min et nouveaux avis 30 min |
| **37 · Corpus d’avis** | Garde d’écriture et observation du rattrapage ciblé. Balayage complet actif | `20261220084006` et `20261220091043` | 6 min |
| **38 · Journaux Cron** | Version existante | — | 1 h à la minute 33 |
| **53 · Nettoyage JEV** | Expiration logique déjà en production | — | 6 min |
| **55 · Catalogue commun** | Verrous protégés et lots de 16 dans une seule instruction SQL | `20261220082920` | 2 min |

Les correctifs ont été appliqués séparément, dont les deux étapes de qualification du job 37. Les définitions, propriétaires, droits et commandes Cron d’origine ont été sauvegardés avant modification. Le contrôle initial n’a relevé aucun import en cours ni attente de verrou. Le CPU moyen sur 60 minutes était de **9 %**, avec un **solde Disk I/O de 53 %** sur l’aperçu 24 h. Le déroulement conserve les moteurs E Medium, Daily et HOME AI, les notifications et les règles métier. Aucun appel IA payant supplémentaire, aucun test de charge en production et aucune remise à zéro des compteurs.

## 53 · Expiration logique et décision sur le passage quotidien

Depuis l’activation de 13 h 07, le registre contient **quatre reçus fournisseur distincts** sur la période suivie. Les deux tâches encore consultables à 17 h 35 présentaient chacune une seule réservation. Les identifiants de requête du fournisseur sont absents de cet échantillon. Les lectures ciblées ont confirmé l’éligibilité des résultats valides et le rejet d’un cas orphelin simulé. Aucune nouvelle réutilisation réelle et aucun bail encore actif au moment du contrôle n’ont été identifiés dans les traces disponibles.

Le contrôle logique appliqué à 12 résultats a pris **8,572 à 132,230 ms** dans trois mesures de la phase précédente. Une mesure à 16 h 25 est montée à **618,38 ms**, contre **0,020 ms** pour le contrôle de présence seul pendant ce relevé. Ce test porte sur le prédicat de lecture. Le temps de réponse du rapport et la part CPU du contrôle restent indéterminés.

Un rapport manuel lancé à **16 h 24** s’est terminé à **16 h 26** avec `JEV_SHARED_REFRESH_FAILED`. Les journaux relient l’échec à un dépassement de délai SQL (`57014`) de `jev_shared_refresh`, dans le déclencheur de suivi des tentatives de rétention. Quatre appels RPC précédents dans cette fenêtre ont répondu HTTP 200. Le même code d’échec existait avant le correctif logique. Les journaux disponibles ne déterminent pas le facteur qui a allongé ce passage. Le nettoyage JEV de 16 h 26 s’est terminé en **83,916 s**. Aucune relance du rapport n’a été effectuée pour la qualification.

Le traitement reste à **six minutes**. Le passage quotidien à **04 h 00 au Vietnam** est conditionné à une réutilisation réelle vérifiée et au suivi d’une tâche avec bail actif jusqu’à son retour fournisseur. Le rejeu isolé préserve ces cas, y compris un résultat inconnu et les reçus conservés pendant une pause physique de 24 heures. Le scénario local ne remplace pas la preuve en production. Les purges réelles continuent à la cadence existante.

## 37 · Rétention et rattrapage ciblé

La chaîne d’import appelle la rétention pendant sa transaction. La reprise complète d’un restaurant retire l’ancien corpus puis appelle cette même rétention avant de valider. Les modifications ordinaires d’avis passent par le déclencheur synchrone déjà en place. Le garde continue à empêcher les réécritures des états dont le contenu est identique.

L’observateur, installé à côté du balayage existant, cherche les états absents, les changements de version de politique, les écarts avec les compteurs d’avis et les sources de rapport obsolètes ou différées. Une correction administrative ciblée peut enregistrer un événement explicite par établissement. Une même entrée regroupe les signaux de l’établissement. Elle persiste si la cause subsiste après le balayage. La confirmation des événements résolus est également bornée à 20 par passage. Le traitement autonome de la file est disponible pour le propriétaire et n’est pas programmé pendant ce pilote.

Le rejeu isolé a détecté **cinq établissements et confirmé quatre réparations** dans un premier passage. La source encore protégée est restée en file, puis a été retraitée. Le rejeu couvre le bail concurrent, l’erreur reportée, la pause de politique et l’interruption avec rollback. Sur 25 événements déjà résolus, le passage en confirme 20 et le suivant les cinq restants. Un état stable donne **zéro écriture de corpus et zéro écriture de file**. En production, un événement de qualification a été traité dans une transaction annulée, avec **150 avis avant et après**, zéro suppression, zéro mise à jour et aucune ligne persistante dans la file.

Entre 15 h 45 et 17 h 33, les **19 balayages** ont réussi. Les 19 journaux de l’observateur totalisent **zéro événement ajouté, confirmé ou reporté**. La synchronisation de 15 h 52 a ajouté un avis et le corpus est resté à un total de 43. L’état du corpus a été mis à jour pendant cette synchronisation. À **17 h 35**, le maximum constaté était **150 avis** et aucun établissement ne dépassait ce plafond. La file était vide. Le passage le plus long du pilote a duré **41,406 s**, à 16 h 27, pendant que le nettoyage JEV de 16 h 26 tournait encore.

Le balayage reste à **six minutes**. Avant de basculer à **03 h 20 au Vietnam**, il reste à observer une réparation hors import réelle sur toute sa chaîne et à qualifier la consommation autonome de la file et le retrait reporté d’une source dans cette configuration.

## 55 · Catalogue et réconciliation naturelle

Le dernier rejeu isolé utilise le correctif de verrouillage déjà actif, les constructeurs de production et **214 établissements synthétiques**. L’import concurrent a produit des événements pour deux établissements pendant la réconciliation. Le catalogue a conservé une version cohérente pendant la publication, puis a repris les deux changements au passage suivant. La révision recherche a avancé et Daily a gardé sa révision dans l’essai. Le cas d’un rapport défectueux avec une entrée verrouillée conserve la dernière version valide de ce rapport, publie les rapports sains et reprend après libération du verrou.

Sur **trois réconciliations de rapports identiques**, les écritures et les lectures temporaires sont passées de **9 798 blocs à zéro**, soit **76,55 Mio d’écritures temporaires éliminées en isolation**. WAL **867 154 → 859 356 octets**. Médiane du dernier rejeu **417,119 → 359,137 ms**. Le lot est borné à 16 et la lecture conserve un seul instantané SQL.

**Vérification sur données réelles à 15 h 53.** Après une synchronisation, les deux événements étaient présents puis ont été traités au passage suivant. Les deux rapports publiés sont identiques aux sources en FR et VI. La file est revenue à zéro, la révision recherche est passée de 525 à 527 et Daily est resté à 172.

**Réconciliation complète naturelle à 17 h 33.** Le passage de 17 h 31 est resté incrémental. Entre **17 h 31 min 53,762 s et 17 h 33 min 55,488 s**, le compteur du job 55 a augmenté d’un seul appel et les deux dates de réconciliation sont passées à 17 h 33. La projection est restée active. Elle publiait **215 établissements**, dont **129 pour Daily**. Les révisions **172 pour Daily** et **531 pour la recherche** sont restées stables, avec une file vide avant et après.

| Mesure du passage complet | Relevé |
| --- | ---: |
| Temps SQL du `CALL` complet | **31,411 s** |
| Durée Cron | **31,477 s** |
| Blocs temporaires lus | 5 795 |
| Blocs temporaires écrits | **2 838** |
| Volume temporaire écrit | **22,17 Mio** |
| Blocs partagés lus / écrits | 2 226 / 7 |
| WAL | **405 838 octets** |

Le passage historique de **11 h 31** avait duré **13,801 s**. À 17 h 33, les jobs 37 et 38 ont démarré en parallèle. Le 37 a duré **21,323 s** et le 38 a atteint son délai SQL à **30,418 s**. Le passage suivant du catalogue a réussi en **0,052 s**. Le relevé de 17 h 33 mesure la réconciliation complète, données communes et rapports. L’ancien passage de 11 h 31 ne dispose pas de compteurs temporaires isolés. La baisse de **76,55 Mio** est démontrée par le rejeu des rapports à données identiques. Le gain d’écritures temporaires en production reste à chiffrer avec un passage historique isolé comparable.

## 7 et 9 · Appels Edge évités

Chaque ligne compare **dix passages Cron avant et dix après**, le même jour. Les reçus `1 row` du SELECT correspondent à un envoi à pg_net. Les reçus `0 rows` montrent que le contrôle a évité ce réveil. Les compteurs SQL d’appels et de lignes retournées permettent une vérification indépendante.

| Job | Fenêtres avant et après, heure du Vietnam | Réveils Edge avant → après | Réveils évités | Durée Cron médiane avant → après |
| --- | --- | ---: | ---: | ---: |
| 7 | 15 h 22–15 h 32 et 15 h 32–15 h 42 | 10 → 1 | **9** | 27,263 → 46,467 ms |
| 9 | 15 h 23–15 h 33 et 15 h 33–15 h 43 | 10 → 0 | **10** | 37,995 → 53,463 ms |

La synchronisation maintenue au premier passage du job 7 s’est terminée à **15 h 32 min 04 s**, avec deux réclamations au total, un avis récupéré et zéro avis inséré. Les protections de reprise et d’expiration ont été rejouées sur six cas de synchronisation et douze cas de rapports. Le rapport manuel en échec à 16 h 26 a démarré par son parcours immédiat et a atteint un état terminal. Le job 9 n’a envoyé aucun réveil pour ce cas. La clôture nominale sur un réveil réel du job 9 reste à vérifier. 

Sur l’ensemble de la fenêtre, du premier passage après activation jusqu’à 17 h 33, le job 7 a évité **111 sur 122** réveils et a envoyé les **11** autres. Le job 9 a évité **121 sur 121** réveils. En tout, **232 appels Edge ont été évités sur 243 passages**, avec zéro échec Cron pour ces deux jobs.

L’audit initial avait observé **285 réponses sans réclamation sur 356** pour le 7 et **356 sur 368** pour le 9. Le contrôle SQL élimine maintenant des réveils confirmés à vide. Les médianes Cron ci-dessus mesurent le contrôle SQL et l’envoi éventuel à pg_net. Elles excluent le temps d’exécution du worker Edge. [Audit initial de saturation](https://github.com/ngpcao-spec/helpeat/blob/6c1d968ec2d2eb3c4fe8cf244ba28378ab3f0553/docs/audits/supabase-saturation-2026-12-20.md)

## 36 · Rattrapage JEV

Les **16 passages** entre 15 h 36 et 17 h 06 ont contrôlé le rattrapage des rapports manuels. La branche « nouveaux avis » a contrôlé ses **quatre échéances**, à 15 h 36, 16 h 06, 16 h 36 et 17 h 06. La prochaine échéance a été enregistrée à 17 h 36. Aucun réveil de rattrapage manuel ou de nouveaux avis n’a été envoyé durant ces contrôles. Un import réel a créé son lot JEV à **15 h 52 min 04,895 s**, avec réservation **6,311 s** plus tard et reçu avant 15 h 53. Le traitement normal n’a donc pas attendu le rattrapage.

Sur cinq passages de 15 h 06 à 15 h 36 et cinq de 15 h 36 à 16 h 06, la moyenne Cron est passée de **78,4 à 68,8 ms**. Les cas manuels à relancer sont restés absents de ces fenêtres.

Le déclenchement normal et les continuations ne passent pas par la nouvelle échéance de rattrapage. Les chemins de lancement et leurs droits restent les mêmes. Le rejeu isolé couvre le passage manqué, l’interruption, l’autorisation expirée, le bail actif et l’absence de relance d’un résultat inconnu.

## 38 · Nettoyage des reçus Cron

Les passages de **15 h 33** et **17 h 33** ont atteint le délai SQL en **30,605 s** et **30,418 s**. La même requête avait déjà atteint ce délai à 09 h 33, avant les changements de cette phase. Entre ces deux échecs, le passage de **16 h 33** a supprimé **1 103 reçus en 1,136 s**, avec **zéro ligne éligible restante**. Les journaux de suppression et le compteur de tuples concordent. L’audit précédent mesurait **552 suppressions en 7,923 s** à 13 h 33. Les volumes et conditions diffèrent. La cadence horaire, les règles de rétention et la définition restent ceux qui étaient en production. Aucun index ajouté.

## SQL, WAL et Disk I/O

Les relevés rapprochent environ dix minutes de production par période, avec les mêmes nombres d’exécutions. Pour le 37 et le 53, la référence est **12 h 30–12 h 40**. Pour le 55, la référence d’inactivité est **12 h 40–12 h 50**. Le relevé après déploiement couvre **15 h 41 min 34 s–15 h 52 min 08 s**, avant le traitement incrémental du catalogue à 15 h 53.

| Job | Exécutions avant / après | Temps SQL cumulé avant → après | WAL avant → après | Écritures temporaires avant → après |
| --- | ---: | ---: | ---: | ---: |
| 37 | 2 / 2 | 21,303 → 20,076 s | 182 033 → 79 711 octets | 0 → 0 |
| 53 | 2 / 2 | 23,044 → 21,763 s | 22 997 → 0 octet | 0 → 0 |
| 55, passages sans réconciliation | 5 / 5 | 0,200 → 0,289 s | 0 → 0 octet | 0 → 0 |

Le job 37 a produit **56,2 % de WAL en moins** sur ces deux fenêtres à nombre de passages identique. Ce relevé couvre l’effet du garde et la charge du moment. La cadence du 53 est identique et le passage à zéro WAL décrit l’échantillon. Les travaux lourds du 55 sont mesurés séparément.

Du **15 décembre à 08 h 15 min 19 s au 20 décembre à 11 h 41 min 03 s**, l’audit initial attribuait **49,68 % du temps SQL cumulé** aux jobs 53, 37 et 55. Le job 55 représentait **574 336 blocs temporaires écrits (4,38 Gio)** sur **3 520 passages**, dont le nombre exact de réconciliations est inconnu. Les projections historiques de gain associées au passage quotidien des jobs 37 et 53 ne sont pas acquises puisque la cadence reste à six minutes. [Audit initial](https://github.com/ngpcao-spec/helpeat/blob/6c1d968ec2d2eb3c4fe8cf244ba28378ab3f0553/docs/audits/supabase-saturation-2026-12-20.md)

L’audit initial relevait **98 % de CPU** et **0 % de solde Disk I/O** sur le panneau Infrastructure, ainsi qu’un **CPU moyen d’une heure de 12 %** dans Database. La période et la méthode d’agrégation du panneau Infrastructure diffèrent de celles des graphiques Database et de l’aperçu 24 h. À **17 h 23**, le CPU moyen sur 60 minutes était de **15 %**, contre **9 %** avant l’intervention. L’aperçu 24 h affichait **30 % de CPU et 53 % de solde Disk I/O**, comme lors du relevé initial de cette intervention. Les variations se lisent à l’échelle du projet, avec l’activité réelle de la période. Le WAL et les blocs temporaires mesurent le travail PostgreSQL. Les IOPS physiques restent indisponibles dans les graphiques. Le solde Disk I/O d’Observability est une moyenne de la fenêtre choisie et peut masquer une baisse ponctuelle. Les compteurs `pg_stat_statements` conservent leur date de réinitialisation du **15 décembre 2026 à 08 h 15 min 19 s**. [Compteurs PostgreSQL](https://www.postgresql.org/docs/17/pgstatstatements.html) · [Disk I/O Supabase](https://supabase.com/docs/guides/platform/compute-and-disk)

## Retours arrière préparés

- **55** · Restaurer uniquement le constructeur de publication des rapports sauvegardé. Le script vérifié conserve le correctif de verrouillage, les révisions du catalogue et la file.
- **7 et 9** · Restaurer séparément la commande d’origine avec sa cadence d’une minute. Retirer seulement le contrôle SQL du job concerné. Les deux retours ont été vérifiés isolément.
- **36** · Restaurer la commande historique et le point d’entrée public. La reprise des nouveaux avis retrouve alors la cadence historique de six minutes. Retirer ensuite, si nécessaire, les fonctions et l’horloge propres au cadencement.
- **37** · Restaurer la commande directe du balayage de six minutes. Conserver les événements éventuels de la file. Le garde de rétention des 150 avis reste en place.
- **53 et 38** · Cadences et définitions de référence. Les sauvegardes de la phase précédente permettent un retour dédié si nécessaire.

Pour chaque retour, contrôler d’abord l’empreinte SQL et sa signature, appliquer le changement au seul job concerné, puis vérifier les droits, le prochain reçu Cron et les files métier. Le retour du catalogue garde la lecture de la dernière publication valide disponible.

## Vérification finale

Le relevé se termine au **20 décembre à 17 h 35**, heure du Vietnam. Les révisions du catalogue et le délai de récupération JEV sont lus directement en production. Les périodes commencent au premier passage suivant chaque activation, ou à 15 h 26 pour le suivi du job 53 et 15 h 33 pour le job 38. Le dernier passage compté est celui précédant 17 h 34.

| Job | Passages réussis / observés | Contrôle déterminant restant |
| --- | ---: | --- |
| 7 | 122 / 122 | Synchronisations réelles et reprises isolées vérifiées |
| 9 | 121 / 121 | Clôture nominale après réveil Cron réel à observer |
| 36 | 20 / 20 | Reprise réelle via Cron à observer quand un lot en a besoin |
| 37 | 19 / 19 | Réparation réelle hors import de bout en bout |
| 38 | 1 / 3 | Deux dépassements du délai SQL |
| 53 | 22 / 22 | Réutilisation réelle et suivi de bail actif |
| 55 | 62 / 62 | Gain disque en production à volume et conditions comparables |

Il n’y a eu aucun retour arrière. Le dernier relevé dénombrait **zéro attente de verrou et zéro import actif**. Les commandes Cron de préparation Daily et des rappels ont conservé leurs empreintes. Les changements apportés à Supabase se limitent aux migrations listées dans ce rapport.
