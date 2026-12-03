# Escaping Test Fixture

This file tests the `--` escaping requirement from RFC §1.2.

## Case 1: Comment content contains --

This paragraph discusses long dashes and their usage in writing.

<!-- comment
{
  "id": "1",
  "target": { "exact": "long dashes" },
  "content": "This is a long dash\u002d\u002dor is it?",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 2: Target.exact contains --

This paragraph has some--text with embedded dashes.

<!-- comment
{
  "id": "2",
  "target": { "exact": "some\u002d\u002dtext" },
  "content": "Found embedded dashes in target",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 3: Author field contains --

This paragraph is reviewed by a special reviewer.

<!-- comment
{
  "id": "3",
  "target": { "exact": "special reviewer" },
  "content": "Good point here",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "reviewer\u002d\u002d1" }
}
-->

## Case 4: Multiple -- occurrences

This text has multiple--dash--sequences for testing.

<!-- comment
{
  "id": "4",
  "target": { "exact": "multiple\u002d\u002ddash\u002d\u002dsequences" },
  "content": "Found multiple\u002d\u002doccurrences\u002d\u002dhere",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "multi\u002d\u002duser\u002d\u002d2" }
}
-->

## Case 5: Reasoning field contains --

This paragraph needs reasoning with dashes.

<!-- comment
{
  "id": "5",
  "target": { "exact": "reasoning with dashes" },
  "content": "Needs clarification",
  "reasoning": "The logic here\u002d\u002dis unclear",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 6: Reply content contains --

This paragraph has a comment with replies.

<!-- comment
{
  "id": "6",
  "target": { "exact": "comment with replies" },
  "content": "Initial comment",
  "replies": [
    {
      "id": "6|r1",
      "content": "Reply with\u002d\u002ddashes here",
      "created": { "timestamp": "2025-02-09T12:01:00Z", "author": "replier" }
    }
  ],
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 7: Control case (no escaping needed)

This paragraph has a normal comment without any dashes.

<!-- comment
{
  "id": "7",
  "target": { "exact": "normal comment" },
  "content": "Simple comment with no special characters",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 8: Other special JSON characters

This paragraph tests "quotes" and \backslashes and 
newlines.

<!-- comment
{
  "id": "8",
  "target": { "exact": "tests \"quotes\"" },
  "content": "Content with \"quotes\", \\backslashes, and\nnewlines plus\u002d\u002ddashes",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->