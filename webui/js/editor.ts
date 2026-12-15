import { basicSetup } from 'codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

export interface EditorCallbacks {
    onChange(value: string): void;
    onSave(): void;
    onCursor?(line: number, col: number): void;
}

const markdownHighlight = HighlightStyle.define([
    { tag: tags.heading1, fontWeight: '700', fontSize: '1.35em' },
    { tag: tags.heading2, fontWeight: '700', fontSize: '1.2em' },
    { tag: tags.heading3, fontWeight: '700', fontSize: '1.08em' },
    { tag: tags.heading4, fontWeight: '650' },
    { tag: tags.strong, fontWeight: '700' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.strikethrough, textDecoration: 'line-through' },
    { tag: [tags.link, tags.url], color: 'var(--accent)' },
    { tag: tags.monospace, color: 'var(--code-fg)' },
    { tag: tags.quote, color: 'var(--fg-muted)' },
    { tag: tags.meta, color: 'var(--fg-muted)' },
    { tag: tags.list, color: 'var(--accent)' },
    { tag: tags.contentSeparator, color: 'var(--fg-muted)' },
]);

const editorTheme = EditorView.theme({
    '&': {
        height: '100%',
        backgroundColor: 'var(--bg)',
        color: 'var(--fg)',
    },
    '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
    },
    '.cm-content': {
        caretColor: 'var(--accent)',
    },
    '.cm-gutters': {
        backgroundColor: 'var(--bg)',
        color: 'var(--fg-muted)',
        border: 'none',
    },
    '.cm-activeLine': {
        backgroundColor: 'var(--active-line)',
    },
    '.cm-activeLineGutter': {
        backgroundColor: 'transparent',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: 'var(--selection) !important',
    },
    '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: 'var(--accent)',
    },
    '.cm-panels': {
        backgroundColor: 'var(--bg-secondary)',
        color: 'var(--fg)',
    },
    '.cm-tooltip': {
        backgroundColor: 'var(--bg)',
        color: 'var(--fg)',
        border: '1px solid var(--border)',
    },
});

export class EditorController {
    private view: EditorView;
    private extensions: Extension[];

    constructor(parent: HTMLElement, callbacks: EditorCallbacks) {
        const saveKeymap = Prec.highest(
            keymap.of([
                {
                    key: 'Mod-s',
                    preventDefault: true,
                    run: () => {
                        callbacks.onSave();
                        return true;
                    },
                },
            ])
        );

        const updateListener = EditorView.updateListener.of((update) => {
            if (update.docChanged) {
                callbacks.onChange(update.state.doc.toString());
            }
            if ((update.selectionSet || update.docChanged) && callbacks.onCursor) {
                const head = update.state.selection.main.head;
                const line = update.state.doc.lineAt(head);
                callbacks.onCursor(line.number, head - line.from + 1);
            }
        });

        this.extensions = [
            saveKeymap,
            basicSetup,
            markdown(),
            syntaxHighlighting(markdownHighlight),
            EditorView.lineWrapping,
            editorTheme,
            updateListener,
        ];

        this.view = new EditorView({
            state: EditorState.create({ doc: '', extensions: this.extensions }),
            parent,
        });
    }

    setContent(text: string): void {
        this.view.setState(EditorState.create({ doc: text, extensions: this.extensions }));
    }

    getContent(): string {
        return this.view.state.doc.toString();
    }

    focus(): void {
        this.view.focus();
    }

    gotoLine(lineNumber: number): void {
        const doc = this.view.state.doc;
        const ln = Math.max(1, Math.min(lineNumber, doc.lines));
        const pos = doc.line(ln).from;
        this.view.dispatch({
            selection: { anchor: pos },
            effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 40 }),
        });
        this.view.focus();
    }
}
