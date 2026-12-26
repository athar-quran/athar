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

# The emulator has no graphics card: the moving entry froze the whole device in run 110.
# So the checks run with animations off (the app answers with a still picture) and the moving entry is tried alone at the end.
adb shell settings put global animator_duration_scale 0
# In run 112 the emulator itself stopped on the worship page, whose moving sky is drawn in 3D (WebGL). Without 3D the app
# shows its own still sky picture. The moving sky is tried alone at the end, as information.
adb shell "echo '_ --disable-3d-apis' > /data/local/tmp/webview-command-line"
adb shell chmod 644 /data/local/tmp/webview-command-line
rm -f android-check/emulator-died

stage "run the checks"
RC=0
PKG="$PKG" timeout 1500 node android/app-check.mjs || RC=1
if [ -f android-check/emulator-died ]; then echo "::warning title=emulator::the emulator itself stopped at: $(cat android-check/emulator-died)"; exit 1; fi
# The adhan checks run even when a check above failed, so one problem does not hide another
PKG="$PKG" timeout 900 node android/adhan-check.mjs || RC=1
stage "the moving entry (information only: a software-drawn emulator may freeze on it)"
adb shell rm -f /data/local/tmp/webview-command-line || true
PKG="$PKG" timeout 240 node android/entry-check.mjs || echo "::warning title=moving entry::not shown on this emulator (no graphics card). It must be looked at on a real phone."
if [ "$RC" = 0 ]; then echo done > android-check/stage.txt; else echo "see the run summary" > android-check/stage.txt; fi
exit $RC
