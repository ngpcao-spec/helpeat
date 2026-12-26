# Connexion Apple en développement

La cible iOS Debug utilise AuthenticationServices pour présenter la feuille Apple. Chaque demande possède un état et un nonce aléatoires. L’app envoie le SHA-256 du nonce à Apple, puis transmet le jeton d’identité et le nonce original à Supabase avec `signInWithIdToken`. Supabase vérifie l’identité et ouvre la session. Le journal appartient à l’UUID Supabase `sub` / `auth.uid()`. L’adresse relais « Masquer mon adresse e-mail » et l’absence d’adresse lors d’une nouvelle autorisation sont prises en charge. Une annulation rend le bouton à nouveau disponible. [Apple](https://developer.apple.com/documentation/authenticationservices/implementing-user-authentication-with-sign-in-with-apple) · [Supabase](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple)

## Préparer le simulateur sur Mac

1. Dans le compte Apple Developer autorisé, ouvrir **Certificates, Identifiers & Profiles → Identifiers**, choisir l’App ID explicite `com.ngpcao.helpeat` et activer **Sign in with Apple**. Dans Xcode, ouvrir `ios/App/App.xcodeproj`, puis **App → Signing & Capabilities → Team** et sélectionner l’équipe propriétaire. Pour un appareil physique, actualiser le profil de développement avec la capacité Apple.
2. Depuis la racine de ce dépôt, utiliser Node 24, Docker, jq et Xcode. Démarrer une pile locale neuve sur les ports 54321 et 54322. Le script active le fournisseur Apple avec l’identifiant de la cible, installe les dépendances de schéma et applique la migration du journal. Le profil interactif utilise les jetons réels d’Apple. Garder le chemin de `STACK` pour la durée du test.

```bash
npm ci
STACK=$(mktemp -d)
bash ios/ci/prepare-apple-supabase.sh "$STACK" interactive
export HELPEAT_SIMULATOR_PUBLISHABLE_KEY=$(jq -er .PUBLISHABLE_KEY "$STACK/status.json")
npm run ios:sync:apple
```

3. Choisir un iPhone disponible avec `xcrun simctl list devices available` et définir `SIM_ID` à son UDID. Les commandes suivantes autorisent le serveur local dans le plist de cette compilation et installent l’app sur le simulateur.

```bash
open -a Simulator
xcrun simctl bootstatus "$SIM_ID" -b
cp ios/App/App/Info.plist "$STACK/AppleInfo.plist"
plutil -insert NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' "$STACK/AppleInfo.plist"
xcodebuild build -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination "platform=iOS Simulator,id=$SIM_ID" INFOPLIST_FILE="$STACK/AppleInfo.plist" \
  -derivedDataPath "$STACK/DerivedData"
xcrun simctl install "$SIM_ID" "$STACK/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
xcrun simctl launch "$SIM_ID" com.ngpcao.helpeat
```

Sur un iPhone physique, choisir un projet Supabase de développement isolé avec le schéma du journal et la nouvelle migration. Dans **Authentication → Sign In / Providers → Apple**, activer le fournisseur et renseigner `com.ngpcao.helpeat` comme Client ID. Définir `HELPEAT_APPLE_TEST_URL` à l’URL HTTPS de ce projet et `HELPEAT_SIMULATOR_PUBLISHABLE_KEY` à sa clé publiable avant `npm run ios:sync:apple`, puis lancer **App / Debug** depuis Xcode. L’URL de production de Ăn Gì Now est refusée par ce mode de compilation.

## Recette interactive à reprendre

- Utiliser un compte Apple de test distinct de tout compte Supabase Google ou e-mail existant. Dans la feuille Apple, annuler une première fois, puis recommencer et choisir **Masquer mon adresse e-mail**. Saisir le mot de passe et le code de validation exclusivement dans l’interface Apple.
- Saisir un plat identifiable depuis l’accueil, enregistrer et noter la date et le créneau dans **Mes repas**. Dans le projet de test, vérifier que l’utilisateur possède uniquement l’identité `apple` et noter son UUID.
- Dans **Mon compte**, se déconnecter. Vérifier le retour à l’écran de connexion. Reconnecter le même compte Apple et vérifier le même UUID, le plat, la date et le créneau.
- Sur une installation vierge, utiliser un autre compte Apple de test. Enregistrer son repas témoin et vérifier que seul son journal est visible.
- Pour arrêter la pile locale depuis le Mac, lancer `(cd "$STACK" && npx --yes supabase@2.118.0 stop)`.

## Ce que couvre la CI

Le lot 1 vérifie le journal hors ligne. Le lot 2 vérifie les accès avec les comptes synthétiques Google. Le lot 3 utilise aussi deux comptes jetables avec mot de passe et un hook réservé à la pile CI qui simule des claims Apple seuls. Le bouton de connexion de cette variante est explicitement étiqueté comme simulé. Le test vérifie deux sessions distinctes, la déconnexion, les droits sur les lignes du repas et de ses plats, puis compare le nom, la date et le créneau dans la WebView du simulateur. La compilation interactive `ios-apple-dev` utilise le plugin natif et exclut le mécanisme de connexion par mot de passe des tests.
