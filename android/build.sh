#!/bin/sh
# Builds apk/Schedule-Scanner.apk from web/ using the Android SDK command-line tools (no Gradle).
# Run from Git Bash in the repo root or here:  sh android/build.sh
#
# Signing: put KEYSTORE_PASS=... in android/signing.properties (git-ignored) next to release.keystore.
# A new keystore is created on first run if none exists.
set -e
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
BT="$SDK/build-tools/35.0.0"
JAR="$SDK/platforms/android-35/android.jar"
OUT=build
APK=../apk/Schedule-Scanner.apk

[ -f signing.properties ] && . ./signing.properties
: "${KEYSTORE_PASS:?Set KEYSTORE_PASS in android/signing.properties or the environment}"

rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/assets/www"
cp -r ../web/. "$OUT/assets/www/"

echo "== resources"
"$BT/aapt2.exe" compile --dir res -o "$OUT/res.zip"
"$BT/aapt2.exe" link -o "$OUT/base.apk" -I "$JAR" --manifest AndroidManifest.xml \
  --java "$OUT/gen" --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 "$OUT/res.zip"

echo "== java"
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -classpath "$JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java')

echo "== dex"
cmd //c "$(cygpath -w "$BT/d8.bat")" --release --min-api 24 --lib "$(cygpath -w "$JAR")" \
  --output "$(cygpath -w "$OUT/dex")" $(find "$OUT/classes" -name '*.class' | while read f; do cygpath -w "$f"; done)

echo "== package"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
( cd "$OUT/dex" && "$BT/aapt.exe" add ../unsigned.apk classes.dex >/dev/null )
# jar writes forward-slash entry names (aapt2 -A on Windows writes backslashes, which Android can't find)
# -0 stores assets uncompressed: the ~8 MB text-reader engine loads faster that way
( cd "$OUT" && jar --update --no-manifest --no-compress --file unsigned.apk assets )
"$BT/zipalign.exe" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

if [ ! -f release.keystore ]; then
  keytool -genkeypair -keystore release.keystore -storepass "$KEYSTORE_PASS" -keypass "$KEYSTORE_PASS" -alias app \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Schedule Scanner" >/dev/null 2>&1
fi
mkdir -p ../apk
cmd //c "$(cygpath -w "$BT/apksigner.bat")" sign --ks release.keystore --ks-pass "pass:$KEYSTORE_PASS" \
  --key-pass "pass:$KEYSTORE_PASS" --out "$(cygpath -w "$APK")" "$(cygpath -w "$OUT/aligned.apk")"
cmd //c "$(cygpath -w "$BT/apksigner.bat")" verify "$(cygpath -w "$APK")"
rm -f ../apk/*.idsig
echo "== done: apk/Schedule-Scanner.apk"
