import type { Tab } from './state';
import { isUntitledTab } from './state';
import { t } from './i18n';
import { el } from './ui';

export interface TabHandlers {
    onActivate(path: string): void;
    onClose(path: string): void;
}

export function renderTabs(container: HTMLElement, tabs: Tab[], activePath: string | null, handlers: TabHandlers): void {
    container.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const tab of tabs) {
        const tabEl = el('div', 'tab' + (tab.path === activePath ? ' active' : ''));
        tabEl.title = isUntitledTab(tab) ? tab.name : tab.path;
        tabEl.dataset.path = tab.path;
        tabEl.appendChild(el('span', 'tab-title', tab.name));

        if (tab.dirty) {
            const dot = el('span', 'tab-dirty');
            dot.title = t('status.unsaved');
            tabEl.appendChild(dot);
        }

        const close = el('button', 'tab-close');
        close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        close.title = t('tab.close');
        close.addEventListener('click', (ev) => {
            ev.stopPropagation();
            handlers.onClose(tab.path);
        });
        tabEl.appendChild(close);

        tabEl.addEventListener('click', () => handlers.onActivate(tab.path));
        tabEl.addEventListener('auxclick', (ev) => {
            if (ev.button === 1) {
                ev.preventDefault();
                handlers.onClose(tab.path);
            }
        });

        frag.appendChild(tabEl);
    }
    container.appendChild(frag);
}
