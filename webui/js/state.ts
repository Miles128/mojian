import type { WorkspaceInfo } from './api';
import type { PalettePref, ThemePref } from './theme';

export interface Tab {
    path: string;
    name: string;
    content: string;
    savedContent: string;
    mtime: number;
    dirty: boolean;
    external: boolean;
    saving: boolean;
}

export type LayoutMode = 'source' | 'split' | 'preview' | 'wysiwyg';

export interface Prefs {
    theme?: ThemePref;
    palette?: PalettePref;
    layout?: LayoutMode;
    sidebarHidden?: boolean;
    lastWorkspace?: string;
    recentWorkspaces?: string[];
    lastFiles?: Record<string, string>;
}

export interface AppState {
    workspace: WorkspaceInfo | null;
    tabs: Tab[];
    activePath: string | null;
    layout: LayoutMode;
}

export const state: AppState = {
    workspace: null,
    tabs: [],
    activePath: null,
    layout: 'split',
};

export function basename(p: string): string {
    const parts = p.split('/');
    return parts[parts.length - 1] || p;
}

export function dirname(p: string): string {
    const idx = p.lastIndexOf('/');
    return idx < 0 ? '' : p.slice(0, idx);
}

export function findTab(path: string): Tab | undefined {
    return state.tabs.find((t) => t.path === path);
}

export function activeTab(): Tab | null {
    if (!state.activePath) return null;
    return findTab(state.activePath) || null;
}
