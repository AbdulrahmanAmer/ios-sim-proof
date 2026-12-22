#!/usr/bin/env bash
set -uo pipefail
out="${1:-proof/start}"
pkg=com.aleefapp.petcare
mkdir -p "$out"
adb root > /dev/null 2>&1
adb wait-for-device
adb shell 'rm -f /data/anr/*'
sleep 60
{ echo "idle before any start:"; adb shell 'nproc; cat /proc/loadavg; cat /proc/meminfo | grep -E "MemTotal|MemAvailable"'; } > "$out/summary.txt"
for i in 1 2 3 4 5; do
  adb shell pm clear "$pkg" > /dev/null
  adb shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS
  adb logcat -c
  total="$(adb shell am start -W -n "$pkg/.MainActivity" | tr -d '\r' | grep -E 'TotalTime|LaunchState' | tr '\n' ' ')"
  sleep 4
  load4="$(adb shell cat /proc/loadavg | tr -d '\r')"
  adb shell 'top -b -n 1 -H -m 15' > "$out/top-$i.txt" 2>&1
  pid="$(adb shell pidof "$pkg" | tr -d '\r')"
  adb shell input tap 600 1900
  sleep 2
  adb shell input tap 600 1360
  sleep 20
  adb logcat -d -v threadtime > "$out/logcat-$i.txt"
  anr="$(grep -c "ANR in $pkg" "$out/logcat-$i.txt")"
  skipped="$(grep -E "Skipped [0-9]+ frames|Davey" "$out/logcat-$i.txt" | grep -E " $pid " | head -5 | sed 's/.*: //' | tr '\n' ';')"
  echo "start $i: $total load after 4 s $load4; ANR $anr; app frames: $skipped" >> "$out/summary.txt"
  [ "$anr" != 0 ] && grep -A40 "ANR in $pkg" "$out/logcat-$i.txt" | head -60 >> "$out/summary.txt"
  adb exec-out screencap -p > "$out/start-$i.png"
  adb shell am force-stop "$pkg"
done
adb pull /data/anr "$out/anr" > /dev/null 2>&1
for f in "$out"/anr/*; do
  [ -f "$f" ] || continue
  { echo "== $(basename "$f")"; awk '/Cmd line: com.aleefapp.petcare/{app=1} app && /^"main" /{p=1} p{print} p && /^$/{exit}' "$f" | head -50; } >> "$out/summary.txt"
done
cat "$out/summary.txt"
[ -n "${GITHUB_STEP_SUMMARY:-}" ] && { echo '```'; cat "$out/summary.txt"; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
exit 0
