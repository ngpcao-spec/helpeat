# HOME Reviews et Helpeat — Validation prioritaire Supabase

**20 décembre 2026, heure du Vietnam.** L’expiration logique JEV et le correctif de verrouillage du catalogue passent les rejeux isolés. Le garde proposé pour le job 37 élimine les **645 mises à jour de corpus sans changement** reproduites en laboratoire. Pour le job 55, des lots de 16 éliminent les écritures temporaires de la réconciliation complète des rapports sur le jeu d’essai. Les cadences et le code en production restent à leur état de référence. [Audit de saturation de référence, commit `6c1d968`](https://github.com/ngpcao-spec/helpeat/blob/6c1d968ec2d2eb3c4fe8cf244ba28378ab3f0553/docs/audits/supabase-saturation-2026-12-20.md)

## Mesures en production, en lecture seule

Les reçus Cron couvrent trois fenêtres identiques de dix minutes. Ils mesurent la durée du job, depuis son démarrage jusqu’à son état terminal. Aucune campagne de charge ni exécution forcée. Les **91 exécutions** des sept jobs se sont terminées sans échec, timeout ou erreur de verrou signalé dans ces fenêtres.

| Job | Cadence active | 12 h 20–12 h 30 | 12 h 30–12 h 40 | 12 h 40–12 h 50 |
| --- | --- | --- | --- | --- |
| 53 · Nettoyage JEV | 6 min, à partir de la minute 02 | 2 × 10,824 s | 2 × 11,603 s | 1 × 9,705 s |
| 37 · Rétention des corpus | 6 min, à partir de la minute 03 | 2 × 9,512 s | 2 × 10,670 s | 1 × 11,396 s |
| 55 · Catalogue commun | 2 min, minutes impaires | 5 × 397,5 ms | 5 × 540,6 ms | 5 × 45,5 ms |
| 38 · Rétention des journaux | Chaque heure, à la minute 33 | 0 | 1 × 9,167 s | 0 |
| 7 · Synchronisation des avis | 1 min | 10 × 68,4 ms | 10 × 49,0 ms | 10 × 47,9 ms |
| 9 · Rapports historiques | 1 min | 10 × 66,5 ms | 10 × 51,9 ms | 10 × 50,5 ms |
| 36 · Récupération JEV | 6 min | 1 × 42,2 ms | 2 × 82,5 ms | 2 × 70,0 ms |

Chaque cellule indique **le nombre de passages et la moyenne**. Sur ces mêmes fenêtres, les durées maximales ont atteint 12,083 s pour le 53, 11,834 s pour le 37, 2,455 s pour le 55, 9,167 s pour le 38, 172 ms pour le 7, 138 ms pour le 9 et 92 ms pour le 36. Un reçu Cron réussi pour les jobs 7 et 9 confirme le déclenchement. Le travail effectué par Edge se mesure dans les reçus des workers.

Les deltas de `pg_stat_statements` proviennent de deux intervalles distincts, **12 h 30 min 19 s–12 h 40 min 33 s** (613,15 s) et **12 h 40 min 33 s–12 h 50 min 04 s** (571,60 s). Les compteurs par requête ont conservé la même date de départ. La dernière remise à zéro reste le **15 décembre à 08 h 15 min 19 s**. Les temps SQL comprennent les attentes. Le suivi était limité aux requêtes de premier niveau et le chronométrage des I/O était désactivé. Les blocs font 8 Kio. [Documentation PostgreSQL sur `pg_stat_statements`](https://www.postgresql.org/docs/17/pgstatstatements.html)

| Job | Appels A / B | SQL cumulé A / B | SQL moyen A / B | Blocs lus hors cache PG A / B | Blocs temporaires écrits A / B | WAL A / B, octets |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 53 | 2 / 1 | 23,044 / 9,696 s | 11,522 / 9,696 s | 0 / 0 | 0 / 0 | 22 997 / 0 |
| 37 | 2 / 1 | 21,303 / 11,246 s | 10,652 / 11,246 s | 0 / 0 | 0 / 0 | 182 033 / 90 695 |
| 55 | 5 / 5 | 2,658 / 0,200 s | 531,56 / 40,10 ms | 6 / 0 | 0 / 0 | 191 230 / 0 |
| 38 | 1 / 0 | 9,136 / 0 s | 9,136 s / — | 0 / 0 | 0 / 0 | 536 370 / 0 |
| 36 | 1 / 2 | 0,061 / 0,128 s | 61,21 / 64,11 ms | 0 / 0 | 0 / 0 | 54 / 108 |

Le répartiteur HTTP mutualisé a compté **24 appels dans chaque intervalle**, avec 0,660 puis 0,647 s SQL. Ce total couvre plusieurs jobs. Dans le second intervalle, les **cinq passages du 55** ont totalisé zéro lecture hors cache, zéro écriture temporaire et zéro WAL. Les compteurs ne donnent pas le nombre historique de passages à vide. Les trois instantanés ont trouvé la file du catalogue vide et aucun backend bloqué. La base a compté **892 puis 349 blocs lus** sur les deux intervalles et aucun nouvel interblocage. Les durées des intervalles et la quantité de travail varient. Les gains du présent rapport proviennent des comparaisons isolées à volume identique.

Vers **12 h 51**, l’aperçu Supabase réglé sur 24 h affichait **30 % de CPU et 48 % de solde Disk I/O**. Le rapport Database affichait **10 % de CPU moyen sur 60 minutes**. L’audit initial avait relevé **98 % de CPU et 0 % de solde** sur un autre panneau et une autre période. Les courbes détaillées de CPU et d’IOPS étaient indisponibles. Les blocs SQL et le WAL apportent des mesures de travail par requête. La charge CPU par requête, les IOPS physiques avant/après et un gain durable en production restent à mesurer. [Guide Supabase sur les mesures de la base](https://supabase.com/docs/guides/observability/inspect)

## 1. Job 53 — Expiration logique JEV

**Validé en isolation à la cadence actuelle de six minutes.** La référence retournait `ready` pour un ancien résultat orphelin et `pending` pour une tâche périmée sans protection. Avec le correctif et avant toute purge, le premier résultat n’est plus servi et la seconde tâche est marquée `expired`. Le résultat est identique après le nettoyage physique.

- Les rejeux couvrent l’allocation directe, la réutilisation entre établissements, la seconde lecture d’un alias partagé, l’adoption d’un reçu ancien, la lecture, l’avancement, la projection et l’affectation d’une tâche au plan. Le plan expiré est refusé. Le plan valide est affecté.
- Un résultat reste réutilisable avec une clé canonique valide, un consommateur encore autorisé, un avis source compatible ou une traduction rattachée au texte courant. Le consommateur expiré et la traduction devenue incompatible ne suffisent plus.
- Un bail actif et les reçus `received` ou complétés restent protégés. Un reçu complété vérifié peut encore être publié. Un résultat fournisseur inconnu garde son état et ne déclenche aucune relance. Le nettoyage saute une ligne orpheline verrouillée et peut la supprimer au passage suivant. Les autorisations SQL et le retour arrière ont été testés.

**Activation à soumettre en deux temps.** Installer d’abord la protection logique, à six minutes, puis contrôler les réutilisations valides, les expirations, les états inconnus, les baux et les reçus pendant des traitements réels ordinaires. Le passage à **04 h 00 chaque jour** se décide après cette qualification. À cadence pleine, il retirerait **239 passages planifiés par jour**, soit environ **40 min SQL par jour** au coût moyen historique, avant le surcoût des vérifications à la lecture et le coût de la purge quotidienne. Le gain net et le volume accumulé à 04 h restent à vérifier.

**Retour arrière.** Restaurer les définitions SQL et leurs droits d’origine depuis la sauvegarde vérifiée. Si la cadence quotidienne a entre-temps été activée, rétablir d’abord le passage toutes les six minutes. Le retour des définitions ne reconstitue pas les lignes déjà purgées.

## 2. Job 37 — Rétention immédiate et fin des écritures à vide

**645 écritures expliquées.** Le garde présent en production protège déjà les publications périmées inchangées. Le suivi des corpus passait toujours par un `ON CONFLICT DO UPDATE` qui rafraîchissait `checked_at` même avec une empreinte et des compteurs identiques. Trois balayages de 215 établissements ont reproduit **645 écritures de suivi**, plus trois écritures de statut de périmètre sans changement. Dans le candidat, les champs du corpus et le motif du statut déclenchent seuls une écriture. `checked_at` devient la date du dernier changement matériel dans cette table. Les reçus Cron restent la trace de passage. La recherche des consommateurs du champ en production n’a identifié que son écrivain.

| Rejeu des trois balayages, 14 145 avis de test | Actuel | Garde proposé |
| --- | ---: | ---: |
| Écritures d’état du corpus | 645 | 0 |
| Écritures de statut sans changement | 3 | 0 |
| Écritures de publication | 0 | 0 |
| WAL | 281 536 octets | 12 200 octets |
| Temps SQL cumulé du rejeu | 1 457,076 ms | 1 586,831 ms |

Le WAL a diminué de **88,9 % et 95,7 %** sur deux rejeux. Le tableau donne le dernier relevé. Le parcours des établissements et ses lectures restent nécessaires à ce stade. Le temps total n’a pas baissé. Le contrôle à l’admission directe et le rejeu d’un import ramènent immédiatement le corpus à **150 avis**, dans la transaction. Les définitions actives relient le rechargement et la synchronisation incrémentale au même appel de rétention avant validation.

**Qualification du passage à 03 h 20.** Hors import, le job contrôle les corpus, retire les anciennes sources de rapport devenues obsolètes selon les règles existantes et purge les événements techniques de plus de 90 jours. Ce dernier délai concerne le journal technique. Le rejeu a également vérifié l’invalidation sur modification directe des métadonnées d’un avis. Le rattrapage préparé reçoit des identifiants stables, les dédoublonne et traite jusqu’à 20 établissements par lot. Le test corrige le corpus ciblé sans toucher au voisin. Avant le passage quotidien, il reste à qualifier la production de ces identifiants pour les changements de politique, les anomalies hors import et la reprise après incident. L’archivage des sources de rapport et la trace des événements techniques doivent rester surveillés. Au coût historique, remplacer 240 balayages par un seul pourrait retirer **environ 49 min SQL par jour**, hors rattrapage.

**Retour arrière.** Restaurer la fonction de rétention sauvegardée et conserver le chemin d’import synchrone. Si le rattrapage optionnel est activé plus tard, désactiver son lanceur avant de retirer sa fonction. Restaurer la cadence à six minutes si elle a déjà changé.

## 3. Job 55 — Écritures temporaires et verrouillages

Le relevé historique attribue **574 336 blocs temporaires écrits, soit 4,38 Gio**, à `helpeat_common_tick()`. Le suivi de production compte les requêtes de premier niveau. Il manque la ventilation historique par instruction interne. Le profilage imbriqué a été activé uniquement dans PostgreSQL isolé. Le jeu reproduit **214 établissements**, dont **129 Daily**, et 26 offres V14 par établissement. Il charge les constructeurs actifs des menus et des rapports, avec données synthétiques et des feuilles proches des tailles observées. Le rendu Daily en amont est fourni par la fixture. `work_mem` est resté à **2 184 Kio** dans la session de mesure.

| Requête interne reproduite | Blocs temporaires écrits, trois exécutions |
| --- | ---: |
| Réconciliation complète rapports, `helpeat_common_write_reports` avec `source AS MATERIALIZED`, conversion VI/FR en texte puis jointure de mise à jour | 29 445 |
| Agrégation ordonnée des feuilles et publications dans `helpeat_common_build_reports` | 6 531, déjà inclus dans l’appel précédent |
| Construction complète des menus et sortie `jsonb_agg(to_jsonb(m))` | 5 883 |
| Requête V14 des menus avec regroupements, jointures et agrégations ordonnées par périmètre | 5 877, déjà inclus dans la construction |
| Republication des menus, `INSERT … ON CONFLICT` avec lecture de `jsonb_to_recordset(menu_rows)` | 1 299 |

Les compteurs imbriqués incluent le coût des fonctions appelées. Les additionner compterait certaines écritures deux fois. Le profil identifie les instructions qui débordent. Il ne distingue pas chaque nœud de tri de chaque matérialisation interne. Les chemins incrémentaux à **un établissement** n’ont écrit aucun bloc temporaire dans le rejeu. Le code actif prévoit une réconciliation générale de chaque volet après six heures. Les tables des feuilles et publications disposent déjà d’une clé `(establishment_id, language)`, et la projection a une clé `establishment_id`. Aucun nouvel index de rapport n’est justifié par les seules mesures.

**Rapports, lots de 16.** Sur trois réconciliations complètes, les écritures temporaires passent de **29 445 à 0 blocs** (environ **230 Mio** évités). Les relectures temporaires passent de 29 421 à zéro. Temps SQL cumulé **1 360,347 → 1 265,164 ms**, médiane **448,591 → 451,918 ms**. WAL **869 867 → 859 156 octets**. Les accès au cache augmentent de **19 714 à 22 087 blocs**. Les petits lots conservent le parcours direct. La révision, le contenu publié et la file sont identiques dans le rejeu. Une erreur injectée au milieu du traitement conserve le dernier rapport valide de l’établissement concerné et le replie vers la même reprise que la référence. La mesure démontre un gain temporaire en isolation. L’intérêt global reste à confirmer avec un jeu isolé représentatif, une fenêtre d’import et la correction des verrous réunies.

**Menus, matérialisation typée.** Remplacer l’agrégation JSON et ses relectures par une source SQL typée a conservé la projection et ses révisions. Le rejeu complet a toutefois produit **8 423 blocs temporaires, contre 7 182** avec la référence, et une médiane de **1 069,585 ms, contre 872,247 ms**. Ce prototype est écarté. L’incrémental reste prioritaire, avec un traitement par établissement et par type de changement.

**Correctif de verrouillage qualifié séparément.** Le rejeu reproduit le timeout de référence, puis couvre une entrée de rapport verrouillée, une entrée uniquement Daily/menu verrouillée et une insertion concurrente invisible avant validation. Le candidat reporte l’entrée, publie les rapports sains, préserve la dernière version valide et reprend le travail après libération. La révision Daily reste stable dans les cas testés. Le job continue toutes les **deux minutes**. Les deux candidats encore envisageables remplacent la même définition. Toute combinaison doit être assemblée et rejouée avant activation.

**Retour arrière.** Restituer la définition antérieure avec vérification de son empreinte. Conserver la file, la dernière projection et les versions publiées. Reprendre les éléments en attente au prochain passage prévu.

Le traitement par lots publie dans la même transaction. Plusieurs instructions successives peuvent toutefois lire des états sources différents si un import termine pendant la réconciliation. Il reste à simuler ce cas et à vérifier le rattrapage par la file avant une activation éventuelle.

## 4. Job 38 — Nettoyage borné des journaux

Un passage naturel de production à **12 h 33** a supprimé **549 lignes en 9,167 s**, avec zéro ligne éligible restante et deux entrées anciennes inachevées conservées. Un passage précédent avec le correctif déjà actif a pris **28,524 s pour 563 lignes**. Dans l’archive de référence, un passage avait pris **9,504 s pour 551 lignes**. Ces volumes proches montrent encore une forte variabilité du temps en production.

Le candidat local évite la matérialisation de tous les reçus. Il isole les lignes terminales éligibles par âge et par dépassement de plafond, avec un lot global borné et `SKIP LOCKED`. Les retenues de **7 jours / 95 000 réussites** et **30 jours / 5 000 échecs**, la préservation des entrées inachevées et la limite de **10 000 suppressions** sont identiques. Le plan local utilise effectivement les deux index partiels, dont des parcours d’index seuls. Pour un comptage exact, il peut encore parcourir les entrées de l’index jusqu’aux plafonds. Les cinq mesures par variante suivent un échauffement identique.

| Scénario local | Volume | Purge | Médiane actuelle → bornée | Gain |
| --- | ---: | ---: | ---: | ---: |
| Passage ordinaire | 83 793 | 549 | 131,161 → 106,959 ms | 18,5 % |
| Dépassement des plafonds | 110 021 | 10 000 | 344,082 → 211,120 ms | 38,6 % |
| File sans ligne éligible | 83 793 | 0 | 117,709 → 73,796 ms | 37,3 % |

Les lignes survivantes sont identiques dans les trois comparaisons. Le candidat a également sauté une ligne verrouillée dans un test dédié. Les écritures WAL sont identiques à chaud dans ces essais. Les cas ordinaire et vide utilisent un peu plus de blocs en cache. Le gain de débit physique sur le projet reste inconnu. Le catalogue système montre uniquement la clé `runid` sur la table de production, d’environ **50,65 Mio**, gérée par Supabase. La construction d’index demande une fenêtre avec marge Disk I/O et la vérification des privilèges. La requête déjà active et la cadence horaire restent la référence.

**Retour arrière.** Restaurer la fonction SQL de production. Retirer les index du candidat uniquement s’ils ont été créés lors d’une opération ultérieure approuvée. Les index locaux et ce retour arrière ont été testés.

## 5. Jobs 7 et 9 — Déclenchement Edge conditionnel

Le contrôle SQL précède le lancement et conserve **la cadence d’une minute**. Le job 7 laisse passer les tâches dues, les reprises sur bail expiré et le traitement d’un lancement fournisseur au résultat inconnu. Le job 9 laisse également passer les expirations manuelles, les continuations et la clôture des lots qui n’ont plus d’élément à analyser. Les tests vérifient les fenêtres de reprise, les verrous et la capacité. Un traitement qui arrive après le contrôle peut être détecté au passage suivant.

**Rejeu sur 120 passages à vide par worker** avec le client HTTP simulé. Chaque worker passe de **120 déclenchements à zéro**. Le temps SQL cumulé des 240 passages est passé de **22,157 à 149,327 ms**, soit **environ 0,53 ms de plus par passage** pour vérifier l’éligibilité. Le rejeu n’inclut aucune exécution Edge. Six cas de synchronisation et douze cas de rapports ont été rejoués, plus une réclamation verrouillée puis récupérée. Les reçus de référence montraient **285 réponses sans réclamation sur 356** pour la synchronisation et **356 sur 368** pour les rapports historiques. Ces ratios mesurent l’absence de réclamation sur ces relevés. Le nombre d’appels évitables en production dépend aussi des transitions et des reprises réellement dues.

**Retour arrière.** Remettre les commandes Cron sauvegardées, avec les mêmes horaires, et retirer les deux contrôles SQL après restauration des commandes. La reprise Edge habituelle reste disponible pendant un retour arrière.

## 6. Job 36 — Correctif approuvé, activation distincte

Le code de production reste sur le passage historique toutes les **six minutes**. Le correctif approuvé conserve la récupération des rapports manuels toutes les **six minutes** et prévoit une échéance durable de **30 minutes** pour les nouveaux avis. Le déclenchement immédiat de JEV et les continuations normales sont préservés. Le rejeu archivé valide le passage manqué, la reprise après interruption, le bail actif, l’expiration d’autorisation et le résultat fournisseur inconnu sans relance. Les passages vides du rejeu prennent environ **7 ms**. À disponibilité constante, la branche de rattrapage des nouveaux avis est évaluée jusqu’à **48 fois par jour au lieu de 240**, tandis que le nombre de passages Cron reste identique.

**Retour arrière.** Restaurer le point d’entrée historique, la commande Cron d’origine et retirer l’état de cadence ajouté. Le test de retour arrière compare les définitions. Le déploiement reste séparé et soumis à une fenêtre confirmée.

## Proposition pour la validation

1. Activer le correctif logique du **53** à sa fréquence actuelle, puis qualifier le nettoyage quotidien avec les reçus et les baux observés.
2. Activer le garde d’écriture du **37** à fréquence actuelle. Qualifier la détection ciblée des cas hors import avant de décider du passage quotidien.
3. Soumettre le correctif de verrouillage du **55** indépendamment. Conserver le prototype de rapports pour une qualification de charge isolée avec la version consolidée. Écarter la matérialisation typée des menus.
4. Poursuivre les mesures naturelles du **38** à volumes rapprochés. Le candidat à index reste en laboratoire.
5. Soumettre les contrôles SQL des **7 et 9** avec mesure séparée des réveils Edge, des clôtures et des reprises. Programmer le **36** lors d’une intervention distincte.

Pour chaque future activation, comparer des fenêtres d’égale durée et des volumes du même ordre. Comptabiliser les succès, les passages utiles, les délais SQL et les verrous, puis suivre le WAL, les blocs lus, le solde Disk I/O et le CPU sur les mêmes fenêtres. Les statistiques existantes restent la référence. Les scripts de qualification et de retour arrière ont été préparés dans l’espace de travail, avec les définitions sauvegardées et les résultats JSON.

**Périmètre de cette phase.** Aucune mutation de production, aucun test de charge en production, aucun appel IA payant et aucune réinitialisation des statistiques. E Medium, Daily, HOME AI, les notifications et les imports suivent leurs parcours de production existants.
