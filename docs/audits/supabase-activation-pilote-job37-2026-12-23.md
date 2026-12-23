# Supabase Pro · Activation du pilote de 48 heures du job 37

Le pilote est actif depuis le **23 décembre 2026 à 09 h 56 min 05 s**, heure du Vietnam. Il arrive à échéance le **25 décembre à 09 h 56 min 05 s**. Le job 37 balaye les corpus à 03 h 20 et le job 56 conserve sa cadence de six minutes. Les deux premiers passages du superviseur hébergé ont réussi. Le contrôle se termine à 10 h 05 min 33 s le 23 décembre. [Candidat validé `bb5d532`](https://github.com/ngpcao-spec/helpeat/blob/bb5d532f80c68109b974f3440c54681d5e635fff/docs/audits/supabase-finalisation-jobs-37-53-2026-12-23.md)

## Déploiement sur Nano

Le projet de production `ihuztjkblywzjdruusdj` est resté sur Nano. Le relevé précédent l’activation indique **12 % de CPU, 69 % de mémoire et 17 % de solde Disk I/O sur la dernière heure**, avec un pic de 16 connexions sur 60. La fenêtre de 24 heures affiche 56 % de solde Disk I/O. Le précontrôle SQL ne trouvait aucun verrou en attente, aucun bail d’import, de synchronisation ou de JEV actif et aucune entrée en file. Les définitions SQL, les droits, les horaires et les empreintes ont été sauvegardés avant intervention. [Observabilité Supabase](https://supabase.com/dashboard/project/ihuztjkblywzjdruusdj/observability)

| Étape | Résultat en production | Révision |
| --- | --- | --- |
| Traçabilité des réparations | **OK** — Horodatage de mise en file, prise en charge, résolution et retrait effectif d’une source. Aucune donnée d’avis dans les nouveaux messages. | `20261223025527` |
| Installation du superviseur | **OK** — État privé avec RLS. Les rôles applicatifs ne peuvent pas lancer la surveillance ou arrêter le pilote. | `20261223025546` |
| Activation du pilote | **OK** — Seul l’horaire du job 37 a changé. Le superviseur temporaire a reçu l’identifiant 61. | Configuration Cron du 23 décembre à 09 h 56 |
| Traçabilité JEV | **OK** — Journal d’allocation et déclencheur de tentative ou reçu installés. Les fonctions d’expiration, d’autorisation et de sélection du chemin de relance gardent les mêmes empreintes. | `20261223025951` |

La comparaison des **43 tâches Cron préexistantes** confirme une seule différence, l’horaire du job 37. Les 17 déclencheurs de capture sont actifs, la limite de 150 avis est active, la file est vide et aucun état de corpus ne dépasse la limite au contrôle. Les jobs 53 et 56 gardent six minutes. Le job 59 conserve son horaire et sa commande, son lot de huit et sa fenêtre de 00 h 00 à 06 h 00. La publication Helpeat active reste `5bcb0eea-e1a4-4806-9d9e-c71b7aef7daa`, avec 116 changements détectés, aucun brouillon, aucun ticket actif et le compteur d’admissions à 108. Daily, HOME AI et Helpeat-Test n’ont fait l’objet d’aucune intervention. Aucun appel IA, changement de puissance ou nouvel abonnement.

## Contrôles hébergés et coût mesuré

| Job | Passage naturel au Vietnam | Temps Cron | Résultat |
| --- | --- | ---: | --- |
| 56 | 09 h 58 et 10 h 04 | 24,515 ms et 20,106 ms | Deux passages réussis, file vide. |
| 61 | 09 h 59 et 10 h 05 | 309,254 ms et 457,749 ms | Deux passages réussis, pilote actif. |
| 53 | 10 h 02, après installation du diagnostic | 11,461 s | Nettoyage ordinaire réussi à la cadence existante. |

Le superviseur a consommé **304,344 ms puis 454,690 ms de temps SQL** sur Nano, soit **759,034 ms pour deux passages**. Les compteurs lui attribuent **196 lectures de blocs de 8 Kio**, toutes lors du premier passage, et **8 893 octets de WAL** au total. Aucune écriture temporaire ne lui est attribuée. Ce sont des mesures de démarrage sur deux passages. Dans l’heure de référence, le temps Cron médian du balayage complet était de 12,154 s sur dix exécutions. Le temps SQL cumulé du job 56 après activation a augmenté de 26,868 ms sur ses deux passages à vide, sans lecture de bloc, WAL ou écritures temporaires supplémentaires pour cette instruction. Aucun compteur SQL n’a été réinitialisé et aucune attente de verrou n’était visible au contrôle final.

Deux sondes unitaires **en transaction de lecture seule** ont émis chacune un message identifié comme diagnostic. Le journal des réparations a reçu **386 octets** de message, avec **7,813 ms** d’exécution SQL mesurés. Le journal d’allocation JEV a reçu **257 octets**, avec **6,227 ms** d’exécution. Les deux sondes ont produit zéro WAL. Elles ont utilisé des identifiants fictifs et n’ont modifié ni la file de réparation ni les tâches JEV. Aucun message naturel de réparation, d’allocation JEV ou de reçu JEV n’est apparu dans cette première fenêtre. Le volume naturel de nouveaux journaux était donc de zéro octet sur la fenêtre observée. Le coût d’une réparation réelle ou d’un reçu réel et la facture d’ingestion pour le pilote entier restent à mesurer. [Mesure Supabase de l’ingestion des journaux](https://supabase.com/docs/guides/platform/manage-your-usage/logs-ingest)

## Relances manuelles JEV · Étude en lecture seule

Le rapport du 22 décembre a bien fait l’objet d’une nouvelle tentative manuelle liée à l’ancienne par `restart_of`. La règle en vigueur désactive le partage JEV sur ce chemin de relance. Ce comportement a été vérifié par son empreinte avant et après le déploiement. Les deux rapports ont été nettoyés et leurs instantanés agrégés ne contiennent plus les avis gelés. Les résultats JEV validés conservés séparément permettent toutefois un rapprochement plus précis que le seul registre des tentatives.

| Requête répétée | États conservés issus de la première tentative | Possibilité de réutilisation vérifiée en lecture seule |
| --- | --- | --- |
| 21 h 21 min 59 s | 50 résultats prêts, avec leurs empreintes de résultat et de reçu | 50 ancrages de réutilisation présents au contrôle. |
| 21 h 22 min 38 s | 50 résultats prêts, avec leurs empreintes de résultat et de reçu | 50 ancrages de réutilisation présents au contrôle. |
| 21 h 22 min 46 s | 19 états en échec, avec un reçu de lot signalé dans le registre | Aucune projection validée conservée pour cette requête. |

Il serait possible de proposer une réutilisation **sélective** lors d’une relance, en comparant chaque résultat prêt et ancré avec le nouvel instantané, le périmètre autorisé et l’identité complète de l’analyse. Celle-ci inclut le texte exact, la langue, le modèle, les instructions, la configuration et le parseur. Un reçu sans projection validée, une preuve invalidée ou un résultat fournisseur inconnu ne seraient pas éligibles à cette réutilisation. Les baux et le traitement des issues inconnues garderaient leurs protections. Les 100 résultats trouvés montrent un potentiel concret pour deux des trois requêtes. Le retrait des deux instantanés historiques empêche de rejouer la seconde tentative à l’identique ou de garantir le nombre d’appels qu’une nouvelle règle aurait effectivement évités. La règle de relance reste en place. [Rapprochement initial des trois empreintes](https://github.com/ngpcao-spec/helpeat/blob/bb5d532f80c68109b974f3440c54681d5e635fff/docs/audits/supabase-finalisation-jobs-37-53-2026-12-23.md#job-53--trois-requ%C3%AAtes-r%C3%A9p%C3%A9t%C3%A9es)

## Retour à six minutes

Le premier balayage quotidien est attendu le **24 décembre à 03 h 20**. En l’absence d’anomalie, le superviseur rétablira l’horaire toutes les six minutes au premier contrôle après l’échéance, prévu le **25 décembre vers 09 h 59**. Les conditions de retour anticipé sont celles du candidat validé. Le retour automatique à l’échéance a été validé en simulation. Les deux passages hébergés de ce jour vérifient le fonctionnement ordinaire du superviseur. Le retour effectif en fin de pilote reste à observer. [Arrêt manuel du pilote](https://github.com/ngpcao-spec/helpeat/blob/bb5d532f80c68109b974f3440c54681d5e635fff/docs/audits/supabase-finalisation-jobs-37-53/job37-arreter-pilote.sql) · [Retrait de la trace des réparations](https://github.com/ngpcao-spec/helpeat/blob/bb5d532f80c68109b974f3440c54681d5e635fff/docs/audits/supabase-finalisation-jobs-37-53/job37-retirer-tracabilite.sql) · [Retrait du diagnostic JEV](https://github.com/ngpcao-spec/helpeat/blob/bb5d532f80c68109b974f3440c54681d5e635fff/docs/audits/supabase-finalisation-jobs-37-53/job53-retirer-tracabilite.sql)
