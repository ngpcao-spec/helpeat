#!/bin/bash
set -euo pipefail
umask 077
account=$1
phase=$2
case "$account/$phase" in a/write|a/read|b/other|apple-a/write|apple-a/read|apple-b/other) ;; *) exit 2 ;; esac
bundle=com.ngpcao.helpeat
evidence="$RUNNER_TEMP/evidence"
simulated=false
if [[ "$account" == apple-* ]]; then
  evidence="$evidence/apple-simulated"
  mkdir -p "$evidence"
  simulated=true
fi
if xcrun simctl get_app_container "$SIM_ID" "$bundle" data >/dev/null 2>&1; then
  xcrun simctl terminate "$SIM_ID" "$bundle"
  xcrun simctl uninstall "$SIM_ID" "$bundle"
fi
xcrun simctl install "$SIM_ID" "$RUNNER_TEMP/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
container=$(xcrun simctl get_app_container "$SIM_ID" "$bundle" data)
if test -f "$RUNNER_TEMP/containers" && grep -Fxq "$container" "$RUNNER_TEMP/containers"; then
  echo "Reused data container" >&2
  exit 1
fi
echo "$container" >> "$RUNNER_TEMP/containers"
fixture="$container/Library"
launch_phase() {
  install -m 600 "$HELPEAT_ISOLATED_STACK/$account.json" "$fixture/journal-test.json"
  cp ios/ci/journal-interface.js "$fixture/journal-interface.js"
  jq -ncr --arg phase "$phase" --arg marker "$JOURNAL_MARKER" --argjson simulated "$simulated" \
    '{phase:$phase,marker:$marker,simulatedApple:$simulated} | "exerciseJournal(" + tojson + ")"' >> "$fixture/journal-interface.js"
  xcrun simctl launch "$SIM_ID" "$bundle"
}
test ! -e "$fixture/journal-result.json"
test ! -e "$fixture/journal-started.json"
launch_phase
# A cold simulator can stall before the WKWebView loads its first document.
# Only retry a launch that never reached the UI driver, before any interaction.
for attempt in {1..180}; do
  [[ ! -e "$fixture/journal-started.json" ]] || break
  sleep 2
done
if [[ ! -e "$fixture/journal-started.json" ]]; then
  echo "The UI driver has not started. Restarting the app in the same simulator container."
  xcrun simctl terminate "$SIM_ID" "$bundle" || true
  test ! -e "$fixture/journal-started.json"
  launch_phase
fi
for attempt in {1..240}; do
  [[ ! -e "$fixture/journal-result.json" ]] || break
  sleep 2
done
if [[ ! -e "$fixture/journal-result.json" ]]; then
  if [[ -e "$fixture/journal-started.json" ]]; then
    echo "The UI driver started but did not finish."
  elif [[ -e "$fixture/journal-test.json" ]]; then
    echo "The native test controller did not load its fixture."
  else
    echo "The native controller loaded its fixture but WebKit did not start the UI driver."
  fi
  /usr/bin/memory_pressure -Q || true
fi
xcrun simctl io "$SIM_ID" screenshot "$evidence/$phase.png"
test -s "$fixture/journal-result.json"
cp "$fixture/journal-result.json" "$evidence/$phase.json"
cat "$evidence/$phase.json"
jq -e --arg phase "$phase" '.ok == true and .phase == $phase' "$evidence/$phase.json"
if [[ "$phase" == read ]]; then
  if [[ "$simulated" == true ]]; then jq -e '.reconnected == true' "$evidence/read.json"; fi
  jq -es 'map({name,date,slot,heading,slotLabel}) | .[0] == .[1]' "$evidence/write.json" "$evidence/read.json"
fi
