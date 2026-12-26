#!/bin/bash
set -euo pipefail

# Use the upstream Intel binaries. Homebrew builds several of these tools
# from source on Tahoe Intel, competing with the simulator for CPU and disk.
dir="$RUNNER_TEMP/journal-tools"
mkdir -p "$dir/bin"
cd "$dir"
fetch() {
  curl --retry 3 --fail --location --silent --show-error "$1" -o "$2"
  echo "$3  $2" | shasum -a 256 --check
}
fetch https://github.com/abiosoft/colima/releases/download/v0.10.3/colima-Darwin-x86_64 bin/colima \
  3082737fe8a98afda11cba7d9a20b6e56fe80c6153464beda04bec630758770b
fetch https://github.com/lima-vm/lima/releases/download/v2.3.2/lima-2.3.2-Darwin-x86_64.tar.gz lima.tgz \
  ee8fdd7001c04ae27056b212cef451a5453fa9533858a2d74773dc8a179f9f6f
fetch https://download.docker.com/mac/static/stable/x86_64/docker-29.10.2.tgz docker.tgz \
  9c6e016313cca6e838e902a8506e3da2aed0ebcbe0f1d40ca483e65e5523a14d
tar xzf lima.tgz
tar xzf docker.tgz --strip-components 1 -C bin docker/docker
chmod +x bin/colima
export PATH="$dir/bin:$PATH"
echo "$dir/bin" >> "$GITHUB_PATH"
colima start --cpu 2 --memory 3 --vm-type vz --mount-type virtiofs
docker info --format '{{.ServerVersion}}'
