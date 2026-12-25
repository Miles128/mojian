import { api, toAssetUrl, type WorkspaceInfo, type SavedNote } from './api';
import {
    state,
    activeTab,
    findTab,
    basename,
    UNTITLED_PATH,
    isUntitledTab,
    isUntitledPath,
    relativeInside,
    type Tab,
    type LayoutMode,
    type Prefs,
} from './state';
import { t, applyI18n } from './i18n';
import {
    applyTheme,
    normalizeTheme,
    nextTheme,
    themeIconSvg,
    onSystemThemeChange,
    applyPalette,
    normalizePalette,
    nextPalette,
    applyColorMode,
    normalizeColorMode,
    type ThemePref,
    type PalettePref,
    type ColorModePref,
} from './theme';
import { toast, promptInput, showChoiceDialog, showContextMenu, type ContextMenuItem } from './ui';
import { EditorController } from './editor';
import { renderPreview } from './preview';
import { resolveOpenTarget, resolveRelative } from './markdown-utils';
import { TreeView } from './tree';
import { SearchView } from './search';
import { renderTabs } from './tabs';
import {
    applyZoom,
    normalizeZoom,
    applyUiZoom,
    normalizeUiZoom,
    type ZoomLevel,
    type UiZoomLevel,
} from './zoom';
import { showSettingsDialog } from './settings';

function $<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) throw new Error('Missing element #' + id);
    return el as T;
}

const workspaceNameEl = $('workspace-name');
const treeEl = $('tree');
const searchResultsEl = $('search-results');
const searchInput = $<HTMLInputElement>('search-input');
const searchClear = $<HTMLButtonElement>('search-clear');
const tabbarEl = $('tabbar');
const panesEl = $('panes');
const editorPaneEl = $('editor-pane');
const previewEl = $('preview');
const statusSaveEl = $('status-save');
const statusFileEl = $('status-file');
const statusWordsEl = $('status-words');
const themeIconEl = $('theme-icon');
const btnSidebar = $('btn-sidebar');

if (navigator.userAgent.includes('Mac')) {
    document.documentElement.classList.add('mac');
}

let prefs: Prefs = {};
let themePref: ThemePref = 'system';
let palettePref: PalettePref = 'plain';
let colorModePref: ColorModePref = 'quiet';
let zoomPref: ZoomLevel = 'normal';
let uiZoomPref: UiZoomLevel = '100';
let prefsSaveTimer: number | undefined;
let previewTimer: number | undefined;
let treeRefreshTimer: number | undefined;
let suppressEditorChange = false;
let editor: EditorController;
let tree: TreeView;
let search: SearchView;

const autosaveTimers = new Map<string, number>();
const pendingSaves = new WeakMap<Tab, Promise<boolean>>();

function cancelPersistPrefs(): void {
    if (prefsSaveTimer) {
        window.clearTimeout(prefsSaveTimer);
        prefsSaveTimer = undefined;
    }
}

function persistPrefs(): void {
    cancelPersistPrefs();
    prefsSaveTimer = window.setTimeout(() => {
        prefsSaveTimer = undefined;
        void api.savePrefs(prefs).catch((e) => console.warn('[prefs] save failed', e));
    }, 250);
}

function recentWorkspacePaths(): string[] {
    const raw = prefs.recent_workspaces;
    return Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string' && p.length > 0) : [];
}

/** Refresh the workspace keys written only by the Rust side so a later full prefs save cannot revert them. */
async function refreshWorkspacePrefs(): Promise<void> {
    try {
        const latest = await api.getPrefs();
        prefs.last_workspace = latest.last_workspace;
        prefs.recent_workspaces = latest.recent_workspaces;
    } catch {
        // ignore; prefs are best-effort
    }
}

async function setWorkspaceAndRefresh(path: string): Promise<WorkspaceInfo> {
    cancelPersistPrefs();
    const ws = await api.setWorkspace(path);
    await refreshWorkspacePrefs();
    return ws;
}

function rememberActive(): void {
    if (!state.workspace) return;
    const map = prefs.lastFiles && typeof prefs.lastFiles === 'object' ? prefs.lastFiles : {};
    map[state.workspace.path] = state.activePath && !isUntitledPath(state.activePath) ? state.activePath : '';
    prefs.lastFiles = map;
    persistPrefs();
}

// ---------- Tabs rendering / status ----------

function refreshTabs(): void {
    renderTabs(tabbarEl, state.tabs, state.activePath, {
        onActivate: (path) => {
            if (path !== state.activePath) void activateTab(path);
        },
        onClose: (path) => void closeTab(path),
    });
}

function updateStatus(): void {
    const tab = activeTab();
    if (!tab) {
        statusSaveEl.textContent = '';
        statusSaveEl.className = 'status-item status-save';
        statusFileEl.textContent = '';
        statusWordsEl.textContent = '';
        document.title = t('app.name');
        return;
    }
    const untitled = isUntitledTab(tab);
    const unsaved = untitled || tab.dirty;
    const label = unsaved ? t('status.unsaved') : '';
    statusSaveEl.textContent = label;
    statusSaveEl.className = 'status-item status-save ' + (unsaved ? 'unsaved' : 'saved');
    statusFileEl.textContent = untitled ? t('status.untitledFile') : tab.path;
    statusFileEl.title = untitled ? '' : tab.path;
    const chars = tab.content.replace(/\s/g, '').length;
    const lines = tab.content.length === 0 ? 0 : tab.content.split('\n').length;
    statusWordsEl.textContent = t('status.stats', { chars, lines });
    document.title = (tab.dirty ? '● ' : '') + tab.name + ' · ' + t('app.name');
}

function clearEditorView(): void {
    suppressEditorChange = true;
    editor.setContent('');
    suppressEditorChange = false;
    previewEl.innerHTML = '';
    updateStatus();
}

function createUntitledNote(): void {
    const existing = state.tabs.find(isUntitledTab);
    if (existing) {
        if (state.activePath !== existing.path) void activateTab(existing.path);
        else editor.focus();
        return;
    }
    const tab: Tab = {
        path: UNTITLED_PATH,
        name: t('workspace.untitled'),
        content: '',
        savedContent: '',
        mtime: 0,
        dirty: false,
        external: false,
        saving: false,
    };
    state.tabs.push(tab);
    state.activePath = tab.path;
    suppressEditorChange = true;
    editor.setContent('');
    suppressEditorChange = false;
    refreshTabs();
    tree.setActivePath('');
    updateStatus();
    renderPreviewNow();
    window.requestAnimationFrame(() => editor.focus());
}

// ---------- Preview / layout ----------

function renderPreviewNow(): void {
    const tab = activeTab();
    if (!tab || state.layout !== 'split') return;
    const linked = !!state.workspace && !isUntitledTab(tab);
    renderPreview(previewEl, tab.content, {
        workspacePath: linked ? state.workspace!.path : '',
        noteRelPath: linked ? tab.path : '',
        onOpenNote: (rel) => {
            if (linked) void openFile(rel);
        },
        onOpenExternal: (url) => void api.openExternal(url).catch((e) => toast(String(e), 'error')),
    });
}

function schedulePreview(): void {
    if (state.layout !== 'split') return;
    if (previewTimer) window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => {
        previewTimer = undefined;
        renderPreviewNow();
    }, 120);
}

function applyLayout(mode: LayoutMode, persist = true): void {
    state.layout = mode;
    panesEl.classList.remove('layout-source', 'layout-split', 'layout-wysiwyg');
    panesEl.classList.add('layout-' + mode);
    editor.setLivePreview(mode === 'wysiwyg');
    document.querySelectorAll<HTMLButtonElement>('.layout-btn').forEach((btn) => {
        const active = btn.dataset.layout === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    });
    if (persist) {
        prefs.layout = mode;
        persistPrefs();
    }
    if (mode === 'split') renderPreviewNow();
}

// ---------- Autosave ----------

function cancelAutosave(path: string): void {
    const timer = autosaveTimers.get(path);
    if (timer) {
        window.clearTimeout(timer);
        autosaveTimers.delete(path);
    }
}

function clearAllAutosave(): void {
    for (const timer of autosaveTimers.values()) window.clearTimeout(timer);
    autosaveTimers.clear();
}

function cancelPreviewTimer(): void {
    if (previewTimer) {
        window.clearTimeout(previewTimer);
        previewTimer = undefined;
    }
}

function cancelTreeRefreshTimer(): void {
    if (treeRefreshTimer) {
        window.clearTimeout(treeRefreshTimer);
        treeRefreshTimer = undefined;
    }
}

function scheduleAutosave(tab: Tab): void {
    cancelAutosave(tab.path);
    const timer = window.setTimeout(() => {
        autosaveTimers.delete(tab.path);
        const current = findTab(tab.path);
        if (current && current.dirty) void saveTab(current);
    }, 500);
    autosaveTimers.set(tab.path, timer);
}

async function saveTab(tab: Tab, opts: { force?: boolean } = {}): Promise<boolean> {
    if (isUntitledTab(tab)) return saveUntitledTab(tab);
    if (!state.workspace) return false;
    if (!opts.force && !tab.dirty) return true;
    const pending = pendingSaves.get(tab);
    if (pending) {
        const ok = await pending;
        if (!ok) return false;
        if (!tab.dirty) return true;
        // Edits arrived while the previous write was in flight; save them too.
        return saveTab(tab, opts);
    }
    const task = runSaveTab(tab, opts);
    pendingSaves.set(tab, task);
    tab.saving = true;
    try {
        return await task;
    } finally {
        if (pendingSaves.get(tab) === task) pendingSaves.delete(tab);
        tab.saving = false;
    }
}

async function runSaveTab(tab: Tab, opts: { force?: boolean }): Promise<boolean> {
    const content = tab.path === state.activePath ? editor.getContent() : tab.content;
    try {
        const res = await api.writeNote(tab.path, content, opts.force ? null : tab.mtime);
        if (res.conflict) {
            const choice = await showChoiceDialog({
                title: t('dialog.conflictTitle'),
                message: t('dialog.conflictMessage'),
                choices: [
                    { label: t('dialog.reload'), value: 'reload' },
                    { label: t('dialog.cancel'), value: 'cancel' },
                    { label: t('dialog.overwrite'), value: 'overwrite', danger: true },
                ],
            });
            if (choice === 'overwrite') return runSaveTab(tab, { force: true });
            if (choice === 'reload') {
                await reloadTab(tab);
                return false;
            }
            // cancel: keep dirty content; next edit/save will ask again
            updateStatus();
            return false;
        }
        if (res.mtime !== null && res.mtime !== undefined) tab.mtime = res.mtime;
        tab.savedContent = content;
        if (tab.path !== state.activePath) tab.content = content;
        tab.external = false;
        const latest = tab.path === state.activePath ? editor.getContent() : tab.content;
        const wasDirty = tab.dirty;
        tab.dirty = latest !== tab.savedContent;
        if (wasDirty !== tab.dirty) refreshTabs();
        if (tab.dirty) {
            scheduleAutosave(tab);
            if (tab.path === state.activePath) schedulePreview();
        }
        if (tab.path === state.activePath) updateStatus();
        return true;
    } catch (e) {
        toast(t('toast.saveFailed') + ': ' + String(e), 'error');
        return false;
    }
}

/** Save until no newer edits remain (used before closing/switching away). */
async function saveTabAndSettle(tab: Tab, opts: { force?: boolean } = {}): Promise<boolean> {
    let ok = await saveTab(tab, opts);
    while (ok && tab.dirty) {
        ok = await saveTab(tab, { force: false });
    }
    return ok;
}

async function promptUntitledSave(): Promise<'save' | 'discard' | 'cancel'> {
    const choice = await showChoiceDialog({
        title: t('dialog.untitledTitle'),
        message: t('dialog.untitledMessage'),
        choices: [
            { label: t('dialog.cancel'), value: 'cancel' },
            { label: t('dialog.discard'), value: 'discard', danger: true },
            { label: t('dialog.save'), value: 'save', primary: true },
        ],
    });
    if (choice === 'save' || choice === 'discard') return choice;
    return 'cancel';
}

async function saveUntitledTab(tab: Tab): Promise<boolean> {
    if (!isUntitledTab(tab)) return false;
    const pending = pendingSaves.get(tab);
    if (pending) return pending;
    const task = runSaveUntitledTab(tab);
    pendingSaves.set(tab, task);
    tab.saving = true;
    try {
        return await task;
    } finally {
        if (pendingSaves.get(tab) === task) pendingSaves.delete(tab);
        tab.saving = false;
    }
}

async function runSaveUntitledTab(tab: Tab): Promise<boolean> {
    const content = tab.path === state.activePath ? editor.getContent() : tab.content;
    let saved: SavedNote | null;
    try {
        saved = await api.saveUntitledNote(content);
    } catch (e) {
        toast(t('toast.saveFailed') + ': ' + String(e), 'error');
        return false;
    }
    if (!saved) return false;
    let adopted = false;
    try {
        adopted = await adoptSavedNote(tab, saved, content);
    } catch (e) {
        toast(t('toast.saveFailed') + ': ' + String(e), 'error');
        return false;
    }
    if (!adopted) return false;
    toast(t('toast.savedAs', { name: saved.name }), 'success');
    return true;
}

async function adoptSavedNote(tab: Tab, saved: SavedNote, content: string): Promise<boolean> {
    const oldPath = tab.path;
    const rel = state.workspace ? relativeInside(state.workspace.path, saved.path) : null;

    if (rel !== null) {
        const newPath = rel;
        const duplicate = state.tabs.find((t) => t !== tab && t.path === newPath);
        if (duplicate) {
            if (duplicate.dirty && duplicate.content !== content) {
                toast(t('toast.saveTargetDirty', { name: saved.name }), 'error');
                return false;
            }
            state.tabs = state.tabs.filter((t) => t !== duplicate);
        }
        const wasActive = state.activePath === oldPath;
        const duplicateWasActive = !wasActive && state.activePath === newPath;
        if (oldPath !== newPath) {
            cancelAutosave(oldPath);
            if (wasActive) state.activePath = newPath;
            tab.path = newPath;
            tab.name = basename(newPath);
        }
        tab.savedContent = content;
        if (!wasActive) tab.content = content;
        tab.mtime = saved.mtime;
        tab.external = false;
        const latest = wasActive ? editor.getContent() : content;
        tab.dirty = latest !== tab.savedContent;
        if (tab.dirty && wasActive) scheduleAutosave(tab);
        if (duplicateWasActive) {
            suppressEditorChange = true;
            editor.setContent(content);
            suppressEditorChange = false;
        }
        await tree.refresh();
        tree.setActivePath(state.activePath || '');
        refreshTabs();
        updateStatus();
        renderPreviewNow();
        rememberActive();
        return true;
    }

    // Saved outside the current workspace: flush other tabs before adopting
    // the saved file's directory as the new workspace.
    if (!(await flushTabs(tab))) {
        toast(t('toast.savedNotSwitched', { name: saved.name }), 'info');
        return false;
    }
    const ws = await setWorkspaceAndRefresh(saved.dir);
    clearAllAutosave();
    cancelPreviewTimer();
    cancelTreeRefreshTimer();
    state.workspace = ws;
    state.tabs = [];
    state.activePath = null;
    workspaceNameEl.textContent = ws.name;
    workspaceNameEl.title = ws.path;
    tree.reset();
    search.clear();
    state.tabs.push(tab);
    tab.path = saved.name;
    tab.name = saved.name;
    tab.content = content;
    tab.savedContent = content;
    tab.mtime = saved.mtime;
    tab.dirty = false;
    tab.external = false;
    state.activePath = saved.name;
    suppressEditorChange = true;
    editor.setContent(content);
    suppressEditorChange = false;
    await tree.loadRoot();
    tree.setActivePath(saved.name);
    refreshTabs();
    updateStatus();
    renderPreviewNow();
    rememberActive();
    editor.focus();
    return true;
}

async function reloadTab(tab: Tab): Promise<void> {
    try {
        const note = await api.readNote(tab.path);
        tab.content = note.content;
        tab.savedContent = note.content;
        tab.mtime = note.mtime;
        tab.dirty = false;
        tab.external = false;
        if (tab.path === state.activePath) {
            suppressEditorChange = true;
            editor.setContent(note.content);
            suppressEditorChange = false;
            renderPreviewNow();
        }
        refreshTabs();
        updateStatus();
    } catch (e) {
        toast(String(e), 'error');
    }
}

// ---------- Opening / activating / closing ----------

async function openFile(rel: string, line?: number, opts: { silent?: boolean } = {}): Promise<boolean> {
    if (!state.workspace) return false;
    let tab = findTab(rel);
    if (!tab) {
        try {
            const note = await api.readNote(rel);
            // Another openFile call may have opened the same note while awaiting.
            tab = findTab(rel) || findTab(note.path);
            if (!tab) {
                tab = {
                    path: note.path,
                    name: basename(note.path),
                    content: note.content,
                    savedContent: note.content,
                    mtime: note.mtime,
                    dirty: false,
                    external: false,
                    saving: false,
                };
                state.tabs.push(tab);
            }
        } catch (e) {
            if (!opts.silent) toast(String(e), 'error');
            return false;
        }
    }
    await activateTab(tab.path, line);
    return true;
}

async function activateTab(path: string, line?: number): Promise<void> {
    const prev = activeTab();
    if (prev && prev.path !== path) {
        cancelAutosave(prev.path);
        if (prev.dirty && !isUntitledTab(prev)) void saveTab(prev);
    }
    const tab = findTab(path);
    if (!tab) return;
    state.activePath = path;
    suppressEditorChange = true;
    editor.setContent(tab.content);
    suppressEditorChange = false;
    renderPreviewNow();
    refreshTabs();
    tree.setActivePath(path);
    updateStatus();
    rememberActive();
    if (line && line > 1) {
        window.requestAnimationFrame(() => editor.gotoLine(line));
    } else {
        editor.focus();
    }
}

async function closeTabsUnder(rel: string, removeWithoutSave: boolean): Promise<void> {
    const prefix = rel + '/';
    const affected = state.tabs.filter((t) => t.path === rel || t.path.startsWith(prefix));
    for (const tab of affected) cancelAutosave(tab.path);
    if (!removeWithoutSave) {
        for (const tab of affected) {
            if (tab.dirty && !(await saveTabAndSettle(tab)) && tab.dirty) return;
        }
    }
    state.tabs = state.tabs.filter((t) => !(t.path === rel || t.path.startsWith(prefix)));
    if (state.activePath && (state.activePath === rel || state.activePath.startsWith(prefix))) {
        const next = state.tabs[state.tabs.length - 1];
        state.activePath = null;
        if (next) {
            void activateTab(next.path);
        } else {
            clearEditorView();
            refreshTabs();
            tree.setActivePath('');
            rememberActive();
        }
    }
    refreshTabs();
    updateStatus();
}

async function closeTab(path: string): Promise<void> {
    const tab = findTab(path);
    if (!tab) return;
    cancelAutosave(path);
    if (tab.dirty) {
        if (isUntitledTab(tab)) {
            const choice = await promptUntitledSave();
            if (choice === 'cancel') return;
            if (choice === 'save' && !(await saveUntitledTab(tab))) return;
        } else if (!(await saveTabAndSettle(tab)) && tab.dirty) {
            return;
        }
    }
    const idx = state.tabs.indexOf(tab);
    if (idx < 0) return;
    state.tabs.splice(idx, 1);
    if (state.activePath === tab.path) {
        const next = state.tabs[idx] || state.tabs[idx - 1];
        state.activePath = null;
        if (next) {
            void activateTab(next.path);
            return;
        }
        clearEditorView();
        tree.setActivePath('');
        rememberActive();
    }
    refreshTabs();
    updateStatus();
}

/** Save every dirty tab (optionally skipping one) before workspace switches/window close. */
async function flushTabs(skip?: Tab): Promise<boolean> {
    for (const tab of [...state.tabs]) {
        if (tab === skip || isUntitledTab(tab)) continue;
        cancelAutosave(tab.path);
        if (!tab.dirty) continue;
        if (!(await saveTabAndSettle(tab)) && tab.dirty) return false;
    }
    for (const tab of [...state.tabs]) {
        if (tab === skip || !isUntitledTab(tab)) continue;
        cancelAutosave(tab.path);
        if (!tab.dirty) continue;
        const choice = await promptUntitledSave();
        if (choice === 'cancel') return false;
        if (choice === 'save' && !(await saveUntitledTab(tab))) return false;
    }
    return true;
}

async function flushAllTabs(): Promise<boolean> {
    return flushTabs();
}

// ---------- Workspace ----------

async function switchWorkspace(path: string): Promise<void> {
    if (state.workspace?.path === path) return;
    if (state.tabs.length > 0 && !(await flushAllTabs())) return;
    try {
        const ws = await setWorkspaceAndRefresh(path);
        await enterWorkspace(ws);
    } catch (e) {
        toast(String(e), 'error');
    }
}

async function openWorkspaceFlow(): Promise<void> {
    const path = await api.pickWorkspace().catch(() => null);
    if (!path) return;
    await switchWorkspace(path);
}

function openWorkspaceMenu(ev: MouseEvent): void {
    const btn = ev.currentTarget as HTMLElement;
    const rect = btn.getBoundingClientRect();
    const items: ContextMenuItem[] = [];
    const current = state.workspace?.path;
    const recent = recentWorkspacePaths();
    if (recent.length > 0) {
        for (const path of recent) {
            const isCurrent = path === current;
            items.push({
                label: (isCurrent ? '✓ ' : '') + basename(path) + ' · ' + path,
                action: isCurrent ? undefined : () => void switchWorkspace(path),
            });
        }
        items.push({ separator: true });
    }
    items.push({ label: t('workspace.openOther'), action: () => void openWorkspaceFlow() });
    showContextMenu(rect.left, rect.bottom + 4, items);
}

async function enterWorkspace(ws: WorkspaceInfo): Promise<void> {
    clearAllAutosave();
    cancelPreviewTimer();
    cancelTreeRefreshTimer();
    state.workspace = ws;
    state.tabs = [];
    state.activePath = null;
    workspaceNameEl.textContent = ws.name;
    workspaceNameEl.title = ws.path;
    document.title = t('app.name');
    tree.reset();
    search.clear();
    clearEditorView();
    refreshTabs();
    await tree.loadRoot();
    const lastFiles = prefs.lastFiles && typeof prefs.lastFiles === 'object' ? prefs.lastFiles : {};
    const last = lastFiles[ws.path];
    let opened = false;
    if (typeof last === 'string' && last) {
        opened = await openFile(last, undefined, { silent: true });
    }
    if (!opened) createUntitledNote();
    rememberActive();
}

// ---------- Watcher events ----------

function scheduleTreeRefresh(): void {
    if (treeRefreshTimer) window.clearTimeout(treeRefreshTimer);
    treeRefreshTimer = window.setTimeout(() => {
        treeRefreshTimer = undefined;
        void tree.refresh();
    }, 160);
}

async function handleFsEvents(paths: string[]): Promise<void> {
    if (!state.workspace) return;
    scheduleTreeRefresh();
    for (const p of paths) {
        const tab = findTab(p);
        if (!tab) continue;
        try {
            const note = await api.readNote(p);
            if (note.content === tab.savedContent) {
                if (!tab.dirty) tab.mtime = note.mtime;
                continue;
            }
            if (tab.dirty) {
                if (note.content !== tab.content && !tab.external) {
                    tab.external = true;
                    toast(t('toast.externalChanged'), 'info', 3200);
                }
            } else {
                tab.content = note.content;
                tab.savedContent = note.content;
                tab.mtime = note.mtime;
                tab.external = false;
                if (tab.path === state.activePath) {
                    suppressEditorChange = true;
                    editor.setContent(note.content);
                    suppressEditorChange = false;
                    renderPreviewNow();
                }
                updateStatus();
                refreshTabs();
            }
        } catch {
            // File removed or unreadable; tree refresh reflects the change.
        }
    }
}

// ---------- Toolbar actions ----------

async function createNoteFromToolbar(): Promise<void> {
    if (!state.workspace) {
        createUntitledNote();
        return;
    }
    await tree.createNoteIn(tree.getTargetDir());
}

async function createFolderFromToolbar(): Promise<void> {
    if (!state.workspace) {
        toast(t('toast.needWorkspace'));
        return;
    }
    await tree.createFolderIn(tree.getTargetDir());
}

function applyThemePref(pref: ThemePref, persist = true): void {
    themePref = pref;
    applyTheme(pref);
    themeIconEl.innerHTML = themeIconSvg(pref);
    if (persist) {
        prefs.theme = pref;
        persistPrefs();
    }
}

function cycleTheme(): void {
    applyThemePref(nextTheme(themePref));
}

function applyPalettePref(pref: PalettePref, persist = true): void {
    palettePref = pref;
    applyPalette(pref);
    if (persist) {
        prefs.palette = pref;
        persistPrefs();
    }
}

function cyclePalette(): void {
    applyPalettePref(nextPalette(palettePref));
}

function applyColorModePref(mode: ColorModePref, persist = true): void {
    colorModePref = mode;
    applyColorMode(mode);
    if (persist) {
        prefs.colorMode = mode;
        persistPrefs();
    }
}

function applyZoomPref(level: ZoomLevel, persist = true): void {
    zoomPref = level;
    applyZoom(level);
    if (persist) {
        prefs.zoom = level;
        persistPrefs();
    }
}

function applyUiZoomPref(level: UiZoomLevel, persist = true): void {
    uiZoomPref = level;
    applyUiZoom(level);
    if (persist) {
        prefs.uiZoom = level;
        persistPrefs();
    }
}

function openSettings(): void {
    showSettingsDialog(
        {
            uiZoom: uiZoomPref,
            textZoom: zoomPref,
            theme: themePref,
            palette: palettePref,
            colorMode: colorModePref,
        },
        {
            onUiZoom: (level) => applyUiZoomPref(level),
            onTextZoom: (level) => applyZoomPref(level),
            onTheme: (pref) => applyThemePref(pref),
            onPalette: (pref) => applyPalettePref(pref),
            onColorMode: (mode) => applyColorModePref(mode),
        }
    );
}

function applySidebar(hidden: boolean, persist = true): void {
    document.body.classList.toggle('sidebar-hidden', hidden);
    btnSidebar.classList.toggle('is-collapsed', hidden);
    if (persist) {
        prefs.sidebarHidden = hidden;
        persistPrefs();
    }
}

function toggleSidebar(): void {
    applySidebar(!document.body.classList.contains('sidebar-hidden'));
}

function bindButtons(): void {
    $('btn-open-workspace').addEventListener('click', openWorkspaceMenu);
    $('btn-new-note').addEventListener('click', () => void createNoteFromToolbar());
    $('btn-new-folder').addEventListener('click', () => void createFolderFromToolbar());
    $('btn-refresh').addEventListener('click', () => void tree.refresh());
    $('btn-theme').addEventListener('click', cycleTheme);
    $('btn-palette').addEventListener('click', cyclePalette);
    $('btn-settings').addEventListener('click', openSettings);
    btnSidebar.addEventListener('click', toggleSidebar);
    document.querySelectorAll<HTMLButtonElement>('.layout-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.layout as LayoutMode;
            applyLayout(mode);
            editor.focus();
        });
    });
    window.addEventListener('blur', () => {
        const tab = activeTab();
        if (tab && tab.dirty && !isUntitledTab(tab)) void saveTab(tab);
    });
    window.addEventListener('keydown', (ev) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key === '\\') {
            ev.preventDefault();
            toggleSidebar();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            const tab = activeTab();
            if (tab && tab.dirty && !isUntitledTab(tab)) void saveTab(tab);
        }
    });
    onSystemThemeChange(() => {
        if (themePref === 'system') applyTheme('system');
    });
}

function initEditor(): void {
    editor = new EditorController(editorPaneEl, {
        onChange: (value) => {
            if (suppressEditorChange) return;
            const tab = activeTab();
            if (!tab) return;
            const wasDirty = tab.dirty;
            tab.content = value;
            tab.dirty = value !== tab.savedContent;
            if (wasDirty !== tab.dirty) refreshTabs();
            if (!isUntitledTab(tab)) scheduleAutosave(tab);
            schedulePreview();
            updateStatus();
        },
        onSave: () => {
            const tab = activeTab();
            if (!tab) return;
            cancelAutosave(tab.path);
            if (isUntitledTab(tab)) void saveUntitledTab(tab);
            else void saveTab(tab);
        },
        resolveImage: (src) => {
            const tab = activeTab();
            if (!tab) return null;
            if (/^(https?:|data:|asset:)/i.test(src)) return src;
            if (!state.workspace || isUntitledTab(tab)) return null;
            const rel = resolveRelative(tab.path, src);
            if (!rel || /^[a-zA-Z][\w+.-]*:/.test(rel)) return null;
            return toAssetUrl(state.workspace.path.replace(/\/$/, '') + '/' + rel);
        },
        onOpenLink: (href) => {
            const tab = activeTab();
            if (!tab) return;
            const target = resolveOpenTarget(tab.path, href);
            if (!target) return;
            if (target.kind === 'external') {
                void api.openExternal(target.url).catch((e) => toast(String(e), 'error'));
            } else if (!isUntitledTab(tab)) {
                void openFile(target.rel);
            }
        },
    });
}

async function bindWindowClose(): Promise<void> {
    const win = window.__TAURI__?.window?.getCurrentWindow?.();
    if (!win) return;
    let prompting = false;
    try {
        await win.onCloseRequested(async (event) => {
            if (prompting) {
                event.preventDefault();
                return;
            }
            prompting = true;
            try {
                if (!(await flushAllTabs())) event.preventDefault();
            } catch (e) {
                toast(String(e), 'error');
                event.preventDefault();
            } finally {
                prompting = false;
            }
        });
    } catch (e) {
        console.warn('[window] close handler registration failed', e);
    }
}

async function init(): Promise<void> {
    try {
        prefs = (await api.getPrefs()) || {};
    } catch {
        prefs = {};
    }

    applyI18n();

    applyThemePref(normalizeTheme(prefs.theme), false);
    applyPalettePref(normalizePalette(prefs.palette), false);
    applyColorModePref(normalizeColorMode(prefs.colorMode), false);
    applyZoomPref(normalizeZoom(prefs.zoom), false);
    applyUiZoomPref(normalizeUiZoom(prefs.uiZoom), false);
    applySidebar(prefs.sidebarHidden === true, false);

    initEditor();
    tree = new TreeView(treeEl, {
        onOpenFile: (rel) => void openFile(rel),
        onRenamed: (oldRel, entry) => {
            const prefix = oldRel + '/';
            for (const tab of state.tabs) {
                let nextPath: string | null = null;
                if (tab.path === oldRel) nextPath = entry.rel_path;
                else if (tab.path.startsWith(prefix)) {
                    nextPath = entry.rel_path + tab.path.slice(oldRel.length);
                }
                if (!nextPath || nextPath === tab.path) continue;
                cancelAutosave(tab.path);
                tab.path = nextPath;
                tab.name = basename(nextPath);
                if (tab.dirty && !isUntitledTab(tab)) scheduleAutosave(tab);
            }
            let activeChanged = false;
            if (state.activePath === oldRel) {
                state.activePath = entry.rel_path;
                activeChanged = true;
            } else if (state.activePath && state.activePath.startsWith(prefix)) {
                state.activePath = entry.rel_path + state.activePath.slice(oldRel.length);
                activeChanged = true;
            }
            if (activeChanged) {
                rememberActive();
                renderPreviewNow();
            }
            refreshTabs();
            updateStatus();
            tree.setActivePath(state.activePath || '');
        },
        onDeleted: (rel) => void closeTabsUnder(rel, true),
    });
    search = new SearchView(
        { input: searchInput, clearBtn: searchClear, resultsEl: searchResultsEl, treeEl },
        (path, line) => void openFile(path, line ?? undefined)
    );
    bindButtons();

    const savedLayout = prefs.layout as string | undefined;
    const initialLayout: LayoutMode =
        savedLayout === 'source' || savedLayout === 'split' || savedLayout === 'wysiwyg'
            ? savedLayout
            : savedLayout === 'preview'
              ? 'wysiwyg'
              : 'split';
    applyLayout(initialLayout, false);

    void api
        .listen<string[]>('workspace-changed', (paths) => {
            void handleFsEvents(paths);
        })
        .catch((e) => console.warn('[watcher] listen failed', e));
    await bindWindowClose();

    const ws = await api.getWorkspace().catch(() => null);
    if (ws) {
        await enterWorkspace(ws);
    } else {
        tree.reset();
        search.clear();
        refreshTabs();
        createUntitledNote();
    }
}

void init();
