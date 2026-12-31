use std::fs::{self, File};
use std::io::{BufWriter, Read, Seek, Write};
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions as FileOptions;
use zip::{CompressionMethod, ZipWriter};

use crate::infrastructure::paths::RuntimePaths;
use crate::infrastructure::zipkit::export_file_options;
use tt_domain::errors::DomainError;

const BUNDLE_ROOT_DIR: &str = "tauritavern-dev-bundle";

const COPY_BUFFER_BYTES: usize = 1024 * 1024;
const FILE_IO_BUFFER_BYTES: usize = 1024 * 1024;

pub struct DevLogBundleInput {
    pub meta_json: String,
    pub readme_text: String,
    pub frontend_logs_jsonl: String,
    pub backend_logs_tail_text: String,
}

pub fn export_dev_log_bundle(
    output_path: PathBuf,
    runtime_paths: &RuntimePaths,
    input: DevLogBundleInput,
) -> Result<PathBuf, DomainError> {
    let output_file = File::create(&output_path).map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to create export bundle file {}: {}",
            output_path.display(),
            error
        ))
    })?;
    let buffered_output = BufWriter::with_capacity(FILE_IO_BUFFER_BYTES, output_file);
    let mut writer = ZipWriter::new(buffered_output);

    let dir_options = FileOptions::default()
        .compression_method(CompressionMethod::Stored)
        .unix_permissions(0o755);

    writer
        .add_directory(format!("{}/", BUNDLE_ROOT_DIR), dir_options)
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to add bundle root: {error}"))
        })?;

    add_text_file(
        &mut writer,
        &format!("{}/meta.json", BUNDLE_ROOT_DIR),
        &input.meta_json,
    )?;
    add_text_file(
        &mut writer,
        &format!("{}/README.txt", BUNDLE_ROOT_DIR),
        &input.readme_text,
    )?;

    writer
        .add_directory(format!("{}/frontend/", BUNDLE_ROOT_DIR), dir_options)
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to add frontend directory: {error}"))
        })?;
    add_text_file(
        &mut writer,
        &format!("{}/frontend/logs.jsonl", BUNDLE_ROOT_DIR),
        &input.frontend_logs_jsonl,
    )?;

    writer
        .add_directory(format!("{}/backend/", BUNDLE_ROOT_DIR), dir_options)
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to add backend directory: {error}"))
        })?;
    add_text_file(
        &mut writer,
        &format!("{}/backend/tail.txt", BUNDLE_ROOT_DIR),
        &input.backend_logs_tail_text,
    )?;

    writer
        .add_directory(format!("{}/settings/", BUNDLE_ROOT_DIR), dir_options)
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to add settings directory: {error}"))
        })?;

    let mut copy_buffer = vec![0u8; COPY_BUFFER_BYTES];

    let settings_dir = runtime_paths.data_root.join("default-user");
    for file_name in [
        "tauritavern-settings.json",
        "settings.json",
        "settings/appearance.json",
        "settings/dynamic-theme.json",
        "settings/presets.json",
        "settings/layout.json",
    ] {
        let source_path = settings_dir.join(file_name);
        if !source_path.is_file() {
            continue;
        }

        let zip_path = format!("{}/settings/{}", BUNDLE_ROOT_DIR, file_name);
        if file_name == "tauritavern-settings.json" {
            let sanitized = read_sanitized_tauritavern_settings(&source_path)?;
            add_text_file(&mut writer, &zip_path, &sanitized)?;
        } else {
            add_file_from_disk(&mut writer, &source_path, &zip_path, &mut copy_buffer)?;
        }
    }

    for source_path in list_log_root_files(&runtime_paths.log_root, |name| {
        name.starts_with("tauritavern.log")
    })? {
        let file_name = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| {
                DomainError::InvalidData(format!(
                    "Invalid backend log file name: {}",
                    source_path.display()
                ))
            })?;

        let zip_path = format!("{}/backend/{}", BUNDLE_ROOT_DIR, file_name);
        add_file_from_disk(&mut writer, &source_path, &zip_path, &mut copy_buffer)?;
    }

    writer
        .add_directory(format!("{}/llm-api/", BUNDLE_ROOT_DIR), dir_options)
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to add llm-api directory: {error}"))
        })?;

    for source_path in
        list_log_root_files(&runtime_paths.log_root, |name| name.starts_with("llm-api-"))?
    {
        let file_name = source_path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| {
                DomainError::InvalidData(format!(
                    "Invalid LLM API log file name: {}",
                    source_path.display()
                ))
            })?;

        let zip_path = format!("{}/llm-api/{}", BUNDLE_ROOT_DIR, file_name);
        add_file_from_disk(&mut writer, &source_path, &zip_path, &mut copy_buffer)?;
    }

    let mut buffered_output = writer.finish().map_err(|error| {
        DomainError::InternalError(format!("Failed to finalize bundle: {error}"))
    })?;
    buffered_output.flush().map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to flush export bundle {}: {}",
            output_path.display(),
            error
        ))
    })?;

    Ok(output_path)
}

fn read_sanitized_tauritavern_settings(source_path: &Path) -> Result<String, DomainError> {
    let raw = fs::read_to_string(source_path).map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to read settings file {}: {}",
            source_path.display(),
            error
        ))
    })?;
    let Ok(mut value) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return Ok("[invalid tauritavern-settings.json omitted from dev bundle]\n".to_string());
    };
    if let Some(root) = value.as_object_mut() {
        for key in ["request_proxy", "requestProxy"] {
            if let Some(proxy) = root.get_mut(key).and_then(serde_json::Value::as_object_mut)
                && let Some(url_value) = proxy.get_mut("url")
                && let Some(raw_url) = url_value.as_str()
            {
                *url_value = serde_json::Value::String(redact_proxy_url_credentials(raw_url));
            }
        }
    }
    serde_json::to_string_pretty(&value).map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to serialize sanitized settings {}: {}",
            source_path.display(),
            error
        ))
    })
}

fn redact_proxy_url_credentials(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let parsed = reqwest::Url::parse(trimmed)
        .ok()
        .filter(reqwest::Url::has_host)
        .or_else(|| reqwest::Url::parse(&format!("http://{trimmed}")).ok());
    match parsed {
        Some(mut url) => {
            let had_credentials = !url.username().is_empty() || url.password().is_some();
            if !had_credentials {
                return trimmed.to_string();
            }
            let _ = url.set_username("");
            let _ = url.set_password(None);
            url.to_string().trim_end_matches('/').to_string()
        }
        None if trimmed.contains('@') => "[redacted proxy url]".to_string(),
        None => trimmed.to_string(),
    }
}

fn add_text_file(
    writer: &mut ZipWriter<impl Write + Seek>,
    zip_path: &str,
    content: &str,
) -> Result<(), DomainError> {
    writer
        .start_file(zip_path, export_file_options(zip_path))
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to add {zip_path}: {error}"))
        })?;

    writer.write_all(content.as_bytes()).map_err(|error| {
        DomainError::InternalError(format!("Failed to write archive entry {zip_path}: {error}"))
    })?;

    Ok(())
}

fn add_file_from_disk(
    writer: &mut ZipWriter<impl Write + Seek>,
    source_path: &Path,
    zip_path: &str,
    copy_buffer: &mut [u8],
) -> Result<(), DomainError> {
    let file_options = export_file_options(source_path);

    writer.start_file(zip_path, file_options).map_err(|error| {
        DomainError::InternalError(format!("Failed to add {zip_path} to archive: {error}"))
    })?;

    let mut source_file = File::open(source_path).map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to open source file {}: {}",
            source_path.display(),
            error
        ))
    })?;

    loop {
        let bytes_read = source_file.read(copy_buffer).map_err(|error| {
            DomainError::InternalError(format!(
                "Failed to read source file {}: {}",
                source_path.display(),
                error
            ))
        })?;
        if bytes_read == 0 {
            break;
        }

        writer
            .write_all(&copy_buffer[..bytes_read])
            .map_err(|error| {
                DomainError::InternalError(format!(
                    "Failed to write archive entry {zip_path}: {error}"
                ))
            })?;
    }

    Ok(())
}

fn list_log_root_files(
    log_root: &Path,
    predicate: impl Fn(&str) -> bool,
) -> Result<Vec<PathBuf>, DomainError> {
    let mut files = Vec::new();

    let entries = fs::read_dir(log_root).map_err(|error| {
        DomainError::InternalError(format!(
            "Failed to read log directory {}: {}",
            log_root.display(),
            error
        ))
    })?;

    for entry in entries {
        let entry = entry.map_err(|error| {
            DomainError::InternalError(format!(
                "Failed to read log directory entry {}: {}",
                log_root.display(),
                error
            ))
        })?;

        let file_type = entry.file_type().map_err(|error| {
            DomainError::InternalError(format!(
                "Failed to read log directory entry type {}: {}",
                entry.path().display(),
                error
            ))
        })?;

        if !file_type.is_file() {
            continue;
        }

        let file_name = entry.file_name();
        let file_name = file_name.to_string_lossy();
        if !predicate(&file_name) {
            continue;
        }

        files.push(entry.path());
    }

    files.sort_by(|left, right| {
        let left_name = left
            .file_name()
            .map(|value| value.to_string_lossy())
            .unwrap_or_else(|| std::borrow::Cow::Borrowed(""));
        let right_name = right
            .file_name()
            .map(|value| value.to_string_lossy())
            .unwrap_or_else(|| std::borrow::Cow::Borrowed(""));
        left_name.cmp(&right_name)
    });
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "tauritavern-dev-bundle-{label}-{}",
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

    #[test]
    fn export_dev_log_bundle_redacts_request_proxy_credentials() {
        let temp = TempDirGuard::new("proxy-redact");
        let data_root = temp.0.join("data");
        let log_root = temp.0.join("logs");
        let settings_dir = data_root.join("default-user");
        std::fs::create_dir_all(&settings_dir).expect("create settings dir");
        std::fs::create_dir_all(&log_root).expect("create log dir");

        let original_settings = serde_json::json!({
            "request_proxy": {
                "enabled": true,
                "url": "http://proxyuser:supersecretpass@proxy.internal:7890",
                "bypass": ["localhost"]
            }
        })
        .to_string();
        let settings_path = settings_dir.join("tauritavern-settings.json");
        std::fs::write(&settings_path, &original_settings).expect("write settings");

        let output_path = temp.0.join("bundle.zip");
        let runtime_paths = RuntimePaths {
            mode: crate::infrastructure::paths::RuntimeMode::Standard,
            app_root: temp.0.clone(),
            data_root,
            log_root,
            archive_imports_root: temp.0.join("imports"),
            archive_exports_root: temp.0.join("exports"),
        };
        export_dev_log_bundle(
            output_path.clone(),
            &runtime_paths,
            DevLogBundleInput {
                meta_json: "{}".to_string(),
                readme_text: "readme".to_string(),
                frontend_logs_jsonl: String::new(),
                backend_logs_tail_text: String::new(),
            },
        )
        .expect("export bundle");

        let mut archive =
            zip::ZipArchive::new(File::open(&output_path).expect("open bundle")).expect("zip");
        let mut entry = archive
            .by_name("tauritavern-dev-bundle/settings/tauritavern-settings.json")
            .expect("settings entry in bundle");
        let mut exported = String::new();
        entry.read_to_string(&mut exported).expect("read settings");

        assert!(
            !exported.contains("supersecretpass"),
            "exported settings must not contain proxy password: {exported}"
        );
        assert!(
            !exported.contains("proxyuser"),
            "exported settings must not contain proxy username: {exported}"
        );
        assert!(exported.contains("proxy.internal:7890"), "{exported}");
        // Original file on disk must remain untouched.
        assert_eq!(
            std::fs::read_to_string(&settings_path).expect("read original"),
            original_settings
        );
    }
}
