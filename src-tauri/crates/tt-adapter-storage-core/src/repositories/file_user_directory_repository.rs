use async_trait::async_trait;
use std::path::{Component, Path, PathBuf};
use tokio::fs;

use tt_domain::errors::DomainError;
use tt_domain::models::user_directory::UserDirectory;
use tt_ports::repositories::user_directory_repository::UserDirectoryRepository;

fn validate_user_handle(handle: &str) -> Result<(), DomainError> {
    if handle.is_empty() || handle.trim() != handle {
        return Err(DomainError::InvalidData("Invalid user handle".to_string()));
    }
    if handle.contains('/')
        || handle.contains('\\')
        || handle.contains('\0')
        || handle.chars().any(char::is_control)
    {
        return Err(DomainError::InvalidData("Invalid user handle".to_string()));
    }
    if handle.len() >= 2 && handle.as_bytes()[1] == b':' {
        return Err(DomainError::InvalidData("Invalid user handle".to_string()));
    }

    let mut components = Path::new(handle).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(_)), None) => Ok(()),
        _ => Err(DomainError::InvalidData("Invalid user handle".to_string())),
    }
}

pub struct FileUserDirectoryRepository {
    data_root: PathBuf,
}

impl FileUserDirectoryRepository {
    pub fn new(data_root: PathBuf) -> Self {
        tracing::debug!(
            "User directory repository initialized with data root: {:?}",
            data_root
        );

        Self { data_root }
    }

    async fn create_directories(&self, directories: &UserDirectory) -> Result<(), DomainError> {
        tracing::info!("Creating directories for user: {}", directories.handle);

        for dir in directories.all_directories() {
            if !dir.exists() {
                tracing::debug!("Creating directory: {:?}", dir);
                fs::create_dir_all(dir).await.map_err(|e| {
                    tracing::error!("Failed to create directory {:?}: {}", dir, e);
                    DomainError::InternalError(format!("Failed to create directory: {}", e))
                })?;
            }
        }

        tracing::info!(
            "Successfully created directories for user: {}",
            directories.handle
        );
        Ok(())
    }
}

#[async_trait]
impl UserDirectoryRepository for FileUserDirectoryRepository {
    async fn get_user_directory(&self, handle: &str) -> Result<UserDirectory, DomainError> {
        tracing::debug!("Getting user directory for: {}", handle);
        validate_user_handle(handle)?;
        Ok(UserDirectory::new(&self.data_root, handle))
    }

    async fn get_default_user_directory(&self) -> Result<UserDirectory, DomainError> {
        tracing::debug!("Getting default user directory");
        Ok(UserDirectory::default_user(&self.data_root))
    }

    async fn ensure_user_directories_exist(&self, handle: &str) -> Result<(), DomainError> {
        let directories = self.get_user_directory(handle).await?;
        self.create_directories(&directories).await
    }

    async fn ensure_default_user_directories_exist(&self) -> Result<(), DomainError> {
        let directories = self.get_default_user_directory().await?;
        self.create_directories(&directories).await
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use tt_domain::errors::DomainError;
    use tt_ports::repositories::user_directory_repository::UserDirectoryRepository;

    use super::FileUserDirectoryRepository;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "tauritavern-user-dir-{label}-{}",
                uuid::Uuid::new_v4()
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
    async fn rejects_traversal_and_absolute_user_handles() {
        let temp = TempDirGuard::new("traversal");
        let data_root = temp.0.join("data");
        std::fs::create_dir_all(&data_root).expect("create data root");
        let escaped_dir = temp.0.join("escaped");
        let repo = FileUserDirectoryRepository::new(data_root.clone());

        for invalid in [
            "",
            ".",
            "..",
            "../escaped",
            "a/b",
            "a\\b",
            "bad\0handle",
            escaped_dir.to_str().unwrap(),
        ] {
            let dir_err = repo
                .get_user_directory(invalid)
                .await
                .expect_err(&format!("get_user_directory should reject {invalid:?}"));
            assert!(
                matches!(dir_err, DomainError::InvalidData(_)),
                "unexpected error for {invalid:?}: {dir_err:?}"
            );

            let ensure_err = repo
                .ensure_user_directories_exist(invalid)
                .await
                .expect_err(&format!(
                    "ensure_user_directories_exist should reject {invalid:?}"
                ));
            assert!(
                matches!(ensure_err, DomainError::InvalidData(_)),
                "unexpected error for {invalid:?}: {ensure_err:?}"
            );
        }

        assert!(
            !escaped_dir.exists(),
            "escaped directory must never be created"
        );
    }
}
