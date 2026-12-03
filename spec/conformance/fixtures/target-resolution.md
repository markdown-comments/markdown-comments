# Target Resolution Test Cases

This document tests the RFC §4 target resolution algorithm with various edge cases.

## Case 1: Unique Match

This paragraph contains some unique text that appears nowhere else in the document.

<!-- comment
{
  "id": "1",
  "target": { "exact": "unique text that appears nowhere else" },
  "content": "This should resolve trivially to the single match.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 2: Repeated Text - Prefix Disambiguates

First paragraph: The weather was nice, but the quick brown fox jumped over the lazy dog yesterday.

Second paragraph: Today I saw the quick brown fox jumping over the fence in the park.

<!-- comment
{
  "id": "2",
  "target": { "exact": "the quick brown fox", "prefix": "Today I saw " },
  "content": "This should target the second occurrence using prefix.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 3: Repeated Text - Suffix Disambiguates

The database contains important data for our analysis.

We need to backup the important data before the migration.

<!-- comment
{
  "id": "3",
  "target": { "exact": "important data", "suffix": " for our analysis" },
  "content": "This should target the first occurrence using suffix.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 4: Both Prefix and Suffix

First mention: The system crashed unexpectedly last night.

Second mention: We need to restart the system after applying the patch.

Third mention: The system performance has improved significantly.

<!-- comment
{
  "id": "4",
  "target": { "exact": "the system", "prefix": "restart ", "suffix": " after applying" },
  "content": "This should target the middle occurrence using both prefix and suffix.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 5: No Disambiguation - First Wins

Here is a common phrase that we use frequently.

Later we see the same common phrase appearing again.

<!-- comment
{
  "id": "5",
  "target": { "exact": "common phrase" },
  "content": "No disambiguation provided \u002d\u002d should resolve to first occurrence per RFC §4.5.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 6: Unanchored Comment

This paragraph has some regular content without the target text.

<!-- comment
{
  "id": "6",
  "target": { "exact": "nonexistent target text" },
  "content": "This comment targets text that doesn't exist \u002d\u002d should be unanchored per RFC §4.6.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 7: Long Prefix

This is a very long sentence that contains multiple clauses and subclauses, with detailed explanations and examples, leading up to the target phrase we want to comment on.

<!-- comment
{
  "id": "7",
  "target": { "exact": "target phrase", "prefix": "This is a very long sentence that contains multiple clauses and subclauses, with detailed explanations and examples, leading up to the " },
  "content": "This comment has a prefix longer than 50 characters to test RFC compliance.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->