import { api, type SearchHit } from './api';
import { t } from './i18n';
import { el } from './ui';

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
            resultsEl.appendChild(el('div', 'search-empty', t('search.empty')));
            return;
        }
        const frag = document.createDocumentFragment();
        for (const hit of hits) {
            const row = el('div', 'search-hit');
            row.appendChild(el('div', 'hit-name', hit.name));
            row.appendChild(el('div', 'hit-path', hit.line ? `${hit.path}:${hit.line}` : hit.path));
            if (hit.snippet) row.appendChild(el('div', 'hit-snippet', hit.snippet));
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
