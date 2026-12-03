# Unanchored Comments Test

This document tests unanchored comments per RFC §4.6.

## Case 1: Target Text Was Deleted

The software architecture has been completely redesigned for better performance.

<!-- comment
{
  "id": "1",
  "target": { "exact": "The old legacy system was problematic and needed replacement." },
  "content": "This section needs more detail about the issues.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 2: Target Text Was Modified

The updated phrasing reflects our new approach to the problem.

<!-- comment
{
  "id": "2",
  "target": { "exact": "The original phrasing reflects our old approach to the problem." },
  "content": "Consider revising this sentence for clarity.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 3: Target Text Exists But Only as Substring

This document contains the complete phrase within a larger context.

<!-- comment
{
  "id": "3",
  "target": { "exact": "the complete phrase" },
  "content": "This phrase could be more specific.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 4: Multiple Unanchored Comments

The current implementation works well for our needs.

<!-- comment
{
  "id": "4",
  "target": { "exact": "The previous version had many bugs." },
  "content": "We should document what was fixed.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "5",
  "target": { "exact": "Testing was insufficient in the old codebase." },
  "content": "Add more details about testing improvements.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 5: Mix of Anchored and Unanchored

This section demonstrates both working and broken comment anchoring.

<!-- comment
{
  "id": "6",
  "target": { "exact": "This section demonstrates both working and broken comment anchoring." },
  "content": "This comment should anchor correctly.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "7",
  "target": { "exact": "This paragraph was removed during editing." },
  "content": "This comment will not anchor since the target text is missing.",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->