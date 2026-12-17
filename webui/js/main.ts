import { api, toAssetUrl, type WorkspaceInfo } from './api';
import { state, activeTab, findTab, basename, type Tab, type LayoutMode } from './state';
import { t, applyI18n, setLocale, getLocale, toggleLocale } from './i18n';
import { applyTheme, normalizeTheme, nextTheme, themeIconSvg, onSystemThemeChange, type ThemePref } from './theme';
import { toast, promptInput, showChoiceDialog } from './ui';
import { EditorController } from './editor';
import { renderPreview, resolveRelative } from './preview';
import { TreeView } from './tree';
import { SearchView } from './search';
import { renderTabs } from './tabs';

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
const welcomeEl = $('welcome');
const panesEl = $('panes');
const editorPaneEl = $('editor-pane');
const previewEl = $('preview');
const statusSaveEl = $('status-save');
const statusFileEl = $('status-file');
const statusWordsEl = $('status-words');
const themeIconEl = $('theme-icon');
const langLabelEl = $('lang-label');
const btnSidebar = $('btn-sidebar');

if (navigator.userAgent.includes('Mac')) {
    document.documentElement.classList.add('mac');
}

let prefs: Record<string, any> = {};
let themePref: ThemePref = 'system';
let prefsSaveTimer: number | undefined;
let previewTimer: number | undefined;
let treeRefreshTimer: number | undefined;
let suppressEditorChange = false;
let editor: EditorController;
let tree: TreeView;
let search: SearchView;

const autosaveTimers = new Map<string, number>();

function persistPrefs(): void {
    if (prefsSaveTimer) window.clearTimeout(prefsSaveTimer);
    prefsSaveTimer = window.setTimeout(() => {
        prefsSaveTimer = undefined;
        void api.savePrefs(prefs).catch((e) => console.warn('[prefs] save failed', e));
    }, 250);
}

function rememberActive(): void {
    if (!state.workspace) return;
    const map =
        prefs.lastFiles && typeof prefs.lastFiles === 'object' ? (prefs.lastFiles as Record<string, string>) : {};
    map[state.workspace.path] = state.activePath || '';
    prefs.lastFiles = map;
    persistPrefs();
}

// ---------- Tabs rendering / status ----------

function refreshTabs(): void {
    renderTabs(tabbarEl, state.tabs, state.activePath, {
        onActivate: (path) => {
            if (path !== state.activePath) void activateTab(path);
        },
        onClose: (path) => closeTab(path),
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
    const label = tab.dirty ? t('status.unsaved') : '';
    statusSaveEl.textContent = label;
    statusSaveEl.className = 'status-item status-save ' + (tab.dirty ? 'unsaved' : 'saved');
    statusFileEl.textContent = tab.path;
    statusFileEl.title = tab.path;
    const chars = tab.content.replace(/\s/g, '').length;
    const lines = tab.content.length === 0 ? 0 : tab.content.split('\n').length;
    statusWordsEl.textContent = t('status.stats', { chars, lines });
    document.title = (tab.dirty ? '● ' : '') + tab.name + ' · ' + t('app.name');
}

function showWelcome(): void {
    welcomeEl.classList.remove('hidden');
    panesEl.classList.add('hidden');
    updateStatus();
}

function showWorkbench(): void {
    welcomeEl.classList.add('hidden');
    panesEl.classList.remove('hidden');
}

// ---------- Preview / layout ----------

function renderPreviewNow(): void {
    const tab = activeTab();
    if (!tab || !state.workspace) return;
    if (state.layout === 'source') return;
    renderPreview(previewEl, tab.content, {
        workspacePath: state.workspace.path,
        noteRelPath: tab.path,
        onOpenNote: (rel) => void openFile(rel),
        onOpenExternal: (url) => void api.openExternal(url).catch((e) => toast(String(e), 'error')),
    });
}

function schedulePreview(): void {
    if (state.layout === 'source') return;
    if (previewTimer) window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(() => {
        previewTimer = undefined;
        renderPreviewNow();
    }, 120);
}

function applyLayout(mode: LayoutMode, persist = true): void {
    state.layout = mode;
    panesEl.classList.remove('layout-source', 'layout-split', 'layout-preview', 'layout-wysiwyg');
    panesEl.classList.add('layout-' + mode);
    editor.setLivePreview(mode === 'wysiwyg');
    document.querySelectorAll<HTMLButtonElement>('.layout-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.layout === mode);
    });
    if (persist) {
        prefs.layout = mode;
        persistPrefs();
    }
    if (mode === 'split' || mode === 'preview') renderPreviewNow();
}

// ---------- Autosave ----------

function cancelAutosave(path: string): void {
    const timer = autosaveTimers.get(path);
    if (timer) {
        window.clearTimeout(timer);
        autosaveTimers.delete(path);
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
    if (!state.workspace) return false;
    if (!opts.force && !tab.dirty) return true;
    if (tab.saving) return false;
    const content = tab.path === state.activePath ? editor.getContent() : tab.content;
    tab.saving = true;
    try {
        const res = await api.writeNote(tab.path, content, opts.force ? null : tab.mtime);
        if (res.conflict) {
            tab.saving = false;
            const choice = await showChoiceDialog({
                title: t('dialog.conflictTitle'),
                message: t('dialog.conflictMessage'),
                choices: [
                    { label: t('dialog.reload'), value: 'reload' },
                    { label: t('dialog.cancel'), value: 'cancel' },
                    { label: t('dialog.overwrite'), value: 'overwrite', danger: true },
                ],
            });
            if (choice === 'overwrite') return saveTab(tab, { force: true });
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
    } finally {
        tab.saving = false;
    }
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
        if (prev.dirty) void saveTab(prev);
    }
    const tab = findTab(path);
    if (!tab) return;
    state.activePath = path;
    suppressEditorChange = true;
    editor.setContent(tab.content);
    suppressEditorChange = false;
    showWorkbench();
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

function closeTabsUnder(rel: string, removeWithoutSave: boolean): void {
    const prefix = rel + '/';
    const affected = state.tabs.filter((t) => t.path === rel || t.path.startsWith(prefix));
    for (const tab of affected) {
        cancelAutosave(tab.path);
        if (!removeWithoutSave && tab.dirty) {
            const content = tab.path === state.activePath ? editor.getContent() : tab.content;
            void api.writeNote(tab.path, content, tab.mtime).catch((e) => toast(String(e), 'error'));
        }
    }
    state.tabs = state.tabs.filter((t) => !(t.path === rel || t.path.startsWith(prefix)));
    if (state.activePath && (state.activePath === rel || state.activePath.startsWith(prefix))) {
        const next = state.tabs[state.tabs.length - 1];
        state.activePath = null;
        if (next) {
            void activateTab(next.path);
        } else {
            showWelcome();
            refreshTabs();
            tree.setActivePath('');
            rememberActive();
        }
    }
    refreshTabs();
    updateStatus();
}

function closeTab(path: string): void {
    const idx = state.tabs.findIndex((t) => t.path === path);
    if (idx < 0) return;
    const tab = state.tabs[idx];
    cancelAutosave(path);
    if (tab.dirty) {
        const content = tab.path === state.activePath ? editor.getContent() : tab.content;
        void api.writeNote(tab.path, content, tab.mtime).catch((e) => toast(String(e), 'error'));
    }
    state.tabs.splice(idx, 1);
    if (state.activePath === path) {
        const next = state.tabs[idx] || state.tabs[idx - 1];
        state.activePath = null;
        if (next) {
            void activateTab(next.path);
            return;
        }
        showWelcome();
        tree.setActivePath('');
        rememberActive();
    }
    refreshTabs();
    updateStatus();
}

async function flushAllTabs(): Promise<void> {
    for (const tab of state.tabs) {
        cancelAutosave(tab.path);
        if (!tab.dirty) continue;
        const content = tab.path === state.activePath ? editor.getContent() : tab.content;
        tab.dirty = false;
        tab.savedContent = content;
        try {
            await api.writeNote(tab.path, content, tab.mtime);
        } catch (e) {
            toast(t('toast.saveFailed') + ': ' + String(e), 'error');
        }
    }
}

// ---------- Workspace ----------

async function openWorkspaceFlow(): Promise<void> {
    const path = await api.pickWorkspace().catch(() => null);
    if (!path) return;
    if (state.workspace) await flushAllTabs();
    try {
        const ws = await api.setWorkspace(path);
        await enterWorkspace(ws);
    } catch (e) {
        toast(String(e), 'error');
    }
}

async function enterWorkspace(ws: WorkspaceInfo): Promise<void> {
    state.workspace = ws;
    state.tabs = [];
    state.activePath = null;
    workspaceNameEl.textContent = ws.name;
    workspaceNameEl.title = ws.path;
    document.title = t('app.name');
    tree.reset();
    search.clear();
    showWelcome();
    refreshTabs();
    await tree.loadRoot();
    const lastFiles =
        prefs.lastFiles && typeof prefs.lastFiles === 'object' ? (prefs.lastFiles as Record<string, string>) : {};
    const last = lastFiles[ws.path];
    if (typeof last === 'string' && last) {
        await openFile(last, undefined, { silent: true });
    }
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
        toast(t('toast.needWorkspace'));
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

function cycleTheme(): void {
    themePref = nextTheme(themePref);
    applyTheme(themePref);
    themeIconEl.innerHTML = themeIconSvg(themePref);
    prefs.theme = themePref;
    persistPrefs();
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

function updateLangLabel(): void {
    langLabelEl.textContent = getLocale() === 'en' ? 'EN' : '中';
}

function applyLocale(): void {
    applyI18n();
    updateLangLabel();
    refreshTabs();
    updateStatus();
    search.refreshLocale();
    void tree.refresh();
}

function bindButtons(): void {
    $('btn-open-workspace').addEventListener('click', () => void openWorkspaceFlow());
    $('welcome-open').addEventListener('click', () => void openWorkspaceFlow());
    $('welcome-new').addEventListener('click', () => {
        if (!state.workspace) void openWorkspaceFlow();
        else void createNoteFromToolbar();
    });
    $('btn-new-note').addEventListener('click', () => void createNoteFromToolbar());
    $('btn-new-folder').addEventListener('click', () => void createFolderFromToolbar());
    $('btn-refresh').addEventListener('click', () => void tree.refresh());
    $('btn-theme').addEventListener('click', cycleTheme);
    btnSidebar.addEventListener('click', toggleSidebar);
    $('btn-lang').addEventListener('click', () => {
        toggleLocale();
        prefs.locale = getLocale();
        persistPrefs();
        applyLocale();
    });
    document.querySelectorAll<HTMLButtonElement>('.layout-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.layout as LayoutMode;
            applyLayout(mode);
            if (mode !== 'preview') editor.focus();
        });
    });
    window.addEventListener('blur', () => {
        const tab = activeTab();
        if (tab && tab.dirty) void saveTab(tab);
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
            if (tab && tab.dirty) void saveTab(tab);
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
            scheduleAutosave(tab);
            schedulePreview();
            updateStatus();
        },
        onSave: () => {
            const tab = activeTab();
            if (!tab) return;
            cancelAutosave(tab.path);
            void saveTab(tab);
        },
        resolveImage: (src) => {
            const tab = activeTab();
            if (!tab || !state.workspace) return null;
            if (/^(https?:|data:|asset:)/i.test(src)) return src;
            const rel = resolveRelative(tab.path, src);
            if (!rel || /^[a-zA-Z][\w+.-]*:/.test(rel)) return null;
            return toAssetUrl(state.workspace.path.replace(/\/$/, '') + '/' + rel);
        },
    });
}

async function init(): Promise<void> {
    try {
        prefs = (await api.getPrefs()) || {};
    } catch {
        prefs = {};
    }

    if (typeof prefs.locale === 'string') setLocale(prefs.locale);
    applyI18n();
    updateLangLabel();

    themePref = normalizeTheme(prefs.theme);
    applyTheme(themePref);
    themeIconEl.innerHTML = themeIconSvg(themePref);
    applySidebar(prefs.sidebarHidden === true, false);

    initEditor();
    tree = new TreeView(treeEl, {
        onOpenFile: (rel) => void openFile(rel),
        onRenamed: (oldRel, entry) => {
            const tab = findTab(oldRel);
            if (tab) {
                tab.path = entry.rel_path;
                tab.name = entry.name;
            }
            if (state.activePath === oldRel) {
                state.activePath = entry.rel_path;
                rememberActive();
            }
            refreshTabs();
            updateStatus();
            tree.setActivePath(state.activePath || '');
        },
        onDeleted: (rel) => closeTabsUnder(rel, true),
    });
    search = new SearchView(
        { input: searchInput, clearBtn: searchClear, resultsEl: searchResultsEl, treeEl },
        (path, line) => void openFile(path, line ?? undefined)
    );
    bindButtons();

    const initialLayout: LayoutMode =
        prefs.layout === 'source' ||
        prefs.layout === 'preview' ||
        prefs.layout === 'split' ||
        prefs.layout === 'wysiwyg'
            ? prefs.layout
            : 'split';
    applyLayout(initialLayout, false);

    void api.listen<string[]>('workspace-changed', (paths) => {
        void handleFsEvents(paths);
    });

    const ws = await api.getWorkspace().catch(() => null);
    if (ws) {
        await enterWorkspace(ws);
    } else {
        tree.reset();
        showWelcome();
        refreshTabs();
        updateStatus();
    }
}

void init();
