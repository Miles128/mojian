import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    UNTITLED_PATH,
    isUnderPath,
    isUntitledPath,
    isUntitledTab,
    normalizeSlashes,
    relativeInside,
    type Tab,
} from '../js/state.ts';

test('relativeInside returns workspace-relative paths only for files inside root', () => {
    assert.equal(relativeInside('/ws', '/ws/note.md'), 'note.md');
    assert.equal(relativeInside('/ws/', '/ws/notes/a.md'), 'notes/a.md');
    assert.equal(relativeInside('C:\\ws', 'C:\\ws\\notes\\a.md'), 'notes/a.md');
    assert.equal(relativeInside('/ws', '/ws2/note.md'), null);
    assert.equal(relativeInside('/ws', '/ws'), null);
    assert.equal(relativeInside('/ws', '/'), null);
    assert.equal(relativeInside('/', '/note.md'), 'note.md');
    assert.equal(relativeInside('', '/ws/a.md'), null);
    assert.equal(relativeInside('/ws', '/other/a.md'), null);
});

test('normalizeSlashes converts separators and trims trailing slash', () => {
    assert.equal(normalizeSlashes('C:\\notes\\'), 'C:/notes');
    assert.equal(normalizeSlashes('/tmp/ws//'), '/tmp/ws');
});

test('untitled helpers identify sentinel tabs', () => {
    const tab: Tab = {
        path: UNTITLED_PATH,
        name: '未命名笔记',
        content: '',
        savedContent: '',
        mtime: 0,
        dirty: false,
        external: false,
    };
    assert.equal(isUntitledTab(tab), true);
    assert.equal(isUntitledPath(UNTITLED_PATH), true);
    assert.equal(isUntitledPath('a.md'), false);
    assert.equal(isUntitledTab({ ...tab, path: 'a.md' }), false);
});

test('isUnderPath matches exact path and descendants only', () => {
    assert.equal(isUnderPath('dir', 'dir'), true);
    assert.equal(isUnderPath('dir/a.md', 'dir'), true);
    assert.equal(isUnderPath('dir2/a.md', 'dir'), false);
});
