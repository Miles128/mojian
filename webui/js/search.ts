import { api, type SearchHit } from './api';
import { t } from './i18n';

export interface SearchElements {
    input: HTMLInputElement;
    clearBtn: HTMLButtonElement;
    resultsEl: HTMLElement;
    treeEl: HTMLElement;
}

export class SearchView {
    private els: SearchElements;
    private onOpen: (path: string, line: number | null) => void;
    private timer: number | undefined;
    private seq = 0;

    constructor(els: SearchElements, onOpen: (path: string, line: number | null) => void) {
        this.els = els;
        this.onOpen = onOpen;
        els.input.addEventListener('input', () => this.schedule());
        els.input.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                this.clear();
                els.input.blur();
            }
        });
        els.clearBtn.addEventListener('click', () => {
            this.clear();
            els.input.focus();
        });
    }

    private schedule(): void {
        const q = this.els.input.value.trim();
        if (this.timer) {
            window.clearTimeout(this.timer);
            this.timer = undefined;
        }
        if (!q) {
            this.showTree();
            return;
        }
        this.timer = window.setTimeout(() => {
            this.timer = undefined;
            void this.run(q);
        }, 180);
    }

    private async run(query: string): Promise<void> {
        const seq = ++this.seq;
        let hits: SearchHit[] = [];
        try {
            hits = await api.searchWorkspace(query);
        } catch {
            hits = [];
        }
        if (seq !== this.seq) return;
        this.render(hits);
    }

    private render(hits: SearchHit[]): void {
        const resultsEl = this.els.resultsEl;
        resultsEl.innerHTML = '';
        this.els.treeEl.classList.add('hidden');
        resultsEl.classList.remove('hidden');
        this.els.clearBtn.classList.remove('hidden');

        if (hits.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'search-empty';
            empty.textContent = t('search.empty');
            resultsEl.appendChild(empty);
            return;
        }
        const frag = document.createDocumentFragment();
        for (const hit of hits) {
            const row = document.createElement('div');
            row.className = 'search-hit';
            const name = document.createElement('div');
            name.className = 'hit-name';
            name.textContent = hit.name;
            row.appendChild(name);
            const pathLine = document.createElement('div');
            pathLine.className = 'hit-path';
            pathLine.textContent = hit.line ? `${hit.path}:${hit.line}` : hit.path;
            row.appendChild(pathLine);
            if (hit.snippet) {
                const snippet = document.createElement('div');
                snippet.className = 'hit-snippet';
                snippet.textContent = hit.snippet;
                row.appendChild(snippet);
            }
            row.addEventListener('click', () => this.onOpen(hit.path, hit.line));
            frag.appendChild(row);
        }
        resultsEl.appendChild(frag);
    }

    private showTree(): void {
        this.seq++;
        this.els.resultsEl.classList.add('hidden');
        this.els.resultsEl.innerHTML = '';
        this.els.treeEl.classList.remove('hidden');
        this.els.clearBtn.classList.add('hidden');
    }

    clear(): void {
        if (this.timer) {
            window.clearTimeout(this.timer);
            this.timer = undefined;
        }
        this.els.input.value = '';
        this.showTree();
    }
}
