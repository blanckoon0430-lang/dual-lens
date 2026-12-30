#!/bin/bash
# 갤럭시 앱을 만들어 android/dual-lens.apk에 둔다. 우분투에서: apt install aapt dalvik-exchange zipalign apksigner libandroid-23-java default-jdk-headless
# 코드는 안드로이드 15에 맞춰 확인한다. 그 목록(android-all)은 Maven Central에서 받아 ANDROID_ALL로 알려 준다.
# key.jks는 이 앱의 서명 열쇠다. 잃어버리면 다음 버전을 덮어 설치할 수 없고, 남이 가지면 가짜 새 버전을 만들 수 있다.
set -euo pipefail
cd "$(dirname "$0")"; O=$(mktemp -d); trap 'rm -rf "${O:?}"' EXIT
ALL=${ANDROID_ALL:?android-all-15 파일의 위치를 ANDROID_ALL로 알려 주세요. repo1.maven.org/maven2/org/robolectric/android-all}
mkdir -p "$O/obj" "$O/assets"; cp assets/* ../extension/app/{look.css,icons.js,theme.js,wear.js,scenes.js} "$O/assets/"
aapt package -f -M AndroidManifest.xml -S res -A "$O/assets" -I /usr/lib/android-sdk/platforms/android-23/android.jar -J "$O" -F "$O/a.apk"
javac -nowarn -encoding UTF-8 --release 8 -cp "$ALL" -d "$O/obj" "$O/R.java" $(find src -name '*.java') 2> >(grep -v -E '^(warning|Note|경고)|^[0-9]+ warning' >&2)
dalvik-exchange --dex --min-sdk-version=26 --output="$O/classes.dex" "$O/obj"
(cd "$O" && aapt add a.apk classes.dex > /dev/null); zipalign -f 4 "$O/a.apk" "$O/b.apk"
[ -f key.jks ] || keytool -genkeypair -keystore key.jks -storepass duallens -alias app -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=Dual Lens" 2> /dev/null
apksigner sign --ks key.jks --ks-pass pass:duallens --v1-signing-enabled false --out "$O/c.apk" "$O/b.apk"
node seal.mjs "$O/c.apk" "$O/d.apk"; apksigner verify --min-sdk-version 31 "$O/d.apk"; cp "$O/d.apk" dual-lens.apk; ls -l dual-lens.apk
