# HOME Reviews et Helpeat — Déploiement prioritaire Supabase

**20 décembre 2026, heure du Vietnam.** Les correctifs des jobs **53, 37 et 55** sont en production. Ils ont été appliqués séparément et contrôlés sur les passages Cron ordinaires. Les nouveaux contrôles des jobs 7 et 9, le nouveau rattrapage du 36, le traitement des rapports par lots et les index du 38 restent hors production. [Rapport de validation approuvé](https://github.com/ngpcao-spec/helpeat/blob/3b7d590630148c78f0f2c952b95832b442569042/docs/audits/supabase-validation-prioritaire-2026-12-20.md)

## Contrôle initial et révisions déployées

À 13 h 05, Supabase affichait **10 % de CPU moyen sur la dernière heure**. L’aperçu à 24 h affichait **32 % de CPU et 50 % de solde Disk I/O**. Le contrôle SQL précédant la séquence n’a relevé ni import initial ou synchronisation métier active, ni attente de verrou. Les définitions SQL, les propriétaires, les droits et les empreintes ont été sauvegardés. Toutes les empreintes attendues correspondaient à l’état de production.

| Job | Correctif actif | Migration Supabase | Cadence active |
| --- | --- | --- | --- |
| 53 | Expiration logique JEV, protection des baux et reçus | `20261220060713` | 6 min, minute 02 puis toutes les 6 min |
| 37 | Garde d’écriture des états de corpus | `20261220061127` | 6 min, minute 03 puis toutes les 6 min |
| 55 | Report des reprises de rapports lorsqu’une entrée est verrouillée | `20261220061612` | 2 min, minutes impaires |
| 38 | Requête de rétention antérieure | — | Horaire, minute 33 |
| 7 et 9 | Déclenchement historique de chaque worker Edge | — | 1 min chacun |
| 36 | Récupération JEV historique | — | 6 min |

Les cadences et commandes Cron des sept jobs correspondent à la sauvegarde initiale. Les droits d’exécution des fonctions remplacées sont identiques. Les deux nouveaux auxiliaires privés JEV sont réservés aux rôles autorisés. Aucun déploiement Edge, aucun redémarrage de Supabase, aucune modification du moteur E Medium, de Daily, des notifications ou de HOME AI. Aucun test de charge, aucune remise à zéro des statistiques et aucun appel IA payant déclenché par les contrôles.

## Job 53 — Résultats JEV et passage quotidien

**Production.** Douze résultats valides sur douze restent réutilisables sur l’échantillon. Une lecture de la fonction publique sous le rôle de service retrouve six entrées d’un consommateur actif. Le contrôle SQL, sur un témoin synthétique, rejette un orphelin sans ancrage. Un état `pending` ancien sans tâche est résolu comme `expired`. Le contrôle d’état préserve les 37 reçus examinés. Aucun orphelin réel n’a été trouvé parmi les 12 résultats sélectionnés. Les relevés ne contiennent aucun bail actif ni tentative fournisseur née après l’activation. Aucun doublon n’a été observé. La protection d’un bail actif et la non-relance d’un résultat fournisseur inconnu ont été rejouées en PostgreSQL isolé.

Le filtre d’éligibilité supplémentaire a pris **8,572 à 132,230 ms pour 12 résultats** sur trois petites lectures en production, contre **0,014 à 0,028 ms** pour le contrôle de seule présence. La mesure concerne la recherche d’ancrage sur l’échantillon. Elle ne représente pas le temps total d’une demande JEV.

**Qualification du quotidien.** Le rejeu à **+24 h sans nettoyage physique** conserve les résultats adossés à un avis valide, à une traduction compatible ou à une clé canonique. Il expire le bail de test arrivé à échéance et conserve les tâches porteuses d’un reçu. Une purge différée retire les **24 orphelins de test** sans dégrader ces cas. La prochaine étape reste l’observation d’un cycle de production avec réutilisations effectives, baux actifs, retours fournisseurs et volume de purge. Le passage à **04 h 00 au Vietnam**, soit **21 h 00 UTC la veille** sur ce projet, attend une validation séparée.

## Job 37 — Écritures de corpus et rattrapage ciblé

**Production.** Le dernier passage de référence a ajouté **215 mises à jour** au compteur des états de corpus. Les passages de **13 h 15, 13 h 21, 13 h 27 et 13 h 33** ont ajouté **zéro mise à jour**. Le dernier `checked_at` est resté à 13 h 09 sur le jeu inchangé. Il indique désormais le dernier changement matériel de la ligne. Le dernier passage de maintenance reste lisible dans les reçus Cron.

La vérification a trouvé **45 lectures API par sélection globale**. La fonction `parallel-reports` v27 renvoie cet état. Dans les interfaces auditées, le périmètre du rapport utilise le nombre d’avis et les dates de période, sans utiliser `checked_at` comme signe de vie. Aucun autre consommateur de ce champ n’a été identifié dans les définitions et interfaces vérifiées. Au contrôle de production, **zéro établissement dépasse 150 avis**. L’admission directe et l’import avec rétention dans la transaction ont conservé **150 avis** dans le rejeu.

**Rattrapage isolé.** Une file dédupliquée par établissement et événement prend en charge les réparations signalées après maintenance, les corrections de source et les écarts de version de politique. Chaque passage traite au plus 20 identifiants. Le rejeu valide le report d’un établissement verrouillé par un import, la reprise après erreur ou interruption, la politique en pause et la correction ciblée sans modifier le voisin. Le mécanisme reste hors production. Les changements ordinaires d’avis passent déjà par la rétention synchrone existante.

Avant **03 h 20 au Vietnam**, soit **20 h 20 UTC la veille**, il reste à valider l’alimentation de cette file lors des réparations hors import, à suivre son délai de vidage et à vérifier la suppression des anciennes sources de rapport et la rétention du journal technique sur une journée normale. Le balayage actuel reste à six minutes.

## Job 55 — Verrous, publication et écritures temporaires

**Production.** La définition active correspond au correctif de verrouillage testé, sans la variante par lots. Les passages ordinaires observés sont réussis. Le catalogue reste actif avec **214 établissements**, dont **129 Daily**, et une file vide aux points de contrôle. Les révisions restent **171 pour Daily** et **522 pour la recherche** pendant la fenêtre sans changement de contenu. Aucun scénario de verrou de rapport n’a été provoqué en production.

**Import concurrent en isolation.** Le premier prototype, qui exécute un ordre SQL par lot de 16, peut voir le nouveau rapport d’un établissement et l’ancien rapport d’un autre pendant le même passage. La file a conservé les deux versions de changement et le passage suivant a rejoint l’état attendu. Cette variante ne satisfait pas la cohérence au premier passage.

Une variante locale conserve les lots de 16 dans **une seule instruction SQL**, avec un instantané de lecture commun. Lors du même import concurrent, les deux établissements publient la version cohérente du passage, leurs nouveaux événements restent en file et le passage suivant prend les deux corrections ensemble. La révision de recherche évolue et la révision Daily reste stable dans le scénario. Un rapport en erreur avec une entrée verrouillée conserve sa dernière version valide et repart après libération du verrou. Les rapports sains sont publiés entre-temps.

Sur **trois réconciliations complètes identiques**, avec le correctif de verrouillage comme référence, la variante à instruction unique passe de **9 798 à 0 blocs temporaires écrits et lus**, soit **76,55 Mio d’écritures temporaires évitées**. Le contenu et les révisions sont identiques à la référence hors import concurrent. La médiane du profil isolé de référence est passée de **244,46 à 210,96 ms**. Les mesures de durée restent indicatives. Cette variante reste hors production. Le prototype de matérialisation typée des menus est abandonné.

## Jobs 7, 9, 36 et 38

**Jobs 7 et 9.** Deux scripts d’activation indépendants et leurs retours arrière ont été testés. La première activation ne change que le job choisi, et le retour arrière d’un job laisse l’autre intact. Le rejeu vérifie les reprises après bail, les expirations, le résultat fournisseur inconnu et la clôture des lots. Il évite **120 réveils à vide par worker** avec HTTP simulé. Le contrôle SQL ajoute environ **0,71 ms par passage** dans ce rejeu. En production, les deux fenêtres de 15 min **12 h 55–13 h 10** et **13 h 10–13 h 25** comptent chacune 15 reçus Cron réussis par worker. Une synchronisation s’est terminée sans nouvel avis dans la première fenêtre, aucune dans la seconde. Aucun rapport historique n’a commencé ni terminé dans ces fenêtres. Les deux contrôles SQL restent prêts pour des activations séparées.

**Job 36.** Le correctif approuvé reste réservé à une intervention distincte. Il garde les rapports manuels à **6 min**, ramène le rattrapage des nouveaux avis à **30 min** et préserve le lancement immédiat ainsi que les continuations. Le passage historique à six minutes est toujours actif. Le rejeu de passage manqué, d’interruption et de bail actif est conservé avec le script de retour arrière.

**Job 38.** Le passage naturel de **13 h 33** a supprimé **552 lignes en 7,923 s**, avec **zéro** ligne éligible restante et **2** anciennes entrées inachevées conservées. Le journal Supabase et le compteur de tuples supprimés concordent. À **12 h 33**, la même requête avait supprimé **549 lignes en 9,167 s**. Les deux observations portent sur des volumes proches avec la requête de production déjà active. Les nouveaux index restent en laboratoire. La table occupe **63,88 Mio** et sa gestion relève de `supabase_admin`. Le rôle utilisé ne dispose pas des droits du propriétaire. Pour envisager une construction ultérieure, il faut une fenêtre avec une marge Disk I/O confirmée et un rôle autorisé par Supabase. [Guide Supabase sur les journaux](https://supabase.com/docs/guides/observability/advanced-log-filtering)

## Mesures avant et après

Les fenêtres Cron ont la même durée dans chaque ligne. Elles comparent des passages naturels et ne déclenchent aucun travail en plus.

| Job | Fenêtre avant | Fenêtre après | Passages par fenêtre | Durée moyenne Cron avant → après |
| --- | --- | --- | ---: | ---: |
| 53 | 12 h 56–13 h 08 | 13 h 08–13 h 20 | 2 | 10,760 → 10,562 s |
| 37 | 13 h 03–13 h 15 | 13 h 15–13 h 27 | 2 | 9,051 → 9,402 s |
| 55 | 13 h 11–13 h 17 | 13 h 17–13 h 23 | 3 | 67,7 → 122,7 ms |

Les deltas SQL couvrent le relevé de référence **12 h 40 min 33 s–12 h 50 min 04 s** (571,60 s) et le relevé après séquence **13 h 15 min 09 s–13 h 25 min 26 s** (616,17 s). Le nombre d’exécutions est identique par job. Dans ces deux fenêtres, les trois requêtes ont effectué **zéro lecture hors cache PostgreSQL et zéro écriture temporaire**.

| Job | Appels avant / après | Temps SQL cumulé avant → après | WAL avant → après |
| --- | ---: | ---: | ---: |
| 53 | 1 / 1 | 9,696 → 11,512 s | 0 → 0 octet |
| 37 | 1 / 1 | 11,246 → 9,922 s | 90 695 → 35 700 octets |
| 55 | 5 / 5 | 0,200 → 0,487 s | 0 → 0 octet |

Le gain observé dans cet échantillon est de **60,6 % de WAL sur le job 37**, avec une baisse du nombre d’écritures effectivement constatée. Les temps Cron des deux balayages restent proches de ceux de référence. Le 53 conserve une durée du même ordre. Le 55 a eu un premier passage plus lent à **245 ms**, puis deux passages à **50 et 73 ms** sans variation de la projection. Les périodes observées ne contiennent aucune réconciliation lourde du 55. Le gain d’écritures temporaires du nouveau prototype provient donc uniquement du test isolé.

À **13 h 27**, le panneau Database affichait encore **10 % de CPU moyen sur 60 minutes**. L’aperçu à 24 h affichait **30 % de CPU et 50 % de solde Disk I/O**. Le solde est identique au contrôle initial et les fenêtres de l’aperçu se chevauchent. Les courbes de CPU détaillé et d’IOPS n’étaient pas disponibles. Le relevé ne permet pas d’attribuer un gain de débit disque physique aux correctifs. [Guide Supabase sur l’observabilité](https://supabase.com/docs/guides/observability/inspect)

Les blocs SQL et le WAL ne mesurent pas les IOPS physiques. La dernière remise à zéro de `pg_stat_statements` reste le **15 décembre 2026 à 08 h 15 min 19 s**. [Documentation PostgreSQL](https://www.postgresql.org/docs/17/pgstatstatements.html)

## Retours arrière

Les sauvegardes antérieures à l’intervention et les procédures exécutées en laboratoire sont disponibles dans l’espace de travail. Chaque retour vérifie d’abord l’empreinte de la version active.

- **53** · Rétablir les sept fonctions JEV d’origine et leurs droits, puis retirer les deux auxiliaires ajoutés. Le nettoyage était et reste configuré à six minutes. Les données déjà expirées et purgées suivent la politique de rétention.
- **37** · Rétablir la définition sauvegardée de `private.apply_recent_review_retention(uuid,timestamptz)`. Les chemins d’import et la cadence de six minutes restent identiques.
- **55** · Rétablir la définition sauvegardée de `private.helpeat_common_refresh(boolean,integer,text)`. Conserver la file, les révisions et la dernière projection publiée.
- **7, 9 et 36** · Utiliser les procédures propres à chaque intervention si une activation ultérieure est autorisée.

**État final à 13 h 33.** Depuis leurs activations, les jobs 53, 37 et 55 ont réussi respectivement **5, 4 et 9 passages**. Aucun retour arrière n’a été nécessaire. Les deux changements de fréquence restent soumis à validation.
