import { marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import { toAssetUrl } from './api';

marked.setOptions({ gfm: true, breaks: true });

export interface PreviewOptions {
    workspacePath: string;
    noteRelPath: string;
    onOpenNote: (rel: string) => void;
    onOpenExternal: (url: string) => void;
}

export function resolveRelative(fromFileRel: string, href: string): string {
    let raw = href;
    try {
        raw = decodeURIComponent(href);
    } catch {
        // keep raw
    }
    const hashIdx = raw.indexOf('#');
    if (hashIdx >= 0) raw = raw.slice(0, hashIdx);
    const queryIdx = raw.indexOf('?');
    if (queryIdx >= 0) raw = raw.slice(0, queryIdx);
    const baseParts = raw.startsWith('/') ? [] : fromFileRel.split('/').slice(0, -1);
    const parts = baseParts.slice();
    for (const part of raw.split('/')) {
        if (!part || part === '.') continue;
        if (part === '..') {
            if (parts.length > 0) parts.pop();
            continue;
        }
        parts.push(part);
    }
    return parts.join('/');
}

function isExternalUrl(url: string): boolean {
    return /^(https?:|mailto:|tel:)/i.test(url);
}

export function renderPreview(container: HTMLElement, markdown: string, opts: PreviewOptions): void {
    let html = '';
    try {
        html = marked.parse(markdown) as string;
    } catch (e) {
        container.textContent = String(e);
        return;
    }
    const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
    container.innerHTML = clean;

    container.querySelectorAll<HTMLElement>('pre code').forEach((block) => {
        try {
            hljs.highlightElement(block);
        } catch {
            // ignore unknown languages
        }
    });

    container.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
        const src = img.getAttribute('src') || '';
        if (!src || /^(https?:|data:|blob:|asset:)/i.test(src)) return;
        const rel = resolveRelative(opts.noteRelPath, src);
        img.src = toAssetUrl(opts.workspacePath.replace(/\/$/, '') + '/' + rel);
    });

    container.querySelectorAll<HTMLAnchorElement>('a').forEach((a) => {
        const href = a.getAttribute('href') || '';
        if (!href || href.startsWith('#')) return;
        if (isExternalUrl(href)) {
            a.addEventListener('click', (ev) => {
                ev.preventDefault();
                opts.onOpenExternal(href);
            });
            return;
        }
        const target = resolveRelative(opts.noteRelPath, href);
        if (/\.(md|markdown|mdown|txt)$/i.test(target)) {
            a.addEventListener('click', (ev) => {
                ev.preventDefault();
                opts.onOpenNote(target);
            });
        }
    });
}
