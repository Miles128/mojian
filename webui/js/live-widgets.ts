import type { Text } from '@codemirror/state';
import { EditorView, WidgetType } from '@codemirror/view';
import { t } from './i18n';
import { renderInlineFragment } from './markdown-render';
import { parseFrontmatter, parseTable, type FrontmatterEntry } from './markdown-utils';

export class CheckboxWidget extends WidgetType {
    constructor(readonly checked: boolean) {
        super();
    }

    eq(other: CheckboxWidget): boolean {
        return other.checked === this.checked;
    }

    toDOM(view: EditorView): HTMLElement {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'cm-live-task';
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
        const bullet = document.createElement('span');
        bullet.className = 'cm-live-bullet';
        bullet.textContent = '•';
        return bullet;
    }
}

class HrWidget extends WidgetType {
    eq(): boolean {
        return true;
    }

    toDOM(): HTMLElement {
        const hr = document.createElement('span');
        hr.className = 'cm-live-hr';
        return hr;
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
        const img = document.createElement('img');
        img.className = 'cm-live-image';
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
        const bar = document.createElement('div');
        bar.className = 'cm-live-codebar';
        bar.contentEditable = 'false';
        const label = document.createElement('span');
        label.className = 'cm-live-codelang';
        label.textContent = this.lang || 'text';
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'cm-live-codecopy';
        copy.textContent = t('live.copy');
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
                const area = document.createElement('textarea');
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
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(this.code).then(done, fallback);
            } else {
                fallback();
            }
        });
        bar.append(label, copy);
        return bar;
    }

    ignoreEvent(): boolean {
        return true;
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
        const wrap = document.createElement('div');
        wrap.className = 'cm-live-table-wrap';
        wrap.contentEditable = 'false';
        wrap.title = t('live.editBlock');
        const parsed = parseTable(this.raw);
        if (!parsed) {
            wrap.textContent = this.raw;
            return wrap;
        }
        const table = document.createElement('table');
        table.className = 'cm-live-table';
        const thead = document.createElement('thead');
        const headRow = document.createElement('tr');
        parsed.header.forEach((cell, idx) => {
            const th = document.createElement('th');
            if (parsed.aligns[idx]) th.style.textAlign = parsed.aligns[idx] as string;
            th.appendChild(renderInlineFragment(cell));
            headRow.appendChild(th);
        });
        thead.appendChild(headRow);
        table.appendChild(thead);
        const tbody = document.createElement('tbody');
        for (const row of parsed.rows) {
            const tr = document.createElement('tr');
            row.forEach((cell, idx) => {
                const td = document.createElement('td');
                if (parsed.aligns[idx]) td.style.textAlign = parsed.aligns[idx] as string;
                td.appendChild(renderInlineFragment(cell));
                tr.appendChild(td);
            });
            tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        wrap.appendChild(table);
        const reveal = (ev: Event) => {
            ev.preventDefault();
            ev.stopPropagation();
            view.dispatch({ selection: { anchor: this.from } });
            view.focus();
        };
        wrap.addEventListener('mousedown', reveal);
        return wrap;
    }

    ignoreEvent(): boolean {
        return true;
    }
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
        const box = document.createElement('div');
        box.className = 'cm-live-fm';
        box.contentEditable = 'false';
        box.title = t('live.editBlock');
        const tag = document.createElement('span');
        tag.className = 'cm-live-fm-tag';
        tag.textContent = t('live.frontmatter');
        box.appendChild(tag);
        const chips = document.createElement('div');
        chips.className = 'cm-live-fm-chips';
        for (const entry of this.entries) {
            const chip = document.createElement('span');
            chip.className = 'cm-live-fm-chip';
            const key = document.createElement('span');
            key.className = 'cm-live-fm-key';
            key.textContent = entry.key;
            chip.appendChild(key);
            if (entry.value) {
                const val = document.createElement('span');
                val.className = 'cm-live-fm-val';
                val.textContent = entry.value;
                chip.appendChild(val);
            }
            chips.appendChild(chip);
        }
        box.appendChild(chips);
        const reveal = (ev: Event) => {
            ev.preventDefault();
            ev.stopPropagation();
            view.dispatch({ selection: { anchor: this.from } });
            view.focus();
        };
        box.addEventListener('mousedown', reveal);
        return box;
    }

    ignoreEvent(): boolean {
        return true;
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

