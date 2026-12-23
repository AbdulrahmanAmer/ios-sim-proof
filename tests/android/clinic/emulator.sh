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
adb install -r android-shell/clinic/android/app/build/outputs/apk/debug/app-debug.apk
node tests/android/clinic/run.mjs "$LANE_LANG"
