import { api, toAssetUrl, type WorkspaceInfo, type SavedNote } from './api';
import {
    state,
    activeTab,
    findTab,
    basename,
    UNTITLED_PATH,
    isUntitledTab,
    isUntitledPath,
    isUnderPath,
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
import { toast, toastError, showChoiceDialog, showContextMenu, type ContextMenuItem } from './ui';
import { EditorController } from './editor';
import { renderPreview } from './preview';
import { resolveOpenTarget, resolveRelative } from './markdown-utils';
import { TreeView } from './tree';
import { SearchView } from './search';
import { renderTabs } from './tabs';
import {
    applyZoom,
    normalizeZoom,
    nextZoom,
    zoomFontPx,
    zoomIconSvg,
    ZOOM_PERCENT,
    applyUiZoom,
    normalizeUiZoom,
    type ZoomLevel,
    type UiZoomLevel,
} from './zoom';
import { showSettingsDialog } from './settings';
import {
    applyNoteWidth,
    normalizeNoteWidth,
    nextNoteWidth,
    noteMeasure,
    widthIconSvg,
    type NoteWidth,
} from './width';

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
const widthBtn = $<HTMLButtonElement>('btn-width');
const widthIconEl = $('width-icon');
const zoomBtn = $<HTMLButtonElement>('btn-zoom');
const zoomIconEl = $('zoom-icon');
const themeIconEl = $('theme-icon');
const btnSidebar = $('btn-sidebar');

if (navigator.userAgent.includes('Mac')) {
    document.documentElement.classList.add('mac');
}

let prefs: Prefs = {};
let themePref: ThemePref = 'system';
let palettePref: PalettePref = 'plain';
let colorModePref: ColorModePref = 'quiet';
let noteWidthPref: NoteWidth = 'normal';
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

function cancelTimer(timer: number | undefined): undefined {
    if (timer) window.clearTimeout(timer);
    return undefined;
}

function cancelPersistPrefs(): void {
    prefsSaveTimer = cancelTimer(prefsSaveTimer);
}

function persistPrefs(): void {
    cancelPersistPrefs();
    prefsSaveTimer = window.setTimeout(() => {
        prefsSaveTimer = undefined;
        void api.savePrefs(prefs).catch((e) => console.warn('[prefs] save failed', e));
    }, 250);
}

function lastFilesMap(): Record<string, string> {
    return prefs.lastFiles && typeof prefs.lastFiles === 'object' ? prefs.lastFiles : {};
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
    const map = lastFilesMap();
    map[state.workspace.path] = state.activePath && !isUntitledPath(state.activePath) ? state.activePath : '';
    prefs.lastFiles = map;
    persistPrefs();
}

function createTab(path: string, name: string, content: string, mtime: number): Tab {
    return { path, name, content, savedContent: content, mtime, dirty: false, external: false };
}

function setEditorContent(text: string): void {
    suppressEditorChange = true;
    editor.setContent(text);
    suppressEditorChange = false;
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
    statusSaveEl.textContent = unsaved ? t('status.unsaved') : '';
    statusSaveEl.className = 'status-item status-save ' + (unsaved ? 'unsaved' : 'saved');
    statusFileEl.textContent = untitled ? t('status.untitledFile') : tab.path;
    statusFileEl.title = untitled ? '' : tab.path;
    const chars = tab.content.replace(/\s/g, '').length;
    const lines = tab.content.length === 0 ? 0 : tab.content.split('\n').length;
    statusWordsEl.textContent = t('status.stats', { chars, lines });
    document.title = (tab.dirty ? '● ' : '') + tab.name + ' · ' + t('app.name');
}

function clearEditorView(): void {
    setEditorContent('');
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
    const tab = createTab(UNTITLED_PATH, t('workspace.untitled'), '', 0);
    state.tabs.push(tab);
    state.activePath = tab.path;
    setEditorContent('');
    refreshTabs();
    tree.setActivePath('');
    updateStatus();
    renderPreviewNow();
    window.requestAnimationFrame(() => editor.focus());
}

// ---------- Preview / layout ----------

function openExternal(url: string): void {
    void api.openExternal(url).catch(toastError);
}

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
        onOpenExternal: openExternal,
    });
}

function schedulePreview(): void {
    if (state.layout !== 'split') return;
    previewTimer = cancelTimer(previewTimer);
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
    previewTimer = cancelTimer(previewTimer);
}

function cancelTreeRefreshTimer(): void {
    treeRefreshTimer = cancelTimer(treeRefreshTimer);
}

function scheduleAutosave(tab: Tab): void {
    cancelAutosave(tab.path);
    autosaveTimers.set(
        tab.path,
        window.setTimeout(() => {
            autosaveTimers.delete(tab.path);
            const current = findTab(tab.path);
            if (current && current.dirty) void saveTab(current);
        }, 500)
    );
}

async function pendingSave(tab: Tab, run: () => Promise<boolean>): Promise<boolean> {
    const pending = pendingSaves.get(tab);
    if (pending) return pending;
    const task = run();
    pendingSaves.set(tab, task);
    try {
        return await task;
    } finally {
        if (pendingSaves.get(tab) === task) pendingSaves.delete(tab);
    }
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
    return pendingSave(tab, () => runSaveTab(tab, opts));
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
        saveFailed(e);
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
    return pendingSave(tab, () => runSaveUntitledTab(tab));
}

function saveFailed(err: unknown): void {
    toast(t('toast.saveFailed') + ': ' + String(err), 'error');
}

async function runSaveUntitledTab(tab: Tab): Promise<boolean> {
    const content = tab.path === state.activePath ? editor.getContent() : tab.content;
    try {
        const saved = await api.saveUntitledNote(content);
        if (!saved || !(await adoptSavedNote(tab, saved, content))) return false;
        toast(t('toast.savedAs', { name: saved.name }), 'success');
        return true;
    } catch (e) {
        saveFailed(e);
        return false;
    }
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
        if (duplicateWasActive) setEditorContent(content);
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
    await resetWorkspace(ws);
    Object.assign(tab, {
        path: saved.name,
        name: saved.name,
        content,
        savedContent: content,
        mtime: saved.mtime,
        dirty: false,
        external: false,
    });
    state.tabs.push(tab);
    state.activePath = saved.name;
    setEditorContent(content);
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
            setEditorContent(note.content);
            renderPreviewNow();
        }
        refreshTabs();
        updateStatus();
    } catch (e) {
        toastError(e);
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
                tab = createTab(note.path, basename(note.path), note.content, note.mtime);
                state.tabs.push(tab);
            }
        } catch (e) {
            if (!opts.silent) toastError(e);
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
    setEditorContent(tab.content);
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
    const affected = state.tabs.filter((t) => isUnderPath(t.path, rel));
    for (const tab of affected) cancelAutosave(tab.path);
    if (!removeWithoutSave) {
        for (const tab of affected) {
            if (tab.dirty && !(await saveTabAndSettle(tab)) && tab.dirty) return;
        }
    }
    state.tabs = state.tabs.filter((t) => !isUnderPath(t.path, rel));
    if (state.activePath && isUnderPath(state.activePath, rel)) {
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

// ---------- Workspace ----------

async function switchWorkspace(path: string): Promise<void> {
    if (state.workspace?.path === path) return;
    if (state.tabs.length > 0 && !(await flushTabs())) return;
    try {
        const ws = await setWorkspaceAndRefresh(path);
        await enterWorkspace(ws);
    } catch (e) {
        toastError(e);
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
    const raw = prefs.recent_workspaces;
    const recent = Array.isArray(raw)
        ? raw.filter((p): p is string => typeof p === 'string' && p.length > 0)
        : [];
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

async function resetWorkspace(ws: WorkspaceInfo): Promise<void> {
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
    await tree.refresh();
}

async function enterWorkspace(ws: WorkspaceInfo): Promise<void> {
    await resetWorkspace(ws);
    const last = lastFilesMap()[ws.path];
    const opened = typeof last === 'string' && last ? await openFile(last, undefined, { silent: true }) : false;
    if (!opened) createUntitledNote();
    rememberActive();
}

// ---------- Watcher events ----------

function scheduleTreeRefresh(): void {
    treeRefreshTimer = cancelTimer(treeRefreshTimer);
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
                    setEditorContent(note.content);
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

function savePref<K extends keyof Prefs>(key: K, value: Prefs[K], persist: boolean): void {
    if (!persist) return;
    prefs[key] = value;
    persistPrefs();
}

function applyThemePref(pref: ThemePref, persist = true): void {
    themePref = pref;
    applyTheme(pref);
    themeIconEl.innerHTML = themeIconSvg(pref);
    savePref('theme', pref, persist);
}

function cycleTheme(): void {
    applyThemePref(nextTheme(themePref));
}

function applyPalettePref(pref: PalettePref, persist = true): void {
    palettePref = pref;
    applyPalette(pref);
    savePref('palette', pref, persist);
}

function cyclePalette(): void {
    applyPalettePref(nextPalette(palettePref));
}

function applyColorModePref(mode: ColorModePref, persist = true): void {
    colorModePref = mode;
    applyColorMode(mode);
    savePref('colorMode', mode, persist);
}

function refreshWidthButton(): void {
    widthBtn.title = t('width.title', {
        level: t('width.' + noteWidthPref),
        measure: noteMeasure(noteWidthPref),
    });
    widthIconEl.innerHTML = widthIconSvg(noteWidthPref);
}

function applyNoteWidthPref(level: NoteWidth, persist = true): void {
    noteWidthPref = level;
    applyNoteWidth(level);
    refreshWidthButton();
    savePref('noteWidth', level, persist);
}

function refreshZoomButton(): void {
    zoomBtn.title = t('zoom.title', {
        percent: ZOOM_PERCENT[zoomPref],
        px: zoomFontPx(zoomPref),
    });
    zoomIconEl.innerHTML = zoomIconSvg(zoomPref);
}

function applyZoomPref(level: ZoomLevel, persist = true): void {
    zoomPref = level;
    applyZoom(level);
    refreshZoomButton();
    savePref('zoom', level, persist);
}

function applyUiZoomPref(level: UiZoomLevel, persist = true): void {
    uiZoomPref = level;
    applyUiZoom(level);
    savePref('uiZoom', level, persist);
}

function openSettings(): void {
    showSettingsDialog(
        {
            uiZoom: uiZoomPref,
            theme: themePref,
            palette: palettePref,
            colorMode: colorModePref,
        },
        {
            onUiZoom: applyUiZoomPref,
            onTheme: applyThemePref,
            onPalette: applyPalettePref,
            onColorMode: applyColorModePref,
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

function saveActiveIfDirty(): void {
    const tab = activeTab();
    if (tab && tab.dirty && !isUntitledTab(tab)) void saveTab(tab);
}

function bindButtons(): void {
    $('btn-open-workspace').addEventListener('click', openWorkspaceMenu);
    $('btn-new-note').addEventListener('click', () => void createNoteFromToolbar());
    $('btn-new-folder').addEventListener('click', () => void createFolderFromToolbar());
    $('btn-refresh').addEventListener('click', () => void tree.refresh());
    $('btn-theme').addEventListener('click', cycleTheme);
    $('btn-palette').addEventListener('click', cyclePalette);
    $('btn-settings').addEventListener('click', openSettings);
    widthBtn.addEventListener('click', () => applyNoteWidthPref(nextNoteWidth(noteWidthPref)));
    zoomBtn.addEventListener('click', () => applyZoomPref(nextZoom(zoomPref)));
    btnSidebar.addEventListener('click', toggleSidebar);
    document.querySelectorAll<HTMLButtonElement>('.layout-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.layout as LayoutMode;
            applyLayout(mode);
            editor.focus();
        });
    });
    window.addEventListener('blur', saveActiveIfDirty);
    window.addEventListener('keydown', (ev) => {
        if ((ev.metaKey || ev.ctrlKey) && ev.key === '\\') {
            ev.preventDefault();
            toggleSidebar();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) saveActiveIfDirty();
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
            if (target.kind === 'external') openExternal(target.url);
            else if (!isUntitledTab(tab)) void openFile(target.rel);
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
                if (!(await flushTabs())) event.preventDefault();
            } catch (e) {
                toastError(e);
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
    applyNoteWidthPref(normalizeNoteWidth(prefs.noteWidth), false);
    applyZoomPref(normalizeZoom(prefs.zoom), false);
    applyUiZoomPref(normalizeUiZoom(prefs.uiZoom), false);
    applySidebar(prefs.sidebarHidden === true, false);

    initEditor();
    tree = new TreeView(treeEl, {
        onOpenFile: (rel) => void openFile(rel),
        onRenamed: (oldRel, entry) => {
            const remap = (p: string) => entry.rel_path + p.slice(oldRel.length);
            for (const tab of state.tabs) {
                if (!isUnderPath(tab.path, oldRel)) continue;
                const nextPath = remap(tab.path);
                if (nextPath === tab.path) continue;
                cancelAutosave(tab.path);
                tab.path = nextPath;
                tab.name = basename(nextPath);
                if (tab.dirty && !isUntitledTab(tab)) scheduleAutosave(tab);
            }
            if (state.activePath && isUnderPath(state.activePath, oldRel)) {
                state.activePath = remap(state.activePath);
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
