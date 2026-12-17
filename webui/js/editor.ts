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
    {
        tag: tags.heading1,
        fontFamily: 'var(--font-display)',
        fontWeight: '600',
        fontSize: '1.9em',
        letterSpacing: '-0.02em',
        lineHeight: '1.35',
    },
    {
        tag: tags.heading2,
        fontFamily: 'var(--font-display)',
        fontWeight: '600',
        fontSize: '1.48em',
        letterSpacing: '-0.015em',
        lineHeight: '1.35',
    },
    {
        tag: tags.heading3,
        fontFamily: 'var(--font-display)',
        fontWeight: '600',
        fontSize: '1.24em',
        lineHeight: '1.4',
    },
    { tag: tags.heading4, fontWeight: '650', fontSize: '1.06em' },
    { tag: tags.heading5, fontWeight: '650', fontSize: '0.95em', color: 'var(--fg-muted)' },
    { tag: tags.heading6, fontWeight: '650', fontSize: '0.9em', color: 'var(--fg-muted)' },
    { tag: tags.strong, fontWeight: '650' },
    { tag: tags.emphasis, fontStyle: 'italic' },
    { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--fg-muted)' },
    { tag: [tags.link, tags.url], color: 'var(--accent)' },
    { tag: tags.monospace, fontFamily: 'var(--font-mono)', fontSize: '0.86em', color: 'var(--code-fg)' },
    { tag: tags.quote, color: 'var(--fg-muted)' },
    { tag: tags.meta, color: 'var(--fg-subtle)' },
    { tag: tags.processingInstruction, color: 'var(--fg-subtle)' },
    { tag: tags.contentSeparator, color: 'var(--fg-subtle)' },
    { tag: tags.list, color: 'var(--fg-subtle)' },
]);

const editorTheme = EditorView.theme({
    '&': {
        height: '100%',
        backgroundColor: 'var(--bg)',
        color: 'var(--fg)',
    },
    '.cm-content': {
        caretColor: 'var(--accent)',
    },
    '.cm-gutters': {
        backgroundColor: 'var(--bg)',
        color: 'var(--fg-subtle)',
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
        backgroundColor: 'var(--bg-sidebar)',
        color: 'var(--fg)',
    },
    '.cm-tooltip': {
        backgroundColor: 'var(--bg-elevated)',
        color: 'var(--fg)',
        border: '1px solid var(--line)',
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
