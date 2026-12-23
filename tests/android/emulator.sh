#!/usr/bin/env bash
set -euo pipefail
adb wait-for-device
adb shell wm size 1224x2718
adb shell wm density 480
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell settings put secure autofill_service null
adb shell settings put secure stylus_handwriting_enabled 0
adb shell settings put global hide_error_dialogs 1
sleep 90
adb shell am force-stop com.google.android.apps.nexuslauncher
sleep 20
adb shell cat /proc/loadavg
adb emu geo fix 31.2357 30.0444
adb install -r android-shell/android/app/build/outputs/apk/debug/app-debug.apk
if [ "${LANE_CASES:-}" = "START" ]; then
  bash tests/android/start-probe.sh proof/start
  exit 0
fi
if [ "${LANE_CASES:-}" = "PHONE" ]; then
  node tests/android/outputs/phone-f.mjs start108 colours bird beagle perm108 toggle108 membership startin 2>&1 | tee proof-phone.log
  mkdir -p proof && mv proof-phone.log proof/
  exit 0
fi
status=0
node tests/android/run-lane.mjs --lang "$LANE_LANG" --part "$LANE_PART" --out proof ${LANE_CASES:+--cases "$LANE_CASES"} || status=$?
adb root > /dev/null 2>&1 || true
adb wait-for-device
adb pull /data/anr proof/anr > /dev/null 2>&1 || true
exit "$status"
