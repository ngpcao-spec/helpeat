#!/bin/bash
set -euo pipefail
umask 077
products="$RUNNER_TEMP/DerivedData/Build/Products"
plans=("$products"/*.xctestrun)
[[ $# == 2 && ${#plans[@]} == 1 && -f "${plans[0]}" ]]
account=$1
test_case=$2
bundle=com.ngpcao.helpeat
# A different app data container for every phase, also unlinking all WKWebView data.
if xcrun simctl get_app_container "$SIM_ID" "$bundle" data >/dev/null 2>&1; then
  xcrun simctl uninstall "$SIM_ID" "$bundle"
fi
xcrun simctl install "$SIM_ID" "$products/Debug-iphonesimulator/App.app"
container=$(xcrun simctl get_app_container "$SIM_ID" "$bundle" data)
if test -f "$RUNNER_TEMP/containers"; then
  ! grep -Fxq "$container" "$RUNNER_TEMP/containers" || exit 1
fi
echo "$container" >> "$RUNNER_TEMP/containers"
install -m 600 "$HELPEAT_ISOLATED_STACK/$account.json" "$container/Library/journal-test.json"

python3 - "${plans[0]}" <<'PY'
import os, plistlib, sys
from pathlib import Path
path = Path(sys.argv[1])
plan = plistlib.loads(path.read_bytes())
if "TestConfigurations" in plan:
    targets = [target for config in plan["TestConfigurations"] for target in config["TestTargets"]]
else:
    targets = [value for name, value in plan.items() if name != "__xctestrun_metadata__"]
assert len(targets) == 1, "Expected one UI test target"
targets[0].setdefault("EnvironmentVariables", {})["JOURNAL_MARKER"] = os.environ["JOURNAL_MARKER"]
path.write_bytes(plistlib.dumps(plan))
PY
result="$RUNNER_TEMP/evidence/$test_case.xcresult"
xcodebuild test-without-building -xctestrun "${plans[0]}" \
  -destination "platform=iOS Simulator,id=$SIM_ID" -parallel-testing-enabled NO \
  -only-testing:"OfflineJournalUITests/SupabaseJournalTests/$test_case" \
  -test-timeouts-enabled YES -maximum-test-execution-time-allowance 180 -resultBundlePath "$result"
xcrun xcresulttool get test-results summary --path "$result" | jq -e \
  '.passedTests == 1 and .failedTests == 0 and .skippedTests == 0'
test ! -e "$container/Library/journal-test.json"
