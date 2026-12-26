#!/bin/bash
set -euo pipefail

# The proxy listens on loopback and rejects every tunnel; GitHub keeps its own route.
log="$RUNNER_TEMP/evidence/denied-connections.log"
node ios/ci/deny-proxy.mjs > "$log" 2>&1 &
proxy_pid=$!
trap 'kill "$proxy_pid" 2>/dev/null || true' EXIT
for attempt in {1..50}; do
  grep -qx READY "$log" && break
  sleep 0.1
done
grep -qx READY "$log"
probe() { xcrun simctl spawn "$SIM_ID" "$RUNNER_TEMP/network-probe" "$1"; }
probe online
probe offline
grep -Fx 'DENY example.com:443' "$log"
echo "Network denial verified before first launch."
# Supply plain text to the simulator keyboard's Paste action.
marker='Repas hors ligne lot iOS'
printf '%s' "$marker" | xcrun simctl pbcopy "$SIM_ID"
[[ "$(xcrun simctl pbpaste "$SIM_ID")" == "$marker" ]]
plans=("$RUNNER_TEMP"/DerivedData/Build/Products/*.xctestrun)
[[ ${#plans[@]} == 1 && -f "${plans[0]}" ]]
xcodebuild test-without-building -xctestrun "${plans[0]}" \
  -destination "platform=iOS Simulator,id=$SIM_ID" -parallel-testing-enabled NO \
  -test-timeouts-enabled YES -default-test-execution-time-allowance 600 -maximum-test-execution-time-allowance 600 \
  -resultBundlePath "$RUNNER_TEMP/evidence/Journal.xcresult"
# One destination is unique to each app process. Both the on-device fetch and
# the corresponding CONNECT at the non-forwarding proxy must prove denial.
for host in example.org example.net; do grep -Fx "DENY $host:443" "$log"; done
kill -0 "$proxy_pid"
probe offline
