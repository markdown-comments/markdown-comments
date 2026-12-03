# Parser Robustness Test

Tests that a parser can extract valid comments from a file containing malformed ones.

<!-- comment {invalid json} -->

<!-- comment
{"target": {"exact": "test"}, "content": "no id", "created": {"timestamp": "2025-01-01T00:00:00Z"}}
-->

<!-- comment
{"id": "1", "target": {"exact": "valid comments from a file"}, "content": "Valid comment between malformed ones", "created": {"timestamp": "2025-01-01T00:00:00Z"}}
-->

<!-- comment
{"id": "bad", "content": "no target", "created": {"timestamp": "2025-01-01T00:00:00Z"}}
-->

<!-- regular HTML comment, not a structured comment -->
