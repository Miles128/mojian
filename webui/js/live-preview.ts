import { syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import {
    Decoration,
    EditorView,
    ViewPlugin,
    WidgetType,
    type DecorationSet,
    type ViewUpdate,
} from '@codemirror/view';

export type ImageResolver = (src: string) => string | null;

class CheckboxWidget extends WidgetType {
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

class ImageWidget extends WidgetType {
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

const BULLET = new BulletWidget();
const HR = new HrWidget();
const HIDDEN = Decoration.replace({});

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

class LivePreviewPlugin {
    decorations: DecorationSet;
    private resolveImage: ImageResolver;

    constructor(view: EditorView, resolveImage: ImageResolver) {
        this.resolveImage = resolveImage;
        this.decorations = this.build(view);
    }

    update(update: ViewUpdate): void {
        if (
            update.docChanged ||
            update.selectionSet ||
            update.viewportChanged ||
            syntaxTree(update.startState) !== syntaxTree(update.state)
        ) {
            this.decorations = this.build(update.view);
        }
    }

    private build(view: EditorView): DecorationSet {
        const state = view.state;
        const doc = state.doc;
        const decos: Range<Decoration>[] = [];
        const seen = new Set<string>();
        const lineSeen = new Set<string>();

        // Any line touching a selection reveals its raw Markdown.
        const activeLines = new Set<number>();
        for (const sel of state.selection.ranges) {
            const first = doc.lineAt(sel.from).number;
            const last = doc.lineAt(sel.to).number;
            for (let n = first; n <= last; n++) activeLines.add(n);
        }

        const push = (key: string, deco: Range<Decoration>): void => {
            if (seen.has(key)) return;
            seen.add(key);
            decos.push(deco);
        };

        const addLineClass = (lineFrom: number, cls: string): void => {
            const key = lineFrom + '|' + cls;
            if (lineSeen.has(key)) return;
            lineSeen.add(key);
            decos.push(Decoration.line({ class: cls }).range(lineFrom));
        };

        const vpFrom = view.viewport.from;
        const vpTo = view.viewport.to;
        const tree = syntaxTree(state);

        tree.iterate({
            from: vpFrom,
            to: vpTo,
            enter: (node) => {
                const name = node.name;
                const from = node.from;
                const to = node.to;

                const atx = /^ATXHeading([1-6])$/.exec(name);
                if (atx) {
                    addLineClass(doc.lineAt(from).from, 'cm-live-heading cm-live-h' + atx[1]);
                    return;
                }

                if (name === 'SetextHeading1' || name === 'SetextHeading2') {
                    const level = name === 'SetextHeading1' ? 1 : 2;
                    const first = doc.lineAt(from);
                    const last = doc.lineAt(to);
                    const upTo = last.from > first.from ? last.number - 1 : last.number;
                    for (let n = first.number; n <= upTo; n++) {
                        const line = doc.line(n);
                        if (line.to < vpFrom || line.from > vpTo) continue;
                        addLineClass(line.from, 'cm-live-heading cm-live-h' + level);
                    }
                    return;
                }

                if (name === 'HeaderMark') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) return;
                    if (from === line.from) {
                        let end = to;
                        if (to >= line.to) {
                            end = line.to; // Setext underline
                        } else {
                            while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++;
                        }
                        push('hmark:' + line.from, HIDDEN.range(line.from, end));
                    } else {
                        let start = from;
                        while (start > line.from && /[ \t]/.test(doc.sliceString(start - 1, start))) start--;
                        push('hmarkclose:' + line.from, HIDDEN.range(start, line.to));
                    }
                    return;
                }

                if (name === 'FencedCode') {
                    const first = doc.lineAt(from);
                    const last = doc.lineAt(to);
                    for (let n = first.number; n <= last.number; n++) {
                        const line = doc.line(n);
                        if (line.to < vpFrom || line.from > vpTo) continue;
                        addLineClass(line.from, 'cm-live-codeblock');
                        if (n === first.number) addLineClass(line.from, 'cm-live-codeblock-start');
                        if (n === last.number) addLineClass(line.from, 'cm-live-codeblock-end');
                        if ((n === first.number || n === last.number) && !activeLines.has(n) && line.length > 0) {
                            addLineClass(line.from, 'cm-live-codeblock-ghost');
                            push('fence:' + line.from, HIDDEN.range(line.from, line.to));
                        }
                    }
                    return false;
                }

                if (name === 'QuoteMark') {
                    const line = doc.lineAt(from);
                    addLineClass(line.from, 'cm-live-quote');
                    if (activeLines.has(line.number)) return;
                    if (!line.text.trimStart().startsWith('>')) return;
                    let end = 0;
                    while (end < line.text.length && /[> \t]/.test(line.text[end])) end++;
                    if (end > 0) push('quote:' + line.from, HIDDEN.range(line.from, line.from + end));
                    return;
                }

                if (name === 'ListMark') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) return;
                    if (line.to < vpFrom || line.from > vpTo) return;
                    const raw = doc.sliceString(from, to);
                    if (/^\d+[.)]$/.test(raw)) return;
                    let end = to;
                    while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++;
                    const rest = doc.sliceString(end, line.to);
                    if (/^\[[ xX]\]/.test(rest)) {
                        push('listmark:' + from, HIDDEN.range(from, end));
                    } else {
                        push('listmark:' + from, Decoration.replace({ widget: BULLET }).range(from, to));
                    }
                    return;
                }

                if (name === 'TaskMarker') {
                    if (activeLines.has(doc.lineAt(from).number)) return;
                    const checked = /x/i.test(doc.sliceString(from, to));
                    push('task:' + from, Decoration.replace({ widget: new CheckboxWidget(checked) }).range(from, to));
                    return;
                }

                if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
                    if (!activeLines.has(doc.lineAt(from).number)) {
                        push('em:' + from + ':' + to, HIDDEN.range(from, to));
                    }
                    return;
                }

                if (name === 'InlineCode') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) return false;
                    const open = node.node.firstChild;
                    const close = node.node.lastChild;
                    if (open && close && open.name === 'CodeMark' && close.name === 'CodeMark') {
                        push('codeopen:' + from, HIDDEN.range(open.from, open.to));
                        push('codeclose:' + from, HIDDEN.range(close.from, close.to));
                        if (close.from > open.to) {
                            push(
                                'codetext:' + from,
                                Decoration.mark({ class: 'cm-live-inline-code' }).range(open.to, close.from)
                            );
                        }
                    }
                    return false;
                }

                if (name === 'Link') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) return;
                    const open = node.node.firstChild;
                    if (!open || open.name !== 'LinkMark') return;
                    let close: typeof open | null = null;
                    for (let ch = open.nextSibling; ch; ch = ch.nextSibling) {
                        if (ch.name === 'LinkMark' && doc.sliceString(ch.from, ch.to).includes(']')) {
                            close = ch;
                            break;
                        }
                    }
                    if (!close) return;
                    push('linkopen:' + from, HIDDEN.range(open.from, open.to));
                    push('linkclose:' + from, HIDDEN.range(close.from, to));
                    if (close.from > open.to) {
                        push(
                            'linklabel:' + from,
                            Decoration.mark({ class: 'cm-live-link' }).range(open.to, close.from)
                        );
                    }
                    return;
                }

                if (name === 'Image') {
                    const line = doc.lineAt(from);
                    if (!activeLines.has(line.number)) {
                        const raw = doc.sliceString(from, to);
                        const m = /^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)$/.exec(raw);
                        if (m) {
                            const src = m[2];
                            const url = /^(https?:|data:|asset:)/i.test(src) ? src : this.resolveImage(src);
                            if (url) {
                                push(
                                    'image:' + from,
                                    Decoration.replace({ widget: new ImageWidget(url, m[1]) }).range(from, to)
                                );
                            }
                        }
                    }
                    return false;
                }

                if (name === 'HorizontalRule') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) return;
                    push('hr:' + line.from, Decoration.replace({ widget: HR }).range(line.from, line.to));
                    return false;
                }

                return;
            },
        });

        return Decoration.set(decos, true);
    }
}

export function livePreview(resolveImage: ImageResolver) {
    return ViewPlugin.fromClass(
        class extends LivePreviewPlugin {
            constructor(view: EditorView) {
                super(view, resolveImage);
            }
        },
        {
            decorations: (v) => v.decorations,
        }
    );
}
