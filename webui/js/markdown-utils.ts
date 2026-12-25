/** Pure Markdown helpers shared by preview, live preview and link handling. */

export type OpenTarget =
    | { kind: 'external'; url: string }
    | { kind: 'note'; rel: string };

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

export function isExternalUrl(url: string): boolean {
    return /^(https?:|mailto:|tel:)/i.test(url);
}

export function isNotePath(rel: string): boolean {
    return /\.(md|markdown|mdown|txt)$/i.test(rel);
}

export function resolveOpenTarget(fromFileRel: string, href: string): OpenTarget | null {
    if (!href || href.startsWith('#')) return null;
    if (isExternalUrl(href)) return { kind: 'external', url: href };
    if (/^[a-zA-Z][\w+.-]*:/.test(href)) return null;
    const rel = resolveRelative(fromFileRel, href);
    return isNotePath(rel) ? { kind: 'note', rel } : null;
}

export interface ParsedTable {
    header: string[];
    aligns: Array<'left' | 'center' | 'right' | null>;
    rows: string[][];
}

export function splitTableRow(line: string): string[] {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells: string[] = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '\\' && s[i + 1] === '|') {
            cur += '|';
            i++;
            continue;
        }
        if (ch === '|') {
            cells.push(cur.trim());
            cur = '';
            continue;
        }
        cur += ch;
    }
    cells.push(cur.trim());
    return cells;
}

export function parseTable(raw: string): ParsedTable | null {
    const lines = raw
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
    if (lines.length < 2) return null;
    const header = splitTableRow(lines[0]);
    const delim = splitTableRow(lines[1]);
    if (!delim.length || !delim.every((c) => /^:?-+:?$/.test(c))) return null;
    const aligns = delim.map((c) => {
        if (c.startsWith(':') && c.endsWith(':')) return 'center';
        if (c.endsWith(':')) return 'right';
        if (c.startsWith(':')) return 'left';
        return null;
    });
    const rows = lines.slice(2).map((line) => {
        const cells = splitTableRow(line);
        while (cells.length < header.length) cells.push('');
        return cells.slice(0, header.length);
    });
    return { header, aligns, rows };
}

export interface FrontmatterEntry {
    key: string;
    value: string;
}

export function parseFrontmatter(raw: string): FrontmatterEntry[] {
    const entries: FrontmatterEntry[] = [];
    let lastKey: string | null = null;
    for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const listItem = /^\s*-\s+(.*)$/.exec(line);
        if (listItem && lastKey) {
            const last = entries[entries.length - 1];
            if (last && last.key === lastKey) {
                const item = listItem[1].trim().replace(/^['"]|['"]$/g, '');
                last.value = last.value ? last.value + ', ' + item : item;
            }
            continue;
        }
        const m = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
        if (!m) continue;
        lastKey = m[1];
        let value = m[2].trim();
        const arr = /^\[(.*)\]$/.exec(value);
        if (arr) {
            value = arr[1]
                .split(',')
                .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
                .filter((item) => item.length > 0)
                .join(', ');
        } else {
            value = value.replace(/^['"]|['"]$/g, '');
        }
        entries.push({ key: m[1], value });
    }
    return entries.slice(0, 6);
}
