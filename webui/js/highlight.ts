import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import sql from 'highlight.js/lib/languages/sql';
import yaml from 'highlight.js/lib/languages/yaml';
import markdown from 'highlight.js/lib/languages/markdown';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';

const languages = {
    javascript,
    typescript,
    python,
    bash,
    json,
    xml,
    css,
    sql,
    yaml,
    markdown,
    rust,
    go,
    java,
    c,
    cpp,
};
for (const [name, lang] of Object.entries(languages)) {
    hljs.registerLanguage(name, lang);
}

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
