// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CommentData, ParsedComment } from "./types.js";
import { getFencedCodeRanges, isInsideFencedCode } from "./fence-detector.js";

function isValidComment(data: unknown): data is CommentData {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  if (typeof d.id !== "string") return false;
  if (typeof d.content !== "string") return false;
  if (typeof d.target !== "object" || d.target === null) return false;
  if (typeof (d.target as Record<string, unknown>).exact !== "string") return false;
  if (typeof d.created !== "object" || d.created === null) return false;
  if (typeof (d.created as Record<string, unknown>).timestamp !== "string") return false;
  return true;
}

/** Parse all `<!-- comment {...} -->` blocks from Markdown, skipping fenced code blocks and invalid JSON. */
export function parseComments(markdown: string): ParsedComment[] {
  if (!markdown) return [];

  const fencedRanges = getFencedCodeRanges(markdown);
  const results: ParsedComment[] = [];
  const commentStartRegex = /<!--\s*comment[\s{]/g;
  let match: RegExpExecArray | null;

  while ((match = commentStartRegex.exec(markdown)) !== null) {
    const startOffset = match.index;
    if (isInsideFencedCode(startOffset, fencedRanges)) continue;

    const closeIdx = markdown.indexOf("-->", startOffset + match[0].length);
    if (closeIdx === -1) continue;

    const sourceLength = closeIdx + 3 - startOffset;
    const commentKeywordEnd = markdown.indexOf("comment", startOffset) + 7;
    const jsonStr = markdown.substring(commentKeywordEnd, closeIdx).trim();

    let data: unknown;
    try {
      data = JSON.parse(jsonStr);
    } catch {
      continue;
    }

    if (!isValidComment(data)) continue;

    results.push({ data, sourceOffset: startOffset, sourceLength });
  }
  return results;
}
