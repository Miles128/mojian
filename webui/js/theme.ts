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

export function themeIconSvg(pref: ThemePref): string {
    if (pref === 'light') {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/></svg>';
    }
    if (pref === 'dark') {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/></svg>';
}

export function onSystemThemeChange(cb: () => void): void {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', cb);
}

export type PalettePref = 'plain' | 'paper' | 'ink';

export function normalizePalette(value: unknown): PalettePref {
    return value === 'paper' || value === 'ink' ? value : 'plain';
}

export function applyPalette(pref: PalettePref): PalettePref {
    document.documentElement.setAttribute('data-palette', pref);
    return pref;
}

export function nextPalette(pref: PalettePref): PalettePref {
    if (pref === 'plain') return 'paper';
    if (pref === 'paper') return 'ink';
    return 'plain';
}

export type ColorModePref = 'quiet' | 'full';

export function normalizeColorMode(value: unknown): ColorModePref {
    return value === 'full' ? 'full' : 'quiet';
}

export function applyColorMode(pref: ColorModePref): ColorModePref {
    document.documentElement.setAttribute('data-color-mode', pref);
    return pref;
}
