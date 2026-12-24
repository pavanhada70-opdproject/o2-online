#!/bin/bash
# Builds the Windows shop PC program. Secrets come from the environment, never from this repo:
#   CLOUD_URL, SHOP_KEY (same as the Railway variable), START_PINS (JSON), SUPER_ID, SUPER_HASH
# Usage: OUT=/path/ApnaChulha-Shop.exe ./build.sh
set -e
cd "$(dirname "$0")"
cp ../public/index.html ../public/app.js web/ && cp ../public/private/seed.json web/
VER=$(date +%Y%m%d%H%M)
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -X main.BuildVer=$VER -X main.CloudURL=$CLOUD_URL -X main.ShopKey=$SHOP_KEY -X 'main.StartPins=$START_PINS' -X main.SuperID=$SUPER_ID -X 'main.SuperHash=$SUPER_HASH'" -o "${OUT:-ApnaChulha-Shop.exe}" .
echo built $VER
