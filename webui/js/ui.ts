import { t } from './i18n';

export function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    text?: string
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function toast(message: string, type: 'info' | 'success' | 'error' = 'info', duration = 2400): void {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const node = el('div', 'toast ' + type, message);
    container.appendChild(node);
    window.setTimeout(() => {
        node.style.transition = 'opacity 0.2s ease';
        node.style.opacity = '0';
        window.setTimeout(() => node.remove(), 220);
    }, duration);
}

export function toastError(err: unknown): void {
    toast(String(err), 'error');
}

export interface DialogChoice {
    label: string;
    value: string;
    primary?: boolean;
    danger?: boolean;
}

function modalActions(modal: HTMLElement): HTMLElement {
    const actions = el('div', 'modal-actions');
    modal.appendChild(actions);
    return actions;
}

/**
 * Create a modal overlay and resolve when finished. `build` populates the
 * modal and returns the value produced by pressing Enter.
 */
function openDialog<T>(
    titleText: string,
    message: string | undefined,
    build: (modal: HTMLElement, finish: (value: T | null) => void) => () => T | null
): Promise<T | null> {
    const root = document.getElementById('modal-root');
    if (!root) return Promise.resolve(null);
    const overlay = el('div', 'modal-overlay');
    const modal = el('div', 'modal');
    modal.appendChild(el('h3', 'modal-title', titleText));
    if (message) modal.appendChild(el('p', 'modal-message', message));
    overlay.appendChild(modal);
    root.appendChild(overlay);

    return new Promise((resolve) => {
        let settled = false;
        let enterValue: () => T | null = () => null;
        function finish(value: T | null): void {
            if (settled) return;
            settled = true;
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            resolve(value);
        }
        function onKey(ev: KeyboardEvent): void {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                finish(null);
            } else if (ev.key === 'Enter' && !ev.isComposing) {
                ev.preventDefault();
                finish(enterValue());
            }
        }
        enterValue = build(modal, finish);
        document.addEventListener('keydown', onKey, true);
        overlay.addEventListener('mousedown', (ev) => {
            if (ev.target === overlay) finish(null);
        });
    });
}

export function promptInput(opts: {
    title: string;
    message?: string;
    value?: string;
    placeholder?: string;
    confirmLabel?: string;
}): Promise<string | null> {
    return openDialog<string>(opts.title, opts.message, (modal, finish) => {
        const inputEl = el('input', 'modal-input');
        inputEl.type = 'text';
        inputEl.autocomplete = 'off';
        inputEl.spellcheck = false;
        inputEl.value = opts.value || '';
        if (opts.placeholder) inputEl.placeholder = opts.placeholder;
        modal.appendChild(inputEl);

        const actions = modalActions(modal);
        const cancelBtn = el('button', 'btn', t('dialog.cancel'));
        cancelBtn.addEventListener('click', () => finish(null));
        const confirmBtn = el('button', 'btn btn-primary', opts.confirmLabel || t('dialog.confirm'));
        confirmBtn.addEventListener('click', () => finish(inputEl.value));
        actions.append(cancelBtn, confirmBtn);

        inputEl.focus();
        const dot = inputEl.value.lastIndexOf('.');
        if (dot > 0) inputEl.setSelectionRange(0, dot);
        else inputEl.select();
        return () => inputEl.value;
    });
}

export interface ChoiceOptions {
    title: string;
    message?: string;
    choices: DialogChoice[];
}

export function showChoiceDialog(opts: ChoiceOptions): Promise<string | null> {
    return openDialog<string>(opts.title, opts.message, (modal, finish) => {
        const actions = modalActions(modal);
        for (const choice of opts.choices) {
            const className = 'btn' + (choice.primary ? ' btn-primary' : '') + (choice.danger ? ' btn-danger' : '');
            const btn = el('button', className, choice.label);
            btn.addEventListener('click', () => finish(choice.value));
            actions.appendChild(btn);
        }
        const focusBtn =
            modal.querySelector<HTMLButtonElement>('.btn-primary') ||
            modal.querySelector<HTMLButtonElement>('.btn');
        focusBtn?.focus();
        const primary = opts.choices.find((c) => c.primary) || opts.choices[opts.choices.length - 1];
        return () => (primary ? primary.value : null);
    });
}

export interface ContextMenuItem {
    label?: string;
    danger?: boolean;
    separator?: boolean;
    action?: () => void;
}

let contextMenuController: AbortController | null = null;

function hideContextMenu(): void {
    document.getElementById('context-menu')?.classList.add('hidden');
    contextMenuController?.abort();
    contextMenuController = null;
}

export function showContextMenu(x: number, y: number, items: ContextMenuItem[]): void {
    hideContextMenu();
    const menu = document.getElementById('context-menu');
    if (!menu) return;
    menu.innerHTML = '';
    for (const item of items) {
        if (item.separator) {
            menu.appendChild(el('hr'));
            continue;
        }
        const btn = el('button', item.danger ? 'danger' : '', item.label || '');
        btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            hideContextMenu();
            item.action?.();
        });
        menu.appendChild(btn);
    }
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 8)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 8)) + 'px';

    const controller = new AbortController();
    contextMenuController = controller;
    window.setTimeout(() => {
        if (contextMenuController !== controller) return;
        const close = () => hideContextMenu();
        const signal = controller.signal;
        window.addEventListener('click', close, { capture: true, once: true, signal });
        window.addEventListener('blur', close, { once: true, signal });
        document.addEventListener('keydown', (ev) => ev.key === 'Escape' && close(), { capture: true, signal });
    }, 0);
}
