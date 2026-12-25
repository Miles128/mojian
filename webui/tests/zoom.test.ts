import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    nextZoom,
    normalizeUiZoom,
    normalizeZoom,
    zoomFontPx,
    ZOOM_PERCENT,
} from '../js/zoom.ts';

test('zoom levels use integer px up to 150%', () => {
    assert.equal(zoomFontPx('normal'), 17);
    assert.equal(zoomFontPx('large'), 21);
    assert.equal(zoomFontPx('larger'), 26);
    for (const level of ['normal', 'large', 'larger'] as const) {
        assert.equal(Number.isInteger(zoomFontPx(level)), true);
    }
    assert.equal(ZOOM_PERCENT.larger, 150);
    assert.deepEqual(Object.keys(ZOOM_PERCENT), ['normal', 'large', 'larger']);
});

test('normalizeZoom falls back to normal and nextZoom cycles', () => {
    assert.equal(normalizeZoom('large'), 'large');
    assert.equal(normalizeZoom('larger'), 'larger');
    assert.equal(normalizeZoom('max'), 'larger');
    assert.equal(normalizeZoom('huge'), 'normal');
    assert.equal(normalizeZoom(undefined), 'normal');
    assert.equal(nextZoom('normal'), 'large');
    assert.equal(nextZoom('large'), 'larger');
    assert.equal(nextZoom('larger'), 'normal');
});

test('normalizeUiZoom accepts known percentages and defaults to 100', () => {
    assert.equal(normalizeUiZoom('90'), '90');
    assert.equal(normalizeUiZoom('125'), '125');
    assert.equal(normalizeUiZoom(125), '125');
    assert.equal(normalizeUiZoom('200'), '100');
    assert.equal(normalizeUiZoom(undefined), '100');
});
