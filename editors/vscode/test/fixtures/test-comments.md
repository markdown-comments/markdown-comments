# Test Document

This is a paragraph with some text to comment on.

## Section A

The lazy brown dog sleeps all day.

## Section B

The quick brown fox jumps over the lazy dog.

<!-- comment
{"id":"existing-1","type":"comment","target":{"exact":"some text","prefix":"with ","suffix":" to comment"},"content":"An existing comment","created":{"timestamp":"2026-01-01T00:00:00Z","author":"testuser"}}
-->

<!-- comment
{"id":"existing-2","type":"suggestion","target":{"exact":"quick brown fox","prefix":"The ","suffix":" jumps over"},"content":"Consider using a different phrase","status":"resolved","created":{"timestamp":"2026-01-02T00:00:00Z","author":"reviewer"}}
-->

## Overlapping Section

The overlapping target text here.

<!-- comment
{"id":"overlap-1","type":"comment","target":{"exact":"overlapping target","prefix":"The ","suffix":" text"},"content":"First overlap","created":{"timestamp":"2026-01-03T00:00:00Z","author":"alice"}}
-->

<!-- comment
{"id":"overlap-2","type":"issue","target":{"exact":"overlapping target","prefix":"The ","suffix":" text"},"content":"Second overlap","created":{"timestamp":"2026-01-04T00:00:00Z","author":"bob"}}
-->