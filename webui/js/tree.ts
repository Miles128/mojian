import { api, type Entry } from './api';
import { state, dirname } from './state';
import { t } from './i18n';
import { toast, promptInput, showChoiceDialog, showContextMenu, type ContextMenuItem } from './ui';

export interface TreeCallbacks {
    onOpenFile(rel: string): void;
    onRenamed(oldRel: string, entry: Entry): void;
    onDeleted(rel: string): void;
}

const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

export class TreeView {
    private container: HTMLElement;
    private cb: TreeCallbacks;
    private expanded = new Set<string>();
    private children = new Map<string, Entry[]>();
    private selected: Entry | null = null;
    private generation = 0;

    constructor(container: HTMLElement, callbacks: TreeCallbacks) {
        this.container = container;
        this.cb = callbacks;
    }

    reset(): void {
        this.generation++;
        this.expanded.clear();
        this.children.clear();
        this.selected = null;
        this.render();
    }

    async loadRoot(): Promise<void> {
        await this.refresh();
    }

    async refresh(): Promise<void> {
        const seq = ++this.generation;
        if (!state.workspace) {
            this.children.clear();
            this.render();
            return;
        }
        let rootEntries: Entry[];
        try {
            rootEntries = await api.listDir(null);
        } catch {
            rootEntries = [];
        }
        if (seq !== this.generation) return;
        this.children.clear();
        this.children.set('', rootEntries);
        const dirs = Array.from(this.expanded);
        await Promise.all(
            dirs.map(async (dir) => {
                try {
                    const entries = await api.listDir(dir);
                    if (seq !== this.generation) return;
                    this.children.set(dir, entries);
                } catch {
                    if (seq === this.generation) this.expanded.delete(dir);
                }
            })
        );
        if (seq !== this.generation) return;
        if (this.selected) {
            const stillThere = this.allKnownEntries().some((e) => e.rel_path === this.selected!.rel_path);
            if (!stillThere) this.selected = null;
        }
        this.render();
    }

    private allKnownEntries(): Entry[] {
        const out: Entry[] = [];
        for (const list of this.children.values()) out.push(...list);
        return out;
    }

    getTargetDir(): string {
        if (!this.selected) return '';
        return this.selected.is_dir ? this.selected.rel_path : dirname(this.selected.rel_path);
    }

    setActivePath(rel: string): void {
        this.container.querySelectorAll<HTMLElement>('.tree-item').forEach((row) => {
            row.classList.toggle('active', row.dataset.path === rel);
        });
    }

    private updateSelectionDom(): void {
        const selectedPath = this.selected?.rel_path;
        this.container.querySelectorAll<HTMLElement>('.tree-item').forEach((row) => {
            row.classList.toggle('selected', row.dataset.path === selectedPath);
        });
    }

    private render(): void {
        this.container.innerHTML = '';
        if (!state.workspace) {
            const empty = document.createElement('div');
            empty.className = 'tree-empty';
            empty.textContent = t('sidebar.noWorkspace');
            this.container.appendChild(empty);
            return;
        }
        const rootEntries = this.children.get('') || [];
        if (rootEntries.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'tree-empty';
            empty.textContent = t('sidebar.empty');
            this.container.appendChild(empty);
            return;
        }
        const frag = document.createDocumentFragment();
        this.renderEntries(rootEntries, 0, frag);
        this.container.appendChild(frag);
    }

    private renderEntries(entries: Entry[], depth: number, parent: HTMLElement | DocumentFragment): void {
        for (const entry of entries) {
            const row = document.createElement('div');
            row.className = 'tree-item';
            row.dataset.path = entry.rel_path;
            row.dataset.dir = entry.is_dir ? '1' : '0';
            row.title = entry.rel_path;
            if (depth > 0) row.style.paddingLeft = 10 + depth * 16 + 'px';
            if (entry.is_dir && this.expanded.has(entry.rel_path)) row.classList.add('open');
            if (state.activePath === entry.rel_path) row.classList.add('active');
            if (this.selected?.rel_path === entry.rel_path) row.classList.add('selected');

            const chev = document.createElement('span');
            chev.className = 'chev' + (entry.is_dir && this.expanded.has(entry.rel_path) ? ' open' : '');
            chev.innerHTML = entry.is_dir ? CHEVRON : '';
            row.appendChild(chev);

            const label = document.createElement('span');
            label.className = 'label';
            label.textContent = entry.name;
            row.appendChild(label);

            row.addEventListener('click', () => {
                this.selected = entry;
                this.updateSelectionDom();
                if (entry.is_dir) {
                    void this.toggleDir(entry);
                } else {
                    this.cb.onOpenFile(entry.rel_path);
                }
            });
            row.addEventListener('contextmenu', (ev) => {
                ev.preventDefault();
                this.selected = entry;
                this.updateSelectionDom();
                this.showMenu(ev.clientX, ev.clientY, entry);
            });

            parent.appendChild(row);

            if (entry.is_dir && this.expanded.has(entry.rel_path)) {
                const kids = this.children.get(entry.rel_path);
                if (kids) this.renderEntries(kids, depth + 1, parent);
            }
        }
    }

    private async toggleDir(entry: Entry): Promise<void> {
        const rel = entry.rel_path;
        if (this.expanded.has(rel)) {
            this.expanded.delete(rel);
            this.render();
            return;
        }
        const seq = this.generation;
        this.expanded.add(rel);
        if (!this.children.has(rel)) {
            try {
                const entries = await api.listDir(rel);
                if (seq !== this.generation) return;
                this.children.set(rel, entries);
            } catch {
                if (seq === this.generation) this.expanded.delete(rel);
            }
        }
        if (seq === this.generation) this.render();
    }

    private showMenu(x: number, y: number, entry: Entry): void {
        const items: ContextMenuItem[] = [];
        if (entry.is_dir) {
            items.push({
                label: t('menu.newNote'),
                action: () => {
                    void this.createNoteIn(entry.rel_path);
                },
            });
            items.push({
                label: t('menu.newFolder'),
                action: () => {
                    void this.createFolderIn(entry.rel_path);
                },
            });
        }
        items.push({
            label: t('menu.rename'),
            action: () => {
                void this.renameEntry(entry);
            },
        });
        items.push({
            label: t('menu.reveal'),
            action: () => {
                api.openInFinder(entry.rel_path).catch((e) => toast(String(e), 'error'));
            },
        });
        items.push({
            label: t('menu.delete'),
            danger: true,
            action: () => {
                void this.deleteEntry(entry);
            },
        });
        showContextMenu(x, y, items);
    }

    async createNoteIn(parent: string, initialName = ''): Promise<void> {
        const name = await promptInput({
            title: t('dialog.newNoteTitle'),
            value: initialName,
            placeholder: t('workspace.untitled'),
            confirmLabel: t('dialog.create'),
        });
        if (name === null) return;
        const trimmed = name.trim() || t('workspace.untitled');
        try {
            const entry = await api.createNote(parent, trimmed);
            if (parent && !this.expanded.has(parent)) this.expanded.add(parent);
            await this.refresh();
            this.cb.onOpenFile(entry.rel_path);
        } catch (e) {
            toast(t('toast.createFailed') + ': ' + String(e), 'error');
        }
    }

    async createFolderIn(parent: string): Promise<void> {
        const name = await promptInput({
            title: t('dialog.newFolderTitle'),
            placeholder: t('sidebar.folder'),
            confirmLabel: t('dialog.create'),
        });
        if (name === null) return;
        const trimmed = name.trim();
        if (!trimmed) return;
        try {
            await api.createFolder(parent, trimmed);
            if (parent) this.expanded.add(parent);
            await this.refresh();
        } catch (e) {
            toast(t('toast.createFailed') + ': ' + String(e), 'error');
        }
    }

    private async renameEntry(entry: Entry): Promise<void> {
        const name = await promptInput({
            title: t('dialog.renameTitle'),
            value: entry.name,
        });
        if (name === null) return;
        const trimmed = name.trim();
        if (!trimmed || trimmed === entry.name) return;
        try {
            const updated = await api.renamePath(entry.rel_path, trimmed);
            const oldRel = entry.rel_path;
            if (this.expanded.has(oldRel)) {
                const prefix = oldRel + '/';
                const moved: string[] = [];
                for (const d of this.expanded) {
                    if (d === oldRel) moved.push(d);
                    else if (d.startsWith(prefix)) moved.push(d);
                }
                for (const d of moved) {
                    this.expanded.delete(d);
                    const newDir = d === oldRel ? updated.rel_path : updated.rel_path + d.slice(oldRel.length);
                    this.expanded.add(newDir);
                    const cached = this.children.get(d);
                    if (cached) {
                        this.children.delete(d);
                        this.children.set(
                            newDir,
                            cached.map((c) => ({
                                ...c,
                                rel_path: newDir + c.rel_path.slice(d.length),
                            }))
                        );
                    }
                }
            }
            if (this.selected) {
                const sp = this.selected.rel_path;
                if (sp === oldRel) {
                    this.selected = updated;
                } else if (sp.startsWith(oldRel + '/')) {
                    this.selected = {
                        ...this.selected,
                        rel_path: updated.rel_path + sp.slice(oldRel.length),
                    };
                }
            }
            await this.refresh();
            this.cb.onRenamed(oldRel, updated);
        } catch (e) {
            toast(t('toast.renameFailed') + ': ' + String(e), 'error');
        }
    }

    private async deleteEntry(entry: Entry): Promise<void> {
        const choice = await showChoiceDialog({
            title: t('dialog.deleteTitle'),
            message: t('dialog.deleteMessage', { name: entry.name }),
            choices: [
                { label: t('dialog.cancel'), value: 'cancel' },
                { label: t('dialog.delete'), value: 'delete', danger: true },
            ],
        });
        if (choice !== 'delete') return;
        try {
            await api.trashPath(entry.rel_path);
            const rel = entry.rel_path;
            for (const d of Array.from(this.expanded)) {
                if (d === rel || d.startsWith(rel + '/')) this.expanded.delete(d);
            }
            if (this.selected && (this.selected.rel_path === rel || this.selected.rel_path.startsWith(rel + '/'))) {
                this.selected = null;
            }
            await this.refresh();
            this.cb.onDeleted(rel);
        } catch (e) {
            toast(t('toast.deleteFailed') + ': ' + String(e), 'error');
        }
    }
}
