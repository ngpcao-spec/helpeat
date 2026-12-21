# HOME Reviews et Helpeat — Job 38 à la minute 42

**21 décembre 2026, heure du Vietnam.** Le changement a été enregistré à **07 h 42 min 48 s**. Le job 38 est actif toutes les heures avec la planification `42 * * * *`. Le premier créneau naturel après le changement était **08 h 42**. [Étude du créneau validé](https://github.com/ngpcao-spec/helpeat/blob/b3ef066891d6848be7ebbfa47320b18a5eb67040/docs/audits/supabase-stabilisation-finale-2026-12-20.md)

Le contrôle avant et après a couvert les **39 entrées Cron**, dont **20 actives**. Une seule valeur a changé, la planification du job 38, de `33 * * * *` à `42 * * * *`. L’identifiant du job, sa commande SQL et sa fonction de rétention correspondent à la version de référence. Les jobs 37 et 53 gardent leurs cadences de six minutes.

## Premier passage naturel

Le job 38 a démarré à **08 h 42 min 00,163 s** (**01 h 42 UTC**) et a réussi en **5,937 s**. Le journal indique **629 reçus supprimés**, tous terminés avec succès, **0** reçu éligible restant et **2** anciens passages non terminés préservés. Le contrôle de **08 h 33** a confirmé l’absence d’exécution à l’ancien créneau.

Le dernier passage à la minute 33 avait supprimé **562 reçus en 5,745 s**. Le décalage de neuf minutes porte le premier intervalle à 69 minutes. Ce relevé confirme l’exécution et la rétention sur le nouveau créneau.

Le job 37 avait terminé à **08 h 39 min 10,760 s** et le passage précédent du 55 à **08 h 41 min 00,414 s**. Le 38 a terminé avant le passage du 55 de **08 h 43**. Le 53 de **08 h 38** était également terminé.

## Impact observé sur les jobs 8 et 36

Le point de comparaison couvre les six passages à la minute 42 de **02 h 42 à 07 h 42**, avant le décalage de la purge. Les six passages Cron de chaque job ont réussi. Les six appels du worker d’import ont retourné HTTP 200.

| Mesure | Médiane de référence | Étendue de référence | Premier passage |
| --- | ---: | ---: | ---: |
| Job 8 · durée Cron | 66,2 ms | 39,1–75,2 ms | **79,3 ms**, réussi |
| Job 8 · exécution Edge | 2,232 s | 2,019–3,086 s | **2,224 s**, HTTP 200 |
| Job 36 · durée Cron | 81,4 ms | 55,7–100,9 ms | **89,6 ms**, réussi |

Le job 8 a mis son appel en file. Le worker a répondu HTTP 200 avec une durée Edge proche de la médiane de référence. La durée Cron dépasse le maximum des six passages précédents de **4,1 ms**. Le relevé métier contient **0 import initial actif** pendant le créneau.

Le job 36 a terminé dans sa plage observée. Son journal indique **0 lot traité**, **0 réveil manuel** et **0 réveil de nouveaux avis**. La prochaine échéance de récupération des nouveaux avis reste **09 h 06**. Le passage valide la coexistence des trois jobs dans les conditions observées. L’impact pendant un import actif ou pendant un rattrapage réellement dû reste hors de cet échantillon.

## Retour à l’horaire précédent

Le retour rétablit la seule planification du job 38 avec `select cron.alter_job(38, schedule => '33 * * * *')`. La rétention du journal et les autres jobs gardent leurs réglages. [Supabase Cron](https://supabase.com/docs/guides/cron)
