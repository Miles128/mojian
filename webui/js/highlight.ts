import hljs from 'highlight.js/lib/common';

export interface HljsToken {
    offset: number;
    length: number;
    cls: string;
}

const hljsCache = new Map<string, HljsToken[]>();

export function highlightTokens(code: string, lang: string): HljsToken[] {
    if (!lang || code.length > 30000) return [];
    const key = lang + '\u0000' + code;
    const cached = hljsCache.get(key);
    if (cached) return cached;
    if (!hljs.getLanguage(lang)) return [];
    let html: string;
    try {
        html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } catch {
        return [];
    }
    const parsed = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
    const out: HljsToken[] = [];
    if (!parsed.body) return out;
    const walker = parsed.createTreeWalker(parsed.body, NodeFilter.SHOW_TEXT);
    let offset = 0;
    let node: Node | null;
    while ((node = walker.nextNode())) {
        const text = node.nodeValue || '';
        const parent = node.parentElement;
        if (parent) {
            const cls = Array.from(parent.classList).find((c) => c.startsWith('hljs-'));
            if (cls && text.length > 0) out.push({ offset, length: text.length, cls });
        }
        offset += text.length;
    }
    if (hljsCache.size > 24) hljsCache.clear();
    hljsCache.set(key, out);
    return out;
}

export function highlightElement(block: HTMLElement): void {
    try {
        hljs.highlightElement(block);
    } catch {
        // ignore unknown languages
    }
}
