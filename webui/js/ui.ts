import { t } from './i18n';

export function toast(message: string, type: 'info' | 'success' | 'error' = 'info', duration = 2400): void {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = message;
    container.appendChild(el);
    window.setTimeout(() => {
        el.style.transition = 'opacity 0.2s ease';
        el.style.opacity = '0';
        window.setTimeout(() => el.remove(), 220);
    }, duration);
}

export interface DialogChoice {
    label: string;
    value: string;
    primary?: boolean;
    danger?: boolean;
}

function buildOverlay(titleText: string, message?: string) {
    const root = document.getElementById('modal-root');
    if (!root) return null;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const modal = document.createElement('div');
    modal.className = 'modal';
    const title = document.createElement('h3');
    title.className = 'modal-title';
    title.textContent = titleText;
    modal.appendChild(title);
    if (message) {
        const msg = document.createElement('p');
        msg.className = 'modal-message';
        msg.textContent = message;
        modal.appendChild(msg);
    }
    overlay.appendChild(modal);
    root.appendChild(overlay);
    return { overlay, modal };
}

export function promptInput(opts: {
    title: string;
    message?: string;
    value?: string;
    placeholder?: string;
    confirmLabel?: string;
}): Promise<string | null> {
    return new Promise((resolve) => {
        const dom = buildOverlay(opts.title, opts.message);
        if (!dom) {
            resolve(null);
            return;
        }
        const { overlay, modal } = dom;
        const inputEl = document.createElement('input');
        inputEl.className = 'modal-input';
        inputEl.type = 'text';
        inputEl.autocomplete = 'off';
        inputEl.spellcheck = false;
        inputEl.value = opts.value || '';
        if (opts.placeholder) inputEl.placeholder = opts.placeholder;
        modal.appendChild(inputEl);

        let settled = false;
        const finish = (value: string | null) => {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            resolve(value);
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                finish(null);
            } else if (ev.key === 'Enter' && !ev.isComposing) {
                ev.preventDefault();
                finish(inputEl.value);
            }
        };
        document.addEventListener('keydown', onKey, true);

        const actions = document.createElement('div');
        actions.className = 'modal-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'btn';
        cancelBtn.textContent = t('dialog.cancel');
        cancelBtn.addEventListener('click', () => finish(null));
        const confirmBtn = document.createElement('button');
        confirmBtn.className = 'btn btn-primary';
        confirmBtn.textContent = opts.confirmLabel || t('dialog.confirm');
        confirmBtn.addEventListener('click', () => finish(inputEl.value));
        actions.appendChild(cancelBtn);
        actions.appendChild(confirmBtn);
        modal.appendChild(actions);

        overlay.addEventListener('mousedown', (ev) => {
            if (ev.target === overlay) finish(null);
        });

        inputEl.focus();
        const dot = inputEl.value.lastIndexOf('.');
        if (dot > 0) inputEl.setSelectionRange(0, dot);
        else inputEl.select();
    });
}

export interface ChoiceOptions {
    title: string;
    message?: string;
    choices: DialogChoice[];
}

export function showChoiceDialog(opts: ChoiceOptions): Promise<string | null> {
    return new Promise((resolve) => {
        const dom = buildOverlay(opts.title, opts.message);
        if (!dom) {
            resolve(null);
            return;
        }
        const { overlay, modal } = dom;
        let settled = false;
        const finish = (value: string | null) => {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            resolve(value);
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                finish(null);
            } else if (ev.key === 'Enter' && !ev.isComposing) {
                ev.preventDefault();
                const primary = opts.choices.find((c) => c.primary) || opts.choices[opts.choices.length - 1];
                finish(primary ? primary.value : null);
            }
        };
        document.addEventListener('keydown', onKey, true);

        const actions = document.createElement('div');
        actions.className = 'modal-actions';
        for (const choice of opts.choices) {
            const btn = document.createElement('button');
            btn.className = 'btn' + (choice.primary ? ' btn-primary' : '') + (choice.danger ? ' btn-danger' : '');
            btn.textContent = choice.label;
            btn.addEventListener('click', () => finish(choice.value));
            actions.appendChild(btn);
        }
        modal.appendChild(actions);
        overlay.addEventListener('mousedown', (ev) => {
            if (ev.target === overlay) finish(null);
        });
        const focusBtn =
            modal.querySelector<HTMLButtonElement>('.btn-primary') ||
            modal.querySelector<HTMLButtonElement>('.btn');
        focusBtn?.focus();
    });
}

export interface ContextMenuItem {
    label?: string;
    danger?: boolean;
    separator?: boolean;
    action?: () => void;
}

let contextMenuCleanup: (() => void) | null = null;

export function hideContextMenu(): void {
    const menu = document.getElementById('context-menu');
    if (menu) menu.classList.add('hidden');
    if (contextMenuCleanup) {
        contextMenuCleanup();
        contextMenuCleanup = null;
    }
}

export function showContextMenu(x: number, y: number, items: ContextMenuItem[]): void {
    hideContextMenu();
    const menu = document.getElementById('context-menu');
    if (!menu) return;
    menu.innerHTML = '';
    for (const item of items) {
        if (item.separator) {
            menu.appendChild(document.createElement('hr'));
            continue;
        }
        const btn = document.createElement('button');
        btn.textContent = item.label || '';
        if (item.danger) btn.className = 'danger';
        btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            hideContextMenu();
            item.action?.();
        });
        menu.appendChild(btn);
    }
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    const px = Math.min(x, window.innerWidth - rect.width - 8);
    const py = Math.min(y, window.innerHeight - rect.height - 8);
    menu.style.left = Math.max(4, px) + 'px';
    menu.style.top = Math.max(4, py) + 'px';

    const close = () => hideContextMenu();
    const onKey = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') close();
    };
    window.setTimeout(() => {
        window.addEventListener('click', close, { capture: true, once: true });
        window.addEventListener('blur', close, { once: true });
        document.addEventListener('keydown', onKey, true);
        contextMenuCleanup = () => {
            window.removeEventListener('click', close, true);
            window.removeEventListener('blur', close);
            document.removeEventListener('keydown', onKey, true);
        };
    }, 0);
}
