#!/usr/bin/env bash
# Full check of the test APK on a clean Android emulator:
# install, open, no crash, the site opens inside the app, the Mushaf appears, pages work, no JS errors.
# Every stage is written to android-check/stage.txt, so the workflow can tell an emulator problem
# (no file: the emulator never started) from an app problem (it stopped at a named stage).
# Everything saved in android-check/ goes only into the run artifact.
set -euo pipefail
mkdir -p android-check
stage(){ echo "$1" > android-check/stage.txt; echo "== $1"; }
fail(){ echo "::error title=APP - android::$1"; exit 1; }

stage "find the APK"
APK=$(ls android/app/build/outputs/apk/development/debug/*.apk | head -1)
BT=$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)
PKG=$("$ANDROID_HOME/build-tools/$BT/aapt2" dump badging "$APK" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
URL=$("$ANDROID_HOME/build-tools/$BT/aapt2" dump resources "$APK" | grep -A1 'string/launch_url' | sed -n 's/.*"\(https[^"]*\)".*/\1/p' | head -1)
test -n "$PKG"; test -n "$URL"
echo "package $PKG, opens $URL"

stage "prepare the browser"
# Skip Chrome's first-run screens, and let us read the page through Chrome's debugging socket
adb shell 'echo "_ --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line'
adb shell am set-debug-app --persistent com.android.chrome
adb shell am force-stop com.android.chrome || true

stage "install"
adb install -r "$APK" | tee android-check/install.txt
grep -q Success android-check/install.txt || fail "the APK did not install"
adb shell pm list packages | grep -q "package:$PKG" || fail "the APK did not install"

stage "open"
adb logcat -c || true
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 | tee android-check/launch.txt
grep -q "Events injected: 1" android-check/launch.txt || fail "the app could not be opened"
sleep 15
adb forward tcp:9222 localabstract:chrome_devtools_remote

stage "no crash"
adb logcat -d -b crash > android-check/crash.txt || true
if grep -q "Process: $PKG" android-check/crash.txt; then
  fail "crash on open: $(grep -A6 "Process: $PKG" android-check/crash.txt | grep -oE '[a-zA-Z.]+(Exception|Error)[^ ]*:? ?[^/]{0,120}' | head -2 | tr '\n' ' ' | cut -c1-200)"
fi

# The web content: Mushaf, pages, address, JavaScript errors (see android/twa-check.mjs)
if ! node android/twa-check.mjs "$URL" 2>&1 | tee android-check/web-check.txt; then
  adb exec-out screencap -p > android-check/screen-fail.png || true
  adb logcat -d > android-check/logcat.txt || true
  fail "stopped at stage: $(cat android-check/stage.txt) - $(grep -oE 'Error: .{0,160}' android-check/web-check.txt | tail -1)"
fi
adb exec-out screencap -p > android-check/screen.png || true
adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity" > android-check/resumed.txt || true
adb logcat -d > android-check/logcat.txt || true

stage "still running at the end"
adb logcat -d -b crash > android-check/crash.txt || true
if grep -q "Process: $PKG" android-check/crash.txt; then fail "the app crashed during the test"; fi
if grep -q "ANR in $PKG" android-check/logcat.txt; then fail "the app stopped responding (ANR)"; fi
if grep -q "launcher" android-check/resumed.txt; then fail "the app closed itself; the home screen is in front"; fi

stage "done"
echo "::notice title=android install::$PKG installed on a clean Android 14 emulator, opened $URL, the Mushaf appeared, pages worked, no crash and no JavaScript errors"
