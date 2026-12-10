# Helpeat · Déploiement de Light V12 C corrigé

La mise en production porte sur l’onglet **Đi ăn cùng nhau**. Il affiche le jour, le repas et l’heure du Vietnam utilisés pour la recherche. À partir de 21 h 30, il propose le déjeuner du lendemain à 12 h 00. La reconnaissance culinaire distingue les homographes vietnamiens et conserve les synonymes sans accents qui permettent une identification fiable. [Rapport de validation et rejeux](./rapport.md)

## Contrôles avant mise en production

- Les **19 tests encore en dépassement de délai** ont tous réussi au rejeu, avec un seul worker Vitest et un délai global de 30 secondes. Le rejeu a couvert 10 fichiers et duré 53,68 secondes.
- Les cinq autres tests ayant dépassé leur délai avaient déjà réussi au rejeu isolé. Les 24 cas de la suite parallèle ont donc tous réussi au rejeu. La suite parallèle initiale avait donné 3 697 réussites, 24 dépassements et deux tests ignorés.
- La validation ciblée couvre 40 tests Light V12 et 78 tests Helpeat. La compilation locale du même frontend avec la configuration de production a réussi.

## SQL, moteur et cache

| Élément | Résultat |
| --- | --- |
| Migration Supabase | `20261210162425_helpeat_light_v12_c_timing` appliquée. La RPC `helpeat_outing_catalog_timed` est réservée à `service_role`. |
| Parité du catalogue en production | 121 établissements en français et 121 en vietnamien. Dans chaque langue, nouveau et ancien lecteur ont renvoyé un catalogue identique et le même état de projection. |
| État au moment de la mesure | Lecteurs sorties et Daily actifs. 14 modifications étaient en attente côté sorties, avec zéro erreur de rapport. Le lecteur a servi la projection complétée par les changements en attente, puis la comparaison a confirmé la parité des deux interfaces. |
| RPC PostgREST | HTTP 200 avec le rôle serveur et HTTP 401 en accès anonyme. L’échantillon FR a renvoyé 121 établissements, 3 468 511 octets décodés, 401 ms côté SQL et 951 ms pour l’appel depuis le poste de contrôle. |
| Edge Function | `restaurant-light-v12-test` version **9**, commit source `d1de16c`, route publique `/restaurant-light-v12-test/public`. |
| Cache sorties | `retained-review-ratings-v1:compact_v1:menu-v14-c-3`. Le moteur sélectionne cet espace dès la publication de l’Edge Function. Aucun effacement du cache précédent. |

La version 9 conserve **GPT-6.1 Terra Medium**, la présélection C, le catalogue commun et les menus V14. Les empreintes déployées de HOME Reviews (`restaurant-light-v12`, version 8), Helpeat Daily (version 18) et la préparation Daily (version 4) sont identiques à celles du contrôle préalable. Les deux fonctions SQL du lecteur Daily ont également conservé leurs empreintes. [Code du moteur et du SQL](https://github.com/ngpcao-spec/home-reviews-demo/tree/d1de16c8f6dab46f635a0e5bd9476130270306e4)

## Vérifications HTTP sans appel IA

| Route | Action | Statut |
| --- | --- | ---: |
| `restaurant-light-v12-test/public` | Prévalidation et lecture de la version de cache | 204 |
| `restaurant-light-v12-test/public` | Vérification d’accès sans session | 401 |
| `restaurant-light-v12-test/public` | Vérification d’accès avec le client HOME Reviews | 403 |
| `restaurant-light-v12-test` | Prévalidation du pilote | 204 |
| `restaurant-light-v12` | Prévalidation HOME Reviews, ancien espace de cache | 204 |
| `helpeat-daily` | Prévalidation Daily | 204 |

Les contrôles de production ont utilisé les routes de prévalidation, d’accès et la lecture SQL, sans recherche IA payante. Les parcours de recherche et de pagination sur iPhone et iPad ont été vérifiés localement sous WebKit avec réponses simulées.

## PWA publiée

GitHub Pages a publié le commit Helpeat `f1fec1e`. L’index et le shell du service worker déployé `3099d1f5cfcb40b3` sont identiques. Les deux bundles publics correspondent octet pour octet à la compilation locale validée. Le bundle contient le créneau transmis et cible la route C publique. Le manifeste conserve l’identité `./` et le mode autonome. Le chemin du pilote répond toujours en HTTP 200.

[PWA Helpeat](https://ngpcao-spec.github.io/helpeat/) · [Déploiement GitHub Actions](https://github.com/ngpcao-spec/helpeat/actions/runs/48593160742)
