// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CommentData, ParsedComment, ReplyData } from "./types.js";
import { parseComments } from "./comment-parser.js";
import { encodeDashes } from "./escaping.js";

function serializeComment(comment: CommentData): string {
  const json = encodeDashes(JSON.stringify(comment, null, 2));
  return `<!-- comment\n${json}\n-->`;
}

/**
 * Insert a serialized comment block into the Markdown.
 * @param afterBlockOffset - Character offset where the block is inserted; typically the end of the paragraph containing the target text.
 */
export function addComment(markdown: string, comment: CommentData, afterBlockOffset: number): string {
  const block = serializeComment(comment);
  const before = markdown.substring(0, afterBlockOffset);
  const after = markdown.substring(afterBlockOffset);

  let prefix = "\n\n";
  if (afterBlockOffset === 0) prefix = "";
  else if (before.endsWith("\n\n")) prefix = "";
  else if (before.endsWith("\n")) prefix = "\n";

  let suffix = "\n\n";
  if (after.length === 0) suffix = "";
  else if (after.startsWith("\n\n")) suffix = "";
  else if (after.startsWith("\n")) suffix = "\n";

  return before + prefix + block + suffix + after;
}

/** Merge partial updates into an existing comment, replacing its block in-place. */
export function updateComment(markdown: string, commentId: string, updates: Partial<CommentData>): string {
  const comments = parseComments(markdown);
  const target = comments.find((c: ParsedComment) => c.data.id === commentId);
  if (!target) return markdown;

  const merged: CommentData = { ...target.data, ...updates };
  if (updates.target) merged.target = { ...target.data.target, ...updates.target };
  if (updates.created) merged.created = { ...target.data.created, ...updates.created };

  const newBlock = serializeComment(merged);
  return markdown.substring(0, target.sourceOffset) + newBlock + markdown.substring(target.sourceOffset + target.sourceLength);
}

/** Remove a comment block from the Markdown and collapse excess blank lines. */
export function deleteComment(markdown: string, commentId: string): string {
  const comments = parseComments(markdown);
  const target = comments.find((c: ParsedComment) => c.data.id === commentId);
  if (!target) return markdown;

  const before = markdown.substring(0, target.sourceOffset);
  const after = markdown.substring(target.sourceOffset + target.sourceLength);

  // Collapse blank lines only where the deletion joined the two halves, never
  // document-wide. A global replace also rewrites blank lines that are legitimate
  // content elsewhere in the document, including inside fenced code blocks, which this
  // package otherwise treats as opaque. Deleting one comment must not alter unrelated
  // text.
  const trailing = /\n+$/.exec(before)?.[0] ?? "";
  const leading = /^\n+/.exec(after)?.[0] ?? "";
  if (trailing.length + leading.length < 3) return before + after;

  return before.slice(0, before.length - trailing.length) + "\n\n" + after.slice(leading.length);
}

/** Append a reply to an existing comment thread. */
export function addReply(markdown: string, commentId: string, reply: ReplyData): string {
  const comments = parseComments(markdown);
  const target = comments.find((c: ParsedComment) => c.data.id === commentId);
  if (!target) return markdown;

  const merged: CommentData = { ...target.data, replies: [...(target.data.replies || []), reply] };
  const newBlock = serializeComment(merged);
  return markdown.substring(0, target.sourceOffset) + newBlock + markdown.substring(target.sourceOffset + target.sourceLength);
}
