import { t } from './i18n';
import type { ColorModePref, PalettePref, ThemePref } from './theme';
import {
    UI_ZOOM_LEVELS,
    ZOOM_PERCENT,
    type UiZoomLevel,
    type ZoomLevel,
} from './zoom';

export interface SettingsState {
    uiZoom: UiZoomLevel;
    textZoom: ZoomLevel;
    theme: ThemePref;
    palette: PalettePref;
    colorMode: ColorModePref;
}

export interface SettingsHandlers {
    onUiZoom(level: UiZoomLevel): void;
    onTextZoom(level: ZoomLevel): void;
    onTheme(theme: ThemePref): void;
    onPalette(palette: PalettePref): void;
    onColorMode(mode: ColorModePref): void;
}

const TEXT_ZOOM_LEVELS: ZoomLevel[] = ['normal', 'large', 'larger'];

type TabId = 'appearance' | 'display' | 'color';

function buildRow(
    label: string,
    hint: string,
    options: { value: string; label: string }[],
    current: string,
    onSelect: (value: string) => void
): HTMLElement {
    const row = document.createElement('div');
    row.className = 'settings-row';

    const info = document.createElement('div');
    info.className = 'settings-info';
    const title = document.createElement('div');
    title.className = 'settings-label';
    title.textContent = label;
    const desc = document.createElement('div');
    desc.className = 'settings-hint';
    desc.textContent = hint;
    info.append(title, desc);
    row.appendChild(info);

    const group = document.createElement('div');
    group.className = 'settings-seg';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);

    const buttons: HTMLButtonElement[] = [];
    for (const opt of options) {
        const btn = document.createElement('button');
        btn.className = 'settings-opt' + (opt.value === current ? ' active' : '');
        btn.type = 'button';
        btn.textContent = opt.label;
        btn.setAttribute('aria-pressed', String(opt.value === current));
        btn.addEventListener('click', () => {
            for (const b of buttons) {
                const active = b === btn;
                b.classList.toggle('active', active);
                b.setAttribute('aria-pressed', String(active));
            }
            onSelect(opt.value);
        });
        buttons.push(btn);
        group.appendChild(btn);
    }
    row.appendChild(group);
    return row;
}

function buildPanel(rows: HTMLElement[]): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'settings-panel';
    const list = document.createElement('div');
    list.className = 'settings-rows';
    for (const row of rows) list.appendChild(row);
    panel.appendChild(list);
    return panel;
}

export function showSettingsDialog(initial: SettingsState, handlers: SettingsHandlers): void {
    const root = document.getElementById('modal-root');
    if (!root || root.querySelector('.settings-modal')) return;

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const modal = document.createElement('div');
    modal.className = 'modal settings-modal';

    const title = document.createElement('h3');
    title.className = 'modal-title';
    title.textContent = t('settings.title');
    modal.appendChild(title);

    const tabs: { id: TabId; label: string }[] = [
        { id: 'appearance', label: t('settings.tabAppearance') },
        { id: 'display', label: t('settings.tabDisplay') },
        { id: 'color', label: t('settings.tabColor') },
    ];

    const layout = document.createElement('div');
    layout.className = 'settings-layout';

    const nav = document.createElement('div');
    nav.className = 'settings-nav';
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-orientation', 'vertical');

    const panelsRoot = document.createElement('div');
    panelsRoot.className = 'settings-panels';

    const panels: Record<TabId, HTMLElement> = {
        appearance: buildPanel([
            buildRow(
                t('settings.theme'),
                t('settings.themeHint'),
                [
                    { value: 'system', label: t('theme.system') },
                    { value: 'light', label: t('theme.light') },
                    { value: 'dark', label: t('theme.dark') },
                ],
                initial.theme,
                (value) => handlers.onTheme(value as ThemePref)
            ),
            buildRow(
                t('settings.palette'),
                t('settings.paletteHint'),
                [
                    { value: 'plain', label: t('palette.plain') },
                    { value: 'paper', label: t('palette.paper') },
                    { value: 'ink', label: t('palette.ink') },
                ],
                initial.palette,
                (value) => handlers.onPalette(value as PalettePref)
            ),
        ]),
        display: buildPanel([
            buildRow(
                t('settings.uiZoom'),
                t('settings.uiZoomHint'),
                UI_ZOOM_LEVELS.map((level) => ({ value: level, label: level + '%' })),
                initial.uiZoom,
                (value) => handlers.onUiZoom(value as UiZoomLevel)
            ),
            buildRow(
                t('settings.textZoom'),
                t('settings.textZoomHint'),
                TEXT_ZOOM_LEVELS.map((level) => ({
                    value: level,
                    label: ZOOM_PERCENT[level] + '%',
                })),
                initial.textZoom,
                (value) => handlers.onTextZoom(value as ZoomLevel)
            ),
        ]),
        color: buildPanel([
            buildRow(
                t('settings.colorMode'),
                t('settings.colorModeHint'),
                [
                    { value: 'quiet', label: t('colorMode.quiet') },
                    { value: 'full', label: t('colorMode.full') },
                ],
                initial.colorMode,
                (value) => handlers.onColorMode(value as ColorModePref)
            ),
        ]),
    };

    const tabButtons = new Map<TabId, HTMLButtonElement>();
    const activate = (id: TabId) => {
        for (const tab of tabs) {
            const btn = tabButtons.get(tab.id)!;
            const active = tab.id === id;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
            panels[tab.id].classList.toggle('hidden', !active);
        }
    };

    for (const tab of tabs) {
        const btn = document.createElement('button');
        btn.className = 'settings-tab';
        btn.type = 'button';
        btn.textContent = tab.label;
        btn.setAttribute('role', 'tab');
        btn.addEventListener('click', () => activate(tab.id));
        tabButtons.set(tab.id, btn);
        nav.appendChild(btn);
    }
    for (const tab of tabs) {
        panelsRoot.appendChild(panels[tab.id]);
    }

    layout.append(nav, panelsRoot);
    modal.appendChild(layout);

    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    const doneBtn = document.createElement('button');
    doneBtn.className = 'btn btn-primary';
    doneBtn.type = 'button';
    doneBtn.textContent = t('settings.done');
    actions.appendChild(doneBtn);
    modal.appendChild(actions);
    overlay.appendChild(modal);
    root.appendChild(overlay);
    activate('appearance');

    const close = () => {
        document.removeEventListener('keydown', onKey, true);
        overlay.remove();
    };
    const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
            ev.preventDefault();
            close();
        }
    };
    document.addEventListener('keydown', onKey, true);
    doneBtn.addEventListener('click', close);
    overlay.addEventListener('mousedown', (ev) => {
        if (ev.target === overlay) close();
    });
    doneBtn.focus();
}
