# Comment Lifecycle Test Cases

## Case 1: Explicit Open Status

This is paragraph one with unique text for testing.

<!-- comment
{
  "id": "1",
  "target": { "exact": "This is paragraph one with unique text for testing." },
  "content": "Comment with explicit open status",
  "status": "open",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 2: Omitted Status (Defaults to Open)

This is paragraph two with different content for verification.

<!-- comment
{
  "id": "2",
  "target": { "exact": "This is paragraph two with different content for verification." },
  "content": "Comment with omitted status",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 3: Resolved Status

This is paragraph three showing resolved comment behavior.

<!-- comment
{
  "id": "3",
  "target": { "exact": "This is paragraph three showing resolved comment behavior." },
  "content": "Comment with resolved status",
  "status": "resolved",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 4: Archived Status

This is paragraph four demonstrating archived comment handling.

<!-- comment
{
  "id": "4",
  "target": { "exact": "This is paragraph four demonstrating archived comment handling." },
  "content": "Comment with archived status",
  "status": "archived",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 5: Unrecognized Status (Treated as Open)

This is paragraph five with unrecognized status testing.

<!-- comment
{
  "id": "5",
  "target": { "exact": "This is paragraph five with unrecognized status testing." },
  "content": "Comment with pending status \u002d\u002d treated as open",
  "status": "pending",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

## Case 6-8: Mixed Status Section

This is paragraph six for mixed status demonstration.

<!-- comment
{
  "id": "6",
  "target": { "exact": "This is paragraph six for mixed status demonstration." },
  "content": "Open comment in mixed section",
  "status": "open",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

This is paragraph seven for resolved comment testing.

<!-- comment
{
  "id": "7",
  "target": { "exact": "This is paragraph seven for resolved comment testing." },
  "content": "Resolved comment in mixed section",
  "status": "resolved",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->

This is paragraph eight for archived comment verification.

<!-- comment
{
  "id": "8",
  "target": { "exact": "This is paragraph eight for archived comment verification." },
  "content": "Archived comment in mixed section",
  "status": "archived",
  "created": { "timestamp": "2025-02-09T12:00:00Z", "author": "tester" }
}
-->