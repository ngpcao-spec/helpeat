# Helpeat · Terra Low avec horaires et adresses calculés par Helpeat

## Périmètre

La version d’essai utilise le même catalogue HOME Reviews de Khánh Hòa, les mêmes profils fictifs et les mêmes horaires de test que la campagne Terra Low précédente. Elle garde le classement final des plats par Terra et les limites de dix recommandations et 120 candidats. L’ajustement du prompt limite Terra au choix des plats et aux justifications. [Campagne de référence et données envoyées](https://github.com/ngpcao-spec/helpeat/tree/test-terra-latence-20261201/benchmarks/terra-latence-20261201)

Helpeat écarte les adresses fermées d’après les créneaux publiés et conserve les adresses aux horaires inconnus. Une association issue du menu ou une association manuelle publiée est prise en compte. Une proposition dérivée seulement du nom de l’établissement est exclue des recommandations quotidiennes. La note publiée sur son échelle d’origine, puis la distance, départagent les adresses éligibles. Un établissement sans note reste éligible.

L’heure de référence est l’heure au Vietnam pour un repas du jour dont le créneau de référence a commencé. Pour le prochain repas avant ce créneau, Helpeat utilise 06 h 00, 10 h 00 ou 16 h 30. Le même calcul s’applique au détail, aux autres adresses, au renouvellement et aux ouvertures depuis une notification. Un seul restaurant par plat est transmis. Les horaires complets restent disponibles dans l’interface.

## Préparation sans IA

| Repas | Plats éligibles avant → après | Établissements éligibles avant → après | Plats transmis | Adresses uniques transmises avant → après | JSON avant → après | Tokens estimés avant → après |
|---|---:|---:|---:|---:|---:|---:|
| Petit-déjeuner à 07 h 30 | 198 → 121 | 37 → 26 | 120 | 37 → 23 | 30 541 → 14 934 octets | 10 850 → 5 679 |
| Déjeuner à 11 h 00 | 198 → 185 | 37 → 33 | 120 | 37 → 30 | 30 849 → 16 363 octets | 10 972 → 6 258 |
| Dîner à 18 h 00 | 198 → 191 | 37 → 35 | 120 | 37 → 30 | 31 003 → 16 593 octets | 11 010 → 6 331 |

Le volume en octets mesure le contexte JSON seul. L’estimation locale `o200k_base` compte aussi le prompt et le schéma sans les surcoûts internes du fournisseur. Les dix choix sont calculés après constitution des candidats.

**Cas Bánh căn.** À 07 h 30, les deux adresses du catalogue sont fermées. Tiệm Bánh Căn Tháng Năm ouvre à 08 h 00. Bánh căn Thủy 34 B6 VCN Phước Hải ouvre à 15 h 30. Bánh căn est donc absent des candidats du petit-déjeuner. Au déjeuner la seule adresse éligible est Tiệm Bánh Căn Tháng Năm. Au dîner les deux adresses sont éligibles.

## Trois appels Terra Low réels

Chaque cellule présente la mesure avant puis après, suivie de la réduction par rapport à la référence. Les résultats avant sont les trois appels Terra Low de la campagne publiée. Les résultats après sont les trois appels enregistrés dans le [JSON détaillé](resultats.json).

Le temps IA va de l’envoi à OpenAI à l’événement final. Le temps total d’essai comprend aussi la préparation et la validation côté serveur. Les mesures excluent le réseau du téléphone et le rendu. Les coûts sont estimés d’après les tokens mesurés.

| Repas | Candidats envoyés | Tokens d’entrée | Tokens de sortie | Tokens de raisonnement | Temps IA | Temps total | Coût estimé par appel |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Petit-déjeuner | 120 → 120 (0 %) | 10 815 → 5 644 (47,8 %) | 411 → 310 (24,6 %) | 0 → 0 (stable à zéro) | 9,862 s → 9,157 s (7,1 %) | 9,872 s → 9,167 s (7,1 %) | 0,01557300 USD → 0,00860425 USD (44,7 %) |
| Déjeuner | 120 → 120 (0 %) | 10 937 → 6 223 (43,1 %) | 382 → 335 (12,3 %) | 0 → 0 (stable à zéro) | 9,651 s → 8,453 s (12,4 %) | 9,662 s → 8,464 s (12,4 %) | 0,01558050 USD → 0,00945300 USD (39,3 %) |
| Dîner | 120 → 120 (0 %) | 10 975 → 6 296 (42,6 %) | 367 → 312 (15,0 %) | 0 → 0 (stable à zéro) | 9,097 s → 6,949 s (23,6 %) | 9,109 s → 6,962 s (23,6 %) | 0,01555300 USD → 0,00942925 USD (39,4 %) |

### Bilan des trois repas

| Mesure | Avant | Après | Réduction |
| --- | --- | --- | --- |
| Candidats par appel | 120 | 120 | 0 % |
| Tokens d’entrée cumulés | 32 727 | 18 163 | 44,5 % |
| Tokens de sortie cumulés | 1 160 | 957 | 17,5 % |
| Tokens de raisonnement cumulés | 0 | 0 | — |
| Temps IA moyen | 9,536 s | 8,186 s | 14,2 % |
| Temps total moyen | 9,547 s | 8,198 s | 14,1 % |
| Coût moyen par appel | 0,01556883 USD | 0,00916217 USD | 41,2 % |
| Coût estimé de la série | 0,0467065 USD | 0,0274865 USD | 41,2 % |

Les tokens de raisonnement restent à zéro. Leur pourcentage de réduction est indéfini lorsque la référence vaut zéro. Le premier texte visible est passé de 1,861 s à 3,978 s en moyenne.

## Pertinence et cohérence

Les trois essais ont renvoyé dix plats distincts. Six plats sont communs aux deux versions pour chacun des repas. Les 30 adresses associées aux résultats correspondent aux adresses du contexte transmis. Les justifications ont conservé des références au journal fictif sans citer d’autre restaurant ni annoncer d’horaire.

- **Petit-déjeuner** — Phở bò et les variantes du bánh mì reprennent les habitudes fictives. La disparition du Bánh căn résulte du filtre horaire. Trois variantes de bánh canh réduisent la variété de la sélection.
- **Déjeuner** — Cơm sườn, Cơm gà et Cơm tấm conservent les habitudes à base de riz. La justification du Cơm gà correspond à la carte de Cơm Sườn Chú au lieu de citer Cơm Gà Hà. Le Bánh căn affiche Tiệm Bánh Căn Tháng Năm.
- **Dîner** — Le Cơm tấm répond au Bún chả du midi et le Gỏi gà reprend le Gỏi cuốn du repas précédent. La carte du Bánh căn indique Bánh căn Thủy, éligible à 18 h dans le catalogue.

## Recommandations après optimisation

- **Petit-déjeuner** — Bún cá, Bánh mì xíu mại, Bánh ướt thịt nướng, Phở bò, Bánh Canh Ghẹ, Bánh cuốn, Bún bò, Bánh canh tôm tít, Bánh mì ốp la - pate, Bánh canh cá lóc.
- **Déjeuner** — Cơm sườn, Cơm gà, Cơm tấm, Bánh ướt thịt nướng, Bánh Canh Ghẹ, Bún thịt nướng, 111. Cơm Chiên Dưa Bò, Bánh căn, Bánh canh cá lóc, Bún chả.
- **Dîner** — Bún cá, Bánh Canh Ghẹ, Bánh ướt thịt nướng, Bánh căn, Bún bò, Mì Quảng Nha Trang, Cơm tấm, Bánh xèo, Bánh canh tôm tít, Gỏi gà (nhỏ).

## Vérifications et état

61 tests automatisés passent. Le navigateur a été vérifié sur iPhone et iPad simulés avec parcours jusqu’à la dixième carte, détail, autres adresses et renouvellement. Le cache a une nouvelle version. Il invalide les explications lorsque l’adresse principale change et les revalide selon les horaires à la lecture. Une ancienne version du frontend reçoit le résultat de secours jusqu’à sa mise à jour.

La fonction de production est toujours en version 11. La configuration Terra Low est préparée et attend la validation des résultats. Le point d’essai a été refermé à la fin de la campagne.
