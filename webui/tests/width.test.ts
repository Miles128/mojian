import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_WIDTH_EM, NOTE_WIDTH_LEVELS, normalizeNoteWidth, noteMeasure } from '../js/width.ts';

test('note width has standard, wide and full presets', () => {
    assert.deepEqual(NOTE_WIDTH_LEVELS, ['normal', 'wide', 'full']);
    assert.equal(NOTE_WIDTH_EM.normal, 46);
    assert.equal(NOTE_WIDTH_EM.wide, 60);
    assert.equal(noteMeasure('normal'), '46em');
    assert.equal(noteMeasure('wide'), '60em');
    assert.equal(noteMeasure('full'), '100%');
});

test('normalizeNoteWidth accepts known levels and falls back to normal', () => {
    assert.equal(normalizeNoteWidth('wide'), 'wide');
    assert.equal(normalizeNoteWidth('full'), 'full');
    assert.equal(normalizeNoteWidth('huge'), 'normal');
    assert.equal(normalizeNoteWidth(undefined), 'normal');
});
