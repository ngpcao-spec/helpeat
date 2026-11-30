# Light V12 · Comparatif des dix appels réels

Nha Trang, 30 novembre 2026, 19 h heure du Vietnam. Les cinq demandes ont été formulées en vietnamien. Le catalogue figé comprend 74 fiches actives, dont 67 dans la zone avant contrôle des horaires et déduplication. Les scénarios sans nombre explicite ont été fixés à deux convives.

**10 appels terminés, 10 réponses structurellement valides, 20 candidats par appel. Coût estimé total de 0,351519 USD.** OpenAI n’a pas renvoyé de montant facturé. Aucune relance ni appel V11.

Pour chaque scénario, Sol et Terra ont reçu exactement les mêmes candidats, dans le même ordre, avec les mêmes données, instructions et schéma.

## Totaux par modèle

| Configuration | Appels | Résultats | Entrée | Sortie | Dont réflexion | Latence moyenne | Max. | Estimation USD |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-6.1 Sol Low | 5 | 28 | 75 460 | 3 909 | 241 | 15,832 s | 18,490 s | 0,227733 |
| GPT-6.1 Terra High | 5 | 30 | 75 460 | 5 893 | 3 170 | 21,927 s | 25,221 s | 0,123786 |
| Campagne | 10 | 58 | 150 920 | 9 802 | 3 411 | 18,880 s | 25,221 s | 0,351519 |

Les mesures de jetons viennent des réponses OpenAI. La réflexion est déjà incluse dans la sortie. Les reçus indiquent 150 890 jetons écrits en cache 30 minutes et zéro lecture du cache, sur 150 920 jetons d’entrée. Le calcul sépare ces écritures de l’entrée standard et applique les tarifs Standard de chaque modèle.
[Tarification OpenAI](https://developers.openai.com/api/docs/pricing?latest-pricing-expanded=true)

## Mesures par appel

| Essai | Configuration | Candidats | Principaux | Alternatives | Entrée | Sortie | Dont réflexion | Durée | Estimation USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B1 | GPT-6.1 Sol Low | 20 | 2 | 4 | 14 244 | 584 | 0 | 13,413 s | 0,041449 |
| C1 | GPT-6.1 Terra High | 20 | 2 | 4 | 14 244 | 1 068 | 516 | 20,638 s | 0,023144 |
| B2 | GPT-6.1 Sol Low | 20 | 4 | 2 | 14 994 | 808 | 62 | 15,940 s | 0,045564 |
| C2 | GPT-6.1 Terra High | 20 | 4 | 2 | 14 994 | 1 028 | 540 | 17,978 s | 0,023882 |
| B3 | GPT-6.1 Sol Low | 20 | 4 | 2 | 15 847 | 758 | 0 | 14,311 s | 0,047196 |
| C3 | GPT-6.1 Terra High | 20 | 4 | 2 | 15 847 | 1 135 | 574 | 20,946 s | 0,025483 |
| B4 | GPT-6.1 Sol Low | 20 | 4 | 2 | 16 297 | 910 | 57 | 17,007 s | 0,049841 |
| C4 | GPT-6.1 Terra High | 20 | 4 | 2 | 16 297 | 1 374 | 850 | 25,221 s | 0,027241 |
| B5 | GPT-6.1 Sol Low | 20 | 2 | 2 | 14 078 | 849 | 122 | 18,490 s | 0,043684 |
| C5 | GPT-6.1 Terra High | 20 | 4 | 2 | 14 078 | 1 288 | 690 | 24,854 s | 0,024037 |

## Comparaison qualitative

### 1. Bún bò pour deux personnes

Les deux placent Bún Bò Hương Giang puis Bún Bò Huế 1992 en tête. Le menu et les spécialités permettent de documenter ces deux correspondances. Ils partagent trois des quatre alternatives. Sol ajoute MaXi’s pour changer franchement de cuisine, tandis que Terra retient Bánh cuốn Tuý Phong et signale les réserves de ses avis sur la température des plats, la fraîcheur rapportée et le service. Terra place « bún bò non confirmé » dans le champ des critères non satisfaits. Cette phrase décrit une absence de preuve, donc une incertitude sur le menu. Les deux modèles respectent la répartition 2 + 4 demandée par le lot.

### 2. Fruits de mer au calme pour six personnes

Les six restaurants sont identiques et dans le même ordre. Little Corner et Mắm combinent des plats de la mer documentés et une déclaration de calme. Mai Hương et I Restaurant ont des menus pertinents, mais le calme reste à confirmer. Les deux modèles relèvent la musique live quand elle est déclarée. Sol précise davantage le compromis et indique explicitement que MaXi’s et Kerala Palace sont des changements de cuisine. Terra laisse le champ des critères non satisfaits vide pour ces deux alternatives. Les données ne permettent pas de garantir une table de six.

### 3. Repas familial pour huit, climatisation souhaitée

Les deux renvoient quatre choix principaux et deux alternatives. Sol met MaXi’s en tête et choisit Mắm en quatrième position. Terra met Green Home en tête et remplace Mắm par Shabu Ssam BBQ. Les deux signalent la fermeture de Nha Trang xưa à 21 h et la nécessité de vérifier la climatisation et une table de huit. Pinsa est une alternative avec horaires inconnus. Sol attribue correctement quatre avis au point de service qui combine attente et couverts manquants. Terra rattache les quatre avis à la seule attente des pâtes. Le rapport ne donne pas ce décompte précis pour ce seul motif.

### 4. Repas professionnel au calme avec un bon service

Les deux choisissent les mêmes quatre adresses principales et les mêmes deux alternatives. Sol place MaXi’s puis Stockholm Bistro en tête. Terra place Mắm puis MaXi’s et avertit immédiatement de la musique live à Mắm. Les deux signalent les limites des données sur la qualité du service dans les quatre premiers établissements. Stockholm est déclaré comme servant le dîner. Sol distingue cette déclaration du menu fourni, principalement matinal, et recommande de vérifier les plats du soir. Les constats positifs sur le service de Bánh cuốn Quỳnh Hoa sont attribués aux avis et ses horaires restent inconnus.

### 5. Découverte sans préférence culinaire

Sol retourne deux principaux et deux alternatives. Le schéma permet de rendre moins de six choix et Sol n’explique pas explicitement l’omission des deux places restantes. Terra remplit les six places et ajoute Bánh cuốn Tuý Phong et Bánh căn Thủy parmi les principaux. Ces choix apportent des expériences locales supplémentaires, avec des réserves explicites sur l’attente, la qualité, l’hygiène ou l’ambiance selon les fiches. Sol diversifie ses deux alternatives avec la cuisine indienne et le barbecue texan. Terra choisit la cuisine indienne et les fruits de mer. Les deux premiers principaux ont des horaires inconnus chez les deux modèles.

## Contrôles et écarts

- Les 58 choix correspondent à des établissements du lot transmis. Aucun identifiant hors liste, doublon intra-réponse ni permutation entre principaux et alternatives. Les deux modèles utilisent les mêmes deux correspondances directes pour Bún bò et les mêmes quatre correspondances documentées pour les fruits de mer.
- Aucun modèle ne garantit une capacité de six ou huit, une table disponible ou une climatisation. Les cinq demandes portent sur des préférences. Cette campagne ne mesure donc pas le respect d’une contrainte obligatoire formulée explicitement.
- Le contrôle qualitatif a relevé une attribution trop précise du chiffre de quatre avis chez Terra pour Pinsa. Les termes « bình dân » chez Terra pour Bánh cuốn Quỳnh Hoa invitent aussi à la prudence. Le dossier de cet établissement ne documente pas un niveau de prix. Aucun prix chiffré n’a été ajouté. Ces points concernent les explications, dont la validation des identifiants n’établit pas l’exactitude.
- Sol fournit parfois des justifications opérationnelles plus détaillées, notamment sur les menus, le bruit et le choix d’une table. Terra remplit les six propositions dans les cinq scénarios et signale clairement les risques du scénario Découverte. Une seule réponse par configuration et par demande limite la portée de la comparaison.

## Diagnostic V11 sans appel IA

À 19 h lundi, Bánh căn Thủy 34 B6 VCN Phước Hải possède une plage documentée de 15 h 30 à 20 h 30. Les quatre fiches actuelles de Bánh cuốn Tuý Phong-Nha Trang, Bánh cuốn Quỳnh Hoa, Pinsa De Roma et Bánh Canh Cua Thố Đá T&N n’ont pas de planning vérifiable dans leur fiche sauvegardée. V11 renvoie le motif HOURS_NOT_VERIFIABLE pour chacune et les exclut quand une heure est demandée. V11 a donc un seul candidat. V12 conserve les horaires inconnus et les signale. Le moteur V11 et ses données restent intacts.

## Exécution

La fonction Supabase temporaire a exécuté les seuls dix créneaux B1 à C5 à partir des requêtes figées. Elle a utilisé la clé OpenAI stockée côté serveur. La capacité signée était liée au compte pilote autorisé, vérifié côté serveur, et n’ouvrait aucun accès à Helpeat ou à HOME Reviews. Le contrôle a refusé une requête anonyme, un autre identifiant de compte et un créneau V11. Le stockage privé a vérifié la réservation unique.

Après archivage des dix reçus, le stockage temporaire, la fonction et le secret de campagne ont été retirés. La suppression du point d’entrée a été confirmée par HTTP 404. V12 n’a pas été déployé dans les applications. Le choix de modèle reste ouvert.

## Résultats intégraux par appel

Les classements ci-dessous suivent l’ordre exact de la réponse. Les raisons, vigilances, incertitudes et écarts sont reproduits en vietnamien pour conserver les formulations d’origine. Le tiret indique un champ vide.

### 1. Bún bò pour deux personnes

Demande transmise · « Bún bò cho 2 người. »

#### B1 · GPT-6.1 Sol Low

**2 principaux et 4 alternatives** · 20 candidats · 14 244 entrée · 584 sortie dont 0 réflexion · 13,413 s · 0,041449 USD estimés.

**1. Bún Bò Hương Giang · Principal**

- Justification · « Bún Bò Hương Giang có bún bò được ghi nhận cả trong thực đơn lẫn món đặc trưng, đúng mong muốn của hai bạn; lịch công bố mở cửa lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa rõ tình trạng bàn cho 2 người vào giờ đến. »
- Critères non satisfaits · —

**2. Bún Bò Huế 1992 · Principal**

- Justification · « Bún Bò Huế 1992 là lựa chọn đúng món với bún bò Huế trong thực đơn và danh sách đặc trưng; lịch công bố phù hợp bữa tối lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa rõ chỗ ngồi và tình trạng bàn cho 2 người. »
- Critères non satisfaits · —

**3. Bánh cuốn Quỳnh Hoa · Alternative**

- Justification · « Nếu hai bạn muốn đổi sang bánh ướt thịt nướng, Bánh cuốn Quỳnh Hoa có phản hồi tốt về nước chấm và phục vụ nhanh, thân thiện; đây là trải nghiệm đổi món, không phải gợi ý bún bò. »
- Vigilance · « Một khách phản ánh khu ngồi ngoài trời không đáp ứng được khi mưa. »
- À vérifier · « Chưa rõ giờ mở cửa lúc 19:00 và bàn cho 2 người. »
- Critères non satisfaits · —

**4. Phở Lý Quốc Sư - Mai Xuân Thưởng · Alternative**

- Justification · « Phở Lý Quốc Sư - Mai Xuân Thưởng là phương án đổi sang phở cho hai bạn; có phục vụ tại chỗ, thuộc tính đón nhóm và lịch mở cửa bao gồm 19:00. »
- Vigilance · —
- À vérifier · « Chưa xác nhận bàn trống cho 2 người. » / « Chưa có dữ liệu đánh giá chất lượng và phục vụ trong hồ sơ cung cấp. »
- Critères non satisfaits · —

**5. Phở Thìn · Alternative**

- Justification · « Phở Thìn bổ sung lựa chọn đổi vị với phở hoặc bún chả trong thực đơn; có phục vụ bữa tối và lịch công bố mở lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa xác nhận bàn trống cho 2 người. » / « Chưa có dữ liệu đánh giá chất lượng và phục vụ trong hồ sơ cung cấp. »
- Critères non satisfaits · —

**6. MaXi's · Alternative**

- Justification · « Nếu muốn đổi hẳn phong cách, MaXi's có pizza, mì Ý và bít tết; thuộc tính công bố ghi nhận không gian ấm cúng, yên tĩnh và lịch mở cửa phù hợp bữa tối của hai bạn. »
- Vigilance · —
- À vérifier · « Chưa xác nhận bàn trống cho 2 người. » / « Chưa có dữ liệu đánh giá chất lượng và phục vụ trong hồ sơ cung cấp. »
- Critères non satisfaits · —

#### C1 · GPT-6.1 Terra High

**2 principaux et 4 alternatives** · 20 candidats · 14 244 entrée · 1 068 sortie dont 516 réflexion · 20,638 s · 0,023144 USD estimés.

**1. Bún Bò Hương Giang · Principal**

- Justification · « Bún Bò Hương Giang có bún bò trong thực đơn, có phục vụ tại quán và theo lịch mở cửa lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa rõ còn chỗ cho 2 người. »
- Critères non satisfaits · —

**2. Bún Bò Huế 1992 · Principal**

- Justification · « Bún Bò Huế 1992 có bún bò Huế trong thực đơn và theo lịch mở cửa lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa rõ hình thức phục vụ tại quán và chỗ cho 2 người. »
- Critères non satisfaits · —

**3. Phở Lý Quốc Sư - Mai Xuân Thưởng · Alternative**

- Justification · « Phở Lý Quốc Sư - Mai Xuân Thưởng là lựa chọn đổi sang phở; quán có phục vụ tại chỗ và theo lịch mở cửa lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa rõ còn chỗ cho 2 người. »
- Critères non satisfaits · « Không có bún bò được xác nhận trong thực đơn cung cấp. »

**4. Phở Thìn · Alternative**

- Justification · « Phở Thìn có phở và bún chả để hai bạn đổi món; theo lịch quán mở cửa lúc 19:00. »
- Vigilance · —
- À vérifier · « Chưa rõ còn chỗ cho 2 người. »
- Critères non satisfaits · « Không có bún bò được xác nhận trong thực đơn cung cấp. »

**5. Bánh cuốn Quỳnh Hoa · Alternative**

- Justification · « Bánh cuốn Quỳnh Hoa có bánh ướt thịt nướng; khách khen nước chấm và phục vụ nhanh, thân thiện. »
- Vigilance · « Một khách cho biết chỗ ngồi ngoài trời không đáp ứng được khi mưa. »
- À vérifier · « Chưa rõ giờ mở cửa lúc 19:00 và chỗ cho 2 người. »
- Critères non satisfaits · « Không có bún bò được xác nhận trong thực đơn cung cấp. »

**6. Bánh cuốn Tuý Phong-Nha Trang · Alternative**

- Justification · « Bánh cuốn Tuý Phong-Nha Trang là lựa chọn đổi sang bánh cuốn, được một số khách khen mềm mịn. »
- Vigilance · « Một số khách phản ánh món chưa nóng hoặc hơi khô; một khách phản ánh rau có dấu hiệu ôi, cần kiểm tra. » / « Có khách phản ánh phục vụ nhầm yêu cầu hoặc chậm. »
- À vérifier · « Chưa rõ giờ mở cửa lúc 19:00 và chỗ cho 2 người. »
- Critères non satisfaits · « Không có bún bò được xác nhận trong thực đơn cung cấp. »

### 2. Fruits de mer au calme pour six personnes

Demande transmise · « Hải sản cho 6 người, ưu tiên quán yên tĩnh. »

#### B2 · GPT-6.1 Sol Low

**4 principaux et 2 alternatives** · 20 candidats · 14 994 entrée · 808 sortie dont 62 réflexion · 15,940 s · 0,045564 USD estimés.

**1. Little Corner Restaurant · Principal**

- Justification · « Little Corner Restaurant cân bằng tốt hai mong muốn: có tôm nướng muối ớt, súp hải sản và salad tôm; đồng thời có thuộc tính yên tĩnh và phù hợp nhóm. »
- Vigilance · « Dữ liệu ghi không nhận đặt bàn; nên kiểm tra cách bố trí chỗ cho nhóm trước khi đến. »
- À vérifier · « Chưa xác nhận bàn liền cho 6 người lúc 19:00 và mức ồn thực tế hôm đó. »
- Critères non satisfaits · —

**2. Mắm Restaurant - Hidden Vietnamese Flavors · Principal**

- Justification · « Mắm Restaurant - Hidden Vietnamese Flavors có mì xào hải sản, gỏi cá Nam Ô và chả giò cá trích để nhóm gọi chung. Có thuộc tính yên tĩnh, phù hợp nhóm và có phòng riêng. »
- Vigilance · « Có nhạc sống; nên hỏi lịch biểu diễn và xin khu ngồi xa nhạc để dễ trò chuyện. »
- À vérifier · « Chưa xác nhận bàn 6 người, phòng riêng còn trống hay mức ồn trong giờ ăn. »
- Critères non satisfaits · —

**3. Mai Hương Restaurant - Nha Trang · Principal**

- Justification · « Mai Hương Restaurant - Nha Trang phù hợp nếu nhóm ưu tiên độ đa dạng hải sản: có lẩu ghẹ, lẩu Thái hải sản, mực tươi chiên giòn cùng nhiều loại sò, ốc; có thông tin phù hợp nhóm. »
- Vigilance · « Có nhạc sống, cần hỏi trước nếu ưu tiên bữa tối yên tĩnh. »
- À vérifier · « Chưa có bằng chứng về độ yên tĩnh. » / « Chưa xác nhận bàn liền cho 6 người vào giờ dự kiến. »
- Critères non satisfaits · —

**4. I Restaurant · Principal**

- Justification · « I Restaurant là lựa chọn chuyên hải sản cho bữa ăn chung, với cua gạch sốt bơ tỏi, nghêu hấp sả và gỏi mực chua cay; có thông tin phù hợp nhóm và nhận đặt bàn. »
- Vigilance · « Có nhạc sống; nên yêu cầu khu ngồi xa sân khấu nếu có. »
- À vérifier · « Chưa xác định mức độ yên tĩnh. » / « Chưa xác nhận bàn 6 người còn trống lúc 19:00. »
- Critères non satisfaits · —

**5. MaXi's · Alternative**

- Justification · « MaXi's là phương án đổi vị sang pizza và bít tết, không phải lựa chọn thay thế trực tiếp cho bữa hải sản. Có thuộc tính yên tĩnh, phù hợp nhóm và có phòng riêng để cân nhắc cho cuộc trò chuyện của 6 người. »
- Vigilance · —
- À vérifier · « Chưa xác nhận bàn 6 người hoặc phòng riêng còn trống; thuộc tính yên tĩnh không bảo đảm mức ồn thực tế. »
- Critères non satisfaits · « Phương án đổi sang pizza và bít tết, không đáp ứng trọng tâm bữa hải sản. »

**6. Kerala Palace Authentic Indian Restaurant · Alternative**

- Justification · « Kerala Palace Authentic Indian Restaurant dành cho nhóm muốn đổi trải nghiệm sang món Ấn như butter chicken, naan và dosa. Có thuộc tính yên tĩnh, phù hợp nhóm và có phòng riêng. »
- Vigilance · —
- À vérifier · « Chưa xác nhận bàn 6 người, tình trạng phòng riêng và độ yên tĩnh vào tối dự kiến. »
- Critères non satisfaits · « Đây là phương án đổi sang ẩm thực Ấn, không phải lựa chọn trực tiếp cho bữa hải sản. »

#### C2 · GPT-6.1 Terra High

**4 principaux et 2 alternatives** · 20 candidats · 14 994 entrée · 1 028 sortie dont 540 réflexion · 17,978 s · 0,023882 USD estimés.

**1. Little Corner Restaurant · Principal**

- Justification · « Little Corner Restaurant có nhiều món hải sản, tôm và súp hải sản; quán được ghi nhận là yên tĩnh và phù hợp với nhóm. »
- Vigilance · « Quán được ghi nhận là không nhận đặt chỗ. »
- À vérifier · « Chưa xác nhận được bàn cho 6 người. »
- Critères non satisfaits · —

**2. Mắm Restaurant - Hidden Vietnamese Flavors · Principal**

- Justification · « Mắm Restaurant - Hidden Vietnamese Flavors có mì xào hải sản và các món cá, tôm; quán được ghi nhận là yên tĩnh, có phòng riêng và nhận đặt bàn. »
- Vigilance · « Quán có nhạc sống; nên hỏi trước về độ yên tĩnh và phòng riêng. »
- À vérifier · « Chưa xác nhận được bàn cho 6 người. »
- Critères non satisfaits · —

**3. Mai Hương Restaurant - Nha Trang · Principal**

- Justification · « Mai Hương Restaurant - Nha Trang chuyên hải sản, có nhiều lựa chọn như lẩu ghẹ, tôm và mực; quán được ghi nhận phù hợp với nhóm. »
- Vigilance · « Quán có nhạc sống. »
- À vérifier · « Chưa rõ độ yên tĩnh và khả năng nhận bàn 6 người. »
- Critères non satisfaits · —

**4. I Restaurant · Principal**

- Justification · « I Restaurant chuyên hải sản, có cua, hàu và nghêu; quán được ghi nhận phù hợp với nhóm và nhận đặt bàn. »
- Vigilance · « Quán có nhạc sống. »
- À vérifier · « Chưa rõ độ yên tĩnh và khả năng nhận bàn 6 người. »
- Critères non satisfaits · —

**5. MaXi's · Alternative**

- Justification · « MaXi's là lựa chọn đổi vị với pizza và bít tết; quán được ghi nhận là yên tĩnh và phù hợp với nhóm. »
- Vigilance · —
- À vérifier · « Chưa xác nhận được bàn cho 6 người. »
- Critères non satisfaits · —

**6. Kerala Palace Authentic Indian Restaurant · Alternative**

- Justification · « Kerala Palace Authentic Indian Restaurant mang đến trải nghiệm ẩm thực Ấn Độ khác biệt; quán được ghi nhận là yên tĩnh và phù hợp với nhóm. »
- Vigilance · —
- À vérifier · « Chưa xác nhận được bàn cho 6 người. »
- Critères non satisfaits · —

### 3. Repas familial pour huit, climatisation souhaitée

Demande transmise · « Bữa ăn gia đình cho 8 người, ưu tiên quán có máy lạnh. »

#### B3 · GPT-6.1 Sol Low

**4 principaux et 2 alternatives** · 20 candidats · 15 847 entrée · 758 sortie dont 0 réflexion · 14,311 s · 0,047196 USD estimés.

**1. MaXi's · Principal**

- Justification · « MaXi's phù hợp để cân nhắc đầu tiên cho gia đình 8 người: có thông tin đón nhóm, không gian yên tĩnh, phòng riêng và thực đơn đa dạng từ pizza, mì Ý đến cơm, bít tết; có thực đơn trẻ em. »
- Vigilance · —
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Cần hỏi khả năng bố trí bàn chung hoặc phòng riêng cho 8 người lúc 19:00 ngày 30/11. »
- Critères non satisfaits · —

**2. Nhà hàng Green Home · Principal**

- Justification · « Nhà hàng Green Home có thông tin phù hợp gia đình và nhóm, nhận đặt chỗ và có phòng riêng. Thực đơn gồm rau, súp, hải sản và các đĩa thịt, thuận tiện cân nhắc cho bữa ăn chung. »
- Vigilance · —
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Chưa rõ bàn hoặc phòng riêng có đủ chỗ cho 8 người và còn trống vào giờ dự kiến hay không. »
- Critères non satisfaits · —

**3. Nhà hàng Nha Trang xưa · Principal**

- Justification · « Nhà hàng Nha Trang xưa là lựa chọn món Việt cho cả nhà, có canh, rau, đậu hũ và lẩu trong thực đơn được cung cấp; có thông tin đón nhóm, phòng riêng, ghế cao và thực đơn trẻ em. »
- Vigilance · « Lịch công bố đóng cửa lúc 21:00, nên gia đình cần cân đối thời gian dùng bữa từ 19:00. »
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Cần xác nhận chỗ ngồi chung cho 8 người và tình trạng phòng riêng. »
- Critères non satisfaits · —

**4. Mắm Restaurant - Hidden Vietnamese Flavors · Principal**

- Justification · « Mắm Restaurant - Hidden Vietnamese Flavors phù hợp nếu gia đình muốn dùng món Việt với bánh hỏi thịt nướng chả giò, các món gỏi và rau xào. Có thông tin phù hợp gia đình, đón nhóm, phòng riêng và nhận đặt chỗ. »
- Vigilance · —
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Chưa xác nhận bàn hoặc phòng riêng cho 8 người vào giờ dự kiến. »
- Critères non satisfaits · —

**5. Bánh cuốn Quỳnh Hoa · Alternative**

- Justification · « Bánh cuốn Quỳnh Hoa là phương án đổi sang bữa ăn kiểu quán nhỏ với bánh ướt thịt nướng; các đánh giá khen nước chấm, sự sạch sẽ và phục vụ nhanh, thân thiện. »
- Vigilance · « Một khách phản ánh khu ngồi ngoài trời không đáp ứng được chỗ ngồi khi mưa. »
- À vérifier · « Chưa rõ giờ mở cửa vào 19:00 ngày 30/11. » / « Chưa xác nhận có máy lạnh hoặc đủ chỗ cho gia đình 8 người. »
- Critères non satisfaits · —

**6. Pinsa De Roma · Alternative**

- Justification · « Pinsa De Roma bổ sung trải nghiệm pinsa và mì Ý; khách có lời khen đế pinsa xốp, mì chín vừa và không gian ấm cúng, phù hợp khi cả nhà muốn đổi phong cách ăn. »
- Vigilance · « Bốn đánh giá riêng biệt phản ánh phục vụ chậm hoặc thiếu đồ dùng; đây là điểm cần cân nhắc với nhóm 8 người. » / « Có phản ánh về tiếng video lớn và khói thuốc bay vào khu ăn. »
- À vérifier · « Chưa rõ giờ mở cửa vào thời điểm dự kiến. » / « Chưa xác nhận có máy lạnh và khả năng xếp chỗ cho 8 người. »
- Critères non satisfaits · —

#### C3 · GPT-6.1 Terra High

**4 principaux et 2 alternatives** · 20 candidats · 15 847 entrée · 1 135 sortie dont 574 réflexion · 20,946 s · 0,025483 USD estimés.

**1. Nhà hàng Green Home · Principal**

- Justification · « Nhà hàng Green Home được ghi nhận phù hợp gia đình và nhóm, có thực đơn đa dạng cùng các món dùng chung. »
- Vigilance · —
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Chưa xác nhận chỗ cho 8 người vào giờ dự kiến. »
- Critères non satisfaits · —

**2. MaXi's · Principal**

- Justification · « MaXi's có pizza, mì Ý và bít tết; được ghi nhận phù hợp gia đình, có thực đơn trẻ em và phòng riêng. »
- Vigilance · —
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Chưa xác nhận chỗ cho 8 người hoặc phòng riêng còn trống. »
- Critères non satisfaits · —

**3. Nhà hàng Nha Trang xưa · Principal**

- Justification · « Nhà hàng Nha Trang xưa phục vụ món Việt như canh, rau và lẩu; được ghi nhận phù hợp gia đình và nhóm. »
- Vigilance · « Giờ niêm yết đóng cửa lúc 21:00, hai giờ sau thời điểm dự kiến dùng bữa. »
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Chưa xác nhận chỗ cho 8 người vào giờ dự kiến. »
- Critères non satisfaits · —

**4. Shabu Ssam BBQ Restaurant · Principal**

- Justification · « Shabu Ssam BBQ Restaurant có các combo thịt và hải sản; được ghi nhận phù hợp gia đình, có thực đơn trẻ em và phòng riêng. »
- Vigilance · —
- À vérifier · « Chưa xác nhận có máy lạnh. » / « Chưa xác nhận chỗ cho 8 người hoặc phòng riêng còn trống. »
- Critères non satisfaits · —

**5. Pinsa De Roma · Alternative**

- Justification · « Pinsa De Roma là lựa chọn đổi vị với pinsa và mì Ý; có khách khen món ăn và mô tả không gian ấm cúng. »
- Vigilance · « Bốn đánh giá phản ánh chờ mì lâu; hai đánh giá đề cập tiếng video lớn hoặc khói thuốc. »
- À vérifier · « Chưa rõ giờ mở cửa vào thời điểm dự kiến. » / « Chưa xác nhận có máy lạnh hoặc chỗ cho 8 người. »
- Critères non satisfaits · —

**6. Bánh cuốn Quỳnh Hoa · Alternative**

- Justification · « Bánh cuốn Quỳnh Hoa là lựa chọn bình dân với bánh ướt thịt nướng; khách khen nước chấm và phục vụ thân thiện, nhanh. »
- Vigilance · « Một khách cho biết khu ngồi ngoài trời không đáp ứng được chỗ ngồi khi trời mưa. »
- À vérifier · « Chưa rõ giờ mở cửa vào thời điểm dự kiến. » / « Chưa xác nhận có máy lạnh hoặc chỗ cho 8 người. »
- Critères non satisfaits · —

### 4. Repas professionnel au calme avec un bon service

Demande transmise · « Bữa ăn cho 2 người để gặp đối tác, quán yên tĩnh, phục vụ tốt. »

#### B4 · GPT-6.1 Sol Low

**4 principaux et 2 alternatives** · 20 candidats · 16 297 entrée · 910 sortie dont 57 réflexion · 17,007 s · 0,049841 USD estimés.

**1. MaXi's · Principal**

- Justification · « MaXi's có thuộc tính yên tĩnh, ấm cúng, phòng riêng và nhận đặt bàn; thực đơn steak, pizza và mì Ý đem lại nhiều lựa chọn cho bữa tối hai người gặp đối tác. »
- Vigilance · —
- À vérifier · « Chưa có đánh giá về chất lượng phục vụ trong dữ liệu cung cấp. » / « Cần xác nhận bàn yên tĩnh hoặc phòng riêng cho hai người lúc 19:00. »
- Critères non satisfaits · —

**2. Stockholm Bistro & Co-working | Coworking Space in Nha Trang · Principal**

- Justification · « Stockholm Bistro & Co-working | Coworking Space in Nha Trang được ghi nhận có không gian yên tĩnh, phòng riêng, phục vụ bữa tối và nhận đặt bàn, đáng cân nhắc cho cuộc trao đổi với đối tác. »
- Vigilance · —
- À vérifier · « Chưa có bằng chứng đánh giá chất lượng phục vụ. » / « Thực đơn cung cấp chủ yếu là món sáng; cần xác nhận lựa chọn bữa tối và bàn riêng cho hai người. »
- Critères non satisfaits · —

**3. Kerala Palace Authentic Indian Restaurant · Principal**

- Justification · « Kerala Palace Authentic Indian Restaurant có thuộc tính yên tĩnh, ấm cúng, phòng riêng và nhận đặt bàn; phù hợp để cân nhắc nếu cả hai cùng thích món Ấn Độ. »
- Vigilance · —
- À vérifier · « Chưa có đánh giá chất lượng phục vụ trong dữ liệu. » / « Chưa xác nhận phòng riêng hoặc vị trí ngồi yên tĩnh cho hai người vào giờ hẹn. »
- Critères non satisfaits · —

**4. Mắm Restaurant - Hidden Vietnamese Flavors · Principal**

- Justification · « Mắm Restaurant - Hidden Vietnamese Flavors là lựa chọn món Việt với thuộc tính yên tĩnh, không gian cao cấp, phòng riêng và nhận đặt bàn, phù hợp để cân nhắc cho bữa tiếp đối tác. »
- Vigilance · « Có thuộc tính nhạc sống; nên hỏi lịch biểu diễn và chọn bàn xa khu vực âm nhạc. »
- À vérifier · « Chưa có đánh giá chất lượng phục vụ. » / « Chưa xác nhận mức độ yên tĩnh và phòng riêng còn trống lúc 19:00. »
- Critères non satisfaits · —

**5. Nhà hàng Green Home · Alternative**

- Justification · « Nhà hàng Green Home bổ sung trải nghiệm thực đơn Việt–quốc tế, không gian ấm cúng và có thuộc tính phòng riêng, nhận đặt bàn; có thể cân nhắc nếu muốn nhiều lựa chọn món hơn. »
- Vigilance · —
- À vérifier · « Chưa có bằng chứng về độ yên tĩnh hoặc chất lượng phục vụ. » / « Cần xác nhận phòng riêng có nhận hai người và còn trống vào giờ hẹn. »
- Critères non satisfaits · —

**6. Bánh cuốn Quỳnh Hoa · Alternative**

- Justification · « Bánh cuốn Quỳnh Hoa là phương án đổi sang bữa ăn địa phương giản dị: ba đánh giá khen phục vụ nhanh, thân thiện và giải thích món chu đáo; phù hợp hơn nếu cuộc gặp mang tính thân mật. »
- Vigilance · « Một khách phản ánh khu ngồi ngoài trời không đáp ứng được chỗ ngồi khi mưa. »
- À vérifier · « Chưa biết giờ mở cửa vào tối hẹn. » / « Chưa xác lập độ yên tĩnh, bàn cho hai người hoặc mức phù hợp để trao đổi công việc. »
- Critères non satisfaits · —

#### C4 · GPT-6.1 Terra High

**4 principaux et 2 alternatives** · 20 candidats · 16 297 entrée · 1 374 sortie dont 850 réflexion · 25,221 s · 0,027241 USD estimés.

**1. Mắm Restaurant - Hidden Vietnamese Flavors · Principal**

- Justification · « Mắm Restaurant - Hidden Vietnamese Flavors được ghi nhận là yên tĩnh, có phòng riêng và phong cách cao cấp, đáng cân nhắc để gặp đối tác. »
- Vigilance · « Quán có nhạc sống; nên kiểm tra lịch để chọn lúc phù hợp trò chuyện. »
- À vérifier · « Chất lượng phục vụ và phòng riêng còn trống lúc 19:00 chưa được xác nhận. »
- Critères non satisfaits · —

**2. MaXi's · Principal**

- Justification · « MaXi's được ghi nhận là yên tĩnh, có phòng riêng và thực đơn Ý đa dạng cho bữa tối hai người. »
- Vigilance · —
- À vérifier · « Chất lượng phục vụ và tình trạng bàn hoặc phòng riêng lúc 19:00 chưa được xác nhận. »
- Critères non satisfaits · —

**3. Kerala Palace Authentic Indian Restaurant · Principal**

- Justification · « Kerala Palace Authentic Indian Restaurant có lựa chọn món Ấn phong phú, được ghi nhận là yên tĩnh và có phòng riêng. »
- Vigilance · —
- À vérifier · « Chất lượng phục vụ và tình trạng bàn hoặc phòng riêng lúc 19:00 chưa được xác nhận. »
- Critères non satisfaits · —

**4. Stockholm Bistro & Co-working | Coworking Space in Nha Trang · Principal**

- Justification · « Stockholm Bistro & Co-working | Coworking Space in Nha Trang được ghi nhận là yên tĩnh, có phòng riêng và phục vụ bữa tối. »
- Vigilance · —
- À vérifier · « Chất lượng phục vụ, món có thể gọi vào buổi tối và tình trạng phòng riêng lúc 19:00 chưa được xác nhận. »
- Critères non satisfaits · —

**5. Nhà hàng Green Home · Alternative**

- Justification · « Nhà hàng Green Home là lựa chọn đổi vị với món Việt và món phương Tây; quán được ghi nhận có phòng riêng. »
- Vigilance · —
- À vérifier · « Độ yên tĩnh, chất lượng phục vụ và tình trạng phòng riêng lúc 19:00 chưa được xác nhận. »
- Critères non satisfaits · —

**6. Bánh cuốn Quỳnh Hoa · Alternative**

- Justification · « Bánh cuốn Quỳnh Hoa là lựa chọn bình dân hơn; ba đánh giá khen phục vụ nhanh, thân thiện và nhiệt tình. »
- Vigilance · « Một khách cho biết khu ngồi ngoài trời không đáp ứng được chỗ ngồi khi mưa. »
- À vérifier · « Giờ mở cửa lúc 19:00, độ yên tĩnh và chỗ ngồi phù hợp để gặp đối tác chưa được xác nhận. »
- Critères non satisfaits · —

### 5. Découverte sans préférence culinaire

Demande transmise · « Khám phá một quán ăn cho 2 người, không ưu tiên món ăn hay loại ẩm thực nào. »

#### B5 · GPT-6.1 Sol Low

**2 principaux et 2 alternatives** · 20 candidats · 14 078 entrée · 849 sortie dont 122 réflexion · 18,490 s · 0,043684 USD estimés.

**1. Bánh cuốn Quỳnh Hoa · Principal**

- Justification · « Bánh cuốn Quỳnh Hoa là lựa chọn đầu tiên cho hai bạn khám phá món ăn: điểm chất lượng cao nhất trong nhóm chính, nước chấm, rau và phần ram giòn được khách khen cụ thể. Phục vụ thân thiện, sẵn lòng giải thích món cũng giúp trải nghiệm dễ tiếp cận hơn. »
- Vigilance · « Một khách phản ánh khu ngồi ngoài trời không đáp ứng được chỗ ngồi khi mưa. »
- À vérifier · « Chưa có giờ mở cửa để xác nhận phục vụ lúc 19:00 ngày 30/11/2026. » / « Chưa xác nhận khả năng bố trí chỗ cho hai người. »
- Critères non satisfaits · —

**2. Pinsa De Roma · Principal**

- Justification · « Pinsa De Roma mang đến hướng khám phá ẩm thực Ý với đặc sản pinsa; khách khen đế xốp, nhân đầy đặn và mì chín vừa. Không gian từng được mô tả là ấm cúng, yên tĩnh cho bữa ăn thư giãn của hai bạn. »
- Vigilance · « Bốn đánh giá riêng biệt phản ánh chờ món lâu hoặc thiếu đồ dùng phục vụ. » / « Có phản hồi trái chiều về mì quá mặn, món nguội; một số khách cũng phản ánh tiếng video lớn và khói thuốc. »
- À vérifier · « Chưa có giờ mở cửa để xác nhận phục vụ lúc 19:00 ngày 30/11/2026. » / « Chưa xác nhận khả năng bố trí chỗ cho hai người. »
- Critères non satisfaits · —

**3. Kerala Palace Authentic Indian Restaurant · Alternative**

- Justification · « Kerala Palace Authentic Indian Restaurant bổ sung một trải nghiệm khác biệt với món Ấn như dosa, cà ri và naan, phù hợp khi hai bạn không giới hạn loại ẩm thực. Theo lịch công bố, quán mở vào giờ dự kiến; thuộc tính địa điểm ghi nhận không gian ấm cúng, yên tĩnh. »
- Vigilance · —
- À vérifier · « Không có điểm số hoặc nhận xét chất lượng món ăn và phục vụ trong dữ liệu được cung cấp. » / « Chưa xác nhận bàn trống cho hai người vào giờ dự kiến. »
- Critères non satisfaits · —

**4. Smoky Pit_Meat Restaurant Texas BBQ · Alternative**

- Justification · « Smoky Pit_Meat Restaurant Texas BBQ bổ sung hướng khám phá món nướng và thịt hun khói, khác với hai lựa chọn chính; thực đơn có sườn bò, sườn heo và các phần kết hợp. Lịch công bố bao phủ 19:00, còn thuộc tính địa điểm ghi nhận phục vụ bữa tối và không gian ấm cúng. »
- Vigilance · —
- À vérifier · « Không có điểm số hoặc nhận xét chất lượng món ăn và phục vụ trong dữ liệu được cung cấp. » / « Chưa xác nhận bàn trống và khẩu phần kết hợp phù hợp cho hai người. »
- Critères non satisfaits · —

#### C5 · GPT-6.1 Terra High

**4 principaux et 2 alternatives** · 20 candidats · 14 078 entrée · 1 288 sortie dont 690 réflexion · 24,854 s · 0,024037 USD estimés.

**1. Bánh cuốn Quỳnh Hoa · Principal**

- Justification · « Bánh cuốn Quỳnh Hoa là lựa chọn khám phá món địa phương cho hai người; khách khen nước chấm, rau và phục vụ nhanh, thân thiện. »
- Vigilance · « Một khách cho biết chỗ ngồi ngoài trời không đáp ứng được khi trời mưa. »
- À vérifier · « Giờ mở cửa lúc 19:00 và chỗ trống cho hai người. »
- Critères non satisfaits · —

**2. Pinsa De Roma · Principal**

- Justification · « Pinsa De Roma mang đến trải nghiệm món Ý khác biệt; pinsa và mì được khách khen, có ý kiến mô tả không gian ấm cúng. »
- Vigilance · « Một số khách phản ánh chờ mì lâu; chất lượng món có ý kiến trái chiều. » / « Có khách phản ánh tiếng ồn và khói thuốc. »
- À vérifier · « Giờ mở cửa lúc 19:00 và chỗ trống cho hai người. »
- Critères non satisfaits · —

**3. Bánh cuốn Tuý Phong-Nha Trang · Principal**

- Justification · « Bánh cuốn Tuý Phong-Nha Trang có bánh cuốn mềm, nước chấm được khen và nhân viên được một số khách nhận xét niềm nở. »
- Vigilance · « Một số khách phản ánh món chưa nóng hoặc khô; có ý kiến trái chiều về vệ sinh. » / « Có khách phản ánh sai sót khi phục vụ. »
- À vérifier · « Giờ mở cửa lúc 19:00 và chỗ trống cho hai người. »
- Critères non satisfaits · —

**4. Bánh căn Thủy 34 B6 VCN Phước Hải · Principal**

- Justification · « Bánh căn Thủy 34 B6 VCN Phước Hải là lựa chọn khám phá bánh căn; khách khen tôm tươi và bánh trứng bò. Theo lịch, quán mở đến 20:30. »
- Vigilance · « Một số khách phản ánh chờ lâu, bị thúc hoặc áp đặt khi gọi món. » / « Có phản ánh về gián, ruồi, cách thao tác với đồ ăn và không gian chen chúc, nhiều khói dầu. »
- À vérifier · « Chỗ trống cho hai người. »
- Critères non satisfaits · —

**5. Kerala Palace Authentic Indian Restaurant · Alternative**

- Justification · « Kerala Palace Authentic Indian Restaurant đem đến trải nghiệm ẩm thực Ấn Độ khác biệt, với dosa, cà ri và naan trong thực đơn. »
- Vigilance · —
- À vérifier · « Chất lượng món và dịch vụ theo đánh giá; chỗ trống cho hai người. »
- Critères non satisfaits · —

**6. Mai Hương Restaurant - Nha Trang · Alternative**

- Justification · « Mai Hương Restaurant - Nha Trang là lựa chọn hải sản để khám phá, với tôm, mực và các món lẩu trong thực đơn. »
- Vigilance · —
- À vérifier · « Chất lượng món và dịch vụ theo đánh giá; chỗ trống cho hai người. »
- Critères non satisfaits · —
