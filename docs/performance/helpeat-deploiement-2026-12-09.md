# Mise en production de la projection du catalogue Helpeat

Déploiement du 9 décembre 2026 à 14 h 35, heure du Vietnam. La projection est active dans le projet Supabase commun à Helpeat et HOME Reviews. Le frontend public est déployé par GitHub Pages. [Application](https://ngpcao-spec.github.io/helpeat/) · [Commit `255b37a`](https://github.com/ngpcao-spec/helpeat/commit/255b37a3dfd862e1a3b1dacea1d0aa10c25cec79) · [Déploiement Pages](https://github.com/ngpcao-spec/helpeat/actions/runs/48253528525)

## Compatibilité et activation

PostgreSQL 17.6 possédait les 15 tables sources attendues et les fonctions V14 utilisées par le constructeur. La migration `20261209003722` a été appliquée avec une limite d’attente de verrou de trois secondes et la projection inactive. La suite locale a réussi ses 74 tests, dont la réactivation après changement de données pendant le retour temporaire au catalogue direct. [Migration](../../supabase/migrations/20261209003722_helpeat_catalog_projection.sql) · [Test de réactivation](../../test/catalog-projection.test.mjs)

| Vérification sur les données réelles | Résultat |
| --- | ---: |
| Restaurants dans l’ancien catalogue | 55 |
| Restaurants dans la projection | 55 |
| Offres dans la projection | 453 |
| Restaurants avec une note HOME Reviews | 55 |
| Égalité complète des documents JSONB avant activation | Oui |
| Construction initiale avec le lecteur direct encore actif | 815,608 ms |
| Révision activée | 1 |
| Éléments en attente à l’activation | 0 |

Une seconde reconstruction complète suivie de la comparaison au catalogue direct a été exécutée dans la transaction d’activation. La transaction a duré environ 6,55 s, dont la reconstruction et le calcul du catalogue historique utilisé comme référence.

Les Edge Functions `helpeat-daily` v17 et `helpeat-daily-prepare` v3 sont actives. Le préparateur utilise le même lecteur de catalogue que le moteur quotidien, y compris pour les spécialités et les variantes. Les fichiers contenant le prompt et la configuration du modèle ont été comparés au code précédemment déployé et sont identiques. Les appels sans session ont retourné HTTP 401. Aucun appel IA payant n’a été déclenché pour la validation.

## Mesures de production

| Mesure | Avant | Après |
| --- | ---: | ---: |
| Lecture SQL du catalogue complet | 7 239,987 ms, un relevé avant activation | 7,310 ms, médiane de 5 lectures |
| Lecture SQL à version identique | Relecture complète | 0,189 ms, médiane de 5 lectures |
| Ancien RPC après bascule, pour les anciennes PWA | 7 239,987 ms, un relevé | 5,445 ms, médiane de 5 lectures |
| Blocs partagés du chemin complet | 373 793 accès en mémoire | 94 accès en mémoire |
| Blocs partagés du contrôle de version | Relecture complète | 32 accès en mémoire |
| Taille du JSONB renvoyé, sérialisation SQL | Catalogue complet | 168 038 octets au premier accès et 67 octets à version identique |
| Validation SQL du précalcul | Pas de relevé de validation comparable avant | 0,995 ms, médiane de 5 validations sur la base de production |

Les lectures SQL ont été mesurées avec `EXPLAIN ANALYZE` sous le rôle authentifié. Chaque série a observé zéro lecture de bloc hors du cache partagé. Le test du précalcul a préparé un cas de contrôle dans une transaction annulée. La deuxième fenêtre d’ouverture a été réutilisée et sa réutilisation après expiration a été refusée.

Les 16 lectures HTTP réussies observées sur l’ancien RPC sur la période étudiée avaient un temps amont moyen de **5 094,5 ms**. Entre l’activation et 14 h 41, les journaux ne contenaient aucune nouvelle lecture HTTP de l’un des deux RPC catalogue et aucune génération quotidienne instrumentée. Le temps de réponse HTTP après mise en service, le temps interne hors IA et le taux de réutilisation en trafic réel restent à mesurer. Les trois générations instrumentées des 24 heures précédant le déploiement avaient un temps interne hors IA moyen de **4 767,86 ms**, avec zéro réutilisation.

Le bundle public a été exécuté sur iPhone simulé avec les réponses de Supabase simulées. L’ouverture, le détail d’un plat, le retour, le journal et une fiche du journal ont produit **un téléchargement complet et quatre contrôles de version**, avec réutilisation des suggestions au retour. Ce résultat vérifie le comportement du client déployé sur ce trajet. Aucun volume réel de téléchargements après activation ne peut être déduit des journaux de cette fenêtre. [Rapport comparatif initial](helpeat-rapport.md)

## Charge, tâches planifiées et imports

| Tâche Cron | Moyenne avant sur 20 min | Exécutions après | Moyenne après | Maximum après | Échecs après |
| --- | ---: | ---: | ---: | ---: | ---: |
| Projection du catalogue | — | 3 | 29,3 ms | 47,4 ms | 0 |
| Préparation quotidienne | 75,2 ms | 6 | 68,6 ms | 106,1 ms | 0 |
| Notifications Helpeat | 70,4 ms | 6 | 60,3 ms | 91,5 ms | 0 |
| Traitement des plats HOME Reviews | 31,1 ms | 6 | 34,3 ms | 53,5 ms | 0 |
| Import Rainminer HOME Reviews | 42,0 ms | 6 | 36,8 ms | 60,5 ms | 0 |

À 14 h 41, la file d’actualisation était vide. PostgreSQL comptait **10 connexions** et **0 session en attente d’un verrou**. Les compteurs SQL montrent la baisse des accès aux blocs liée à la lecture du catalogue. Le taux CPU global de l’instance Supabase n’a pas été relevé.

Les tâches d’import HOME Reviews ont continué à s’exécuter. Aucun import de menu n’a démarré ou terminé dans la fenêtre après activation. La durée de bout en bout d’un import réel reste donc à vérifier, indépendamment de la durée des passages Cron. Les sept imports terminés dans la fenêtre de référence des 24 heures avaient duré **241,3 s** en moyenne. Les écritures sources mettent le restaurant en file. La reconstruction s’exécute dans la tâche de projection.

## Retour à la lecture directe

L’opération d’administration suivante remet immédiatement en service la lecture directe. Les événements continuent à alimenter la file et le lecteur direct utilise les données HOME Reviews courantes.

```sql
select private.helpeat_set_catalog_projection(false);
```

La même fonction avec la valeur `true` exécute toujours une reconstruction complète avant de réactiver la projection. La publication a effectué une comparaison JSONB supplémentaire dans la transaction d’activation. Cette procédure est utile après un retour à la lecture directe lorsque les données HOME Reviews ont évolué.

```sql
select private.helpeat_set_catalog_projection(true);
```

## Mise à jour de la PWA

Les 14 ressources du build public contrôlées étaient disponibles. La mise à jour de la version `59aef8ed4e6fc2b6` vers `deae973030547781` a été reproduite avec les fichiers servis par GitHub Pages. Le bouton de mise à jour a activé le nouveau service worker et conservé le journal de démonstration sur iPhone 13, iPad de 7ᵉ génération et Pixel 7 simulés.
