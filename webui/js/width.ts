export type NoteWidth = 'normal' | 'wide' | 'full';

export const NOTE_WIDTH_LEVELS: NoteWidth[] = ['normal', 'wide', 'full'];

/** 行宽（em），随笔记缩放等比变化；full 铺满面板。 */
export const NOTE_WIDTH_EM: Record<Exclude<NoteWidth, 'full'>, number> = {
    normal: 46,
    wide: 60,
};

export function normalizeNoteWidth(value: unknown): NoteWidth {
    return value === 'wide' || value === 'full' ? value : 'normal';
}

export function nextNoteWidth(level: NoteWidth): NoteWidth {
    const idx = NOTE_WIDTH_LEVELS.indexOf(level);
    return NOTE_WIDTH_LEVELS[(idx + 1) % NOTE_WIDTH_LEVELS.length];
}

export function noteMeasure(level: NoteWidth): string {
    return level === 'full' ? '100%' : `${NOTE_WIDTH_EM[level]}em`;
}

export function widthIconSvg(level: NoteWidth): string {
    if (level === 'wide') {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 7h13M4 11h16M5.5 15h13"/></svg>';
    }
    if (level === 'full') {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18M2 11h20M3 15h18"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 7h9M6 11h12M7.5 15h9"/></svg>';
}

export function applyNoteWidth(level: NoteWidth): void {
    const root = document.documentElement;
    root.setAttribute('data-note-width', level);
    root.style.setProperty('--note-measure', noteMeasure(level));
}
