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
mkdir -p proof/anr
adb root > /dev/null 2>&1 || true
adb wait-for-device
adb logcat -c
( seen=""; while true; do
    { date +%T; timeout 8 adb shell "head -5 /proc/meminfo; cat /proc/loadavg; top -b -n 1 -m 8 -o %CPU,RES,NAME"; } >> proof/guest.txt 2>&1 || true
    now=$(timeout 8 adb shell ls /data/anr 2>/dev/null | tr -d "\r" | tr "\n" " " || true)
    if [ -n "$now" ] && [ "$now" != "$seen" ]; then sleep 3; timeout 30 adb pull /data/anr/. proof/anr > /dev/null 2>&1 || true; seen="$now"; fi
    sleep 2
  done ) &
watcher=$!
adb logcat -v time > proof/logcat-live.txt 2>&1 &
logger=$!
( while true; do date +%T; free -m | sed -n 2p; pgrep -c qemu-system || true; sleep 10; done ) > proof/host.txt 2>&1 &
sampler=$!
status=0
node tests/android/clinic/run.mjs "$LANE_LANG" || status=$?
kill "$logger" "$sampler" "$watcher" 2>/dev/null || true
find /tmp/android-runner -maxdepth 3 -name "emu-crash*" -exec cp -r {} proof/ \; 2>/dev/null || true
ls -R /tmp/android-runner 2>/dev/null | head -40 > proof/emu-crash-list.txt || true
sudo dmesg | grep -iE "oom|killed|qemu|segfault" | tail -20 > proof/host-dmesg.txt || true
exit "$status"
