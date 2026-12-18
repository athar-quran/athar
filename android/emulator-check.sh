#!/usr/bin/env bash
# Installs the test APK on a real Android emulator, opens it and makes sure it does not crash.
# The stage is written to android-check/stage.txt so the workflow can tell an emulator problem
# (no file: the emulator never started) from an app problem (it stopped at a named stage).
set -euo pipefail
mkdir -p android-check
stage(){ echo "$1" > android-check/stage.txt; echo "== $1"; }
stage "find the APK"
APK=$(ls android/app/build/outputs/apk/development/debug/*.apk | head -1)
BT=$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
PKG=$("$ANDROID_HOME/build-tools/$BT/aapt2" dump badging "$APK" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
test -n "$PKG"
stage "install"
adb install -r "$APK" | tee android-check/install.txt
grep -q Success android-check/install.txt
adb shell pm list packages | grep -q "package:$PKG"
stage "open"
adb logcat -c || true
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 | tee android-check/launch.txt
grep -q "Events injected: 1" android-check/launch.txt
sleep 25
adb exec-out screencap -p > android-check/screen.png || true
adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity" > android-check/resumed.txt || true
adb logcat -d > android-check/logcat.txt || true
adb logcat -d -b crash > android-check/crash.txt || true
# What opened: our activity, a browser, or a crash dialog. Package and class names only (no personal data on a test emulator).
echo "::notice title=android screen::browsers on emulator: $(adb shell pm list packages | grep -oE 'com\.android\.chrome|com\.google\.android\.webview|org\.chromium[a-z.]*' | tr '\n' ' ') / in front: $(grep -oE '[a-z][a-zA-Z0-9_.]+/[a-zA-Z0-9_.$]+' android-check/resumed.txt | head -1)"
stage "no crash"
if grep -q "Process: $PKG" android-check/crash.txt; then
  echo "::error title=APP - android crash::$(grep -A6 "Process: $PKG" android-check/crash.txt | grep -oE '[a-zA-Z.]+(Exception|Error)[^ ]*:? ?[^/]{0,120}' | head -2 | tr '\n' ' ' | cut -c1-240)"
  exit 1
fi
if grep -q "ANR in $PKG" android-check/logcat.txt; then echo "::error title=APP - android::the app stopped responding (ANR)"; exit 1; fi
if grep -q "launcher" android-check/resumed.txt; then echo "::error title=APP - android::the app closed itself; the home screen is in front"; exit 1; fi
stage "done"
echo "::notice title=android install::$PKG installed and opened on an Android 14 emulator without a crash"
