# Optimisation des temps de chargement Helpeat / HOME Reviews

Audit du 9 décembre 2026, heure du Vietnam. Le code est publié sur la branche de test `codex/helpeat-catalog-performance`. La production a été consultée en lecture seule et les essais de l’optimisation ont été réalisés en local. Les 43 restaurants du banc de test, leurs menus et leurs avis sont fictifs. [Mesures détaillées en JSON](helpeat-resultats.json)

## Résultats SQL et cache

Le test compare l’implémentation de référence au code de la projection sur le même jeu de 43 restaurants, avec 18 associations de plats, 36 offres V14 et 150 avis par restaurant. Les mesures SQL proviennent d’`EXPLAIN ANALYZE` avec compteurs de blocs. La base locale était déjà démarrée. Le cache froid désigne une première demande du catalogue complet, et le cache chaud une demande qui connaît la version publiée. [Test comparatif](../../test/catalog-projection.test.mjs)

| Mesure isolée | Avant | Après |
| --- | ---: | ---: |
| Lecture SQL complète, médiane de 3 mesures | 1 993,883 ms | **2,915 ms** |
| Lecture SQL avec version identique, médiane de 3 mesures | 1 993,883 ms | **0,149 ms** |
| Blocs partagés trouvés en mémoire par lecture complète | 680 737 | **25** |
| Blocs partagés trouvés en mémoire par contrôle de version | 680 737 | **13** |
| Reconstruction complète des données, médiane de 3 mesures | 1 993,883 ms | **175,221 ms** |
| Première publication complète de 43 restaurants, une mesure | — | **169,361 ms** |
| Actualisation et publication d’un seul restaurant, une mesure | — | **18,569 ms** |
| Passage de la tâche de projection avec file vide, médiane de 3 mesures | — | **0,427 ms** |
| Validation SQL d’une préparation réutilisable | 2 033 ms, une mesure | **1 ms**, médiane de 3 mesures |

La première campagne isolée avait mesuré **2 779,953 ms** pour la lecture complète de référence, **4,352 ms** pour la projection, **0,257 ms** pour le contrôle de version et **277,629 ms** pour le calcul groupé complet. La validation d’une préparation avec la projection y prenait **5 ms**. Le JSON conserve les deux campagnes.

## Temps de réponse API et volumes

Le parcours WebKit utilise des routes de test qui reproduisent les réponses attendues de l’API et exécutent les lectures du catalogue sur PostgreSQL local. Les temps API englobent la requête locale et la sérialisation JSON. Ils excluent la latence Internet du projet Supabase hébergé. Chaque parcours a été relevé une fois par appareil et par version.

| Mesure | Avant | Après |
| --- | ---: | ---: |
| Temps de lecture API locale, réponse complète | 2 671 à 2 939 ms | **9,1 à 9,7 ms** |
| Temps de lecture API locale, version identique | 2 671 à 2 939 ms lorsque le catalogue était redemandé | **1,0 à 1,7 ms** |
| JSON d’une première lecture | 150 501 octets | 150 561 octets |
| JSON avec version identique | 150 501 octets lors d’un rechargement complet | **64 octets** |
| Réponses catalogue sur les cinq écrans testés, par appareil | 451 503 octets | **150 817 octets** |
| Téléchargements complets du catalogue sur ce parcours | 3 | **1** |

Les tailles sont celles des corps JSON avant compression. Les échantillons gzip figurent dans le JSON. La taille d’une première lecture augmente de 60 octets pour l’enveloppe de version. Sur les cinq écrans, le volume total du catalogue diminue d’environ **67 %**.

## Ouverture et navigation par écran

Temps jusqu’à l’apparition du contenu, en millisecondes. Les requêtes fonctionnelles comptent les appels Supabase observés hors télémétrie d’impression et hors requêtes OPTIONS. Le JSON fournit aussi les comptes incluant la télémétrie et les noms des opérations. Les sessions Google et les réponses IA sont simulées. Les mesures WebKit ont été réalisées sur des profils iPhone 13 et iPad de 7ᵉ génération, avec service worker désactivé.

| Écran ou trajet | iPhone avant | iPhone après | iPad avant | iPad après | Requêtes fonctionnelles avant | Requêtes fonctionnelles après |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ouverture des suggestions du jour | 3 163 | **305** | 3 148 | **348** | 8 | 8 |
| Ouverture du détail d’un plat | 3 182 | **522** | 3 058 | **251** | 2 | 2 |
| Retour depuis le détail | 3 271 | **349** | 3 154 | **276** | 4 | **1** |
| Ouverture du journal | 305 | 310 | 260 | 283 | 1 | 2 |
| Ouverture d’une fiche depuis le journal | 174 | 176 | 181 | 191 | 0 | 1 |

Le journal et sa fiche affichent les données déjà disponibles pendant la vérification de version. L’ancien parcours utilisait encore son cache de 60 secondes à ces étapes, ce qui explique les deux requêtes légères supplémentaires dans le nouveau parcours.

## Traitement serveur et précalcul

Le parcours Edge de test utilise le gestionnaire d’Helpeat, des lectures réelles de PostgreSQL local pour le catalogue et des réponses simulées pour les autres appels. Le temps hors IA correspond au total instrumenté moins le temps de la réponse IA simulée.

| Scénario Edge isolé | Temps hors IA |
| --- | ---: |
| Avant, première lecture du catalogue | 2 189,857 ms |
| Après, première lecture de la projection | **20,657 ms** |
| Après, catalogue déjà présent dans le cache du moteur | **13,131 ms** |
| Après, préparation déjà validée, retour SQL simulé | **1,048 ms** |

Le dernier scénario mesure la réutilisation dans le gestionnaire Edge. La validation SQL a été mesurée séparément dans le tableau SQL. La préparation calcule plusieurs fenêtres d’éligibilité pour couvrir les changements d’horaires. Les tests vérifient le changement à 06 h 10, une adresse devenue fermée, l’expiration, la langue, l’emplacement, la version du catalogue et le repas confirmé. Pour un léger écart GPS, le moteur recalcule la sélection et vérifie que l’empreinte des données envoyées à l’IA correspond avant de réutiliser la préparation. [Code de préparation](../../supabase/functions/helpeat-daily/preparation.mjs)

## Charge Supabase et audit en production

| Mesure CPU dans le banc isolé | Temps CPU du processus Node et PGlite |
| --- | ---: |
| Lecture complète avant, médiane de 3 mesures | 2 016 ms par requête |
| Lecture complète après, moyenne de 64 demandes | 9,03 ms par requête |
| Contrôle de version après, moyenne de 64 demandes | 1,47 ms par requête |
| Reconstruction groupée après, médiane de 3 mesures | 187 ms par reconstruction |
| Publication initiale, une mesure | 204 ms |
| Publication incrémentale d’un établissement, une mesure | 31 ms |

Ces chiffres mesurent du temps CPU en local. Le pourcentage CPU de l’instance Supabase hébergée est indisponible pour l’audit historique. L’optimisation n’a pas été appliquée sur cette instance. Les statistiques SQL et Cron ci-dessous mesurent l’activité réelle observée avant optimisation.

- Le catalogue en production est passé de **230 ms le 3 décembre** à **600 ms le 4**, **2 940 ms le 7**, **4 130 ms le 8** et **4 180 ms le 9**. Le dernier traitement du 9 décembre totalisait **12 980 ms** selon les compteurs relevés, dont **8 210 ms** d’IA.
- La ligne principale du catalogue dans `pg_stat_statements` portait sur **831 appels**, à **748,5 ms** de moyenne et **7 902,2 ms** au maximum. Elle comptait **26 670 706** accès à des blocs déjà présents en mémoire et **467** lectures de blocs. Ces compteurs couvrent l’intervalle accumulé par PostgreSQL.
- Sur les 24 h observées, le Cron de préparation et celui des notifications avaient chacun **1 440 exécutions**, avec respectivement **93 ms** et **85 ms** de temps écoulé moyen.
- Une seule des **34** requêtes instrumentées avait réutilisé une préparation. Le cas du petit-déjeuner du 9 décembre disposait d’une préparation enregistrée jusqu’à 08 h 00, avec une fenêtre d’utilisation de 06 h 00 à 06 h 10.
- Les six images contrôlées en production pesaient de **55 248 à 88 288 octets** côté restaurants et de **164 590 à 180 344 octets** côté plats. Les images de plats échantillonnées mesuraient **1 024 × 1 024 pixels**. Le chargement différé reste en place.

## Modifications et validation

Dans le chemin de référence, `helpeat_read_catalog()` appelle `menu_v14_daily_price_bounds()` pour les plats V14 d’un restaurant. Cette fonction reparcourt `menu_v14_published_offers()` et peut le relire pour un prix de repli. `menu_v14_catalog_variants()` fait un autre parcours pour le même restaurant. `helpeat_read_rated_catalog()` ajoute ensuite la moyenne des avis retenus. Les index existants couvrent les clés de recherche des offres, des associations et des avis. La priorité est de supprimer les parcours répétés.

HOME Reviews fournit la totalité des données. La construction de la projection calcule les offres V14 une fois par restaurant, puis y associe les variantes et les prix. Les événements de modification alimentent une file par restaurant. Une fois la projection activée, la tâche examine la file toutes les deux minutes et publie les modifications atomiquement. Elle effectue une réconciliation complète toutes les six heures. Un changement d’identité ou une désactivation est pris en compte dès la lecture suivante. Le catalogue partagé contient uniquement les données des restaurants. [Migration et mécanisme de retour à la lecture directe](../../supabase/migrations/20261209003722_helpeat_catalog_projection.sql)

Le frontend et la fonction Edge vérifient la version avant de télécharger un catalogue complet. Le lecteur direct reste disponible derrière le paramètre `enabled` de la projection. Les tests ont couvert l’égalité des données, les modifications de menu, de prix, d’horaires et de notes, le rattrapage d’une image après un événement manqué, la désactivation d’un restaurant, les autorisations et le retour à la lecture directe. [Frontend](../../public/supabase.mjs) · [Gestionnaire Edge](../../supabase/functions/helpeat-daily/index.mjs)

Le build et les **74 tests** ont réussi. La charge et les temps de réponse sur l’instance hébergée après activation restent à mesurer. Les essais n’ont effectué **aucun appel IA payant**.

Pour reproduire les essais SQL sur Windows depuis la racine du dépôt, installer les dépendances puis lancer la suite avec le jeu de 43 restaurants.

```powershell
npm ci
$env:HELPEAT_CATALOG_BENCH = '1'
node --test test/catalog-projection.test.mjs
```
