# Overlapping Comments Test Cases

## Partial Overlap

The quick brown fox jumps over the lazy dog.

<!-- comment
{
  "id": "1",
  "target": { "exact": "quick brown fox" },
  "content": "Comment on quick brown fox",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "2",
  "target": { "exact": "brown fox jumps" },
  "content": "Comment on brown fox jumps",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Complete Containment

The advanced encryption standard is widely used.

<!-- comment
{
  "id": "3",
  "target": { "exact": "advanced encryption standard" },
  "content": "Comment on advanced encryption standard",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "4",
  "target": { "exact": "encryption" },
  "content": "Comment on encryption",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Identical Targets

Security is paramount.

<!-- comment
{
  "id": "5",
  "target": { "exact": "Security is paramount" },
  "content": "First comment on security",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "6",
  "target": { "exact": "Security is paramount" },
  "content": "Second comment on security",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Adjacent but Not Overlapping

First part and second part of the sentence.

<!-- comment
{
  "id": "7",
  "target": { "exact": "First part" },
  "content": "Comment on first part",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

<!-- comment
{
  "id": "8",
  "target": { "exact": "second part" },
  "content": "Comment on second part",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->