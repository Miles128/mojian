import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });

export function sanitizeHtml(html: string): string {
    return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
}

/** Render block Markdown to sanitized HTML. Throws if marked fails. */
export function renderMarkdown(markdown: string): string {
    return sanitizeHtml(marked.parse(markdown) as string);
}

/** Render inline Markdown to a sanitized DocumentFragment. */
export function renderInlineFragment(text: string): DocumentFragment {
    const frag = document.createDocumentFragment();
    try {
        const html = sanitizeHtml(marked.parseInline(text, { gfm: true, breaks: true }) as string);
        const holder = document.createElement('div');
        holder.innerHTML = html;
        while (holder.firstChild) frag.appendChild(holder.firstChild);
    } catch {
        frag.appendChild(document.createTextNode(text));
    }
    return frag;
}
