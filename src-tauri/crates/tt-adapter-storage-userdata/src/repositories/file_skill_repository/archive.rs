use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::Path;

use zip::ZipWriter;

use super::package::collect_skill_files;
use super::paths::normalize_skill_path;
use super::{MAX_FILES, MAX_SINGLE_FILE_BYTES, MAX_TOTAL_BYTES, MAX_ZIP_COMPRESSION_RATIO};
use crate::zipkit;
use tt_domain::errors::DomainError;

pub(super) fn extract_archive(archive_path: &Path, destination: &Path) -> Result<(), DomainError> {
    let file = fs::File::open(archive_path).map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to open Skill archive '{}': {}",
            archive_path.display(),
            error
        ))
    })?;
    let mut archive = zip::ZipArchive::new(file).map_err(|error| {
        DomainError::InvalidData(format!(
            "Failed to read Skill archive '{}': {}",
            archive_path.display(),
            error
        ))
    })?;
    if archive.len() > MAX_FILES {
        return Err(DomainError::InvalidData(format!(
            "Skill archive must contain <= {MAX_FILES} entries"
        )));
    }

    let mut total_bytes = 0u64;
    let mut extracted_total_bytes = 0u64;
    for index in 0..archive.len() {
        let entry = archive.by_index(index).map_err(|error| {
            DomainError::InvalidData(format!("Failed to read Skill archive entry: {error}"))
        })?;
        if zipkit::zip_entry_is_symlink(&entry) {
            return Err(DomainError::InvalidData(format!(
                "Skill archive entry cannot be a symlink: {}",
                entry.name()
            )));
        }
        let expected_size = entry.size();
        if expected_size > MAX_SINGLE_FILE_BYTES {
            return Err(DomainError::InvalidData(format!(
                "Skill archive entry '{}' exceeds {} bytes",
                entry.name(),
                MAX_SINGLE_FILE_BYTES
            )));
        }
        if expected_size > 0 && entry.compressed_size() == 0 {
            return Err(DomainError::InvalidData(format!(
                "Skill archive entry '{}' has an invalid compressed size",
                entry.name()
            )));
        }
        if entry.compressed_size() > 0
            && expected_size / entry.compressed_size() > MAX_ZIP_COMPRESSION_RATIO
        {
            return Err(DomainError::InvalidData(format!(
                "Skill archive entry '{}' has an excessive compression ratio",
                entry.name()
            )));
        }
        total_bytes = total_bytes
            .checked_add(expected_size)
            .ok_or_else(|| DomainError::InvalidData("Skill archive is too large".to_string()))?;
        if total_bytes > MAX_TOTAL_BYTES {
            return Err(DomainError::InvalidData(format!(
                "Skill archive exceeds {} bytes",
                MAX_TOTAL_BYTES
            )));
        }

        let (entry_path, display_name) = zipkit::enclosed_zip_entry_path_with_name(&entry)?;
        let display_name = display_name.to_string();
        let raw_path = entry_path.to_string_lossy().to_string();
        if is_ignored_archive_path(&raw_path) {
            continue;
        }
        let path = normalize_skill_path(&raw_path)?;
        if entry.is_dir() {
            fs::create_dir_all(destination.join(path)).map_err(|error| {
                DomainError::InternalError(format!(
                    "Failed to create Skill archive directory '{}': {}",
                    display_name, error
                ))
            })?;
            continue;
        }

        let target = destination.join(path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| {
                DomainError::InternalError(format!(
                    "Failed to create Skill archive parent '{}': {}",
                    parent.display(),
                    error
                ))
            })?;
        }
        let mut output = fs::File::create(&target).map_err(|error| {
            DomainError::InternalError(format!(
                "Failed to create Skill archive file '{}': {}",
                target.display(),
                error
            ))
        })?;
        let remaining_budget = MAX_TOTAL_BYTES.saturating_sub(extracted_total_bytes);
        let entry_limit = expected_size.min(MAX_SINGLE_FILE_BYTES).min(remaining_budget);
        let mut limited = entry.take(entry_limit.saturating_add(1));
        let written = std::io::copy(&mut limited, &mut output).map_err(|error| {
            DomainError::InvalidData(format!(
                "Failed to extract Skill archive file '{}': {}",
                display_name, error
            ))
        })?;
        if written > entry_limit || written != expected_size {
            return Err(DomainError::InvalidData(format!(
                "Skill archive entry '{}' size mismatch: extracted {} bytes, declared {}",
                display_name, written, expected_size
            )));
        }
        extracted_total_bytes = extracted_total_bytes.saturating_add(written);
    }
    Ok(())
}

pub(super) fn export_skill_dir(root: &Path) -> Result<Vec<u8>, DomainError> {
    let files = collect_skill_files(root)?;
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    for file in &files {
        let path = root.join(&file.path);
        writer
            .start_file(file.path.as_str(), zipkit::export_file_options(&path))
            .map_err(|error| {
                DomainError::InternalError(format!(
                    "Failed to add Skill export file '{}': {}",
                    file.path, error
                ))
            })?;
        let bytes = fs::read(&path).map_err(|error| {
            DomainError::InternalError(format!(
                "Failed to read Skill export file '{}': {}",
                path.display(),
                error
            ))
        })?;
        writer.write_all(&bytes).map_err(|error| {
            DomainError::InternalError(format!(
                "Failed to write Skill export file '{}': {}",
                file.path, error
            ))
        })?;
    }

    let cursor = writer.finish().map_err(|error| {
        DomainError::InternalError(format!("Failed to finish Skill export archive: {error}"))
    })?;
    Ok(cursor.into_inner())
}

fn is_ignored_archive_path(path: &str) -> bool {
    path.split('/').any(|segment| segment == "__MACOSX")
        || path.ends_with(".DS_Store")
        || path
            .split('/')
            .next_back()
            .is_some_and(|name| name.starts_with("._"))
}
