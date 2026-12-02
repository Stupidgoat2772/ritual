#!/usr/bin/env bash
# levi-mobile — build + install the debug APK on the jacked-in phone.
# Usage: scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if ! adb get-state >/dev/null 2>&1; then
  echo "no device" >&2; exit 1
fi

export JAVA_HOME="${JAVA_HOME:-$(dirname "$(dirname "$(readlink -f "$(which java)")")")}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/android-sdk}"

npx cap sync android
( cd android && ./gradlew :app:assembleDebug -q )

APK="android/app/build/outputs/apk/debug/app-debug.apk"
# The alpha build predates this toolchain — replace it once if present.
adb uninstall com.flowforge.levi >/dev/null 2>&1 || true
adb install -r "$APK"
adb shell am start -n com.flowforge.levi/.MainActivity
sleep 2
adb exec-out screencap -p > /tmp/opencode/levi-mobile-screen.png
echo "installed + launched; screenshot: /tmp/opencode/levi-mobile-screen.png"
