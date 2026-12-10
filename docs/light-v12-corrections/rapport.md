# Helpeat · Corrections Light V12 C

La branche de test contient le formulaire corrigé, la reconnaissance culinaire et les nouvelles mesures. Le moteur reste Light V12 C avec GPT-6.1 Terra Medium, le catalogue commun, les menus V14 complets, 20 candidats au maximum et une répartition adaptative des résultats. Les tests de cette livraison sont locaux. Ils ont utilisé zéro appel IA payant.

## Créneau affiché et envoyé

Le formulaire FR et VI affiche la date, le moment et l’heure en heure du Vietnam avant la recherche. Les choix sont **Petit-déjeuner à 07 h 00**, **Déjeuner à 12 h 00**, **Dîner à 19 h 00**, **Maintenant** et **Heure personnalisée**. Le formulaire propose le premier créneau fixe encore disponible pendant la journée. De 19 h 01 à 21 h 29, il propose « Maintenant ». À partir de 21 h 30, il propose le déjeuner du lendemain à 12 h 00.

Le serveur valide la minute affichée et l’utilise pour les horaires, le contexte envoyé à Terra et l’identité du cache. « Voir d’autres restaurants » garde le créneau initial. Si une recherche « Maintenant » est restée ouverte jusqu’à la minute suivante, le formulaire actualise d’abord le créneau pour que l’utilisateur puisse confirmer l’heure visible. Les anciennes PWA peuvent toujours envoyer leur ancien format pendant la mise à jour.

## Correspondances culinaires

Les preuves issues du catalogue conservent les accents vietnamiens. Une variante Unicode décomposée conserve le même sens. Les expressions sans accents comme « hai san tuoi », « mon nhat » et « mon chay » donnent les mêmes candidats que leur forme accentuée dans les scénarios figés. Les synonymes du référentiel restent utilisables lorsqu’ils désignent un libellé sans ambiguïté. Une forme isolée comme « sua », « hau », « ca » ou « chay » est insuffisante comme preuve. La priorité catégorie, spécialité, puis menu reste la même.

La déduplication distingue désormais les libellés dont les accents changent le sens. Le rejeu vérifie l’intégralité des libellés précédemment transmis, des notes, des horaires et des rapports pour chaque restaurant commun aux deux versions.

## Rejeu de la recherche 42

Le rejeu utilise l’instantané du catalogue commun de l’audit, révision 6, soit 121 établissements dont 112 en zone Nha Trang. Il simule **« Hải sản tươi », deux personnes, Nha Trang**, le 11 décembre 2026. Le point GPS et le formulaire historiques ne sont plus disponibles. Avant correction, le rejeu à 07 h retrouve 19 des 20 candidats historiques et les sept restaurants recommandés.

| Heure du Vietnam | Candidats avant | Candidats après | Candidats communs | Fermés sur l’instantané d’audit | Répartition après |
| --- | ---: | ---: | ---: | ---: | --- |
| 07 h 00 | 20 | 20 | 18 | 52 | 7 principaux |
| 12 h 00 | 8 | 8 | 8 | 14 | 7 principaux et 1 alternative |
| 19 h 00 | 8 | 8 | 8 | 7 | 7 principaux et 1 alternative |

À 07 h 00, **Hủ tiếu Thái Đào** et **Bánh Mì Hội An 1996** sortent. Le rapprochement erroné de « sữa » avec « sứa » utilisait respectivement « sữa chua » et un libellé de lait de soja comme preuves de fruits de mer. **Phở Thìn** entre grâce à son plat au crabe. **Johnny Steak House 1** entre grâce à son menu documenté de crustacés et de poissons, avec horaires inconnus pour ce créneau. Le rejeu corrigé retrouve 18 des 20 candidats historiques et conserve les sept restaurants recommandés historiquement. À midi et à 19 h, l’ordre et les groupes restent identiques. Cinq libellés de menu précédemment fusionnés par normalisation réapparaissent dans ces deux rejeux.

Ces listes sont la présélection déterministe. Le classement final de Terra n’a pas été recalculé. [Données avant et après](./rejeu.json)

## Sept scénarios de configuration C

Le script vérifie l’empreinte de l’instantané V14 archivé de 103 établissements et compare la présélection de référence avec la campagne C enregistrée. Le même ordre, les mêmes groupes et les mêmes niveaux de preuve sont observés pour les sept cas. Les versions accentuées et désaccentuées ont aussi le même ordre.

| Scénario | Candidats avant → après | Principaux + alternatives |
| --- | ---: | ---: |
| Hải sản | 9 → 9 | 7 + 0 |
| Pizza | 9 → 9 | 7 + 2 |
| Steak | 15 → 15 | 7 + 3 |
| Món Nhật | 8 → 8 | 2 + 6 |
| Món chay | 5 → 5 | 5 + 0 |
| Sans catégorie précise | 11 → 11 | 7 + 3 |
| Multicritère | 12 → 12 | 7 + 1 |

## Mesures par recherche

Ces mesures sont préparées pour la route publique C de Helpeat.

| Phase | Mesure |
| --- | --- |
| Authentification | Durée de validation de l’identité et des droits |
| Lecture SQL du catalogue | Chronomètre côté Postgres, avec mode projeté, projection complétée par les changements en attente, ou lecture directe |
| Transfert du catalogue | Temps de lecture du corps par l’Edge Function, octets du corps décodé et durée totale de la RPC |
| Présélection | Durée du filtrage et de la construction des candidats |
| Prompt | Durée de construction de la requête Terra |
| Cache | Durée du hachage de la clé et de la réservation du résultat, avec indicateur de réutilisation |
| IA | Temps de la requête et de lecture/validation du résultat, tokens d’entrée, sortie, raisonnement et coût estimé |
| Enregistrement | Durée d’écriture du résultat et durée distincte de journalisation d’audit |
| Temps total | Durée serveur à la fin de la journalisation, liée à la ligne d’audit par un identifiant de trace |

Le volume est celui du corps décodé. La métrique de lecture du corps démarre après réception des en-têtes. Elle ne prétend pas isoler le temps de transit sur le réseau et le volume compressé. La durée complète de la RPC permet de voir les coûts de lecture, d’attente, de sérialisation et de transport dans leur ensemble. Aucun GPS ni souhait en texte libre n’est ajouté aux journaux. Un résultat réutilisé indique zéro nouveau token et zéro coût d’appel. Les nouvelles mesures ne peuvent pas être reconstituées rétroactivement pour la recherche 42.

Le cache des sorties avance à `menu-v14-c-3` pour que les anciennes associations culinaires ne soient pas resservies. Le cache Daily reste indépendant.

## Tests et état de publication

- **Helpeat** · 78 tests automatisés et compilation locale de la PWA avec le canal C.
- **Light V12** · 40 tests ciblés, contrôle des types Deno et comparaison SQL isolée FR/VI. Les tests SQL couvrent les chemins projeté, intermédiaire et direct, ainsi que le refus des rôles publics et le repli après erreur.
- **WebKit local** · profils iPhone 13 en vietnamien et iPad en français. Mise à jour du Service Worker et conservation de la session simulées. Le formulaire, les changements de créneau, la recherche et la pagination envoient la même minute que celle affichée. Aucun appareil physique ni appel externe n’a été utilisé.
- **Suite générale HOME Reviews** · 3 697 tests réussis, 24 en échec par dépassement de délai et deux ignorés. Les délais concernent d’autres modules, dont la rétention, les statistiques, les rapports et les campagnes d’évaluation. Cinq des 24 tests ont été rejoués avec un seul worker et un délai global de 30 s. Ils ont réussi, ainsi que trois cas de contrôle. La validation de cette livraison porte sur les tests ciblés et les rejeux.

Le SQL de mesure est préparé. La version publique, les données HOME Reviews et Helpeat Daily n’ont fait l’objet d’aucun déploiement ni d’aucune écriture de cette livraison. Après validation, appliquer le SQL de mesure avant l’Edge Function publique C, puis publier la PWA. Le lecteur précédent reste compatible pour un retour arrière.

- [Code du moteur et tests backend](https://github.com/ngpcao-spec/home-reviews-demo/tree/d1de16c8f6dab46f635a0e5bd9476130270306e4)
- [Script SQL de mesure](https://github.com/ngpcao-spec/home-reviews-demo/blob/d1de16c8f6dab46f635a0e5bd9476130270306e4/scripts/sql/helpeat-light-v12-c-timing.sql)
- [Script de rejeu hors ligne](https://github.com/ngpcao-spec/home-reviews-demo/blob/d1de16c8f6dab46f635a0e5bd9476130270306e4/scripts/replay-light-v12-c-corrections.ts)
