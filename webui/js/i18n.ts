export type Locale = 'zh-CN' | 'en';

const messages: Record<Locale, Record<string, string>> = {
    'zh-CN': {
        'app.name': '墨笺',
        'app.titleSuffix': '墨笺',
        'workspace.open': '打开文件夹',
        'workspace.none': '未打开工作区',
        'workspace.untitled': '未命名笔记',
        'sidebar.notes': '笔记',
        'sidebar.toggle': '收起侧栏',
        'sidebar.note': '笔记',
        'sidebar.folder': '文件夹',
        'sidebar.newNote': '新建笔记',
        'sidebar.newFolder': '新建文件夹',
        'sidebar.refresh': '刷新',
        'sidebar.empty': '这个工作区还没有 Markdown 笔记\n点击上方「＋ 笔记」开始写作',
        'sidebar.noWorkspace': '尚未打开工作区\n点击「打开文件夹」选择笔记目录',
        'search.placeholder': '搜索笔记…',
        'search.clear': '清空',
        'search.empty': '没有匹配的笔记',
        'search.nameMatch': '文件名',
        'welcome.sub': '快速、纯粹的 Markdown 笔记编辑器',
        'welcome.hint': '本地 Markdown 文件夹 · 自动保存',
        'welcome.new': '新建笔记',
        'layout.source': '源码',
        'layout.split': '分栏',
        'layout.wysiwyg': '所见即所得',
        'layout.preview': '预览',
        'status.saved': '已保存',
        'status.saving': '保存中…',
        'status.unsaved': '未保存',
        'status.stats': '{chars} 字 · {lines} 行',
        'theme.toggle': '切换主题',
        'lang.toggle': '切换语言 (中文 / English)',
        'tab.close': '关闭',
        'menu.newNote': '新建笔记',
        'menu.newFolder': '新建文件夹',
        'menu.rename': '重命名',
        'menu.reveal': '在 Finder 中显示',
        'menu.delete': '删除',
        'dialog.cancel': '取消',
        'dialog.create': '创建',
        'dialog.confirm': '确定',
        'dialog.renameTitle': '重命名',
        'dialog.newNoteTitle': '新建笔记',
        'dialog.newFolderTitle': '新建文件夹',
        'dialog.namePlaceholder': '输入名称',
        'dialog.deleteTitle': '移到废纸篓',
        'dialog.deleteMessage': '确定将「{name}」移到废纸篓吗？',
        'dialog.delete': '删除',
        'dialog.conflictTitle': '文件已被外部修改',
        'dialog.conflictMessage': '磁盘上的内容与编辑器中的不同。请选择如何处理：',
        'dialog.overwrite': '用当前内容覆盖',
        'dialog.reload': '重新载入磁盘内容',
        'toast.opened': '已打开笔记',
        'toast.externalChanged': '文件在外部被修改，保存时请选择处理方式',
        'toast.saveFailed': '保存失败',
        'toast.createFailed': '创建失败',
        'toast.renameFailed': '重命名失败',
        'toast.deleteFailed': '删除失败',
        'toast.needWorkspace': '请先打开一个文件夹',
    },
    en: {
        'app.name': 'Mojian',
        'app.titleSuffix': 'Mojian',
        'workspace.open': 'Open Folder',
        'workspace.none': 'No workspace',
        'workspace.untitled': 'Untitled',
        'sidebar.notes': 'Notes',
        'sidebar.toggle': 'Toggle sidebar',
        'sidebar.note': 'Note',
        'sidebar.folder': 'Folder',
        'sidebar.newNote': 'New note',
        'sidebar.newFolder': 'New folder',
        'sidebar.refresh': 'Refresh',
        'sidebar.empty': 'No Markdown notes yet\nClick "+ Note" above to start writing',
        'sidebar.noWorkspace': 'No workspace opened\nClick "Open Folder" to pick a notes directory',
        'search.placeholder': 'Search notes…',
        'search.clear': 'Clear',
        'search.empty': 'No matching notes',
        'search.nameMatch': 'Filename',
        'welcome.sub': 'A quiet, focused Markdown editor',
        'welcome.hint': 'Local Markdown folder · Autosave',
        'welcome.new': 'New Note',
        'layout.source': 'Source',
        'layout.split': 'Split',
        'layout.wysiwyg': 'WYSIWYG',
        'layout.preview': 'Preview',
        'status.saved': 'Saved',
        'status.saving': 'Saving…',
        'status.unsaved': 'Unsaved',
        'status.stats': '{chars} chars · {lines} lines',
        'theme.toggle': 'Toggle theme',
        'lang.toggle': 'Switch language (中文 / English)',
        'tab.close': 'Close',
        'menu.newNote': 'New note',
        'menu.newFolder': 'New folder',
        'menu.rename': 'Rename',
        'menu.reveal': 'Reveal in Finder',
        'menu.delete': 'Delete',
        'dialog.cancel': 'Cancel',
        'dialog.create': 'Create',
        'dialog.confirm': 'OK',
        'dialog.renameTitle': 'Rename',
        'dialog.newNoteTitle': 'New note',
        'dialog.newFolderTitle': 'New folder',
        'dialog.namePlaceholder': 'Enter a name',
        'dialog.deleteTitle': 'Move to Trash',
        'dialog.deleteMessage': 'Move "{name}" to the Trash?',
        'dialog.delete': 'Delete',
        'dialog.conflictTitle': 'File changed on disk',
        'dialog.conflictMessage': 'The file on disk differs from the editor. What would you like to do?',
        'dialog.overwrite': 'Overwrite with editor content',
        'dialog.reload': 'Reload from disk',
        'toast.opened': 'Note opened',
        'toast.externalChanged': 'File changed externally; choose an option when saving',
        'toast.saveFailed': 'Save failed',
        'toast.createFailed': 'Create failed',
        'toast.renameFailed': 'Rename failed',
        'toast.deleteFailed': 'Delete failed',
        'toast.needWorkspace': 'Open a folder first',
    },
};

let currentLocale: Locale = 'zh-CN';

export function getLocale(): Locale {
    return currentLocale;
}

export function setLocale(locale: string): void {
    currentLocale = locale === 'en' ? 'en' : 'zh-CN';
    document.documentElement.lang = currentLocale === 'en' ? 'en' : 'zh-CN';
}

export function toggleLocale(): Locale {
    setLocale(currentLocale === 'en' ? 'zh-CN' : 'en');
    return currentLocale;
}

export function t(key: string, params?: Record<string, string | number>): string {
    let msg = messages[currentLocale][key] ?? messages['zh-CN'][key] ?? key;
    if (params) {
        for (const k of Object.keys(params)) {
            msg = msg.replace(new RegExp('\\{' + k + '\\}', 'g'), String(params[k]));
        }
    }
    return msg;
}

export function applyI18n(root: ParentNode = document): void {
    root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
        el.textContent = t(el.dataset.i18n || '');
    });
    root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
        el.title = t(el.dataset.i18nTitle || '');
    });
    root.querySelectorAll<HTMLElement>('[data-i18n-placeholder]').forEach((el) => {
        el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder || ''));
    });
}
