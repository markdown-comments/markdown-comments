// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/** Escape `--` sequences as Unicode escapes. The HTML spec forbids `--` inside comments, so we must encode them in serialized JSON. */
export function encodeDashes(json: string): string {
  return json.replace(/--/g, "\\u002d\\u002d");
}
