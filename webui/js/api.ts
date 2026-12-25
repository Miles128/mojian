import type { Prefs } from './state';

export interface Entry {
    name: string;
    rel_path: string;
    is_dir: boolean;
}

export interface NoteContent {
    path: string;
    content: string;
    mtime: number;
}

export interface WriteResult {
    ok: boolean;
    conflict: boolean;
    mtime: number | null;
}

export interface SearchHit {
    path: string;
    name: string;
    line: number | null;
    snippet: string | null;
}

export interface WorkspaceInfo {
    name: string;
    path: string;
}

export interface SavedNote {
    path: string;
    dir: string;
    name: string;
    mtime: number;
}

function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const tauri = window.__TAURI__;
    if (!tauri) {
        return Promise.reject(new Error('Tauri runtime unavailable'));
    }
    return tauri.core.invoke<T>(cmd, args);
}

export function toAssetUrl(absPath: string): string {
    const tauri = window.__TAURI__;
    if (tauri && tauri.core.convertFileSrc) {
        return tauri.core.convertFileSrc(absPath);
    }
    return 'file://' + absPath;
}

export const api = {
    pickWorkspace: () => invoke<string | null>('pick_workspace'),
    setWorkspace: (path: string) => invoke<WorkspaceInfo>('set_workspace', { path }),
    getWorkspace: () => invoke<WorkspaceInfo | null>('get_workspace'),
    listDir: (rel: string | null) => invoke<Entry[]>('list_dir', { rel }),
    readNote: (path: string) => invoke<NoteContent>('read_note', { path }),
    writeNote: (path: string, content: string, expectedMtime: number | null) =>
        invoke<WriteResult>('write_note', { path, content, expectedMtime }),
    createNote: (parent: string, name: string) => invoke<Entry>('create_note', { parent, name }),
    createFolder: (parent: string, name: string) => invoke<Entry>('create_folder', { parent, name }),
    saveUntitledNote: (content: string) => invoke<SavedNote | null>('save_untitled_note', { content }),
    renamePath: (path: string, newName: string) => invoke<Entry>('rename_path', { path, newName }),
    movePath: (src: string, destDir: string) => invoke<Entry>('move_path', { src, destDir }),
    trashPath: (path: string) => invoke<void>('trash_path', { path }),
    searchWorkspace: (query: string) => invoke<SearchHit[]>('search_workspace', { query }),
    openInFinder: (path: string) => invoke<void>('open_in_finder', { path }),
    openExternal: (url: string) => invoke<void>('open_external', { url }),
    getPrefs: () => invoke<Prefs>('get_prefs'),
    savePrefs: (prefs: Prefs) => invoke<void>('save_prefs', { prefs }),
    listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
        const tauri = window.__TAURI__;
        if (!tauri) return Promise.resolve(() => {});
        return tauri.event.listen<T>(event, (e) => handler(e.payload));
    },
};
