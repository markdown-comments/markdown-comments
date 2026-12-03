# Forward Compatibility Test Cases

## Case 1: Unrecognized Top-Level Fields

This paragraph tests unrecognized top-level fields in comments.

<!-- comment
{
  "id": "1",
  "target": { "exact": "unrecognized top-level fields" },
  "content": "This comment has extra fields",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" },
  "priority": "high",
  "category": "ux"
}
-->

## Case 2: Unrecognized Type

This paragraph tests unrecognized comment types.

<!-- comment
{
  "id": "2",
  "target": { "exact": "unrecognized comment types" },
  "content": "This is a nitpick comment",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" },
  "type": "nitpick"
}
-->

## Case 3: Unrecognized Status

This paragraph tests unrecognized status values.

<!-- comment
{
  "id": "3",
  "target": { "exact": "unrecognized status values" },
  "content": "This comment is deferred",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" },
  "status": "deferred"
}
-->

## Case 4: Extra Fields in Target

This paragraph tests extra fields in target objects.

<!-- comment
{
  "id": "4",
  "target": { 
    "exact": "extra fields in target objects",
    "blockId": "abc123"
  },
  "content": "Target has extra blockId field",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 5: Extra Fields in Created

This paragraph tests extra fields in created objects.

<!-- comment
{
  "id": "5",
  "target": { "exact": "extra fields in created objects" },
  "content": "Created has extra tool and version fields",
  "created": { 
    "timestamp": "2025-02-09T12:00:00Z", 
    "author": "tester",
    "tool": "ai-reviewer",
    "version": "2.0"
  }
}
-->

## Case 6: Extra Fields in Reply

This paragraph tests extra fields in reply objects.

<!-- comment
{
  "id": "6",
  "target": { "exact": "extra fields in reply objects" },
  "content": "Original comment",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" },
  "replies": [
    {
      "id": "6|r1",
      "content": "Reply with extra sentiment field",
      "created": { "timestamp": "2025-02-09T12:01:00Z", "author": "reviewer" },
      "sentiment": "positive"
    }
  ]
}
-->


## Case 7: Extension Fields (x- prefix)

This paragraph tests namespaced extension fields.

<!-- comment
{
  "id": "7",
  "target": { "exact": "namespaced extension fields" },
  "content": "This comment has x- extension fields",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "assistant" },
  "x-reviewbot-source": "ai-review",
  "x-reviewbot-confidence": 0.92,
  "x-reviewbot-model": "example-model-v1"
}
-->

## Case 8: Extension Fields in Nested Objects

This paragraph tests extension fields inside target and created objects.

<!-- comment
{
  "id": "8",
  "target": {
    "exact": "extension fields inside target",
    "x-typora-blockCid": "n42"
  },
  "content": "Extensions in nested objects",
  "created": {
    "timestamp": "2025-02-09T12:00:00Z",
    "author": "tester",
    "x-typora-sessionId": "abc123"
  }
}
-->
