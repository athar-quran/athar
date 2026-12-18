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
stage "no crash"
if grep -A4 "FATAL EXCEPTION" android-check/logcat.txt | grep -q "$PKG"; then exit 1; fi
if grep -q "ANR in $PKG" android-check/logcat.txt; then exit 1; fi
stage "done"
echo "::notice title=android install::$PKG installed and opened on an Android 14 emulator without a crash"
