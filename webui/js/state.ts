import type { WorkspaceInfo } from './api';
import type { ColorModePref, PalettePref, ThemePref } from './theme';
import type { UiZoomLevel, ZoomLevel } from './zoom';
import type { NoteWidth } from './width';

export interface Tab {
    path: string;
    name: string;
    content: string;
    savedContent: string;
    mtime: number;
    dirty: boolean;
    external: boolean;
}

/** Sentinel path for a note that has not been saved to disk yet. */
export const UNTITLED_PATH = 'untitled://untitled';

export function isUntitledTab(tab: Tab): boolean {
    return tab.path === UNTITLED_PATH;
}

export function isUntitledPath(path: string | null): boolean {
    return path === UNTITLED_PATH;
}

export type LayoutMode = 'source' | 'split' | 'wysiwyg';

export interface Prefs {
    theme?: ThemePref;
    palette?: PalettePref;
    colorMode?: ColorModePref;
    layout?: LayoutMode;
    noteWidth?: NoteWidth;
    zoom?: ZoomLevel;
    uiZoom?: UiZoomLevel;
    sidebarHidden?: boolean;
    lastFiles?: Record<string, string>;
    last_workspace?: string;
    recent_workspaces?: string[];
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
    const parts = p.split(/[\\/]/);
    return parts[parts.length - 1] || p;
}

/** Whether `path` equals `base` or lives inside it (workspace-relative paths). */
export function isUnderPath(path: string, base: string): boolean {
    return path === base || path.startsWith(base + '/');
}

export function dirname(p: string): string {
    const idx = p.lastIndexOf('/');
    return idx < 0 ? '' : p.slice(0, idx);
}

/** Normalize platform separators and trim trailing slashes (except filesystem root). */
export function normalizeSlashes(p: string): string {
    const s = p.replace(/\\/g, '/');
    if (s === '/') return '/';
    return s.replace(/\/+$/, '');
}

/**
 * Return the workspace-relative path for an absolute file path, or null when
 * the file is outside the workspace root.
 */
export function relativeInside(workspaceRoot: string, absPath: string): string | null {
    if (!workspaceRoot) return null;
    const root = normalizeSlashes(workspaceRoot);
    const target = normalizeSlashes(absPath);
    if (!root || !target) return null;
    const prefix = root === '/' ? '/' : root + '/';
    if (!target.startsWith(prefix)) return null;
    const rel = target.slice(prefix.length);
    return rel.length > 0 ? rel : null;
}

export function findTab(path: string): Tab | undefined {
    return state.tabs.find((t) => t.path === path);
}

export function activeTab(): Tab | null {
    if (!state.activePath) return null;
    return findTab(state.activePath) || null;
}
