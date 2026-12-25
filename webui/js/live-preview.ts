import { syntaxTree } from '@codemirror/language';
import { EditorState, StateField, type Range, type Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { highlightTokens } from './highlight';
import { t } from './i18n';
import {
    BULLET,
    CheckboxWidget,
    CodeHeaderWidget,
    detectFrontmatter,
    FrontmatterWidget,
    HR,
    ImageWidget,
    TableWidget,
} from './live-widgets';

export type ImageResolver = (src: string) => string | null;

export interface LivePreviewOptions {
    resolveImage: ImageResolver;
    openLink?: (href: string) => void;
}

const HIDDEN = Decoration.replace({});

function activeLinesForState(state: EditorState): Set<number> {
    const lines = new Set<number>();
    const doc = state.doc;
    for (const sel of state.selection.ranges) {
        const first = doc.lineAt(sel.from).number;
        const last = doc.lineAt(sel.to).number;
        for (let n = first; n <= last; n++) lines.add(n);
    }
    return lines;
}

function rangeTouchesLines(doc: Text, from: number, to: number, lines: Set<number>): boolean {
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(to).number;
    for (let n = first; n <= last; n++) {
        if (lines.has(n)) return true;
    }
    return false;
}

function buildBlockDecorations(state: EditorState): DecorationSet {
    const doc = state.doc;
    const decos: Range<Decoration>[] = [];
    const activeLines = activeLinesForState(state);
    const fm = detectFrontmatter(doc);
    if (fm && !rangeTouchesLines(doc, fm.from, fm.to, activeLines)) {
        decos.push(
            Decoration.replace({
                block: true,
                widget: new FrontmatterWidget(fm.raw, fm.from, fm.entries),
            }).range(fm.from, fm.to)
        );
    }
    syntaxTree(state).iterate({
        enter: (node) => {
            if (node.name === 'Document') return;
            if (node.name !== 'Table') return false;
            const first = doc.lineAt(node.from);
            const last = doc.lineAt(node.to);
            if (!rangeTouchesLines(doc, first.from, last.to, activeLines)) {
                const blockFrom = first.from;
                const blockTo = last.to;
                decos.push(
                    Decoration.replace({
                        block: true,
                        widget: new TableWidget(doc.sliceString(blockFrom, blockTo), blockFrom),
                    }).range(blockFrom, blockTo)
                );
            }
            return false;
        },
    });
    return Decoration.set(decos, true);
}

const liveBlockField = StateField.define<DecorationSet>({
    create(state) {
        return buildBlockDecorations(state);
    },
    update(deco, tr) {
        if (tr.docChanged || tr.selection) return buildBlockDecorations(tr.state);
        return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
});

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

        const activeLines = activeLinesForState(state);
        const frontmatter = detectFrontmatter(doc);
        const frontmatterRendered =
            frontmatter !== null && !rangeTouchesLines(doc, frontmatter.from, frontmatter.to, activeLines);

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

        const pushSrc = (key: string, from: number, to: number): void => {
            if (to <= from) return;
            push(key, Decoration.mark({ class: 'cm-live-src' }).range(from, to));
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

                if (
                    frontmatter &&
                    frontmatterRendered &&
                    from >= frontmatter.from &&
                    to <= frontmatter.to
                ) {
                    return false;
                }

                if (name === 'Table') {
                    return false;
                }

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
                    if (activeLines.has(line.number)) {
                        pushSrc('hmsrc:' + from, from, to);
                        return;
                    }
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
                    const closeIsFence =
                        last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
                    const contentEndLine = closeIsFence ? last.number - 1 : last.number;
                    const lang = first.text.replace(/^\s*(`{3,}|~{3,})/, '').trim().split(/\s+/)[0] || '';
                    let code = '';
                    if (contentEndLine > first.number) {
                        code = doc.sliceString(doc.line(first.number + 1).from, doc.line(contentEndLine).to);
                    }
                    for (let n = first.number; n <= last.number; n++) {
                        const line = doc.line(n);
                        if (line.to < vpFrom || line.from > vpTo) continue;
                        addLineClass(line.from, 'cm-live-codeblock');
                        if (n === first.number) addLineClass(line.from, 'cm-live-codeblock-start');
                        if (n === last.number) addLineClass(line.from, 'cm-live-codeblock-end');
                        if (n === first.number) {
                            if (!activeLines.has(n) && line.length > 0) {
                                push(
                                    'fence:' + line.from,
                                    Decoration.replace({ widget: new CodeHeaderWidget(lang, code) }).range(
                                        line.from,
                                        line.to
                                    )
                                );
                            } else if (activeLines.has(n)) {
                                pushSrc('fencesrc:' + line.from, line.from, line.to);
                            }
                        } else if (n === last.number && closeIsFence) {
                            if (!activeLines.has(n) && line.length > 0) {
                                addLineClass(line.from, 'cm-live-codeblock-ghost');
                                push('fence:' + line.from, HIDDEN.range(line.from, line.to));
                            } else if (activeLines.has(n)) {
                                pushSrc('fencesrc:' + line.from, line.from, line.to);
                            }
                        }
                    }
                    if (code && contentEndLine > first.number) {
                        const contentStart = doc.line(first.number + 1).from;
                        for (const tok of highlightTokens(code, lang)) {
                            let p = contentStart + tok.offset;
                            const endPos = p + tok.length;
                            while (p < endPos) {
                                const line = doc.lineAt(p);
                                const segEnd = Math.min(endPos, line.to);
                                if (segEnd > p && segEnd >= vpFrom && p <= vpTo) {
                                    const f = Math.max(p, vpFrom);
                                    const e = Math.min(segEnd, vpTo);
                                    if (e > f) {
                                        push(
                                            'hl:' + f + ':' + e + ':' + tok.cls,
                                            Decoration.mark({ class: tok.cls }).range(f, e)
                                        );
                                    }
                                }
                                p = line.to + 1;
                            }
                        }
                    }
                    return false;
                }

                if (name === 'QuoteMark') {
                    const line = doc.lineAt(from);
                    addLineClass(line.from, 'cm-live-quote');
                    if (activeLines.has(line.number)) {
                        pushSrc('quotesrc:' + from, from, to);
                        return;
                    }
                    if (!line.text.trimStart().startsWith('>')) return;
                    let end = 0;
                    while (end < line.text.length && /[> \t]/.test(line.text[end])) end++;
                    if (end > 0) push('quote:' + line.from, HIDDEN.range(line.from, line.from + end));
                    return;
                }

                if (name === 'ListMark') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) {
                        pushSrc('listsrc:' + from, from, to);
                        return;
                    }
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
                    const line = doc.lineAt(from);
                    const checked = /x/i.test(doc.sliceString(from, to));
                    if (activeLines.has(line.number)) {
                        pushSrc('tasksrc:' + from, from, to);
                        return;
                    }
                    if (checked) addLineClass(line.from, 'cm-live-task-done');
                    push('task:' + from, Decoration.replace({ widget: new CheckboxWidget(checked) }).range(from, to));
                    return;
                }

                if (name === 'EmphasisMark' || name === 'StrikethroughMark') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) {
                        pushSrc('emsrc:' + from + ':' + to, from, to);
                    } else {
                        push('em:' + from + ':' + to, HIDDEN.range(from, to));
                    }
                    return;
                }

                if (name === 'InlineCode') {
                    const line = doc.lineAt(from);
                    const open = node.node.firstChild;
                    const close = node.node.lastChild;
                    if (activeLines.has(line.number)) {
                        if (open && open.name === 'CodeMark') pushSrc('codeopensrc:' + from, open.from, open.to);
                        if (close && close.name === 'CodeMark') pushSrc('codeclosesrc:' + from, close.from, close.to);
                        return false;
                    }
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
                    const raw = doc.sliceString(from, to);
                    const m = /^\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)$/.exec(raw);
                    if (!m) {
                        // Reference-style links and other unsupported forms stay as source.
                        return false;
                    }
                    if (activeLines.has(line.number)) {
                        pushSrc('linkopensrc:' + from, open.from, open.to);
                        pushSrc('linkclosesrc:' + from, close.from, close.to);
                        return false;
                    }
                    const href = m[1];
                    push('linkopen:' + from, HIDDEN.range(open.from, open.to));
                    push('linkclose:' + from, HIDDEN.range(close.from, to));
                    if (close.from > open.to) {
                        const attributes: Record<string, string> = {};
                        if (href) attributes['data-live-link'] = href;
                        attributes.title = t('live.openLink');
                        push(
                            'linklabel:' + from,
                            Decoration.mark({ class: 'cm-live-link', attributes }).range(open.to, close.from)
                        );
                    }
                    return false;
                }

                if (name === 'Image') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) {
                        pushSrc('imgsrc:' + from, from, to);
                        return false;
                    }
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
                    return false;
                }

                if (name === 'HorizontalRule') {
                    const line = doc.lineAt(from);
                    if (activeLines.has(line.number)) {
                        pushSrc('hrsrc:' + from, from, to);
                        return;
                    }
                    push('hr:' + line.from, Decoration.replace({ widget: HR }).range(line.from, line.to));
                    return false;
                }

                return;
            },
        });

        return Decoration.set(decos, true);
    }
}

export function livePreview(options: LivePreviewOptions) {
    const plugin = ViewPlugin.fromClass(
        class extends LivePreviewPlugin {
            constructor(view: EditorView) {
                super(view, options.resolveImage);
            }
        },
        {
            decorations: (v) => v.decorations,
        }
    );
    const linkClicks = EditorView.domEventHandlers({
        mousedown(ev) {
            if (!ev.metaKey && !ev.ctrlKey) return false;
            const target = ev.target as HTMLElement | null;
            const link = target?.closest?.('.cm-live-link') as HTMLElement | null;
            if (!link) return false;
            const href = link.getAttribute('data-live-link');
            if (!href) return false;
            ev.preventDefault();
            ev.stopPropagation();
            options.openLink?.(href);
            return true;
        },
    });
    return [liveBlockField, plugin, linkClicks];
}
