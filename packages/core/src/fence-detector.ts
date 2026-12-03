// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

/** Return [start, end) byte ranges of all fenced code blocks in the Markdown. */
export function getFencedCodeRanges(markdown: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const fenceRegex = /^( {0,3})(`{3,}|~{3,})(.*?)$/gm;
  let match: RegExpExecArray | null;
  let openFence: { start: number; count: number; char: string } | null = null;

  while ((match = fenceRegex.exec(markdown)) !== null) {
    const fenceChar = match[2]![0]!;
    const fenceCount = match[2]!.length;
    const rest = (match[3] ?? "").trim();

    if (openFence === null) {
      openFence = { start: match.index, count: fenceCount, char: fenceChar };
    } else if (fenceChar === openFence.char && fenceCount >= openFence.count && rest === "") {
      ranges.push([openFence.start, match.index + match[0].length]);
      openFence = null;
    }
  }
  return ranges;
}

/** Check whether a character offset falls inside any fenced code block. */
export function isInsideFencedCode(offset: number, ranges: Array<[number, number]>): boolean {
  return ranges.some(([start, end]) => offset >= start && offset < end);
}
