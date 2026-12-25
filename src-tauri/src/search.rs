use serde::Serialize;
use std::fs;
use std::path::Path;

use crate::fs_ops::{is_note_file, is_skipped_name};

const MAX_HITS: usize = 200;
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_CONTENT_HITS_PER_FILE: usize = 3;

#[derive(Debug, Clone, Serialize)]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub line: Option<u32>,
    pub snippet: Option<String>,
}

/// Find `query_lower` in `line` without assuming lowercase byte offsets map back
/// to the original string (case folding can change byte/char lengths, e.g. ẞ → ß).
/// Returns `(start_char, end_char)` in original character indices.
fn find_case_insensitive(line: &str, query_lower: &str) -> Option<(usize, usize)> {
    if query_lower.is_empty() {
        return None;
    }
    let query_chars: Vec<char> = query_lower.chars().collect();
    let mut lowered: Vec<(char, usize)> = Vec::new();
    for (idx, ch) in line.chars().enumerate() {
        for lc in ch.to_lowercase() {
            lowered.push((lc, idx));
        }
    }
    if lowered.len() < query_chars.len() {
        return None;
    }
    let first = query_chars[0];
    'outer: for start in 0..=(lowered.len() - query_chars.len()) {
        if lowered[start].0 != first {
            continue;
        }
        for (offset, &qc) in query_chars.iter().enumerate().skip(1) {
            if lowered[start + offset].0 != qc {
                continue 'outer;
            }
        }
        let start_char = lowered[start].1;
        let end_char = lowered[start + query_chars.len() - 1].1 + 1;
        return Some((start_char, end_char));
    }
    None
}

fn snippet_for(line: &str, query_lower: &str) -> String {
    let line_chars: Vec<char> = line.chars().collect();
    let Some((match_start, match_end)) = find_case_insensitive(line, query_lower) else {
        return line.trim().chars().take(120).collect();
    };
    let start = match_start.saturating_sub(30);
    let end = (match_end + 70).min(line_chars.len());
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(line_chars[start..end].iter());
    if end < line_chars.len() {
        out.push('…');
    }
    out.trim().to_string()
}

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(String, std::path::PathBuf)>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(iter) = fs::read_dir(dir) else {
        return;
    };
    let mut children: Vec<_> = iter.flatten().collect();
    children.sort_by_key(|e| e.file_name());
    for child in children {
        if out.len() >= limit {
            return;
        }
        let name = child.file_name().to_string_lossy().to_string();
        if is_skipped_name(&name) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(child.path()) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            collect_files(root, &child.path(), out, limit);
        } else if is_note_file(&name) {
            if let Ok(rel) = child.path().strip_prefix(root) {
                let rel = rel.to_string_lossy().replace('\\', "/");
                out.push((rel, child.path()));
            }
        }
    }
}

pub fn search_workspace(root: &Path, query: &str) -> Vec<SearchHit> {
    let query = query.trim();
    if query.is_empty() {
        return Vec::new();
    }
    let query_lower = query.to_lowercase();
    let mut files: Vec<(String, std::path::PathBuf)> = Vec::new();
    // Collect up to a generous number of notes to keep search responsive on huge vaults.
    collect_files(root, root, &mut files, 20000);

    let mut hits: Vec<SearchHit> = Vec::new();
    for (rel, path) in files {
        if hits.len() >= MAX_HITS {
            break;
        }
        let name = rel.rsplit('/').next().unwrap_or(&rel).to_string();
        if name.to_lowercase().contains(&query_lower) {
            hits.push(SearchHit {
                path: rel.clone(),
                name: name.clone(),
                line: None,
                snippet: None,
            });
        }
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if meta.len() > MAX_FILE_BYTES {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        let content = String::from_utf8_lossy(&bytes);
        let mut count = 0;
        for (idx, line) in content.lines().enumerate() {
            if hits.len() >= MAX_HITS || count >= MAX_CONTENT_HITS_PER_FILE {
                break;
            }
            if line.to_lowercase().contains(&query_lower) {
                hits.push(SearchHit {
                    path: rel.clone(),
                    name: name.clone(),
                    line: Some((idx + 1) as u32),
                    snippet: Some(snippet_for(line, &query_lower)),
                });
                count += 1;
            }
        }
    }
    hits.sort_by(|a, b| {
        let an = a.line.is_none();
        let bn = b.line.is_none();
        bn.cmp(&an)
            .then_with(|| a.path.cmp(&b.path))
            .then_with(|| a.line.cmp(&b.line))
    });
    hits.truncate(MAX_HITS);
    hits
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fs_ops::create_note;

    #[test]
    fn finds_name_and_content_hits() {
        let dir = std::env::temp_dir().join(format!(
            "mojian-search-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(dir.join("notes")).unwrap();
        fs::write(dir.join("notes/alpha.md"), "hello world\nsecond Rust line\n").unwrap();
        fs::write(dir.join("beta.md"), "nothing here\n").unwrap();
        let hits = search_workspace(&dir, "rust");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].path, "notes/alpha.md");
        assert_eq!(hits[0].line, Some(2));

        let name_hits = search_workspace(&dir, "beta");
        assert!(name_hits.iter().any(|h| h.path == "beta.md" && h.line.is_none()));
        fs::remove_dir_all(&dir).unwrap();
        let _ = create_note;
    }

    #[test]
    fn limits_hits_per_file_and_skips_hidden() {
        let dir = std::env::temp_dir().join(format!(
            "mojian-search-limits-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(dir.join(".hidden")).unwrap();
        fs::write(dir.join(".hidden/secret.md"), "needle\n").unwrap();
        fs::write(
            dir.join("many.md"),
            "needle 1\nneedle 2\nneedle 3\nneedle 4\nNEEDLE 5\n",
        )
        .unwrap();
        let hits = search_workspace(&dir, "needle");
        assert_eq!(hits.len(), MAX_CONTENT_HITS_PER_FILE);
        assert!(hits.iter().all(|h| h.path == "many.md"));
        assert_eq!(hits[0].line, Some(1));
        assert_eq!(hits[2].line, Some(3));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn snippet_centers_on_match() {
        let line = "prefix ".repeat(10) + "target" + &" suffix".repeat(20);
        let snippet = snippet_for(&line, "target");
        assert!(snippet.contains("target"));
        assert!(snippet.starts_with('…'));
        assert!(snippet.ends_with('…'));
        assert_eq!(snippet_for("中文 target 中文", "target").contains("target"), true);
    }

    #[test]
    fn snippet_handles_case_folding_with_different_char_lengths() {
        // ẞ (3 bytes) lowercases to ß (2 bytes): old byte-index slicing panicked here.
        let snippet = snippet_for("ẞtarget tail", "target");
        assert!(snippet.contains("target"));
        let snippet = snippet_for("Ktarget", "target");
        assert!(snippet.contains("target"));
    }
}
