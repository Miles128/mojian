import type { Text } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { t } from './i18n';
import { renderInlineFragment } from './markdown-render';
import { parseFrontmatter, parseTable, type FrontmatterEntry } from './markdown-utils';
import { el } from './ui';

export class CheckboxWidget extends WidgetType {
    constructor(readonly checked: boolean) {
        super();
    }

    eq(other: CheckboxWidget): boolean {
        return other.checked === this.checked;
    }

    toDOM(view: EditorView): HTMLElement {
        const input = el('input', 'cm-live-task');
        input.type = 'checkbox';
        input.checked = this.checked;
        input.tabIndex = -1;
        input.addEventListener('change', () => toggleTask(view, input));
        return input;
    }
}

class BulletWidget extends WidgetType {
    eq(): boolean {
        return true;
    }

    toDOM(): HTMLElement {
        return el('span', 'cm-live-bullet', '•');
    }
}

class HrWidget extends WidgetType {
    eq(): boolean {
        return true;
    }

    toDOM(): HTMLElement {
        return el('span', 'cm-live-hr');
    }
}

export class ImageWidget extends WidgetType {
    constructor(readonly src: string, readonly alt: string) {
        super();
    }

    eq(other: ImageWidget): boolean {
        return other.src === this.src && other.alt === this.alt;
    }

    toDOM(): HTMLElement {
        const img = el('img', 'cm-live-image');
        img.src = this.src;
        img.alt = this.alt;
        img.loading = 'lazy';
        return img;
    }
}

export class CodeHeaderWidget extends WidgetType {
    constructor(readonly lang: string, readonly code: string) {
        super();
    }

    eq(other: CodeHeaderWidget): boolean {
        return other.lang === this.lang && other.code === this.code;
    }

    toDOM(): HTMLElement {
        const bar = el('div', 'cm-live-codebar');
        bar.contentEditable = 'false';
        const label = el('span', 'cm-live-codelang', this.lang || 'text');
        const copy = el('button', 'cm-live-codecopy', t('live.copy'));
        copy.type = 'button';
        copy.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
        });
        copy.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const done = () => {
                copy.textContent = t('live.copied');
                copy.classList.add('copied');
                window.setTimeout(() => {
                    copy.textContent = t('live.copy');
                    copy.classList.remove('copied');
                }, 1400);
            };
            const fallback = () => {
                const area = el('textarea');
                area.value = this.code;
                area.style.position = 'fixed';
                area.style.opacity = '0';
                document.body.appendChild(area);
                area.select();
                try {
                    if (document.execCommand('copy')) done();
                } catch {
                    // ignore
                }
                area.remove();
            };
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(this.code).then(done, fallback);
            else fallback();
        });
        bar.append(label, copy);
        return bar;
    }
}

export class TableWidget extends WidgetType {
    constructor(readonly raw: string, readonly from: number) {
        super();
    }

    eq(other: TableWidget): boolean {
        return other.raw === this.raw && other.from === this.from;
    }

    toDOM(view: EditorView): HTMLElement {
        const wrap = blockWrapper('cm-live-table-wrap', view, this.from);
        const parsed = parseTable(this.raw);
        if (!parsed) {
            wrap.textContent = this.raw;
            return wrap;
        }
        const cell = (tag: 'th' | 'td', text: string, idx: number) => {
            const node = el(tag);
            const align = parsed.aligns[idx];
            if (align) node.style.textAlign = align;
            node.appendChild(renderInlineFragment(text));
            return node;
        };
        const table = el('table', 'cm-live-table');
        const thead = el('thead');
        const headRow = el('tr');
        parsed.header.forEach((text, idx) => headRow.appendChild(cell('th', text, idx)));
        thead.appendChild(headRow);
        table.appendChild(thead);
        const tbody = el('tbody');
        for (const row of parsed.rows) {
            const tr = el('tr');
            row.forEach((text, idx) => tr.appendChild(cell('td', text, idx)));
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        wrap.appendChild(table);
        return wrap;
    }
}

function blockWrapper(className: string, view: EditorView, from: number): HTMLElement {
    const wrap = el('div', className);
    wrap.contentEditable = 'false';
    wrap.title = t('live.editBlock');
    wrap.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        view.dispatch({ selection: { anchor: from } });
        view.focus();
    });
    return wrap;
}

export interface FrontmatterInfo {
    from: number;
    to: number;
    raw: string;
    entries: FrontmatterEntry[];
}

export function detectFrontmatter(doc: Text): FrontmatterInfo | null {
    if (doc.lines < 3) return null;
    const first = doc.line(1);
    if (first.text.trim() !== '---') return null;
    const limit = Math.min(doc.lines, 60);
    for (let n = 2; n <= limit; n++) {
        const line = doc.line(n);
        const text = line.text.trim();
        if (text === '---' || text === '...') {
            if (n === 2) return null;
            const raw = doc.sliceString(doc.line(2).from, doc.line(n - 1).to);
            if (!/^\s*[A-Za-z0-9_.-]+\s*:/m.test(raw)) return null;
            return { from: first.from, to: line.to, raw, entries: parseFrontmatter(raw) };
        }
    }
    return null;
}

export class FrontmatterWidget extends WidgetType {
    constructor(readonly raw: string, readonly from: number, readonly entries: FrontmatterEntry[]) {
        super();
    }

    eq(other: FrontmatterWidget): boolean {
        return other.raw === this.raw && other.from === this.from;
    }

    toDOM(view: EditorView): HTMLElement {
        const box = blockWrapper('cm-live-fm', view, this.from);
        box.appendChild(el('span', 'cm-live-fm-tag', t('live.frontmatter')));
        const chips = el('div', 'cm-live-fm-chips');
        for (const entry of this.entries) {
            const chip = el('span', 'cm-live-fm-chip');
            chip.appendChild(el('span', 'cm-live-fm-key', entry.key));
            if (entry.value) chip.appendChild(el('span', 'cm-live-fm-val', entry.value));
            chips.appendChild(chip);
        }
        box.appendChild(chips);
        return box;
    }
}

export const BULLET = new BulletWidget();
export const HR = new HrWidget();

/** Toggle the nearest task marker on the checkbox's line. */
function toggleTask(view: EditorView, dom: HTMLElement): void {
    const doc = view.state.doc;
    let pos = -1;
    try {
        pos = view.posAtDOM(dom);
    } catch {
        pos = -1;
    }
    if (pos < 0) return;
    const line = doc.lineAt(Math.min(Math.max(pos, 0), doc.length));
    const markerRe = /\[[ xX]\]/g;
    let best = -1;
    let bestDist = Infinity;
    let match: RegExpExecArray | null;
    while ((match = markerRe.exec(line.text)) !== null) {
        const at = line.from + match.index;
        const dist = Math.abs(at - pos);
        if (dist < bestDist) {
            bestDist = dist;
            best = at;
        }
    }
    if (best < 0) return;
    const current = doc.sliceString(best, best + 3);
    view.dispatch({
        changes: { from: best, to: best + 3, insert: current === '[ ]' ? '[x]' : '[ ]' },
    });
}

