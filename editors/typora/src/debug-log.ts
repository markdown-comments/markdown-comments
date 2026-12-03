// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

const MAX_ENTRIES = 50
const entries: string[] = []

export function log(msg: string): void {
  const ts = new Date().toISOString().substring(11, 23)
  entries.push(`${ts} ${msg}`)
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES)
}

export function getEntries(): string[] {
  return entries
}
