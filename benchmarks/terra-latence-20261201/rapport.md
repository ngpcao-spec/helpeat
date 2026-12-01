# Helpeat · Terra High, Medium et Low

## Protocole et périmètre

Campagne du 2026-12-01 sur le catalogue HOME Reviews figé de Khánh Hòa. Un seul appel par niveau et par repas. Les trois niveaux reçoivent 120 candidats et demandent 10 plats. Le format compact_v1, le prompt, le schéma, le plafond de sortie et les historiques fictifs sont figés. L’ordre de passage alterne entre repas et les requêtes partent en série.

**9 essais envoyés, 9 appels fournisseur confirmés, 9 résultats exploitables. Coût estimé total de 0,15026450 USD.** La facture détaillée par requête n’est pas fournie. Les tokens de raisonnement sont inclus dans la sortie.

Le temps au premier token visible part de l’envoi à OpenAI et se termine au premier delta texte. Le temps IA comprend le transport jusqu’à l’événement terminal. Le temps total d’essai inclut aussi la préparation et la validation. Les temps depuis le téléphone et les lectures Supabase en direct sont hors du protocole.

Le fichier [resultats.json](resultats.json) contient le prompt exact, le schéma, les trois contextes effectivement envoyés, leurs empreintes, les correspondances d’identifiants et les résultats détaillés. Les historiques alimentaires sont fictifs. Le point d’essai Supabase a été refermé à la fin de la campagne.

## Mesures par appel

| Repas | Terra | Plats | Préparation ms | Premier token s | Temps IA s | Total essai s | Entrée | Cache lu | Cache écrit | Sortie | Raisonnement | Coût USD |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Petit-déjeuner | High | 10 | 11,155 | 16,524 | 21,375 | 21,388 | 10 815 | 0 | 10 812 | 937 | 516 | 0,01820300 |
| Petit-déjeuner | Medium | 10 | 10,519 | 6,013 | 14,703 | 14,714 | 10 815 | 0 | 10 812 | 540 | 110 | 0,01621800 |
| Petit-déjeuner | Low | 10 | 9,779 | 1,714 | 9,862 | 9,872 | 10 815 | 0 | 10 812 | 411 | 0 | 0,01557300 |
| Déjeuner | High | 10 | 9,178 | 14,026 | 18,537 | 18,548 | 10 937 | 0 | 10 934 | 866 | 472 | 0,01800050 |
| Déjeuner | Medium | 10 | 9,695 | 5,772 | 14,122 | 14,132 | 10 937 | 0 | 10 934 | 549 | 126 | 0,01641550 |
| Déjeuner | Low | 10 | 10,336 | 2,071 | 9,651 | 9,662 | 10 937 | 0 | 10 934 | 382 | 0 | 0,01558050 |
| Dîner | High | 10 | 10,182 | 13,065 | 20,166 | 20,177 | 10 975 | 0 | 10 972 | 973 | 460 | 0,01858300 |
| Dîner | Medium | 10 | 9,963 | 5,462 | 12,464 | 12,475 | 10 975 | 0 | 10 972 | 484 | 101 | 0,01613800 |
| Dîner | Low | 10 | 11,643 | 1,800 | 9,097 | 9,109 | 10 975 | 0 | 10 972 | 367 | 0 | 0,01555300 |

## Comparaison par niveau

| Terra | Résultats | Premier token moyen s | Temps IA moyen s | Temps total moyen s | Entrée totale | Sortie totale | Raisonnement total | Coût total USD | Coût moyen USD |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| High | 3 | 14,538 | 20,026 | 20,038 | 32 727 | 2 776 | 1 448 | 0,05478650 | 0,01826217 |
| Medium | 3 | 5,749 | 13,763 | 13,773 | 32 727 | 1 573 | 337 | 0,04877150 | 0,01625717 |
| Low | 3 | 1,861 | 9,536 | 9,547 | 32 727 | 1 160 | 0 | 0,04670650 | 0,01556883 |

Le benchmark de production communiqué à 20,255 s et 0,01826175 USD sert de repère historique. Les mesures de ce rapport ont été prises sur un serveur d’essai avec des profils fictifs et un transport en streaming.

## Qualité et diversité

Relecture à l’aveugle par scénario. Les trois notes sur 5 concernent la pertinence, la diversité et la qualité des justifications. Elles reflètent une appréciation de cette campagne.

| Repas | Terra | Pertinence /5 | Diversité /5 | Justifications /5 | Premières adresses distinctes |
| --- | --- | --- | --- | --- | --- |
| Petit-déjeuner | High | 4 | 4 | 3.5 | 9 |
| Petit-déjeuner | Medium | 4 | 4 | 3.5 | 9 |
| Petit-déjeuner | Low | 4 | 4 | 3.5 | 9 |
| Déjeuner | High | 4.5 | 4 | 4 | 9 |
| Déjeuner | Medium | 4.5 | 4 | 3.5 | 9 |
| Déjeuner | Low | 4.5 | 4 | 4 | 9 |
| Dîner | High | 4.5 | 4 | 4.5 | 10 |
| Dîner | Medium | 4.5 | 4 | 4 | 10 |
| Dîner | Low | 4.5 | 4 | 4 | 10 |

| Repas | Plats communs High / Medium | High / Low | Medium / Low |
| --- | --- | --- | --- |
| Petit-déjeuner | 9 | 9 | 10 |
| Déjeuner | 8 | 9 | 9 |
| Dîner | 10 | 9 | 9 |

### Différences par repas

- **Petit-déjeuner.** High propose du Mì Quảng là où Medium et Low choisissent le Bún bò. Medium et Low retiennent les mêmes dix plats dans un ordre différent. Tous les niveaux reprennent le Phở bò fréquent et le bánh mì déjà enregistré. High et Medium signalent que les horaires de deux établissements sont inconnus. Low omet cette précision tout en évitant d’affirmer un horaire pour ces établissements.
- **Déjeuner.** Les trois niveaux exploitent les repas récents à base de riz. Medium et Low placent Cơm sườn en tête, tandis que High place le Bánh ướt thịt nướng en premier et propose Bánh canh tôm tít. Medium est le seul à retenir Phở. Low est le seul à relier explicitement le Bún bò au Bún cá consigné le matin même. Medium donne davantage d’horaires et de distances dans ses explications, avec davantage de références à des adresses alternatives.
- **Dîner.** High et Medium retiennent les mêmes dix plats dans un ordre différent. Low remplace Bánh canh tôm tít par Phở. Les trois niveaux utilisent le Bún chả du midi et les Bánh căn récents. High donne les horaires de Bún Cá Nguyên Loan et de Hải Mập et associe la note du Bánh căn à la première adresse affichée. Medium et Low utilisent davantage de justifications génériques pour les derniers choix.

### Contrôle factuel

Les 90 choix renvoient à des plats transmis. Les dix identifiants sont distincts dans chaque essai. Aucun plat ou établissement inventé n’a été relevé. Les horaires et scores contrôlés correspondent aux adresses citées dans le catalogue figé. Le risque principal observé concerne la cohérence entre le texte et l’adresse affichée.

**Cas Bánh căn au petit-déjeuner.** Les trois niveaux citent Tiệm Bánh Căn Tháng Năm, dont le créneau du mardi commence à 8 h. La carte affiche en premier Bánh căn Thủy 34 B6 VCN Phước Hải, dont le créneau enregistré commence à 15 h 30. Au moment simulé de 7 h 30, les deux créneaux commencent plus tard. Un écart d’adresse analogue apparaît dans les trois déjeuners pour le Cơm gà, où la justification cite Cơm Gà Hà tandis que la carte affiche Cơm Sườn Chú.

### Interprétation des temps et des coûts

Dans cet échantillon, Medium réduit le temps IA moyen d’environ **31 %** et Low d’environ **52 %** par rapport à High. Le délai moyen avant le premier texte passe de **14,54 s** à **5,75 s** puis **1,86 s**. OpenAI a renvoyé **zéro token lu en cache pour les neuf essais**. La quasi-totalité de l’entrée a été comptée comme écriture dans le cache de 30 minutes dans l’usage retourné par OpenAI. La préparation locale est faible devant la durée fournisseur.

Les différences qualitatives sont modestes sur ces trois profils. High fournit plusieurs justifications plus utiles pour choisir une adresse, particulièrement au dîner. Low conserve une personnalisation pertinente au déjeuner. Les trois niveaux sont exposés à l’écart entre l’adresse citée et l’adresse affichée. Trois essais par niveau permettent de comparer ces scénarios et laissent la décision ouverte.

## Recommandations et justifications exactes

### Petit-déjeuner · Terra High

**Relecture** — Le journal motive Phở bò et Bánh mì xíu mại. Le mì Quảng apporte une option distincte. Les raisons de Bánh căn, Bún chả et Cơm tấm citent une autre adresse que celle de la carte.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÚN CÁ | Bún cá là một lựa chọn đổi vị cho bữa sáng, với Bún Cá Nguyên Loan cách 1 km và mở từ 5 giờ. | Bún Cá Nguyên Loan |
| 2 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng tại Bánh cuốn Quỳnh Hoa cách 1 km, có điểm HOME Reviews khoảng 5,33/6; giờ mở cửa chưa rõ. | Bánh cuốn Quỳnh Hoa |
| 3 | Bánh mì xíu mại | Bánh mì xíu mại gợi lại món bánh mì bạn đã ăn sáng, và Bún Cá Nguyên Loan mở từ 5 giờ. | Bún Cá Nguyên Loan |
| 4 | Bánh căn | Bạn có thể thử bánh căn tại Tiệm Bánh Căn Tháng Năm, cách 2 km và mở từ 8 giờ. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 5 | MÌ QUẢNG NHA TRANG | Mì Quảng Nha Trang là lựa chọn đổi vị, có tại quán cách 3 km mở từ 6 giờ. | Cơm Sườn Trứng - Bún Thịt Nướng Tú |
| 6 | Bánh cuốn | Bánh cuốn tại Tuý Phong cách 1 km, có điểm HOME Reviews khoảng 4,5/6; giờ mở cửa chưa rõ. | Bánh cuốn Tuý Phong-Nha Trang |
| 7 | Mì Hoành Thánh | Mì Hoành Thánh có tại Quán Mỳ Hoành Thánh Hải Mập, cách 1 km và mở buổi sáng từ 6 đến 10 giờ. | Quán Mỳ Hoành Thánh Hải Mập |
| 8 | Bún chả | Bún chả có tại Bún chả phố cổ Hà Nội, cách 1 km và mở từ 6 giờ. | Bún Chả Hà Nội |
| 9 | Phở bò | Phở bò là món bạn đã ăn trong hai bữa sáng gần đây, nếu hôm nay vẫn muốn chọn món quen. | Phở bò Hà Nội - D'Linh |
| 10 | cơm tấm | Cơm tấm là lựa chọn chắc bụng, có tại CƠM TẤM 👌 NGON cách 1 km và mở từ 7 giờ. | Cơm tấm 82 Trịnh Phong |

### Petit-déjeuner · Terra Medium

**Relecture** — Le choix du Phở bò et du bánh mì s’appuie sur les petits-déjeuners enregistrés. Les détails pratiques sont utiles. Trois justifications se rapportent à des adresses alternatives.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÚN CÁ | Bún cá là lựa chọn đổi vị cho bữa sáng; Bún Cá Nguyên Loan cách 1 km và mở từ 5 giờ. | Bún Cá Nguyên Loan |
| 2 | Bánh mì xíu mại | Bạn đã ăn bánh mì vào bữa sáng, có thể thử bánh mì xíu mại tại Bún Cá Nguyên Loan cách 1 km. | Bún Cá Nguyên Loan |
| 3 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng có tại Bánh cuốn Quỳnh Hoa cách 1 km, được HOME Reviews chấm 5,33/6; chưa có giờ mở cửa. | Bánh cuốn Quỳnh Hoa |
| 4 | Bánh cuốn | Bánh cuốn Tuý Phong-Nha Trang cách 1 km, được HOME Reviews chấm 4,50/6; chưa có giờ mở cửa. | Bánh cuốn Tuý Phong-Nha Trang |
| 5 | Phở bò | Phở bò là món bạn đã ăn trong hai bữa sáng gần đây; quán D'Linh cách 4 km và mở từ 6 giờ. | Phở bò Hà Nội - D'Linh |
| 6 | Bánh căn | Bạn có thể đổi vị với bánh căn tại Tiệm Bánh Căn Tháng Năm cách 2 km, mở từ 8 giờ. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 7 | Bún bò | Bún bò là một lựa chọn khác nếu bạn muốn ăn món nước; Bún Bò Hương Giang cách 1 km và mở từ 6 giờ. | Bún Bò Hương Giang |
| 8 | cơm tấm | Cơm tấm là lựa chọn cho bữa sáng chắc bụng; CƠM TẤM NGON cách 1 km và mở từ 7 giờ. | Cơm tấm 82 Trịnh Phong |
| 9 | Mì Hoành Thánh | Mì Hoành Thánh giúp đổi món nước, với quán Hải Mập cách 1 km và mở từ 6 giờ. | Quán Mỳ Hoành Thánh Hải Mập |
| 10 | Bún chả | Bạn có thể thử bún chả tại Bún chả phố cổ Hà Nội cách 1 km, mở từ 6 giờ. | Bún Chả Hà Nội |

### Petit-déjeuner · Terra Low

**Relecture** — Même équilibre entre plats familiers et nouvelles options. Les explications sont brèves et ancrées dans le catalogue ou le journal. Trois citations d’adresse concernent des alternatives.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÚN CÁ | Bún cá là lựa chọn đổi vị cho bữa sáng, có tại Bún Cá Nguyên Loan cách 1 km và mở từ 5 giờ. | Bún Cá Nguyên Loan |
| 2 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng có tại Bánh cuốn Quỳnh Hoa cách 1 km, được HOME Reviews chấm 5,33/6. | Bánh cuốn Quỳnh Hoa |
| 3 | Bánh mì xíu mại | Bánh mì xíu mại gợi lại bữa sáng bánh mì bạn đã ăn, có tại Bún Cá Nguyên Loan mở từ 5 giờ. | Bún Cá Nguyên Loan |
| 4 | Bánh cuốn | Bánh cuốn có tại Tuý Phong-Nha Trang cách 1 km, được HOME Reviews chấm 4,50/6. | Bánh cuốn Tuý Phong-Nha Trang |
| 5 | Bún bò | Bún bò là một lựa chọn món nước khác, có tại Bún Bò Hương Giang cách 1 km và mở từ 6 giờ. | Bún Bò Hương Giang |
| 6 | Phở bò | Phở bò là món bạn đã ăn sáng hai ngày gần đây; quán D'Linh mở từ 6 giờ. | Phở bò Hà Nội - D'Linh |
| 7 | Bánh căn | Bánh căn là một lựa chọn đổi món, có tại Tiệm Bánh Căn Tháng Năm mở từ 8 giờ. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 8 | Bún chả | Bún chả có tại Bún chả phố cổ Hà Nội cách 1 km và mở từ 6 giờ. | Bún Chả Hà Nội |
| 9 | Mì Hoành Thánh | Mì Hoành Thánh là một lựa chọn món nước tại quán Hải Mập cách 1 km, mở từ 6 giờ. | Quán Mỳ Hoành Thánh Hải Mập |
| 10 | cơm tấm | Cơm tấm là lựa chọn khác cho bữa sáng, có tại CƠM TẤM 👌 NGON cách 1 km và mở từ 7 giờ. | Cơm tấm 82 Trịnh Phong |

### Déjeuner · Terra High

**Relecture** — Le profil amateur de riz est reconnu tout en laissant une place au bánh canh tôm tít et au bánh canh cua. Les raisons du cơm gà et du bánh căn renvoient à des établissements alternatifs.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng có tại Bánh cuốn Quỳnh Hoa, cách 1 km và được HOME Reviews chấm 5,33/6. | Bánh cuốn Quỳnh Hoa |
| 2 | Cơm sườn | Cơm sườn là một cách đổi món trong nhóm cơm bạn đã ăn vào các bữa trưa gần đây. | Cơm Sườn Chú - Grilled Pork Rice |
| 3 | Bánh canh tôm tít | Bánh canh tôm tít là một lựa chọn đổi vị tại quán cách bạn 1 km. | Bánh Canh Tôm Tít Thiên Ân |
| 4 | CƠM GÀ | Bạn đã ăn cơm gà vào bữa trưa ngày 29/11, và Cơm Gà Hà cách bạn 1 km. | Cơm Sườn Chú - Grilled Pork Rice |
| 5 | Bún chả | Bún chả là lựa chọn khác món cơm, với quán Bún Chả Hà Nội phục vụ buổi trưa. | Bún Chả Hà Nội |
| 6 | Bánh căn | Bạn có thể thử bánh căn tại Tiệm Bánh Căn Tháng Năm, mở cửa buổi trưa. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 7 | BÁNH CANH CUA | Bánh canh cua có tại Bánh Canh Cua Thố Đá T&N, được HOME Reviews chấm 4,21/6. | Bánh Canh Cua Thố Đá T&N |
| 8 | MÌ QUẢNG NHA TRANG | Mì Quảng Nha Trang là gợi ý đổi vị tại quán Cơm Sườn Trứng - Bún Thịt Nướng Tú. | Cơm Sườn Trứng - Bún Thịt Nướng Tú |
| 9 | cơm tấm | Cơm tấm là món bạn đã ăn hai bữa trưa gần đây, trong đó có hôm qua. | Cơm tấm 82 Trịnh Phong |
| 10 | Bún bò | Bún bò có tại Bún Bò Hương Giang, cách 1 km và phục vụ buổi trưa. | Bún Bò Hương Giang |

### Déjeuner · Terra Medium

**Relecture** — Cơm sườn est classé premier avec une raison personnalisée. Phở et Bánh cuốn complètent la sélection. Quatre justifications citent des adresses alternatives.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | Cơm sườn | Cơm sườn là cách đổi món mà vẫn gần với các bữa cơm trưa gần đây; quán Cơm Sườn Chú cách 1 km. | Cơm Sườn Chú - Grilled Pork Rice |
| 2 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng ở Bánh cuốn Quỳnh Hoa là lựa chọn đổi vị, với điểm HOME Reviews khoảng 5,33/6. | Bánh cuốn Quỳnh Hoa |
| 3 | CƠM GÀ | Bạn đã ăn cơm gà vào bữa trưa 29/11; Cơm Gà Hà cách 1 km và mở cửa từ 9h. | Cơm Sườn Chú - Grilled Pork Rice |
| 4 | MÌ QUẢNG NHA TRANG | Mì Quảng Nha Trang là một lựa chọn khác cho bữa trưa tại quán cách 3 km. | Cơm Sườn Trứng - Bún Thịt Nướng Tú |
| 5 | BÁNH CANH CUA | Bánh canh cua ở T&N có điểm HOME Reviews khoảng 4,21/6 và quán cách 2 km. | Bánh Canh Cua Thố Đá T&N |
| 6 | Bún chả | Bún chả là lựa chọn đổi vị; quán Bún chả phố cổ Hà Nội cách 1 km và mở cửa từ 6h. | Bún Chả Hà Nội |
| 7 | cơm tấm | Cơm tấm là món bạn đã ăn hai bữa trưa gần đây; quán CƠM TẤM 👌 NGON cách 1 km. | Cơm tấm 82 Trịnh Phong |
| 8 | Bánh căn | Bạn có thể thử bánh căn tại Tiệm Bánh Căn Tháng Năm, cách 2 km và mở cửa từ 8h. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 9 | Phở | Phở là một lựa chọn món nước cho bữa trưa; Phở Thìn cách 1 km và mở cửa đến 14h. | Phở Thìn |
| 10 | Bánh cuốn | Bánh cuốn tại Tuý Phong cách 1 km, với điểm HOME Reviews khoảng 4,50/6. | Bánh cuốn Tuý Phong-Nha Trang |

### Déjeuner · Terra Low

**Relecture** — Les choix de riz occupent le haut de la liste. L’explication de Bún bò reprend précisément le Bún cá du matin et les explications de Cơm gà et Bánh căn citent des adresses alternatives.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | Cơm sườn | Cơm sườn là lựa chọn đổi vị từ những bữa trưa thường có cơm; quán Cơm Sườn Chú cách 1 km. | Cơm Sườn Chú - Grilled Pork Rice |
| 2 | CƠM GÀ | Bạn đã ăn Cơm gà vào bữa trưa gần đây, và Cơm Gà Hà cách 1 km. | Cơm Sườn Chú - Grilled Pork Rice |
| 3 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng giúp đổi món; Bánh cuốn Quỳnh Hoa cách 1 km và có điểm HOME Reviews 5,33/6. | Bánh cuốn Quỳnh Hoa |
| 4 | cơm tấm | Cơm tấm đã xuất hiện hai lần trong các bữa trưa gần đây của bạn. | Cơm tấm 82 Trịnh Phong |
| 5 | Bún chả | Bún chả là lựa chọn đổi vị cho bữa trưa, có tại Bún Chả Hà Nội. | Bún Chả Hà Nội |
| 6 | MÌ QUẢNG NHA TRANG | Mì Quảng Nha Trang là một lựa chọn khác cơm, tại quán cách 3 km. | Cơm Sườn Trứng - Bún Thịt Nướng Tú |
| 7 | Bánh căn | Bạn có thể thử Bánh căn tại Tiệm Bánh Căn Tháng Năm, cách 2 km. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 8 | BÁNH CANH CUA | Bánh canh cua là lựa chọn đổi món; Bánh Canh Cua Thố Đá T&N có điểm HOME Reviews 4,21/6. | Bánh Canh Cua Thố Đá T&N |
| 9 | Bún bò | Bún bò là một món nước khác với Bún cá bạn đã ăn sáng nay. | Bún Bò Hương Giang |
| 10 | Bánh cuốn | Bánh cuốn có tại Tuý Phong-Nha Trang, cách 1 km và có điểm HOME Reviews 4,50/6. | Bánh cuốn Tuý Phong-Nha Trang |

### Dîner · Terra High

**Relecture** — Considère le repas récent et donne davantage de détails pratiques, notamment l’horaire du mì hoành thánh. La justification de Bánh căn se réfère à la première adresse. Celle de Cơm tấm cite une alternative.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÚN CÁ | Bún cá là một cách đổi vị từ các món bún bạn đã ăn; Bún Cá Nguyên Loan cách 1 km và phục vụ đến 22h. | Bún Cá Nguyên Loan |
| 2 | cơm tấm | Cơm tấm giúp đổi món sau bữa trưa ăn bún chả; quán CƠM TẤM 👌 NGON cách 1 km. | Cơm tấm 82 Trịnh Phong |
| 3 | BÁNH CANH CUA | Bạn có thể thử bánh canh cua tại T&N, nơi có điểm HOME Reviews khoảng 4,21/6. | Bánh Canh Cua Thố Đá T&N |
| 4 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng có tại Bánh cuốn Quỳnh Hoa, cách 1 km và có điểm HOME Reviews khoảng 5,33/6. | Bánh cuốn Quỳnh Hoa |
| 5 | Bún bò | Bún bò là món bạn đã ăn tối hôm 29/11; Bún Bò Hương Giang cách 1 km. | Bún Bò Hương Giang |
| 6 | Bánh canh tôm tít | Bánh canh tôm tít là một lựa chọn khác cho bữa tối, có tại quán Thiên Ân cách 1 km. | Bánh Canh Tôm Tít Thiên Ân |
| 7 | BANH XEO | Bạn có thể đổi sang bánh xèo tại quán cô Xuyên, cách 1 km. | Bánh xèo cô Xuyên |
| 8 | Mì Hoành Thánh | Mì hoành thánh là lựa chọn để đổi món bún; quán Hải Mập cách 1 km và phục vụ đến 20h. | Quán Mỳ Hoành Thánh Hải Mập |
| 9 | Bánh căn | Bánh căn là món bạn đã ăn hai bữa tối gần đây; quán Thủy cách 2 km và có điểm HOME Reviews khoảng 3,70/6. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 10 | Cơm sườn | Cơm sườn là một lựa chọn khác cho bữa tối tại quán Cơm Sườn Chú cách 1 km. | Cơm Sườn Chú - Grilled Pork Rice |

### Dîner · Terra Medium

**Relecture** — La liste relie Cơm tấm au déjeuner, Bún bò au dîner du 29 novembre et Bánh căn aux repas précédents. Plusieurs raisons de fin de liste sont génériques. L’adresse citée pour Cơm tấm est une alternative.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÚN CÁ | Bún cá là một lựa chọn đổi vị, có tại Bún Cá Nguyên Loan cách 1 km. | Bún Cá Nguyên Loan |
| 2 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng có tại Bánh cuốn Quỳnh Hoa, quán được HOME Reviews chấm 5,33/6. | Bánh cuốn Quỳnh Hoa |
| 3 | cơm tấm | Cơm tấm giúp bạn đổi món sau bữa trưa ăn bún chả; quán CƠM TẤM NGON cách 1 km. | Cơm tấm 82 Trịnh Phong |
| 4 | Bún bò | Bún bò là món bạn đã ăn vào bữa tối ngày 29/11, có tại Bún Bò Hương Giang cách 1 km. | Bún Bò Hương Giang |
| 5 | BÁNH CANH CUA | Bánh canh cua có tại T&N, quán được HOME Reviews chấm 4,21/6. | Bánh Canh Cua Thố Đá T&N |
| 6 | Bánh căn | Bánh căn là món bạn đã ăn hai lần vào bữa tối gần đây, nếu muốn chọn lại món quen. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 7 | Mì Hoành Thánh | Mì Hoành Thánh là một lựa chọn khác cho bữa tối, có tại quán Hải Mập cách 1 km. | Quán Mỳ Hoành Thánh Hải Mập |
| 8 | Cơm sườn | Cơm sườn là một lựa chọn đổi vị, có tại Cơm Sườn Chú cách 1 km. | Cơm Sườn Chú - Grilled Pork Rice |
| 9 | BANH XEO | Bánh xèo là một lựa chọn khác thuộc nhóm bánh bạn đã ăn gần đây. | Bánh xèo cô Xuyên |
| 10 | Bánh canh tôm tít | Bánh canh tôm tít có tại quán Thiên Ân cách 1 km, nếu bạn muốn thử món khác. | Bánh Canh Tôm Tít Thiên Ân |

### Dîner · Terra Low

**Relecture** — La liste combine les plats familiers et la variation. Elle relie la sélection au déjeuner et situe le dernier Bánh căn. Cơm tấm est présenté sans nom d’établissement dans la justification.

| Rang | Plat | Justification exacte de Terra | Premier restaurant affiché |
| --- | --- | --- | --- |
| 1 | BÚN CÁ | Bún cá đổi vị từ món bún quen thuộc, có tại Bún Cá Nguyên Loan cách 1 km. | Bún Cá Nguyên Loan |
| 2 | BÁNH ƯỚT THỊT NƯỚNG | Bánh ướt thịt nướng có tại Bánh cuốn Quỳnh Hoa, quán cách 1 km và đạt 5,33/6 trên HOME Reviews. | Bánh cuốn Quỳnh Hoa |
| 3 | BÁNH CANH CUA | Bánh canh cua là lựa chọn khác cho bữa tối, có tại T&N cách 2 km và đạt 4,21/6 trên HOME Reviews. | Bánh Canh Cua Thố Đá T&N |
| 4 | cơm tấm | Cơm tấm giúp đổi món sau bữa trưa ăn bún chả, có tại quán cách 1 km. | Cơm tấm 82 Trịnh Phong |
| 5 | BANH XEO | Bánh xèo là một lựa chọn khác trong nhóm bánh bạn đã dùng gần đây. | Bánh xèo cô Xuyên |
| 6 | Bún bò | Bún bò là món bạn đã ăn tối hôm 29/11, có tại Bún Bò Hương Giang cách 1 km. | Bún Bò Hương Giang |
| 7 | Cơm sườn | Cơm sườn là lựa chọn cho bữa tối tại quán cách 1 km. | Cơm Sườn Chú - Grilled Pork Rice |
| 8 | Bánh căn | Bánh căn là món bạn đã dùng hai lần vào bữa tối, gần nhất hôm qua. | Bánh căn Thủy 34 B6 VCN Phước Hải |
| 9 | Phở | Phở là một lựa chọn đổi vị, có tại Phở Thìn cách 1 km. | Phở Thìn |
| 10 | Mì Hoành Thánh | Mì Hoành Thánh là lựa chọn khác cho bữa tối, có tại quán Hải Mập cách 1 km. | Quán Mỳ Hoành Thánh Hải Mập |
