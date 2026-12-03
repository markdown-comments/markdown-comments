#!/usr/bin/env bash
# Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
# SPDX-License-Identifier: Apache-2.0

#
# Run the Markdown Comments conformance corpus against a validator.
#
# Every fixture in fixtures/ is fed to the validator and its combined output is
# compared to the matching file in expected/. Paths in the golden files are recorded
# relative to fixtures/, which is why the validator is invoked from inside that
# directory: it keeps the corpus relocatable and independent of where the repository
# is checked out.
#
# Usage:
#   ./run.sh                     # run the reference Python validator
#   ./run.sh <command> [args…]   # run any other validator
#
# The command is invoked once per fixture with the fixture path appended, and must
# print its findings to stdout or stderr. Exit status is ignored, because the corpus
# deliberately includes documents that are expected to fail validation.
#
# Exits 0 when every fixture matches, and 1 otherwise.

set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$here/../.." && pwd)"

if [ "$#" -gt 0 ]; then
  validator=("$@")
else
  validator=(python3 "$repo_root/tools/validate-py/validate-comments.py")
fi

cd "$here/fixtures"

passed=0
failed=0
failures=()

while IFS= read -r fixture; do
  rel="${fixture#./}"
  expected="../expected/${rel%.md}.expected"

  if [ ! -f "$expected" ]; then
    echo "no golden file for $rel"
    failed=$((failed + 1))
    failures+=("$rel (missing golden file)")
    continue
  fi

  actual="$("${validator[@]}" "$rel" 2>&1)"

  if [ "$actual" = "$(cat "$expected")" ]; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
    failures+=("$rel")
  fi
done < <(find . -name '*.md' | sort)

echo "conformance: ${passed} passed, ${failed} failed"

if [ "$failed" -ne 0 ]; then
  echo
  echo "failing fixtures:"
  for f in "${failures[@]}"; do
    echo "  $f"
  done
  echo
  echo "To see a specific difference:"
  echo "  cd $here/fixtures"
  echo "  diff <(${validator[*]} <fixture>.md 2>&1) ../expected/<fixture>.expected"
  exit 1
fi
