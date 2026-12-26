import json, os, subprocess, sys
runtimes = json.loads(subprocess.check_output(["xcrun", "simctl", "list", "runtimes", "--json"]))["runtimes"]
for rt in sorted(runtimes, key=lambda r: tuple(map(int, r["version"].split("."))), reverse=True):
    if not rt["isAvailable"] or ".iOS-" not in rt["identifier"]:
        continue
    phones = [d for d in rt["supportedDeviceTypes"] if d["name"].startswith("iPhone")]
    if phones:
        break
else:
    raise SystemExit("No supported iPhone runtime")
phone = next((d for d in phones if d["name"] == "iPhone 17 Pro"), phones[0])
udid = subprocess.check_output(["xcrun", "simctl", "create", sys.argv[1], phone["identifier"], rt["identifier"]], text=True).strip()
print(phone["name"], rt["name"], udid)
with open(os.environ["GITHUB_ENV"], "a") as f: print("SIM_ID=" + udid, file=f)
with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f: print(phone["name"], rt["name"], udid, file=f)
