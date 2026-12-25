use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_READ_BYTES: u64 = 32 * 1024 * 1024;
const SKIP_DIRS: [&str; 3] = ["node_modules", "target", "__pycache__"];
const NOTE_EXTS: [&str; 4] = [".md", ".markdown", ".mdown", ".txt"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub rel_path: String,
    pub is_dir: bool,
}

#[derive(Debug, Serialize)]
pub struct NoteContent {
    pub path: String,
    pub content: String,
    pub mtime: u64,
}

#[derive(Debug, Serialize)]
pub struct WriteResult {
    pub ok: bool,
    pub conflict: bool,
    pub mtime: Option<u64>,
}

fn now_nanos() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

pub fn mtime_millis(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn is_skipped_name(name: &str) -> bool {
    name.starts_with('.') || SKIP_DIRS.contains(&name)
}

pub fn is_note_file(name: &str) -> bool {
    let lower = name.to_lowercase();
    NOTE_EXTS.iter().any(|ext| lower.ends_with(ext))
}

/// Normalize a workspace-relative path. Rejects absolute paths and `..`.
pub fn normalize_rel(rel: &str) -> Result<String, String> {
    let replaced = rel.trim().replace('\\', "/");
    if replaced.starts_with('/') || replaced.contains(':') {
        return Err("必须是工作区内的相对路径".into());
    }
    let mut parts: Vec<&str> = Vec::new();
    for part in replaced.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err("路径不能超出工作区".into());
        }
        parts.push(part);
    }
    Ok(parts.join("/"))
}

fn join_rel(parent: &str, name: &str) -> Result<String, String> {
    if parent.is_empty() {
        normalize_rel(name)
    } else {
        normalize_rel(&format!("{}/{}", parent, name))
    }
}

fn parent_rel(rel: &str) -> String {
    match rel.rsplit_once('/') {
        Some((parent, _)) => parent.to_string(),
        None => String::new(),
    }
}

fn file_name_of(rel: &str) -> String {
    rel.rsplit('/').next().unwrap_or(rel).to_string()
}

/// Resolve a relative path inside the canonical workspace root, guarding against
/// traversal and symlinks that point outside the workspace. Non-existent paths are
/// resolved through their nearest existing ancestor.
pub fn ensure_within(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let norm = normalize_rel(rel)?;
    let mut path = root.to_path_buf();
    for part in norm.split('/').filter(|p| !p.is_empty()) {
        path.push(part);
    }
    if path.exists() {
        let canon = path.canonicalize().map_err(|e| format!("无法解析路径: {}", e))?;
        if !canon.starts_with(root) {
            return Err("路径不能超出工作区".into());
        }
        return Ok(canon);
    }
    let mut ancestor = path.clone();
    let mut suffix: Vec<std::ffi::OsString> = Vec::new();
    while !ancestor.exists() {
        let Some(name) = ancestor.file_name().map(|n| n.to_os_string()) else {
            return Err("无效路径".into());
        };
        suffix.push(name);
        if !ancestor.pop() {
            return Err("无效路径".into());
        }
    }
    let canon = ancestor.canonicalize().map_err(|e| format!("无法解析路径: {}", e))?;
    if !canon.starts_with(root) {
        return Err("路径不能超出工作区".into());
    }
    let mut out = canon;
    for name in suffix.into_iter().rev() {
        out.push(name);
    }
    Ok(out)
}

pub fn sanitize_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("名称不能为空".into());
    }
    if name == "." || name == ".." {
        return Err("无效名称".into());
    }
    if name.contains('/') || name.contains('\\') || name.contains(':') {
        return Err("名称不能包含路径分隔符".into());
    }
    if name.starts_with('.') {
        return Err("名称不能以 . 开头".into());
    }
    if name.chars().any(|c| c.is_control()) {
        return Err("名称包含非法字符".into());
    }
    if name.chars().count() > 200 {
        return Err("名称过长".into());
    }
    Ok(name.to_string())
}

pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or_else(|| "无效路径".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("无法创建目录: {}", e))?;
    let file_name = path
        .file_name()
        .ok_or_else(|| "无效文件名".to_string())?
        .to_string_lossy();
    let tmp = parent.join(format!(".{}.tmp-{}-{}", file_name, std::process::id(), now_nanos()));
    let existing_perms = fs::metadata(path).ok().map(|m| m.permissions());
    let write_result = (|| -> Result<(), String> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| format!("无法创建临时文件: {}", e))?;
        file.write_all(bytes).map_err(|e| format!("写入失败: {}", e))?;
        file.sync_all().map_err(|e| format!("同步失败: {}", e))?;
        Ok(())
    })();
    if let Err(err) = write_result {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = existing_perms
            .clone()
            .unwrap_or_else(|| fs::Permissions::from_mode(0o644));
        if let Err(e) = fs::set_permissions(&tmp, perms) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("无法设置权限: {}", e));
        }
    }
    #[cfg(not(unix))]
    if let Some(perms) = existing_perms {
        let _ = fs::set_permissions(&tmp, perms);
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("写入失败: {}", e));
    }
    Ok(())
}

pub fn list_dir(root: &Path, rel: &str) -> Result<Vec<Entry>, String> {
    let dir = ensure_within(root, rel)?;
    if !dir.is_dir() {
        return Err("不是文件夹".into());
    }
    let norm = normalize_rel(rel)?;
    let mut entries = Vec::new();
    let iter = fs::read_dir(&dir).map_err(|e| format!("无法读取目录: {}", e))?;
    for item in iter.flatten() {
        let name = item.file_name().to_string_lossy().to_string();
        if is_skipped_name(&name) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(item.path()) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let is_dir = meta.is_dir();
        if !is_dir && !is_note_file(&name) {
            continue;
        }
        let Ok(rel_path) = join_rel(&norm, &name) else {
            continue;
        };
        entries.push(Entry { name, rel_path, is_dir });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

pub fn read_note(root: &Path, rel: &str) -> Result<NoteContent, String> {
    let norm = normalize_rel(rel)?;
    if norm.is_empty() {
        return Err("无效文件路径".into());
    }
    let path = ensure_within(root, &norm)?;
    if !is_note_file(&file_name_of(&norm)) {
        return Err("不是笔记文件".into());
    }
    let meta = fs::metadata(&path).map_err(|_| "文件不存在".to_string())?;
    if meta.is_dir() {
        return Err("不是文件".into());
    }
    if meta.len() > MAX_READ_BYTES {
        return Err("文件过大，无法打开".into());
    }
    let bytes = fs::read(&path).map_err(|e| format!("读取失败: {}", e))?;
    let content = String::from_utf8_lossy(&bytes).into_owned();
    Ok(NoteContent {
        path: norm,
        content,
        mtime: mtime_millis(&meta),
    })
}

pub fn write_note(
    root: &Path,
    rel: &str,
    content: &str,
    expected_mtime: Option<u64>,
) -> Result<WriteResult, String> {
    let norm = normalize_rel(rel)?;
    if norm.is_empty() {
        return Err("无效文件路径".into());
    }
    let path = ensure_within(root, &norm)?;
    if !is_note_file(&file_name_of(&norm)) {
        return Err("不是笔记文件".into());
    }
    if path.is_dir() {
        return Err("目标是文件夹".into());
    }
    if let Some(expected) = expected_mtime {
        if let Ok(meta) = fs::metadata(&path) {
            let current = mtime_millis(&meta);
            if current != expected {
                return Ok(WriteResult {
                    ok: false,
                    conflict: true,
                    mtime: Some(current),
                });
            }
        }
    }
    atomic_write(&path, content.as_bytes())?;
    let meta = fs::metadata(&path).map_err(|e| format!("写入后无法读取: {}", e))?;
    Ok(WriteResult {
        ok: true,
        conflict: false,
        mtime: Some(mtime_millis(&meta)),
    })
}

fn unique_child(parent: &Path, name: &str, is_dir: bool) -> String {
    if !parent.join(name).exists() {
        return name.to_string();
    }
    let (stem, ext) = if is_dir {
        (name.to_string(), String::new())
    } else {
        match name.rsplit_once('.') {
            Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{}", e)),
            _ => (name.to_string(), String::new()),
        }
    };
    for i in 1..1000 {
        let candidate = format!("{}-{}{}", stem, i, ext);
        if !parent.join(&candidate).exists() {
            return candidate;
        }
    }
    format!("{}-{}{}", stem, now_nanos(), ext)
}

pub fn create_note(root: &Path, parent: &str, name: &str) -> Result<Entry, String> {
    let mut name = sanitize_name(name)?;
    if !is_note_file(&name) {
        name = format!("{}.md", name);
    }
    let parent_norm = normalize_rel(parent)?;
    let parent_path = ensure_within(root, &parent_norm)?;
    if !parent_path.is_dir() {
        return Err("父目录不存在".into());
    }
    let final_name = unique_child(&parent_path, &name, false);
    let rel_path = join_rel(&parent_norm, &final_name)?;
    let path = ensure_within(root, &rel_path)?;
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| format!("创建失败: {}", e))?;
    Ok(Entry {
        name: final_name,
        rel_path,
        is_dir: false,
    })
}

pub fn create_folder(root: &Path, parent: &str, name: &str) -> Result<Entry, String> {
    let name = sanitize_name(name)?;
    let parent_norm = normalize_rel(parent)?;
    let parent_path = ensure_within(root, &parent_norm)?;
    if !parent_path.is_dir() {
        return Err("父目录不存在".into());
    }
    let final_name = unique_child(&parent_path, &name, true);
    let rel_path = join_rel(&parent_norm, &final_name)?;
    let path = ensure_within(root, &rel_path)?;
    fs::create_dir(&path).map_err(|e| format!("创建失败: {}", e))?;
    Ok(Entry {
        name: final_name,
        rel_path,
        is_dir: true,
    })
}

pub fn rename_path(root: &Path, rel: &str, new_name: &str) -> Result<Entry, String> {
    let norm = normalize_rel(rel)?;
    if norm.is_empty() {
        return Err("不能重命名工作区根目录".into());
    }
    let old_path = ensure_within(root, &norm)?;
    let meta = fs::metadata(&old_path).map_err(|_| "文件不存在".to_string())?;
    let is_dir = meta.is_dir();
    let mut name = sanitize_name(new_name)?;
    if !is_dir && !is_note_file(&name) {
        let old_name = file_name_of(&norm);
        if let Some((_, ext)) = old_name.rsplit_once('.') {
            name = format!("{}.{}", name, ext);
        } else {
            name = format!("{}.md", name);
        }
    }
    let parent = parent_rel(&norm);
    let new_rel = join_rel(&parent, &name)?;
    let new_path = ensure_within(root, &new_rel)?;
    if new_path == old_path {
        return Ok(Entry {
            name,
            rel_path: new_rel,
            is_dir,
        });
    }
    if new_path.exists() {
        return Err("目标名称已存在".into());
    }
    fs::rename(&old_path, &new_path).map_err(|e| format!("重命名失败: {}", e))?;
    Ok(Entry {
        name,
        rel_path: new_rel,
        is_dir,
    })
}

pub fn move_path(root: &Path, src_rel: &str, dest_dir_rel: &str) -> Result<Entry, String> {
    let src_norm = normalize_rel(src_rel)?;
    if src_norm.is_empty() {
        return Err("不能移动工作区根目录".into());
    }
    let src_path = ensure_within(root, &src_norm)?;
    let meta = fs::metadata(&src_path).map_err(|_| "文件不存在".to_string())?;
    let is_dir = meta.is_dir();
    let dest_norm = normalize_rel(dest_dir_rel)?;
    let dest_path = ensure_within(root, &dest_norm)?;
    if !dest_path.is_dir() {
        return Err("目标不是文件夹".into());
    }
    if is_dir && dest_path.starts_with(&src_path) {
        return Err("不能移动到自身或子目录".into());
    }
    let name = file_name_of(&src_norm);
    let new_rel = join_rel(&dest_norm, &name)?;
    if new_rel == src_norm {
        return Ok(Entry {
            name,
            rel_path: new_rel,
            is_dir,
        });
    }
    let new_path = ensure_within(root, &new_rel)?;
    if new_path.exists() {
        return Err("目标名称已存在".into());
    }
    fs::rename(&src_path, &new_path).map_err(|e| format!("移动失败: {}", e))?;
    Ok(Entry {
        name,
        rel_path: new_rel,
        is_dir,
    })
}

pub fn trash_path(root: &Path, rel: &str) -> Result<(), String> {
    let norm = normalize_rel(rel)?;
    if norm.is_empty() {
        return Err("不能删除工作区根目录".into());
    }
    let path = ensure_within(root, &norm)?;
    if !path.exists() {
        return Err("文件不存在".into());
    }
    trash::delete(&path).map_err(|e| format!("移到废纸篓失败: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "mojian-test-{}-{}-{}",
            tag,
            std::process::id(),
            now_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::canonicalize(dir).unwrap()
    }

    #[test]
    fn normalize_rejects_escape() {
        assert!(normalize_rel("../etc/passwd").is_err());
        assert!(normalize_rel("/abs/path").is_err());
        assert_eq!(normalize_rel("a/./b//c.md").unwrap(), "a/b/c.md");
    }

    #[test]
    fn atomic_write_and_conflict() {
        let root = temp_root("write");
        let res = write_note(&root, "a.md", "hello", None).unwrap();
        assert!(res.ok && !res.conflict);
        let mt = res.mtime.unwrap();
        let read = read_note(&root, "a.md").unwrap();
        assert_eq!(read.content, "hello");

        // force mtime difference by touching expected
        let conflict = write_note(&root, "a.md", "changed", Some(mt.wrapping_add(1))).unwrap();
        assert!(conflict.conflict && !conflict.ok);

        let ok = write_note(&root, "a.md", "changed", Some(mt)).unwrap();
        assert!(ok.ok);
        assert_eq!(read_note(&root, "a.md").unwrap().content, "changed");
        assert!(!root.join("a.md").with_file_name(".a.md.tmp").exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn ensure_within_blocks_symlink_escape() {
        let root = temp_root("symlink");
        let outside = temp_root("outside");
        fs::write(outside.join("secret.md"), "x").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        #[cfg(unix)]
        assert!(ensure_within(&root, "link/secret.md").is_err());
        fs::remove_dir_all(&root).ok();
        fs::remove_dir_all(&outside).ok();
    }

    #[test]
    fn create_unique_and_rename() {
        let root = temp_root("create");
        let first = create_note(&root, "", "note").unwrap();
        assert_eq!(first.rel_path, "note.md");
        let second = create_note(&root, "", "note").unwrap();
        assert_eq!(second.rel_path, "note-1.md");
        let renamed = rename_path(&root, "note.md", "renamed").unwrap();
        assert_eq!(renamed.rel_path, "renamed.md");
        assert!(root.join("renamed.md").exists());
        // A dot in the new name must not drop the note extension.
        let versioned = rename_path(&root, "renamed.md", "v1.2").unwrap();
        assert_eq!(versioned.rel_path, "v1.2.md");
        assert!(root.join("v1.2.md").exists());
        let folder = create_folder(&root, "", "sub").unwrap();
        assert!(root.join("sub").is_dir());
        assert_eq!(folder.rel_path, "sub");
        let nested = create_note(&root, "sub", "child.md").unwrap();
        assert_eq!(nested.rel_path, "sub/child.md");
        let moved = move_path(&root, "sub/child.md", "").unwrap();
        assert_eq!(moved.rel_path, "child.md");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn rejections_keep_workspace_safe() {
        let root = temp_root("reject");
        fs::create_dir_all(root.join("dir")).unwrap();
        assert!(sanitize_name("../x").is_err());
        assert!(sanitize_name(".hidden").is_err());
        assert!(sanitize_name("a/b").is_err());
        assert!(read_note(&root, "").is_err());
        fs::write(root.join("image.png"), "not a note").unwrap();
        assert!(read_note(&root, "image.png").is_err());
        assert!(write_note(&root, "image.png", "x", None).is_err());
        assert!(write_note(&root, "dir", "x", None).is_err());
        assert!(rename_path(&root, "", "x").is_err());
        assert!(move_path(&root, "dir", "dir").is_err());
        assert!(trash_path(&root, "").is_err());
        assert!(ensure_within(&root, "../outside").is_err());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn rename_and_move_conflicts() {
        let root = temp_root("conflict");
        write_note(&root, "a.md", "a", None).unwrap();
        write_note(&root, "b.md", "b", None).unwrap();
        assert!(rename_path(&root, "a.md", "b.md").is_err());
        fs::create_dir_all(root.join("sub")).unwrap();
        assert!(move_path(&root, "a.md", "sub").is_ok());
        assert!(root.join("sub/a.md").exists());
        assert!(move_path(&root, "sub/a.md", "missing").is_err());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn list_filters_hidden_and_non_notes() {
        let root = temp_root("list");
        fs::create_dir_all(root.join(".hidden")).unwrap();
        fs::write(root.join("a.md"), "").unwrap();
        fs::write(root.join("image.png"), "").unwrap();
        fs::write(root.join(".dot.md"), "").unwrap();
        fs::create_dir_all(root.join("folder")).unwrap();
        let entries = list_dir(&root, "").unwrap();
        let names: Vec<String> = entries.iter().map(|e| e.name.clone()).collect();
        assert_eq!(names, vec!["folder", "a.md"]);
        fs::remove_dir_all(&root).unwrap();
    }
}
