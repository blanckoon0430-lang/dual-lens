#!/usr/bin/env bash
# 화면의 구성요소를 읽는 elements.exe를 만든다. 우분투에서는 g++-mingw-w64-x86-64-win32를 설치하면 된다.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d); trap 'rm -rf "${tmp:?}"' EXIT
x86_64-w64-mingw32-windres app.rc "$tmp/app.o"
x86_64-w64-mingw32-g++ -std=c++17 -Os -s -Wall -Wextra -Wno-missing-field-initializers -DUNICODE -D_UNICODE -D_WIN32_WINNT=0x0A00 -municode -mwindows -static -fno-exceptions -fno-rtti -ffunction-sections -fdata-sections -Wl,--gc-sections,--no-insert-timestamp "$@" main.cpp "$tmp/app.o" -o "$tmp/elements.exe" -lole32 -loleaut32 -ldwmapi -lgdi32 -luuid
mv "$tmp/elements.exe" elements.exe
ls -l elements.exe
