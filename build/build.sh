#!/bin/bash
# Builds dist/o2 (upload this folder's contents to o2.opdmanager.in) and dist/o2-online.zip
set -e
cd "$(dirname "$0")/.."
python3 build/patch.py && node build/seed.js
rm -rf dist/o2 && mkdir -p dist/o2 && cp -r app/. dist/o2/
rm -rf dist/o2/private/data
VER=$(date +%Y%m%d%H%M)
sed -i "s/__VER__/$VER/" dist/o2/index.html
# build/super-id.txt and build/super-hash.txt hold the hidden login (hash only, never the password)
SID=$(cat build/super-id.txt); SH=$(cat build/super-hash.txt)
php -r '$f=$argv[1];file_put_contents($f,str_replace(["__SUPER_ID__","__SUPER_HASH__"],[$argv[2],$argv[3]],file_get_contents($f)));' dist/o2/private/config.php "$SID" "$SH"
(cd dist/o2 && rm -f ../o2-online.zip && zip -qr ../o2-online.zip . -x 'private/data/*')
echo built $VER; ls -la dist
