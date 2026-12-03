// Copyright 2026 Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseComments } from '../../src/comment-parser'

import { getFixturesDir } from '../fixtures-path'
const fixturesDir = getFixturesDir()
const read = (name: string) => readFileSync(join(fixturesDir, name), 'utf-8')

describe('parseComments — basic.md', () => {
  const markdown = read('basic.md')
  const comments = parseComments(markdown)

  it('parses 7 comments from basic.md', () => {
    expect(comments).toHaveLength(7)
  })

  it('comment 1: id "1", no type, target.exact matches paragraph text', () => {
    expect(comments[0].data.id).toBe('1')
    expect(comments[0].data.type).toBeUndefined()
    expect(comments[0].data.target.exact).toBe('This is a simple paragraph with basic content for testing.')
    expect(comments[0].data.content).toBe('This is a basic comment on the paragraph.')
  })

  it('comment 2: id "2", type "suggestion"', () => {
    expect(comments[1].data.id).toBe('2')
    expect(comments[1].data.type).toBe('suggestion')
  })

  it('comment 3: id "3", type "question"', () => {
    expect(comments[2].data.id).toBe('3')
    expect(comments[2].data.type).toBe('question')
  })

  it('comment 4: id "4", type "issue"', () => {
    expect(comments[3].data.id).toBe('4')
    expect(comments[3].data.type).toBe('issue')
  })

  it('comment 5: id "5", type "praise"', () => {
    expect(comments[4].data.id).toBe('5')
    expect(comments[4].data.type).toBe('praise')
  })

  it('comment 6: id "6", has prefix, suffix, reasoning, author, status "open", empty replies', () => {
    const c = comments[5].data
    expect(c.id).toBe('6')
    expect(c.target.prefix).toBe('## Database Layer\n\n')
    expect(c.target.suffix).toBe('\n\nThis affects performance.')
    expect(c.reasoning).toBe('Current implementation doesn\'t handle transient network failures gracefully.')
    expect(c.created.author).toBe('reviewer@example.com')
    expect(c.status).toBe('open')
    expect(c.replies).toEqual([])
  })

  it('comment 7: id "7", minimal fields only', () => {
    const c = comments[6].data
    expect(c.id).toBe('7')
    expect(c.type).toBeUndefined()
    expect(c.reasoning).toBeUndefined()
    expect(c.status).toBeUndefined()
    expect(c.replies).toBeUndefined()
  })

  it('all comments have correct sourceOffset (offset of <!-- in file)', () => {
    for (const c of comments) {
      expect(markdown.substring(c.sourceOffset, c.sourceOffset + 4)).toBe('<!--')
    }
  })

  it('all comments have correct sourceLength (length of entire block including -->)', () => {
    for (const c of comments) {
      const end = c.sourceOffset + c.sourceLength
      expect(markdown.substring(end - 3, end)).toBe('-->')
    }
  })

  it('comments are ordered by sourceOffset', () => {
    for (let i = 1; i < comments.length; i++) {
      expect(comments[i].sourceOffset).toBeGreaterThan(comments[i - 1].sourceOffset)
    }
  })
})

describe('parseComments — malformed/parser-robustness.md', () => {
  const markdown = read('malformed/parser-robustness.md')
  const comments = parseComments(markdown)

  it('parses only 1 valid comment from malformed.md (id "1")', () => {
    expect(comments).toHaveLength(1)
    expect(comments[0].data.id).toBe('1')
  })

  it('skips invalid JSON syntax', () => {
    expect(comments.every(c => c.data.id !== undefined)).toBe(true)
  })

  it('skips comment missing id field', () => {
    expect(comments.find(c => c.data.target.exact === 'text' && c.data.id === undefined)).toBeUndefined()
  })

  it('valid comment between malformed ones is still parsed', () => {
    expect(comments[0].data.content).toBe('Valid comment between malformed ones')
  })

  it('does not throw on any malformed input', () => {
    expect(() => parseComments(markdown)).not.toThrow()
  })

  it('ignores regular HTML comment', () => {
    expect(comments).toHaveLength(1)
  })
})

describe('parseComments — escaping.md', () => {
  const markdown = read('escaping.md')
  const comments = parseComments(markdown)

  it('parses 8 comments from escaping.md', () => {
    expect(comments).toHaveLength(8)
  })

  it('comment 1: content contains "--" (decoded from \\u002d\\u002d)', () => {
    expect(comments[0].data.content).toBe('This is a long dash--or is it?')
  })

  it('comment 2: target.exact contains "--" (decoded from \\u002d\\u002d)', () => {
    expect(comments[1].data.target.exact).toBe('some--text')
  })

  it('comment 3: author contains "--" (decoded from \\u002d\\u002d)', () => {
    expect(comments[2].data.created.author).toBe('reviewer--1')
  })

  it('comment 4: multiple \\u002d\\u002d occurrences decoded in target, content, and author', () => {
    const c = comments[3].data
    expect(c.target.exact).toBe('multiple--dash--sequences')
    expect(c.content).toBe('Found multiple--occurrences--here')
    expect(c.created.author).toBe('multi--user--2')
  })

  it('comment 5: reasoning contains "--" (decoded from \\u002d\\u002d)', () => {
    expect(comments[4].data.reasoning).toBe('The logic here--is unclear')
  })

  it('comment 6: reply content contains "--" (decoded from \\u002d\\u002d)', () => {
    const replies = comments[5].data.replies
    expect(replies).toBeDefined()
    expect(replies![0].content).toBe('Reply with--dashes here')
  })

  it('comment 7: no escaping needed — parses normally', () => {
    expect(comments[6].data.content).toBe('Simple comment with no special characters')
  })

  it('comment 8: content with quotes, backslashes, newlines, and dashes all decoded correctly', () => {
    const c = comments[7].data
    expect(c.target.exact).toBe('tests "quotes"')
    expect(c.content).toContain('--')
    expect(c.content).toContain('"quotes"')
    expect(c.content).toContain('\\backslashes')
    expect(c.content).toContain('\n')
  })
})

describe('parseComments — fenced-code-blocks.md', () => {
  const markdown = read('fenced-code-blocks.md')
  const comments = parseComments(markdown)

  it('parses exactly 6 real comments (ids "1", "2", "3", "4", "5", "6")', () => {
    expect(comments).toHaveLength(6)
    expect(comments.map(c => c.data.id)).toEqual(['1', '2', '3', '4', '5', '6'])
  })

  it('does NOT parse fake comment inside plain code block (fake1)', () => {
    expect(comments.find(c => c.data.id === 'fake1')).toBeUndefined()
  })

  it('does NOT parse fake comment inside markdown code block (fake2)', () => {
    expect(comments.find(c => c.data.id === 'fake2')).toBeUndefined()
  })

  it('does NOT parse fake comment inside nested code block (fake3)', () => {
    expect(comments.find(c => c.data.id === 'fake3')).toBeUndefined()
  })

  it('JSON example inside json code block is not parsed as a comment', () => {
    expect(comments.find(c => c.data.id === 'example')).toBeUndefined()
  })

  it('does NOT parse fake comment inside tilde fence (fake4)', () => {
    expect(comments.find(c => c.data.id === 'fake4')).toBeUndefined()
  })

  it('does NOT parse fake comment inside tilde fence with info string (fake5)', () => {
    expect(comments.find(c => c.data.id === 'fake5')).toBeUndefined()
  })

  it('sourceOffset values point to real comment blocks, not fake ones', () => {
    for (const c of comments) {
      expect(markdown.substring(c.sourceOffset, c.sourceOffset + 4)).toBe('<!--')
    }
  })
})

describe('parseComments — code-block-targets.md', () => {
  const markdown = read('code-block-targets.md')
  const comments = parseComments(markdown)

  it('parses 3 comments', () => {
    expect(comments).toHaveLength(3)
  })

  it('comment 1: target.exact is \'print("Hello, world!")\', has prefix and suffix', () => {
    const c = comments[0].data
    expect(c.target.exact).toBe('print("Hello, world!")')
    expect(c.target.prefix).toBe('def hello():\n    ')
    expect(c.target.suffix).toBe('\n    return True')
  })

  it('comment 2: target.exact spans multiple lines, has prefix and suffix', () => {
    const c = comments[1].data
    expect(c.target.exact).toBe('const result = a + b;\n  console.log(result);')
    expect(c.target.prefix).toBe('function add(a, b) {\n  ')
    expect(c.target.suffix).toBe('\n  return result;')
  })

  it('comment 3: target.exact is "return True" with prefix disambiguating to code block', () => {
    const c = comments[2].data
    expect(c.target.exact).toBe('return True')
    expect(c.target.prefix).toBe('def check():\n    ')
  })
})

describe('parseComments — whitespace.md', () => {
  const markdown = read('whitespace.md')
  const comments = parseComments(markdown)

  it('parses 8 comments with various whitespace patterns', () => {
    expect(comments).toHaveLength(8)
  })

  it('case 1: no space after opening (<!--comment{...}-->)', () => {
    expect(comments[0].data.id).toBe('1')
    expect(comments[0].data.target.exact).toBe('minimal whitespace')
  })

  it('case 2: extra spaces and newlines around markers', () => {
    expect(comments[1].data.id).toBe('2')
    expect(comments[1].data.target.exact).toBe('extra spaces')
  })

  it('case 3: tab-indented JSON', () => {
    expect(comments[2].data.id).toBe('3')
    expect(comments[2].data.target.exact).toBe('tab-indented JSON')
  })

  it('case 4: compact single-line JSON', () => {
    expect(comments[3].data.id).toBe('4')
    expect(comments[3].data.target.exact).toBe('one compact line')
  })

  it('case 5: CRLF line endings', () => {
    expect(comments[4].data.id).toBe('5')
    expect(comments[4].data.target.exact).toBe('Windows-style line endings')
  })

  it('case 6: trailing whitespace after -->', () => {
    expect(comments[5].data.id).toBe('6')
    expect(comments[5].data.target.exact).toBe('trailing spaces')
  })

  it('case 7: no newline between "comment" and JSON', () => {
    expect(comments[6].data.id).toBe('7')
    expect(comments[6].data.target.exact).toBe('no newline separation')
  })

  it('case 8: multiple blank lines before comment', () => {
    expect(comments[7].data.id).toBe('8')
    expect(comments[7].data.target.exact).toBe('multiple blank lines')
  })

  it('all 8 have correct id values ("1" through "8")', () => {
    expect(comments.map(c => c.data.id)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8'])
  })
})

describe('parseComments — forward-compat.md', () => {
  const markdown = read('forward-compat.md')
  const comments = parseComments(markdown)

  it('parses 8 comments', () => {
    expect(comments).toHaveLength(8)
  })

  it('comment 1: has extra "priority" and "category" fields — still parses, fields accessible', () => {
    const d = comments[0].data as Record<string, unknown>
    expect(d.priority).toBe('high')
    expect(d.category).toBe('ux')
  })

  it('comment 2: type "nitpick" (unrecognized) — preserved as-is', () => {
    expect(comments[1].data.type).toBe('nitpick' as string)
  })

  it('comment 3: status "deferred" (unrecognized) — preserved as-is', () => {
    expect(comments[2].data.status).toBe('deferred' as string)
  })

  it('comment 4: target has extra "blockId" field — target.exact still correct', () => {
    expect(comments[3].data.target.exact).toBe('extra fields in target objects')
    expect((comments[3].data.target as Record<string, unknown>).blockId).toBe('abc123')
  })

  it('comment 5: created has extra "tool" and "version" fields — timestamp still correct', () => {
    const created = comments[4].data.created as Record<string, unknown>
    expect(created.timestamp).toBe('2025-02-09T12:00:00Z')
    expect(created.tool).toBe('ai-reviewer')
    expect(created.version).toBe('2.0')
  })

  it('comment 6: reply has extra "sentiment" field — reply still parses correctly', () => {
    const reply = comments[5].data.replies![0] as Record<string, unknown>
    expect(reply.content).toBe('Reply with extra sentiment field')
    expect(reply.sentiment).toBe('positive')
  })
})

describe('parseComments — edge cases', () => {
  it('returns [] for empty string', () => {
    expect(parseComments('')).toEqual([])
  })

  it('returns [] for markdown with no comments', () => {
    expect(parseComments('# Hello\n\nSome text.')).toEqual([])
  })

  it('returns [] for markdown with only regular HTML comments', () => {
    expect(parseComments('<!-- just a note -->\n<!-- another -->')).toEqual([])
  })

  it('handles comment at very start of file (offset 0)', () => {
    const md = '<!-- comment {"id":"x","target":{"exact":"t"},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->'
    const result = parseComments(md)
    expect(result).toHaveLength(1)
    expect(result[0].sourceOffset).toBe(0)
  })

  it('handles comment at very end of file (no trailing newline)', () => {
    const md = 'text\n<!-- comment {"id":"x","target":{"exact":"t"},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->'
    const result = parseComments(md)
    expect(result).toHaveLength(1)
    expect(result[0].sourceOffset + result[0].sourceLength).toBe(md.length)
  })

  it('handles two comments with no content between them', () => {
    const c = '<!-- comment {"id":"a","target":{"exact":"t"},"content":"c","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->'
    const md = `${c}\n${c.replace('"a"', '"b"')}`
    const result = parseComments(md)
    expect(result).toHaveLength(2)
    expect(result[0].data.id).toBe('a')
    expect(result[1].data.id).toBe('b')
  })

  it('handles extremely long JSON payload (10KB+)', () => {
    const longContent = 'x'.repeat(10000)
    const md = `<!-- comment {"id":"x","target":{"exact":"t"},"content":"${longContent}","created":{"timestamp":"2025-01-01T00:00:00Z"}} -->`
    const result = parseComments(md)
    expect(result).toHaveLength(1)
    expect(result[0].data.content).toHaveLength(10000)
  })

  it('does not crash on binary-like content', () => {
    const md = '\x00\x01\x02<!-- comment {"id":"x"} -->\xff\xfe'
    expect(() => parseComments(md)).not.toThrow()
  })
})

describe('parseComments — isValidComment rejection', () => {
  it('rejects null JSON body', () => {
    expect(parseComments('<!-- comment null -->')).toHaveLength(0)
  })

  it('rejects comment missing target field', () => {
    const md = '<!-- comment {"id":"1","content":"x","created":{"timestamp":"t"}} -->'
    expect(parseComments(md)).toHaveLength(0)
  })

  it('rejects comment with target as string instead of object', () => {
    const md = '<!-- comment {"id":"1","content":"x","target":"bad","created":{"timestamp":"t"}} -->'
    expect(parseComments(md)).toHaveLength(0)
  })

  it('rejects comment with target as null', () => {
    const md = '<!-- comment {"id":"1","content":"x","target":null,"created":{"timestamp":"t"}} -->'
    expect(parseComments(md)).toHaveLength(0)
  })

  it('rejects comment missing created field', () => {
    const md = '<!-- comment {"id":"1","content":"x","target":{"exact":"hi"}} -->'
    expect(parseComments(md)).toHaveLength(0)
  })

  it('rejects comment with created as null', () => {
    const md = '<!-- comment {"id":"1","content":"x","target":{"exact":"hi"},"created":null} -->'
    expect(parseComments(md)).toHaveLength(0)
  })

  it('rejects comment with created as string instead of object', () => {
    const md = '<!-- comment {"id":"1","content":"x","target":{"exact":"hi"},"created":"bad"} -->'
    expect(parseComments(md)).toHaveLength(0)
  })
})

describe('parseComments — inline-formatting.md', () => {
  const markdown = read('inline-formatting.md')
  const comments = parseComments(markdown)

  it('parses all 8 comments from inline-formatting.md', () => {
    expect(comments).toHaveLength(8)
  })

  it('preserves markdown syntax in target.exact (bold)', () => {
    expect(comments.find(c => c.data.id === '1')!.data.target.exact).toBe('**bold** text')
  })

  it('preserves markdown syntax in target.exact (italic)', () => {
    expect(comments.find(c => c.data.id === '2')!.data.target.exact).toBe('*italic* word')
  })

  it('preserves backticks in target.exact (inline code)', () => {
    expect(comments.find(c => c.data.id === '3')!.data.target.exact).toBe('`inline code`')
  })

  it('preserves full link syntax in target.exact', () => {
    expect(comments.find(c => c.data.id === '4')!.data.target.exact).toBe('[link](https://example.com)')
  })

  it('preserves strikethrough syntax in target.exact', () => {
    expect(comments.find(c => c.data.id === '5')!.data.target.exact).toBe('~~strikethrough~~')
  })

  it('preserves nested formatting in target.exact', () => {
    expect(comments.find(c => c.data.id === '6')!.data.target.exact).toBe('**bold and *italic* nested**')
  })

  it('preserves cross-boundary formatting in target.exact', () => {
    expect(comments.find(c => c.data.id === '7')!.data.target.exact).toBe('starts plain **and goes bold')
  })

  it('handles target inside formatting span (plain text within bold)', () => {
    expect(comments.find(c => c.data.id === '8')!.data.target.exact).toBe('middle')
  })
})
