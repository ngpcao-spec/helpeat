# Ăn Gì Now

Ăn Gì Now est une PWA pour le Vietnam. La version de production utilise Supabase Auth et des tables propres à l’application dans le projet de HOME Reviews.

## Démonstration publique

[Ouvrir Ăn Gì Now](https://ngpcao-spec.github.io/helpeat/) · [Ouvrir la démonstration](https://ngpcao-spec.github.io/helpeat/?mode=demo) · [Confidentialité](https://ngpcao-spec.github.io/helpeat/privacy.html)

La démonstration présente un catalogue fictif et des résultats photo prédéfinis. Ses fiches et prix portent une mention de démonstration. Son journal et ses réglages restent dans le navigateur. Elle fonctionne sans compte et sans connexion à Supabase, OpenAI ou Apify.

Pour l’ajouter à l’écran d’accueil sur iPhone ou iPad, ouvrir la page dans Safari et choisir **Sur l’écran d’accueil** dans le menu de partage. [Guide Apple](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios).

## Tester en local

Avec Node.js 24 ou ultérieur, dans le dossier Helpeat.

~~~powershell
npm.cmd ci
npm.cmd run build
npm.cmd run preview
~~~

Ouvrir [la démo sur localhost](http://localhost:4173/helpeat/), au port affiché par Vite. Utiliser `npm.cmd run dev` pour modifier la démo avec rechargement. `npm.cmd run preview:server` lance l’aperçu historique du serveur avec un journal en mémoire.

Pour relancer les vérifications du serveur, exécuter `npm.cmd test`.

## Démo iOS sur simulateur

L’app Capacitor embarque la démo depuis `dist-ios/`. `npm run ios:sync` compile l’interface avec des chemins relatifs et la copie dans les ressources Xcode. Le journal utilise le stockage local de la WebView à l’adresse `capacitor://localhost`.

Sur Mac, installer Node.js 24, Xcode 26 ou ultérieur et un simulateur iPhone sous iOS 16.4 ou ultérieur. Garder le réseau actif pendant la préparation pour que npm et Swift Package Manager puissent télécharger leurs dépendances. [Prérequis de Capacitor 8](https://capacitorjs.com/docs/v8/getting-started/environment-setup)

Depuis un nouveau clone, préparer le simulateur et installer l’app. À l’invite, coller l’UDID d’un iPhone de la liste.

```sh
git clone --branch ios/lot-1-demo https://github.com/ngpcao-spec/helpeat.git
cd helpeat
npm ci
npm run ios:sync
xcrun simctl list devices available
printf 'UDID du simulateur iPhone > '
read -r SIM_ID
xcrun simctl bootstatus "$SIM_ID" -b
open -a Simulator
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination "platform=iOS Simulator,id=$SIM_ID" -derivedDataPath ios/DerivedData build
xcrun simctl install "$SIM_ID" ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app
```

1. Avant la première ouverture, couper le Wi-Fi du Mac et déconnecter toute autre liaison Internet active. Dans le même terminal, exécuter `xcrun simctl launch "$SIM_ID" com.ngpcao.helpeat`. La mention **Bản thử** indique que la démo est ouverte.
2. Toucher **Tài khoản → Français**, puis **Mes repas → Ajouter par photo → Utiliser la photo d’exemple**. Remplacer le deuxième plat par **Repas hors ligne lot iOS**, toucher **Enregistrer** et vérifier sa présence dans le journal.
3. Fermer complètement l’app avec `xcrun simctl terminate "$SIM_ID" com.ngpcao.helpeat`, puis la rouvrir avec `xcrun simctl launch "$SIM_ID" com.ngpcao.helpeat`, toujours hors ligne.
4. Ouvrir **Mes repas**. Le repas doit afficher le nom saisi, à la date et au créneau enregistrés. Le réseau du Mac peut ensuite être réactivé.

## Publication

Le workflow officiel GitHub Pages installe les dépendances, lance les tests, compile avec Vite, puis publie l’artefact `github-pages`. La branche `main` déclenche le workflow. La publication fixe `VITE_HELPEAT_ENABLE_REAL=true` avec la clé publique du projet. Le Service Worker met en cache la version statique de l’application et ses ressources. Les réponses Supabase restent hors de ce cache.

## Passage au mode réel

Le navigateur utilise le projet existant `ihuztjkblywzjdruusdj`. Supabase Auth gère Google avec PKCE, l’actualisation des jetons et la fermeture de la session utilisée par Helpeat. Le journal et les préférences identifient le propriétaire par `auth.users.id` et appliquent des politiques RLS. Les modifications sont enregistrées dans Supabase et relues sur les autres appareils à l’ouverture ou au retour au premier plan. SQLite est réservé à l’ancien aperçu et aux tests locaux.

Le parcours Google redirige vers `/helpeat/?mode=real`. Il faut conserver cette redirection, celles de HOME Reviews et la même clé de stockage de session Helpeat. Les anciens raccourcis `?mode=pilot` ouvrent le parcours réel. Le [dossier de déploiement Auth](supabase/auth-rollout/README.md) documente la séparation des inscriptions.

L’accès IA public se règle sur le singleton `private.helpeat_daily_ai_config`. `public_access=false` revient à l’autorisation pilote côté moteur IA. `enabled=false` suspend toutes les générations sans fermer le journal. Pour rétablir le précédent frontend, redéployer la dernière version Pages pilote. La base et les nouveaux comptes restent en place dans les deux cas.

Le menu Compte permet d’effacer les données Helpeat du compte en session, avec une confirmation. Le compte Auth partagé, le profil commun et les éventuelles données HOME Reviews restent disponibles.

Les horaires initiaux sont 06:00, 10:00 et 16:30, heure du Vietnam. Le calcul SQL des habitudes relit les repas confirmés des 180 derniers jours. Les modifications et suppressions se reflètent à la lecture suivante. La reconnaissance photo réelle et Web Push restent désactivés.

## Catalogue HOME Reviews

Le mode réel lit le catalogue de HOME Reviews dans le même projet Supabase. Les restaurants classés street food et leurs plats actifs sont disponibles dès le chargement suivant. Les scores, prix, horaires et images existantes s’affichent lorsqu’ils sont disponibles. [Sources et déploiement du catalogue](supabase/CATALOG.md).

## Connecteur IA HOME Reviews

Le code source de la fonction est dans [home-reviews/supabase/functions/helpeat-ai/index.ts](home-reviews/supabase/functions/helpeat-ai/index.ts). Le serveur Helpeat l’appelle avec un jeton dédié. Elle traite les actions de classement ou de reconnaissance et renvoie des identifiants de candidats ou des noms de plats. Le corps des requêtes et des réponses du modèle est exclu des journaux applicatifs.

Lors d’un redéploiement, conserver la validation du jeton par la fonction. Configurer le jeton dédié en secret Supabase ou injecter uniquement son empreinte SHA-256 dans la configuration de déploiement. Le jeton d’accès au connecteur reste distinct de la clé OpenAI de HOME Reviews.

La fonction existante demeure en place dans HOME Reviews. Le frontend actuel ne l’appelle pas. La reconnaissance photo réelle est désactivée sur cette instance.

L’illustration [hero.webp](public/hero.webp) a été générée avec ImageGen à partir de ce brief.

> Photorealistic editorial hero photograph for HELPEAT, an elegant Vietnamese food app. Very wide horizontal crop. A dark handmade ceramic bowl of Vietnamese phở with thin slices of beef, rice noodles, fresh cilantro and scallions, accompanied by lime and chopsticks, on charcoal textured tabletop. Warm amber side light, extremely appetizing real food photographed at a three-quarter angle. The bowl is entirely on the right, weighted 75 percent to the right, table on left dark and quietly textured as negative space for overlaid HTML. Palette black brown, champagne amber, and natural greens. Refined contemporary Hanoi dining editorial, deep shadows, no text, no logo, no watermark. The image is an illustration, not tied to any venue.

Illustrations ImageGen de la démonstration.

- [bun.webp](public/bun.webp) — Photorealistic editorial food photo of authentic Vietnamese bún thịt nướng in a charcoal ceramic bowl, rice vermicelli, grilled pork, fresh Vietnamese herbs, cucumber, peanuts and pickled carrot, warm side lighting, dark earthy tabletop, natural texture, center composition for a small card or wide crop. Premium warm charcoal and champagne visual style. No text or logos.
- [com.webp](public/com.webp) — Photorealistic editorial food photo of Vietnamese cơm tấm sườn with broken rice, Vietnamese grilled pork chop, fresh sliced cucumber, cherry tomato, small nước chấm bowl, dark handmade ceramic plate, warm natural side lighting, dark charcoal tabletop, refined restaurant photography. Horizontal, center composition. No text or logos.

### Mesure des suggestions quotidiennes

Les cartes quotidiennes visibles dans Helpeat authentifié alimentent les
statistiques du tableau de bord HOME Reviews. L'affichage est dédupliqué par
compte, date et créneau ciblés, plat et restaurant. La sélection est enregistrée
si le journal a sauvegardé le plat depuis la carte; la confirmation suit le
repas lié. Le mode démo et la page Sortie ne participent pas à ces mesures.
Les événements bruts restent privés, sont supprimés avec les données Helpeat
du compte et sont purgés après la période de conservation. Le tableau de
bord n'affiche que des agrégats.

Appliquer `20261130004606_helpeat_recommendation_statistics.sql` dans le projet
partagé avant la migration du tableau de bord HOME Reviews
`20261130004607_home_reviews_admin_dashboard.sql`, puis publier les deux
clients. Aucune statistique d'affichage n'est reconstruite à partir du
journal antérieur.
