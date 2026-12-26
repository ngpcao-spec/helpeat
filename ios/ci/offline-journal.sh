#!/bin/bash
set -euo pipefail

# Only used on the disposable hosted macOS runner. Leave loopback for XCTest.
anchor="com.apple/helpeat-journal"
token=""
cleanup() {
  sudo -n pfctl -a "$anchor" -F rules
  if [[ -n "$token" ]]; then sudo -n pfctl -X "$token"; fi
}
probe() { xcrun simctl spawn "$SIM_ID" "$RUNNER_TEMP/network-probe" "$1"; }
verify_offline() {
  sudo -n pfctl -si | grep 'Status: Enabled'
  sudo -n pfctl -a "$anchor" -sr | grep 'block return out quick'
  probe offline
}

probe online
active_rules=$(sudo -n pfctl -sr)
if [[ -z "$active_rules" ]]; then sudo -n pfctl -f /etc/pf.conf; fi
sudo -n pfctl -sr | grep -F 'anchor "com.apple/*"'
trap cleanup EXIT
printf '%s\n' 'block return out quick on ! lo0 all' | sudo -n pfctl -a "$anchor" -f -
activation=$(sudo -n pfctl -E 2>&1)
token=$(awk '/Token *:/ {print $NF}' <<< "$activation")
[[ -n "$token" ]]
verify_offline
echo "External network blocked before the first app launch."

plans=("$RUNNER_TEMP"/DerivedData/Build/Products/*.xctestrun)
[[ ${#plans[@]} == 1 && -f "${plans[0]}" ]]
xcodebuild test-without-building -xctestrun "${plans[0]}" \
  -destination "platform=iOS Simulator,id=$SIM_ID" -parallel-testing-enabled NO \
  -test-timeouts-enabled YES -maximum-test-execution-time-allowance 180 \
  -resultBundlePath "$RUNNER_TEMP/evidence/Journal.xcresult"
verify_offline
echo "External network still blocked after the journal assertion and screenshot."
