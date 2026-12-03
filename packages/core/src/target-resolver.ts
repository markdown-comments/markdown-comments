// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ParsedComment, ResolvedTarget } from "./types.js";

/**
 * Resolve each comment's target text to a character range in the document.
 * Confidence levels: "exact" (unique match), "disambiguated" (prefix/suffix narrowed it), "first-occurrence" (fallback).
 */
export function resolveTargets(
  comments: ParsedComment[],
  markdown: string
): Map<string, ResolvedTarget> {
  const result = new Map<string, ResolvedTarget>();
  const excludedRanges: Array<[number, number]> = comments.map((c) => [
    c.sourceOffset,
    c.sourceOffset + c.sourceLength,
  ]);

  for (const comment of comments) {
    const { exact, prefix, suffix } = comment.data.target;
    if (!exact) continue;

    const matches: number[] = [];
    let index = 0;
    while ((index = markdown.indexOf(exact, index)) !== -1) {
      if (!excludedRanges.some(([s, e]) => index >= s && index < e)) {
        matches.push(index);
      }
      index += exact.length;
    }

    if (matches.length === 0) continue;

    if (matches.length === 1) {
      result.set(comment.data.id, {
        commentId: comment.data.id,
        sourceOffset: matches[0]!,
        sourceLength: exact.length,
        confidence: "exact",
      });
      continue;
    }

    // Disambiguate with prefix/suffix
    let bestMatch: number | null = null;
    let bestScore = 0;

    if (prefix || suffix) {
      for (const m of matches) {
        const pMatch = prefix ? markdown.substring(0, m).endsWith(prefix) : false;
        const sMatch = suffix ? markdown.substring(m + exact.length).startsWith(suffix) : false;
        const score = (pMatch ? 1 : 0) + (sMatch ? 1 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = m;
        }
      }
    }

    if (bestMatch !== null && bestScore > 0) {
      result.set(comment.data.id, {
        commentId: comment.data.id,
        sourceOffset: bestMatch,
        sourceLength: exact.length,
        confidence: "disambiguated",
      });
    } else {
      result.set(comment.data.id, {
        commentId: comment.data.id,
        sourceOffset: matches[0]!,
        sourceLength: exact.length,
        confidence: "first-occurrence",
      });
    }
  }
  return result;
}
