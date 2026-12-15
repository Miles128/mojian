export type ThemePref = 'system' | 'light' | 'dark';

export function normalizeTheme(value: unknown): ThemePref {
    return value === 'light' || value === 'dark' ? value : 'system';
}

export function resolveTheme(pref: ThemePref): 'light' | 'dark' {
    if (pref === 'light' || pref === 'dark') return pref;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(pref: ThemePref): 'light' | 'dark' {
    const resolved = resolveTheme(pref);
    document.documentElement.setAttribute('data-theme', resolved);
    return resolved;
}

export function nextTheme(pref: ThemePref): ThemePref {
    if (pref === 'system') return 'light';
    if (pref === 'light') return 'dark';
    return 'system';
}

export function themeIcon(pref: ThemePref): string {
    if (pref === 'light') return '☀';
    if (pref === 'dark') return '☾';
    return '◐';
}

export function onSystemThemeChange(cb: () => void): void {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', cb);
}
