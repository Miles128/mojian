import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, parseTable, resolveOpenTarget, resolveRelative, splitTableRow } from '../js/markdown-utils.ts';

test('resolveRelative resolves relative, root and escaped paths', () => {
    assert.equal(resolveRelative('notes/a.md', '../img/pic.png'), 'img/pic.png');
    assert.equal(resolveRelative('notes/a.md', '/root.md'), 'root.md');
    assert.equal(resolveRelative('a.md', './b%20c.md#sec?x=1'), 'b c.md');
    assert.equal(resolveRelative('a.md', '../../outside.md'), 'outside.md');
});

test('resolveOpenTarget classifies external, note and ignored links', () => {
    assert.deepEqual(resolveOpenTarget('a.md', 'https://example.com'), {
        kind: 'external',
        url: 'https://example.com',
    });
    assert.deepEqual(resolveOpenTarget('a.md', 'mailto:me@example.com'), {
        kind: 'external',
        url: 'mailto:me@example.com',
    });
    assert.deepEqual(resolveOpenTarget('notes/a.md', '../b.md'), { kind: 'note', rel: 'b.md' });
    assert.equal(resolveOpenTarget('a.md', '#heading'), null);
    assert.equal(resolveOpenTarget('a.md', 'javascript:alert(1)'), null);
    assert.equal(resolveOpenTarget('a.md', 'pic.png'), null);
});

test('parseTable handles alignment, escaped pipes and ragged rows', () => {
    assert.deepEqual(splitTableRow('| a | b \\| c |'), ['a', 'b | c']);
    assert.deepEqual(parseTable('| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 |'), {
        header: ['a', 'b', 'c'],
        aligns: ['left', 'center', 'right'],
        rows: [['1', '2', '']],
    });
    assert.equal(parseTable('a | b'), null);
    assert.equal(parseTable('| a |\n| not-delim |'), null);
});

test('parseFrontmatter flattens arrays and list items', () => {
    const entries = parseFrontmatter(
        "title: '你好'\ntags: [a, 'b']\nauthors:\n  - Alice\n  - Bob\n# comment\n"
    );
    assert.deepEqual(entries, [
        { key: 'title', value: '你好' },
        { key: 'tags', value: 'a, b' },
        { key: 'authors', value: 'Alice, Bob' },
    ]);
});
