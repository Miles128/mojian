import { t } from './i18n';
import { el } from './ui';
import type { ColorModePref, PalettePref, ThemePref } from './theme';
import { UI_ZOOM_LEVELS, type UiZoomLevel } from './zoom';

export interface SettingsState {
    uiZoom: UiZoomLevel;
    theme: ThemePref;
    palette: PalettePref;
    colorMode: ColorModePref;
}

export interface SettingsHandlers {
    onUiZoom(level: UiZoomLevel): void;
    onTheme(theme: ThemePref): void;
    onPalette(palette: PalettePref): void;
    onColorMode(mode: ColorModePref): void;
}

type TabId = 'appearance' | 'display' | 'color';

interface RowOption {
    value: string;
    label: string;
}

function buildRow(
    label: string,
    hint: string,
    options: RowOption[],
    current: string,
    onSelect: (value: string) => void
): HTMLElement {
    const row = el('div', 'settings-row');
    const info = el('div', 'settings-info');
    info.append(el('div', 'settings-label', label), el('div', 'settings-hint', hint));
    row.appendChild(info);

    const group = el('div', 'settings-seg');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const buttons: HTMLButtonElement[] = [];
    for (const opt of options) {
        const active = opt.value === current;
        const btn = el('button', 'settings-opt' + (active ? ' active' : ''), opt.label);
        btn.type = 'button';
        btn.setAttribute('aria-pressed', String(active));
        btn.addEventListener('click', () => {
            for (const b of buttons) {
                const on = b === btn;
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', String(on));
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
    const list = el('div', 'settings-rows');
    for (const row of rows) list.appendChild(row);
    const panel = el('div', 'settings-panel');
    panel.appendChild(list);
    return panel;
}

export function showSettingsDialog(initial: SettingsState, handlers: SettingsHandlers): void {
    const root = document.getElementById('modal-root');
    if (!root || root.querySelector('.settings-modal')) return;

    const overlay = el('div', 'modal-overlay');
    const modal = el('div', 'modal settings-modal');
    modal.appendChild(el('h3', 'modal-title', t('settings.title')));

    const tabs: { id: TabId; label: string }[] = [
        { id: 'appearance', label: t('settings.tabAppearance') },
        { id: 'display', label: t('settings.tabDisplay') },
        { id: 'color', label: t('settings.tabColor') },
    ];
    const nav = el('div', 'settings-nav');
    nav.setAttribute('role', 'tablist');
    nav.setAttribute('aria-orientation', 'vertical');
    const panelsRoot = el('div', 'settings-panels');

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
        const btn = el('button', 'settings-tab', tab.label);
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.addEventListener('click', () => activate(tab.id));
        tabButtons.set(tab.id, btn);
        nav.appendChild(btn);
        panelsRoot.appendChild(panels[tab.id]);
    }

    const layout = el('div', 'settings-layout');
    layout.append(nav, panelsRoot);
    modal.appendChild(layout);

    const actions = el('div', 'modal-actions');
    const doneBtn = el('button', 'btn btn-primary', t('settings.done'));
    doneBtn.type = 'button';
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
