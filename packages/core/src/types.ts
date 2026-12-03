// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/** Core comment payload stored inside `<!-- comment {...} -->` blocks. */
export interface CommentData {
  id: string;
  type?: "comment" | "suggestion" | "question" | "issue" | "praise";
  target: TargetData;
  content: string;
  reasoning?: string;
  created: CreatedData;
  status?: "open" | "resolved" | "archived";
  replies?: ReplyData[];
  [key: string]: unknown; // forward-compat: ignore unknown fields
}

const COMMENT_TYPES = ["comment", "suggestion", "question", "issue", "praise"] as const satisfies readonly NonNullable<CommentData["type"]>[];
const COMMENT_STATUSES = ["open", "resolved", "archived"] as const satisfies readonly NonNullable<CommentData["status"]>[];

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}

/**
 * The type a reader should act on for a comment, applying the specification's defaults:
 * a missing `type` is `"comment"`, and so is any value the specification does not list.
 *
 * `parseComments` returns `type` exactly as the file holds it, which may be any JSON value,
 * so read it through this function rather than directly. The comment is not changed, so
 * writing it back keeps whatever the file held.
 */
export function effectiveType(comment: { readonly type?: unknown }): NonNullable<CommentData["type"]> {
  return isOneOf(COMMENT_TYPES, comment.type) ? comment.type : "comment";
}

/**
 * The status a reader should act on for a comment, applying the specification's defaults:
 * a missing `status` is `"open"`, and so is any value the specification does not list.
 *
 * `parseComments` returns `status` exactly as the file holds it, which may be any JSON
 * value, so read it through this function rather than directly. The comment is not
 * changed, so writing it back keeps whatever the file held.
 */
export function effectiveStatus(comment: { readonly status?: unknown }): NonNullable<CommentData["status"]> {
  return isOneOf(COMMENT_STATUSES, comment.status) ? comment.status : "open";
}

/** Anchor describing the text a comment is attached to. */
export interface TargetData {
  exact: string;
  prefix?: string;
  suffix?: string;
}

/** Authorship metadata for a comment or reply. */
export interface CreatedData {
  timestamp: string;
  author?: string;
}

/** A reply within a comment thread. */
export interface ReplyData {
  id: string;
  content: string;
  created: CreatedData;
}

/** A comment together with its byte position in the source Markdown. */
export interface ParsedComment {
  data: CommentData;
  sourceOffset: number;
  sourceLength: number;
}

/** Result of resolving a comment's target text to a position in the document. */
export interface ResolvedTarget {
  commentId: string;
  sourceOffset: number;
  sourceLength: number;
  confidence: "exact" | "disambiguated" | "first-occurrence";
}

/** A non-overlapping text span tagged with the comment IDs that cover it. */
export interface Segment {
  start: number;
  end: number;
  commentIds: string[];
}

/** Split overlapping highlight ranges into non-overlapping segments, each tagged with its covering comment IDs. */
export function segmentOverlaps(
  ranges: Array<{ start: number; end: number; commentId: string }>
): Segment[] {
  if (ranges.length === 0) return [];
  const boundaries = new Set<number>();
  for (const r of ranges) { boundaries.add(r.start); boundaries.add(r.end); }
  const sorted = Array.from(boundaries).sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const start = sorted[i]!;
    const end = sorted[i + 1]!;
    const ids = ranges.filter(r => r.start <= start && r.end >= end).map(r => r.commentId);
    if (ids.length > 0) segments.push({ start, end, commentIds: ids });
  }
  return segments;
}
