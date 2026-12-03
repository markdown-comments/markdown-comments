# Replies Test Fixtures

This document tests the replies feature per spec §2.5.

## Case 1: Comment with no replies

This paragraph tests a comment that has no replies.

<!-- comment
{
  "id": "1",
  "target": { "exact": "no replies" },
  "content": "This comment has no replies",
  "created": { "timestamp": "2025-02-09T10:00:00Z", "author": "user1" }
}
-->

## Case 2: Comment with single reply

This paragraph tests a comment with exactly one reply.

<!-- comment
{
  "id": "2",
  "target": { "exact": "exactly one reply" },
  "content": "Original comment",
  "created": { "timestamp": "2025-02-09T11:00:00Z", "author": "user1" },
  "replies": [
    {
      "id": "2|r1",
      "content": "Single reply",
      "created": { "timestamp": "2025-02-09T11:30:00Z", "author": "user2" }
    }
  ]
}
-->

## Case 3: Comment with multiple replies

This paragraph tests a comment with multiple replies showing a conversation thread.

<!-- comment
{
  "id": "3",
  "target": { "exact": "multiple replies" },
  "content": "Discussion starter",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "user1" },
  "replies": [
    {
      "id": "3|r1",
      "content": "First reply",
      "created": { "timestamp": "2025-02-09T12:15:00Z", "author": "user2" }
    },
    {
      "id": "3|r2",
      "content": "Second reply",
      "created": { "timestamp": "2025-02-09T12:30:00Z", "author": "user3" }
    },
    {
      "id": "3|r3",
      "content": "Third reply",
      "created": { "timestamp": "2025-02-09T12:45:00Z", "author": "user1" }
    }
  ]
}
-->

## Case 4: Reply without author field

This paragraph tests a reply where the author field is omitted, which is optional per §2.4.

<!-- comment
{
  "id": "4",
  "target": { "exact": "author field is omitted" },
  "content": "Comment with anonymous reply",
  "created": { "timestamp": "2025-02-09T13:00:00Z", "author": "user1" },
  "replies": [
    {
      "id": "4|r1",
      "content": "Anonymous reply",
      "created": { "timestamp": "2025-02-09T13:15:00Z" }
    }
  ]
}
-->

## Case 5: Reply with escaped dashes

This paragraph tests a reply containing double dashes that must be escaped per §1.2.

<!-- comment
{
  "id": "5",
  "target": { "exact": "double dashes" },
  "content": "Comment about formatting",
  "created": { "timestamp": "2025-02-09T14:00:00Z", "author": "user1" },
  "replies": [
    {
      "id": "5|r1",
      "content": "Use \u002d\u002d help for options & symbols like @#$%",
      "created": { "timestamp": "2025-02-09T14:15:00Z", "author": "user2" }
    }
  ]
}
-->
