# Whitespace Test Cases

## Case 1: Minimal whitespace

This paragraph tests minimal whitespace with no space after opening or before closing.

<!--comment{"id":"1","target":{"exact":"minimal whitespace"},"content":"No spaces around comment markers","created":{"timestamp":"2024-01-01T00:00:00Z"}}-->

## Case 2: Extra whitespace

This paragraph has lots of extra spaces and newlines in the comment.

<!--   comment   
{"id":"2","target":{"exact":"extra spaces"},"content":"Lots of spaces and newlines","created":{"timestamp":"2024-01-01T00:00:00Z"}}
   -->

## Case 3: Tab indentation in JSON

This paragraph uses tab-indented JSON formatting.

<!-- comment
{
	"id": "3",
	"target": {
		"exact": "tab-indented JSON"
	},
	"content": "Tab\u002dindented JSON",
	"created": {
		"timestamp": "2024-01-01T00:00:00Z"
	}
}
-->

## Case 4: Compact single-line JSON

This paragraph has everything on one compact line.

<!-- comment {"id":"4","target":{"exact":"one compact line"},"content":"Everything on one line","created":{"timestamp":"2024-01-01T00:00:00Z"}} -->

## Case 5: Windows line endings (CRLF)

This paragraph uses Windows-style line endings in the comment.

<!-- comment
{"id":"5","target":{"exact":"Windows-style line endings"},"content":"Uses CRLF line endings","created":{"timestamp":"2024-01-01T00:00:00Z"}}
-->

## Case 6: Trailing whitespace after -->

This paragraph has trailing spaces after the closing marker.

<!-- comment
{"id":"6","target":{"exact":"trailing spaces"},"content":"Has trailing spaces after closing","created":{"timestamp":"2024-01-01T00:00:00Z"}}
-->   

## Case 7: No newline between comment identifier and JSON

This paragraph has no newline separation between comment and JSON.

<!-- comment {"id":"7","target":{"exact":"no newline separation"},"content":"No newline between comment and JSON","created":{"timestamp":"2024-01-01T00:00:00Z"}} -->

## Case 8: Multiple blank lines

This paragraph has multiple blank lines before its comment.



<!-- comment
{"id":"8","target":{"exact":"multiple blank lines"},"content":"Multiple blank lines before comment","created":{"timestamp":"2024-01-01T00:00:00Z"}}
-->