# Test Document

This is a simple paragraph with basic content for testing.

<!-- comment
{
  "id": "1",
  "target": {
    "exact": "This is a simple paragraph with basic content for testing."
  },
  "content": "This is a basic comment on the paragraph.",
  "created": {
    "timestamp": "2024-01-15T10:30:00Z"
  }
}
-->

The implementation could be improved by using a more efficient algorithm.

<!-- comment
{
  "id": "2",
  "type": "suggestion",
  "target": {
    "exact": "The implementation could be improved by using a more efficient algorithm."
  },
  "content": "Consider using a hash map instead of linear search.",
  "created": {
    "timestamp": "2024-01-15T11:00:00Z"
  }
}
-->

How does this function handle edge cases with null values?

<!-- comment
{
  "id": "3",
  "type": "question",
  "target": {
    "exact": "How does this function handle edge cases with null values?"
  },
  "content": "Need clarification on null handling behavior.",
  "created": {
    "timestamp": "2024-01-15T11:15:00Z"
  }
}
-->

This code will fail when the array is empty.

<!-- comment
{
  "id": "4",
  "type": "issue",
  "target": {
    "exact": "This code will fail when the array is empty."
  },
  "content": "Array bounds check is missing.",
  "created": {
    "timestamp": "2024-01-15T11:30:00Z"
  }
}
-->

Excellent use of design patterns here.

<!-- comment
{
  "id": "5",
  "type": "praise",
  "target": {
    "exact": "Excellent use of design patterns here."
  },
  "content": "The factory pattern implementation is clean and maintainable.",
  "created": {
    "timestamp": "2024-01-15T11:45:00Z"
  }
}
-->

The database connection logic needs refactoring for better error handling.

<!-- comment
{
  "id": "6",
  "type": "suggestion",
  "target": {
    "exact": "The database connection logic needs refactoring for better error handling.",
    "prefix": "## Database Layer\n\n",
    "suffix": "\n\nThis affects performance."
  },
  "content": "Implement retry logic with exponential backoff.",
  "reasoning": "Current implementation doesn't handle transient network failures gracefully.",
  "created": {
    "timestamp": "2024-01-15T12:00:00Z",
    "author": "reviewer@example.com"
  },
  "status": "open",
  "replies": []
}
-->

Final paragraph for minimal comment testing.

<!-- comment
{
  "id": "7",
  "target": {
    "exact": "Final paragraph for minimal comment testing."
  },
  "content": "Minimal valid comment with only required fields.",
  "created": {
    "timestamp": "2024-01-15T12:15:00Z"
  }
}
-->