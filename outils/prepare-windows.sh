#!/bin/sh
# Icônes de l'application Windows, à partir de public/favicon.svg.
set -e
npx tauri icon public/favicon.svg -o src-tauri/icons
cd src-tauri/icons
rm -rf android ios Square* StoreLogo.png icon.icns 64x64.png
ls
