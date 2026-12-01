use std::path::PathBuf;
use std::sync::Arc;

use chrono::TimeZone;
use serde::Serialize;
use tauri::AppHandle;

use crate::infrastructure::logging::devtools::{BackendLogEntry, BackendLogStore};
use crate::infrastructure::logging::llm_api_logs::{
    LlmApiLogEntryPreview, LlmApiLogEntryRaw, LlmApiLogIndexEntry, LlmApiLogStore, LlmApiRawKind,
};
use crate::infrastructure::paths::RuntimePaths;
use crate::infrastructure::staging;
use tt_adapter_archive::{DevLogBundleInput, export_dev_log_bundle};
use tt_application::dto::dev_observability_dto::{
    BackendLogEntryDto, DevBundleVersionDto, FrontendLogEntrySnapshotDto, LlmApiLogIndexEntryDto,
    LlmApiLogPreviewDto, LlmApiLogRawDto, LlmApiRawKindDto,
};
use tt_domain::errors::DomainError;

pub struct DevObservabilityHub {
    app_handle: AppHandle,
    runtime_paths: RuntimePaths,
    backend_logs: Arc<BackendLogStore>,
    llm_api_logs: Arc<LlmApiLogStore>,
}

impl DevObservabilityHub {
    pub fn new(
        app_handle: AppHandle,
        runtime_paths: RuntimePaths,
        backend_logs: Arc<BackendLogStore>,
        llm_api_logs: Arc<LlmApiLogStore>,
    ) -> Self {
        Self {
            app_handle,
            runtime_paths,
            backend_logs,
            llm_api_logs,
        }
    }

    pub fn set_backend_stream_enabled(&self, enabled: bool) {
        self.backend_logs.set_stream_enabled(enabled);
    }

    pub fn tail_backend_logs(&self, limit: usize) -> Vec<BackendLogEntryDto> {
        self.backend_logs
            .tail(limit)
            .into_iter()
            .map(backend_log_entry_dto)
            .collect()
    }

    pub fn set_llm_api_stream_enabled(&self, enabled: bool) {
        self.llm_api_logs.set_stream_enabled(enabled);
    }

    pub fn apply_llm_api_log_retention(&self, keep: u32) {
        self.llm_api_logs.apply_settings(keep);
    }

    pub fn tail_llm_api_index(&self, limit: usize) -> Vec<LlmApiLogIndexEntryDto> {
        self.llm_api_logs
            .tail_index(limit)
            .into_iter()
            .map(llm_api_log_index_entry_dto)
            .collect()
    }

    pub async fn get_llm_api_preview(&self, id: u64) -> Result<LlmApiLogPreviewDto, DomainError> {
        let entry = self.llm_api_logs.get_preview(id).await.map_err(|error| {
            DomainError::InternalError(format!("Failed to read LLM API log preview: {error}"))
        })?;

        Ok(llm_api_log_preview_dto(entry))
    }

    pub async fn get_llm_api_raw(&self, id: u64) -> Result<LlmApiLogRawDto, DomainError> {
        let entry = self.llm_api_logs.get_raw(id).await.map_err(|error| {
            DomainError::InternalError(format!("Failed to read LLM API log raw: {error}"))
        })?;

        Ok(llm_api_log_raw_dto(entry))
    }

    pub async fn export_bundle(
        &self,
        frontend_entries: Vec<FrontendLogEntrySnapshotDto>,
        version: DevBundleVersionDto,
        include_content: bool,
    ) -> Result<PathBuf, DomainError> {
        let backend_tail = self.tail_backend_logs(800);
        let meta = DevLogBundleMeta {
            exported_at: chrono::Utc::now().to_rfc3339(),
            os: crate::platform::identity::HOST_IDENTITY
                .platform
                .as_str()
                .to_string(),
            arch: std::env::consts::ARCH.to_string(),
            content_included: include_content,
            runtime_paths: include_content.then(|| DevLogBundleRuntimePaths {
                data_root: self.runtime_paths.data_root.to_string_lossy().to_string(),
                log_root: self.runtime_paths.log_root.to_string_lossy().to_string(),
            }),
            version,
        };

        let meta_json = serde_json::to_string_pretty(&meta).map_err(|error| {
            DomainError::InternalError(format!("Failed to serialize dev bundle metadata: {error}"))
        })?;

        let frontend_logs_jsonl = if include_content {
            format_frontend_jsonl(&frontend_entries)?
        } else {
            format_log_summary(frontend_entries.iter().map(|entry| {
                serde_json::json!({ "id": entry.id, "timestampMs": entry.timestamp_ms, "level": entry.level, "target": entry.target })
            }))?
        };
        let backend_logs_tail_text = if include_content {
            format_backend_tail(&backend_tail)
        } else {
            format_log_summary(backend_tail.iter().map(|entry| {
                serde_json::json!({ "id": entry.id, "timestampMs": entry.timestamp_ms, "level": entry.level, "target": entry.target })
            }))?
        };
        let index = self.tail_llm_api_index(800);
        let index = if include_content {
            serde_json::to_value(index)
        } else {
            // Endpoint paths and queries can contain credentials.
            let summary = index
                .iter()
                .map(|entry| {
                    serde_json::json!({
                        "id": entry.id,
                        "timestampMs": entry.timestamp_ms,
                        "level": entry.level,
                        "ok": entry.ok,
                        "source": entry.source,
                        "model": entry.model,
                        "durationMs": entry.duration_ms,
                        "stream": entry.stream,
                    })
                })
                .collect();
            Ok(serde_json::Value::Array(summary))
        }
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to serialize API log index: {error}"))
        })?;
        let llm_api_index_json = serde_json::to_string_pretty(&index).map_err(|error| {
            DomainError::InternalError(format!("Failed to serialize API log index: {error}"))
        })?;
        let readme_text = bundle_readme(include_content);

        let output_path =
            staging::create_staged_file(&self.app_handle, "dev-bundle", "zip").await?;
        let staged_path = output_path.clone();
        let runtime_paths = self.runtime_paths.clone();

        let result = tauri::async_runtime::spawn_blocking(move || {
            export_dev_log_bundle(
                output_path,
                &runtime_paths.data_root,
                &runtime_paths.log_root,
                DevLogBundleInput {
                    meta_json,
                    readme_text,
                    frontend_logs_jsonl,
                    backend_logs_tail_text,
                    llm_api_index_json,
                    include_content,
                },
            )
        })
        .await
        .map_err(|error| {
            DomainError::InternalError(format!("Export bundle task join error: {error}"))
        })
        .and_then(|result| result);
        if result.is_err()
            && let Err(error) = staging::discard_file(&staged_path).await
        {
            tracing::warn!(%error, "Failed to discard incomplete dev bundle");
        }
        result
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DevLogBundleMeta {
    exported_at: String,
    os: String,
    arch: String,
    content_included: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    runtime_paths: Option<DevLogBundleRuntimePaths>,
    version: DevBundleVersionDto,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DevLogBundleRuntimePaths {
    data_root: String,
    log_root: String,
}

fn backend_log_entry_dto(entry: BackendLogEntry) -> BackendLogEntryDto {
    BackendLogEntryDto {
        id: entry.id,
        timestamp_ms: entry.timestamp_ms,
        level: entry.level,
        target: entry.target,
        message: entry.message,
    }
}

fn llm_api_raw_kind_dto(kind: LlmApiRawKind) -> LlmApiRawKindDto {
    match kind {
        LlmApiRawKind::Json => LlmApiRawKindDto::Json,
        LlmApiRawKind::Sse => LlmApiRawKindDto::Sse,
    }
}

fn llm_api_log_index_entry_dto(entry: LlmApiLogIndexEntry) -> LlmApiLogIndexEntryDto {
    LlmApiLogIndexEntryDto {
        id: entry.id,
        timestamp_ms: entry.timestamp_ms,
        level: entry.level,
        ok: entry.ok,
        source: entry.source,
        model: entry.model,
        endpoint: entry.endpoint,
        duration_ms: entry.duration_ms,
        stream: entry.stream,
    }
}

fn llm_api_log_preview_dto(entry: LlmApiLogEntryPreview) -> LlmApiLogPreviewDto {
    LlmApiLogPreviewDto {
        id: entry.id,
        timestamp_ms: entry.timestamp_ms,
        level: entry.level,
        ok: entry.ok,
        source: entry.source,
        model: entry.model,
        endpoint: entry.endpoint,
        duration_ms: entry.duration_ms,
        stream: entry.stream,
        error_message: entry.error_message,
        request_readable: entry.request_readable,
        response_readable: entry.response_readable,
        response_raw_kind: entry.response_raw_kind.map(llm_api_raw_kind_dto),
    }
}

fn llm_api_log_raw_dto(entry: LlmApiLogEntryRaw) -> LlmApiLogRawDto {
    LlmApiLogRawDto {
        id: entry.id,
        request_raw: entry.request_raw,
        response_raw: entry.response_raw,
        response_raw_kind: entry.response_raw_kind.map(llm_api_raw_kind_dto),
    }
}

fn format_log_timestamp(ms: i64) -> String {
    let Some(ts) = chrono::Utc.timestamp_millis_opt(ms).single() else {
        return format!("Invalid({ms})");
    };

    ts.to_rfc3339()
}

fn format_backend_tail(entries: &[BackendLogEntryDto]) -> String {
    let mut out = String::new();
    for entry in entries {
        out.push_str(&format!(
            "[{}] [{}] [{}] {}\n",
            format_log_timestamp(entry.timestamp_ms),
            entry.level,
            entry.target,
            entry.message
        ));
    }

    out
}

fn format_frontend_jsonl(entries: &[FrontendLogEntrySnapshotDto]) -> Result<String, DomainError> {
    let mut out = String::new();

    for entry in entries {
        let line = serde_json::to_string(entry).map_err(|error| {
            DomainError::InternalError(format!("Failed to serialize frontend log entry: {error}"))
        })?;
        out.push_str(&line);
        out.push('\n');
    }

    Ok(out)
}

fn format_log_summary(
    entries: impl Iterator<Item = serde_json::Value>,
) -> Result<String, DomainError> {
    entries
        .map(|entry| serde_json::to_string(&entry))
        .collect::<Result<Vec<_>, _>>()
        .map(|lines| lines.join("\n"))
        .map_err(|error| {
            DomainError::InternalError(format!("Failed to serialize log summary: {error}"))
        })
}

fn bundle_readme(include_content: bool) -> String {
    if !include_content {
        return "TauriTavern technical report\n\nVersion, platform, log timestamps/levels/sources and API request metadata only.\nChat files, log messages, settings and API request/response bodies are excluded.\n".into();
    }

    [
        "TauriTavern dev bundle (for bug reports)",
        "",
        "- frontend/logs.jsonl: preview only (truncated/summarized).",
        "- backend/*.log: full backend file logs (may include forwarded frontend logs).",
        "- llm-api/*: LLM API request/response raw logs (may contain prompts/responses).",
        "- settings/*: app settings snapshot (may contain private endpoint or extension settings).",
        "",
        "Review files before sharing.",
        "",
    ]
    .join("\n")
}
