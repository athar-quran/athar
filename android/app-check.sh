#!/usr/bin/env bash
# Installs the standalone Android app (development flavor) on a clean emulator and runs android/app-check.mjs.
# Every stage is written to android-check/stage.txt, so the workflow can tell an emulator problem
# (no file: the emulator never started) from an app problem (it stopped at a named stage).
set -euo pipefail
mkdir -p android-check
stage(){ echo "$1" > android-check/stage.txt; echo "== $1"; }
fail(){ echo "::error title=APP - android::$1"; exit 1; }

stage "find the APK"
APK=$(ls android/app/build/outputs/apk/development/debug/*.apk | head -1)
BT=$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
PKG=$("$ANDROID_HOME/build-tools/$BT/aapt2" dump badging "$APK" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
test -n "$PKG"
echo "package $PKG, $(stat -c %s "$APK") bytes"
"$ANDROID_HOME/build-tools/$BT/aapt2" dump badging "$APK" | grep -E "uses-permission|launchable-activity" > android-check/badging.txt || true
# The APK must carry the app itself, not a link to the website
unzip -l "$APK" | grep -E "assets/(www/(index.html|quran.json|tafsir.json|hafs.json|tajweed.json|adhkar.json|sw.js|art/en-a1.jpg)|bridge.js)$" > android-check/assets.txt || true
test "$(wc -l < android-check/assets.txt)" -eq 9 || fail "the APK is missing app files: $(cat android-check/assets.txt | awk '{print $4}' | tr '\n' ' ')"

stage "install"
adb install -r "$APK" | tee android-check/install.txt
grep -q Success android-check/install.txt || fail "the APK did not install"
# The test answers the permission questions in advance (a person sees Android's own question the first time)
for p in RECORD_AUDIO ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant "$PKG" android.permission.$p || true; done

# The workflow turns Android's animations off, which the app reads as "reduce motion" and answers with a still picture. Turn them on to test the real entry.
adb shell settings put global animator_duration_scale 1

stage "run the checks"
RC=0
PKG="$PKG" timeout 1500 node android/app-check.mjs || RC=1
# The adhan checks do not need the entry: play it as a still picture
adb shell settings put global animator_duration_scale 0 || true
# The adhan checks run even when a check above failed, so one problem does not hide another
PKG="$PKG" timeout 480 node android/adhan-check.mjs || RC=1
exit $RC
