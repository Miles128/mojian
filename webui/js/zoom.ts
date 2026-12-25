export type ZoomLevel = 'normal' | 'large' | 'larger';
export type UiZoomLevel = '90' | '100' | '110' | '125';

const BASE_PX = 17;

/** 界面缩放档位（整体界面，通过 WebView 原生缩放实现）。 */
export const UI_ZOOM_LEVELS: UiZoomLevel[] = ['90', '100', '110', '125'];

export function normalizeUiZoom(value: unknown): UiZoomLevel {
    const text = String(value ?? '');
    return (UI_ZOOM_LEVELS as string[]).includes(text) ? (text as UiZoomLevel) : '100';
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
export const ZOOM_PERCENT: Record<ZoomLevel, number> = {
    normal: 100,
    large: 125,
    larger: 150,
};

const ZOOM_ORDER: ZoomLevel[] = ['normal', 'large', 'larger'];

export function normalizeZoom(value: unknown): ZoomLevel {
    if (value === 'max') return 'larger';
    return value === 'large' || value === 'larger' ? value : 'normal';
}

export function nextZoom(level: ZoomLevel): ZoomLevel {
    const idx = ZOOM_ORDER.indexOf(level);
    return ZOOM_ORDER[(idx + 1) % ZOOM_ORDER.length];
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
