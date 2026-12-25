export type ZoomLevel = 'normal' | 'large' | 'larger';
export type UiZoomLevel = '90' | '100' | '110' | '125';

const BASE_PX = 17;

/** 界面缩放档位（整体界面，通过 WebView 原生缩放实现）。 */
export const UI_ZOOM_LEVELS: UiZoomLevel[] = ['90', '100', '110', '125'];

export function normalizeUiZoom(value: unknown): UiZoomLevel {
    const text = String(value ?? '');
    return UI_ZOOM_LEVELS.find((level) => level === text) ?? '100';
}

export function applyUiZoom(level: UiZoomLevel): void {
    const scale = Number(level) / 100;
    const webview = window.__TAURI__?.webview?.getCurrentWebview?.();
    const root = document.documentElement;
    if (webview && typeof webview.setZoom === 'function') {
        webview
            .setZoom(scale)
            .then(() => {
                root.style.zoom = '';
            })
            .catch((e) => {
                console.warn('[zoom] setZoom failed, using CSS fallback', e);
                root.style.zoom = String(scale);
            });
        return;
    }
    root.style.zoom = String(scale);
}

/** 名义缩放百分比；对应字号始终为整数 px（17px 按比例四舍五入）。 */
export const ZOOM_LEVELS: ZoomLevel[] = ['normal', 'large', 'larger'];

export const ZOOM_PERCENT: Record<ZoomLevel, number> = {
    normal: 100,
    large: 125,
    larger: 150,
};

export function normalizeZoom(value: unknown): ZoomLevel {
    if (value === 'max') return 'larger';
    return value === 'large' || value === 'larger' ? value : 'normal';
}

export function nextZoom(level: ZoomLevel): ZoomLevel {
    const idx = ZOOM_LEVELS.indexOf(level);
    return ZOOM_LEVELS[(idx + 1) % ZOOM_LEVELS.length];
}

/** 档位正文字号，整数 px：17 / 21 / 26。 */
export function zoomFontPx(level: ZoomLevel): number {
    return Math.round((BASE_PX * ZOOM_PERCENT[level]) / 100);
}

export function applyZoom(level: ZoomLevel): void {
    const root = document.documentElement;
    root.setAttribute('data-zoom', level);
    root.style.setProperty('--editor-size', `${zoomFontPx(level)}px`);
}

export function zoomIconSvg(level: ZoomLevel): string {
    if (level === 'larger') {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/><path d="M8.3 10.5h4.4M10.5 8.3v4.4"/></svg>';
    }
    if (level === 'large') {
        return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.2"/><path d="M14.3 14.3l5.2 5.2"/><path d="M8.7 10.5h3.6M10.5 8.7v3.6"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="4.4"/><path d="M13.6 13.6l5.4 5.4"/><path d="M9 10.5h3M10.5 9v3"/></svg>';
}
