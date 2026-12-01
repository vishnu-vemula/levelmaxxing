#!/usr/bin/env bash
set -euo pipefail

gradle=(bash mobile/android/gradlew -p mobile/android --max-workers=2)
log=$(mktemp)
trap 'rm -f "$log"' EXIT
if "${gradle[@]}" "$@" 2>&1 | tee "$log"; then
  exit 0
fi
# Retry a failed Maven transfer once with a fresh resolution of missing modules.
# Compilation, packaging and test failures still fail immediately.
if ! grep -Eq 'Could not (GET|HEAD|find [^ ]+:[^ ]+:[^ ]+\.)|Read timed out|Connection reset' "$log"; then
  exit 1
fi
echo 'Retrying Gradle dependency resolution once.'
sleep 10
"${gradle[@]}" --refresh-dependencies "$@"
