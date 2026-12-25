const messages: Record<string, string> = {
    'app.name': '墨笺',
    'app.titleSuffix': '墨笺',
    'workspace.open': '打开文件夹',
    'workspace.menu': '打开或切换文件夹',
    'workspace.openOther': '打开其他文件夹…',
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
    'layout.sourceHint': '源码：纯 Markdown 文本编辑',
    'layout.splitHint': '分栏：左侧编辑源码，右侧同步预览',
    'layout.wysiwygHint': '所见即所得：在编辑区直接渲染，可编辑，光标行显示源码',
    'settings.open': '设置',
    'settings.title': '设置',
    'settings.done': '完成',
    'settings.tabAppearance': '外观',
    'settings.tabDisplay': '显示',
    'settings.tabColor': '颜色',
    'settings.uiZoom': '界面缩放',
    'settings.uiZoomHint': '缩放整个界面（标题栏、侧栏、状态栏和正文）',
    'settings.textZoom': '正文字号',
    'settings.textZoomHint': '只调整笔记正文的字号',
    'settings.theme': '主题',
    'settings.themeHint': '跟随系统，或固定为浅色 / 深色',
    'settings.palette': '纸色',
    'settings.paletteHint': '界面的基础底色与文字配色',
    'settings.colorMode': '颜色变化',
    'settings.colorModeHint': '克制：仅代码、链接与已完成任务保留颜色区分；完整：引用、删除线与五/六级标题也变淡',
    'theme.system': '系统',
    'theme.light': '浅色',
    'theme.dark': '深色',
    'palette.plain': '素白',
    'palette.paper': '宣纸',
    'palette.ink': '松烟',
    'colorMode.quiet': '克制',
    'colorMode.full': '完整',
    'status.saved': '已保存',
    'status.saving': '保存中…',
    'status.unsaved': '未保存',
    'status.untitledFile': '尚未保存到文件',
    'status.stats': '{chars} 字 · {lines} 行',
    'theme.toggle': '切换主题',
    'palette.toggle': '切换纸色（素白 / 宣纸 / 松烟）',
    'live.copy': '复制',
    'live.copied': '已复制',
    'live.frontmatter': '属性',
    'live.openLink': '⌘/Ctrl + 点击打开链接',
    'live.editBlock': '点击展开源码',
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
    'dialog.untitledTitle': '保存未命名的笔记',
    'dialog.untitledMessage': '这篇笔记还没有保存到文件。关闭前要选择保存位置吗？',
    'dialog.save': '保存',
    'dialog.discard': '不保存',
    'toast.opened': '已打开笔记',
    'toast.savedAs': '已保存为 {name}',
    'toast.saveTargetDirty': '目标文件「{name}」已在另一个标签页中打开且还有未保存修改，请先处理该标签页',
    'toast.savedNotSwitched': '已保存为 {name}，但切换文件夹已取消',
    'toast.externalChanged': '文件在外部被修改，保存时请选择处理方式',
    'toast.saveFailed': '保存失败',
    'toast.createFailed': '创建失败',
    'toast.renameFailed': '重命名失败',
    'toast.deleteFailed': '删除失败',
    'toast.needWorkspace': '请先打开一个文件夹',
};

export function t(key: string, params?: Record<string, string | number>): string {
    let msg = messages[key] ?? key;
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
