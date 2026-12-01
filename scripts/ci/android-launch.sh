#!/usr/bin/env bash
set -euo pipefail

apk=candidate/react-native-debug.apk
adb install -r "$apk"
adb shell am start -W -n org.levelmaxing.app/.MainActivity | grep -F 'Status: ok'
for attempt in {1..20}; do
  adb shell pidof org.levelmaxing.app >/dev/null
  if adb shell uiautomator dump /sdcard/levelmaxing-ci.xml >/dev/null &&
     adb exec-out cat /sdcard/levelmaxing-ci.xml | grep -F 'Welcome back.' >/dev/null; then
    echo 'The installed embedded app reached Firebase sign-in without Metro.'
    exit 0
  fi
  sleep 2
done
echo 'The emulator did not render the sign-in screen.' >&2
exit 1
