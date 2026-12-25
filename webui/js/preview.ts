import { toAssetUrl } from './api';
import { highlightElement } from './highlight';
import { renderMarkdown } from './markdown-render';
import { resolveOpenTarget, resolveRelative } from './markdown-utils';

export interface PreviewOptions {
    workspacePath: string;
    noteRelPath: string;
    onOpenNote: (rel: string) => void;
    onOpenExternal: (url: string) => void;
}

export function renderPreview(container: HTMLElement, markdown: string, opts: PreviewOptions): void {
    let clean: string;
    try {
        clean = renderMarkdown(markdown);
    } catch (e) {
        container.textContent = String(e);
        return;
    }
    container.innerHTML = clean;

    container.querySelectorAll<HTMLElement>('pre code').forEach((block) => highlightElement(block));

    container.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
        const src = img.getAttribute('src') || '';
        if (!src || /^(https?:|data:|blob:|asset:)/i.test(src)) return;
        if (!opts.workspacePath) return;
        if (/^[a-zA-Z][\w+.-]*:/.test(src)) return;
        const rel = resolveRelative(opts.noteRelPath, src);
        if (!rel) return;
        img.src = toAssetUrl(opts.workspacePath.replace(/\/$/, '') + '/' + rel);
    });

    container.querySelectorAll<HTMLAnchorElement>('a').forEach((a) => {
        const href = a.getAttribute('href') || '';
        const target = resolveOpenTarget(opts.noteRelPath, href);
        a.addEventListener('click', (ev) => {
            if (!target) {
                // In-page anchors may scroll normally; other unsupported links
                // must not navigate the webview away from the app.
                if (!href.startsWith('#')) ev.preventDefault();
                return;
            }
            ev.preventDefault();
            if (target.kind === 'external') opts.onOpenExternal(target.url);
            else opts.onOpenNote(target.rel);
        });
    });
}
