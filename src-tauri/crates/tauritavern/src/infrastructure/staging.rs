//! Private files shared by WebView byte staging and native file transfers.

use std::path::{Component, Path, PathBuf};

use tauri::{AppHandle, Manager};
use tokio::fs;
use tt_domain::errors::DomainError;

const STAGING_ROOT_NAME: &str = "tauritavern-staging";

fn staging_root(app: &AppHandle) -> Result<PathBuf, DomainError> {
    app.path()
        .app_cache_dir()
        .map(|path| path.join(STAGING_ROOT_NAME))
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to resolve file staging directory: {error}"))
        })
}

pub async fn create_staged_file(
    app: &AppHandle,
    kind: &str,
    extension: &str,
) -> Result<PathBuf, DomainError> {
    if kind.is_empty()
        || kind.len() > 48
        || !kind
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-' || ch == '_')
    {
        return Err(DomainError::InvalidData("Invalid file staging kind".into()));
    }
    let extension = extension.trim_start_matches('.').to_ascii_lowercase();
    if extension.is_empty()
        || extension.len() > 12
        || !extension.chars().all(|ch| ch.is_ascii_alphanumeric())
    {
        return Err(DomainError::InvalidData(
            "Invalid file staging extension".into(),
        ));
    }

    let directory = staging_root(app)?.join(kind);
    fs::create_dir_all(&directory).await.map_err(|error| {
        DomainError::file_io(
            "Create staging directory",
            directory.display().to_string(),
            error,
        )
    })?;
    let path = directory.join(format!("{}.{}", uuid::Uuid::new_v4().simple(), extension));
    fs::File::create(&path).await.map_err(|error| {
        DomainError::file_io("Create staged file", path.display().to_string(), error)
    })?;
    Ok(path)
}

pub async fn validate_staged_path(
    app: &AppHandle,
    file_path: &str,
) -> Result<PathBuf, DomainError> {
    let root = staging_root(app)?;
    validate_staged_path_in_root(&root, file_path).await
}

async fn validate_staged_path_in_root(
    root: &Path,
    file_path: &str,
) -> Result<PathBuf, DomainError> {
    let requested = PathBuf::from(file_path);
    if !requested.is_absolute() {
        return Err(DomainError::InvalidData(
            "File staging path must be absolute".into(),
        ));
    }
    if requested
        .components()
        .any(|component| matches!(component, Component::ParentDir | Component::CurDir))
    {
        return Err(DomainError::InvalidData(
            "File staging path must not contain relative segments".into(),
        ));
    }
    if requested.file_name().is_none() {
        return Err(DomainError::InvalidData(
            "File staging path is missing a file name".into(),
        ));
    }
    let metadata = fs::symlink_metadata(&requested).await.map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            DomainError::NotFound(format!("Staged file not found: {}", requested.display()))
        } else {
            DomainError::file_io(
                "Inspect staged file",
                requested.display().to_string(),
                error,
            )
        }
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(DomainError::InvalidData(
            "Staged path must reference a regular file".into(),
        ));
    }
    let canonical_root = fs::canonicalize(root).await.map_err(|error| {
        DomainError::file_io("Resolve staging root", root.display().to_string(), error)
    })?;
    let canonical_target = fs::canonicalize(&requested).await.map_err(|error| {
        DomainError::file_io(
            "Resolve staged file",
            requested.display().to_string(),
            error,
        )
    })?;
    if !canonical_target.starts_with(&canonical_root) || canonical_target == canonical_root {
        return Err(DomainError::InvalidData(
            "File is outside the staging directory".into(),
        ));
    }
    Ok(canonical_target)
}

pub async fn discard_file(path: &Path) -> Result<(), DomainError> {
    match fs::remove_file(path).await {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(DomainError::file_io(
            "Remove staged file",
            path.display().to_string(),
            error,
        )),
    }
}

pub async fn clear_staging_root(app: &AppHandle) -> Result<(), DomainError> {
    let root = staging_root(app)?;
    match fs::remove_dir_all(&root).await {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(DomainError::file_io(
            "Clear file staging directory",
            root.display().to_string(),
            error,
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "tauritavern-staging-{label}-{}",
                uuid::Uuid::new_v4().simple()
            ));
            std::fs::create_dir_all(&path).expect("create temp root");
            Self(path)
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[tokio::test]
    async fn validate_staged_path_rejects_parent_dir_and_directory_targets() {
        let temp = TempDirGuard::new("parent-dir");
        let staging_root = temp.0.join("staging");
        let kind_dir = staging_root.join("generic");
        std::fs::create_dir_all(&kind_dir).expect("create kind dir");
        let staged = kind_dir.join("file.bin");
        std::fs::write(&staged, b"ok").expect("write staged file");

        assert!(
            validate_staged_path_in_root(&staging_root, staged.to_str().unwrap())
                .await
                .is_ok()
        );

        let escape_root = format!("{}/..", staging_root.display());
        assert!(
            validate_staged_path_in_root(&staging_root, &escape_root)
                .await
                .is_err(),
            "parent traversal from staging root must be rejected"
        );

        let escape_kind = format!("{}/..", kind_dir.display());
        assert!(
            validate_staged_path_in_root(&staging_root, &escape_kind)
                .await
                .is_err(),
            "parent traversal from kind directory must be rejected"
        );

        assert!(
            validate_staged_path_in_root(&staging_root, kind_dir.to_str().unwrap())
                .await
                .is_err(),
            "directory path must not pass staged file validation"
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn validate_staged_path_rejects_symlinks_escaping_staging_root() {
        let temp = TempDirGuard::new("symlink");
        let staging_root = temp.0.join("staging");
        let kind_dir = staging_root.join("generic");
        std::fs::create_dir_all(&kind_dir).expect("create kind dir");
        let outside = temp.0.join("outside.txt");
        std::fs::write(&outside, b"secret").expect("write outside file");
        let link = kind_dir.join("escape.bin");
        std::os::unix::fs::symlink(&outside, &link).expect("create symlink");

        let err = validate_staged_path_in_root(&staging_root, link.to_str().unwrap())
            .await
            .expect_err("symlink inside staging must be rejected");
        assert!(matches!(err, DomainError::InvalidData(_)), "{err:?}");
    }
}
