import type { Tab } from './state';
import { isUntitledTab } from './state';
import { t } from './i18n';

export interface TabHandlers {
    onActivate(path: string): void;
    onClose(path: string): void;
}

export function renderTabs(container: HTMLElement, tabs: Tab[], activePath: string | null, handlers: TabHandlers): void {
    container.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (const tab of tabs) {
        const el = document.createElement('div');
        el.className = 'tab' + (tab.path === activePath ? ' active' : '');
        el.title = isUntitledTab(tab) ? tab.name : tab.path;
        el.dataset.path = tab.path;

        const title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = tab.name;
        el.appendChild(title);

        if (tab.dirty) {
            const dot = document.createElement('span');
            dot.className = 'tab-dirty';
            dot.title = t('status.unsaved');
            el.appendChild(dot);
        }

        const close = document.createElement('button');
        close.className = 'tab-close';
        close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        close.title = t('tab.close');
        close.addEventListener('click', (ev) => {
            ev.stopPropagation();
            handlers.onClose(tab.path);
        });
        el.appendChild(close);

        el.addEventListener('click', () => handlers.onActivate(tab.path));
        el.addEventListener('auxclick', (ev) => {
            if (ev.button === 1) {
                ev.preventDefault();
                handlers.onClose(tab.path);
            }
        });

        frag.appendChild(el);
    }
    container.appendChild(frag);
}
