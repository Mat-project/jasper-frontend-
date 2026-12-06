"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  X,
  CloudUpload,
  PlusCircle,
  FolderInput,
  FileArchive,
  Loader2,
  Trash2,
  Lock,
  RotateCcw,
  FileText,
  Scale,
} from "lucide-react";
import apiClient, { extractErrorMessage, getBaseUrl } from "@/lib/api/client";
import { dispatchApiError } from "@/components/DiagnosticErrorModal";
import { useProjectWorkspace } from "../WorkspaceProvider";

const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB per archive
const MAX_BATCH_FILES = 10;

function fileKey(f: File): string {
  return `${f.name}-${f.size}-${f.lastModified}`;
}

const SUPPORTED_ARCHIVE_EXTS = [
  ".zip",
  ".rar",
  ".7z",
  ".tar",
  ".tgz",
  ".tar.gz",
  ".tar.bz2",
  ".tbz2",
  ".tar.xz",
  ".txz",
];

type ArchiveTypeLabel = "ZIP" | "RAR" | "TAR" | "7Z";

function isSupportedArchive(name: string): boolean {
  const lower = (name || "").toLowerCase();
  return SUPPORTED_ARCHIVE_EXTS.some((ext) => lower.endsWith(ext));
}

function getArchiveTypeLabel(name: string): ArchiveTypeLabel {
  const lower = (name || "").toLowerCase();
  if (lower.endsWith(".rar")) return "RAR";
  if (lower.endsWith(".7z")) return "7Z";
  if (
    lower.endsWith(".tar") ||
    lower.endsWith(".tgz") ||
    lower.endsWith(".tar.gz") ||
    lower.endsWith(".tar.bz2") ||
    lower.endsWith(".tbz2") ||
    lower.endsWith(".tar.xz") ||
    lower.endsWith(".txz")
  ) {
    return "TAR";
  }
  return "ZIP";
}

function getArchiveBadgeClass(type: ArchiveTypeLabel): string {
  switch (type) {
    case "RAR":
      return "bg-purple-50 text-purple-700 border-purple-200";
    case "TAR":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "7Z":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    default:
      return "bg-blue-50 text-blue-700 border-blue-200";
  }
}

function getArchiveMimeType(f: File): string {
  if (f.type) return f.type;
  const lower = f.name.toLowerCase();
  if (lower.endsWith(".rar")) return "application/vnd.rar";
  if (lower.endsWith(".7z")) return "application/x-7z-compressed";
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) return "application/gzip";
  if (lower.endsWith(".tar.bz2") || lower.endsWith(".tbz2")) return "application/x-bzip2";
  if (lower.endsWith(".tar.xz") || lower.endsWith(".txz")) return "application/x-xz";
  if (lower.endsWith(".tar")) return "application/x-tar";
  return "application/zip";
}

/** Safely converts any error value (string, object, Error) to a displayable string */
function toErrorString(err: unknown): string {
  if (!err) return "An unknown error occurred.";
  if (typeof err === "string") return err;
  if (typeof err === "object") {
    const e = err as Record<string, unknown>;
    if (typeof e.message === "string") return e.message;
    if (typeof e.detail === "string") return e.detail;
    if (typeof e.error === "string") return e.error;
    try {
      return JSON.stringify(err);
    } catch {
      return "An unknown error occurred.";
    }
  }
  return String(err);
}

interface FileUploadProgress {
  progress: number;
  status: "pending" | "uploading" | "done" | "error";
  error?: string;
}

interface UploadedPackageItem {
  id: string;
  submission_no?: string | null;
  original_filename: string;
  file_size: number;
  created_at: string;
  is_dispatched?: boolean;
  can_delete?: boolean;
  mail_number?: string | null;
  lifecycle_status?: string | null;
  job_id?: string | null;
  job_state?: string | null;
  progress_percentage?: number;
  error_reason?: string | null;
  drawing_count?: number;
  bbs_count?: number;
  total_weight?: number;
}

export default function UploadZIP({
  project,
  onUploadSuccess,
  lastJob,
}: {
  project: any;
  onUploadSuccess: (jobId?: string, jobIds?: string[]) => void;
  lastJob: any;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadStatusText, setUploadStatusText] = useState<string>("");
  const [fileProgressMap, setFileProgressMap] = useState<Record<string, FileUploadProgress>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appendToActive, setAppendToActive] = useState<boolean>(true);

  // Uploaded packages history & delete state
  const [uploadedPackages, setUploadedPackages] = useState<UploadedPackageItem[]>([]);
  const [loadingPackages, setLoadingPackages] = useState<boolean>(true);
  const [packageToDelete, setPackageToDelete] = useState<UploadedPackageItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [packageActionMsg, setPackageActionMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Retrieve active submission info from shared WorkspaceContext
  const { activeSubmissionId, activeSubmissionNo, refreshWorkspace } = useProjectWorkspace();

  const fetchUploadedPackages = useCallback(async () => {
    if (!project?.id) return;
    setLoadingPackages(true);
    try {
      const res = await apiClient.get(`/api/v1/projects/${project.id}/submissions/`);
      let data = res.data;
      if (data && typeof data === "object" && "results" in data) {
        data = data.results;
      }
      const list: UploadedPackageItem[] = Array.isArray(data) ? data : [];
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setUploadedPackages(list);
    } catch {
      // Keep non-blocking
    } finally {
      setLoadingPackages(false);
    }
  }, [project?.id]);

  useEffect(() => {
    fetchUploadedPackages();
    const refreshHandler = () => {
      fetchUploadedPackages();
    };
    window.addEventListener("zip-upload-started", refreshHandler);
    window.addEventListener("zip-processing-completed", refreshHandler);
    return () => {
      window.removeEventListener("zip-upload-started", refreshHandler);
      window.removeEventListener("zip-processing-completed", refreshHandler);
    };
  }, [fetchUploadedPackages]);

  const addIncomingFiles = (incoming: FileList | File[]) => {
    const incomingArr = Array.from(incoming);
    if (incomingArr.length === 0) return;

    const existingKeys = new Set(files.map(fileKey));
    const accepted: File[] = [];
    const rejectedNotes: string[] = [];

    for (const f of incomingArr) {
      if (!isSupportedArchive(f.name)) {
        rejectedNotes.push(`${f.name} (supported: .zip, .rar, .tar, .tar.gz, .tgz, .7z)`);
        continue;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        rejectedNotes.push(`${f.name} (exceeds 500 MB)`);
        continue;
      }
      const key = fileKey(f);
      if (existingKeys.has(key)) continue;
      if (files.length + accepted.length >= MAX_BATCH_FILES) {
        rejectedNotes.push(`Batch limit is ${MAX_BATCH_FILES} archive files per upload`);
        break;
      }
      existingKeys.add(key);
      accepted.push(f);
    }

    if (accepted.length > 0) {
      setFiles((prev) => [...prev, ...accepted]);
      setUploadProgress(0);
      setUploadStatusText("");
      setFileProgressMap((prev) => {
        const next = { ...prev };
        for (const f of accepted) {
          next[fileKey(f)] = { progress: 0, status: "pending" };
        }
        return next;
      });
    }

    setErrorMsg(rejectedNotes.length > 0 ? `Skipped: ${rejectedNotes.join("; ")}` : null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addIncomingFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (uploading) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addIncomingFiles(e.dataTransfer.files);
    }
  };

  const removeFile = (target: File) => {
    if (uploading) return;
    const key = fileKey(target);
    setFiles((prev) => prev.filter((f) => fileKey(f) !== key));
    setFileProgressMap((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const uploadSingleArchive = async (
    targetFile: File,
    fileIndex: number,
    totalFiles: number,
    targetSubmissionId: string | undefined,
    deferProcessing: boolean
  ): Promise<{ job_id: string; zip_package_id?: string; submission_no?: string }> => {
    const key = fileKey(targetFile);
    const mimeType = getArchiveMimeType(targetFile);
    const prefix = totalFiles > 1 ? `[${fileIndex + 1}/${totalFiles}] ${targetFile.name}: ` : "";

    const updateThisFile = (percent: number, status: FileUploadProgress["status"] = "uploading") => {
      setFileProgressMap((prev) => ({
        ...prev,
        [key]: { progress: percent, status },
      }));
      const overall = Math.round(((fileIndex + percent / 100) / totalFiles) * 100);
      setUploadProgress(overall);
    };

    updateThisFile(0, "uploading");
    setUploadStatusText(`${prefix}Initializing upload...`);

    // Step 1: Request Direct S3 Pre-signed upload URL
    const presignRes = await apiClient.post(
      `/api/v1/projects/${project.id}/get-upload-url/`,
      {
        filename: targetFile.name,
        file_size: targetFile.size,
        content_type: mimeType,
      },
      { timeout: 120_000 }
    );

    const { direct_s3, upload_url, s3_key } = presignRes.data || {};

    if (direct_s3 && upload_url && s3_key) {
      setUploadStatusText(`${prefix}Uploading directly to Cloud Storage (S3)...`);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", upload_url, true);
        xhr.setRequestHeader("Content-Type", mimeType);

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percent = Math.round((event.loaded / event.total) * 100);
            updateThisFile(percent, "uploading");
            const loadedMB = (event.loaded / (1024 * 1024)).toFixed(1);
            const totalMB = (event.total / (1024 * 1024)).toFixed(1);
            setUploadStatusText(`${prefix}${percent}% (${loadedMB} MB / ${totalMB} MB)`);
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`S3 Cloud Upload failed with HTTP ${xhr.status}: ${xhr.statusText}`));
          }
        };

        xhr.onerror = () => {
          reject(
            new Error(
              "Network error during direct S3 cloud upload. Check your internet connection or S3 bucket CORS."
            )
          );
        };

        xhr.send(targetFile);
      });

      setUploadStatusText(`${prefix}Registering package...`);
      const completeRes = await apiClient.post(
        `/api/v1/projects/${project.id}/complete-upload/`,
        {
          s3_key,
          filename: targetFile.name,
          file_size: targetFile.size,
          submission_id: targetSubmissionId,
          defer_processing: deferProcessing,
        },
        { timeout: 120_000 }
      );

      updateThisFile(100, "done");
      return completeRes.data;
    }

    // Fallback: Standard Server Upload via Authenticated apiClient
    setUploadStatusText(`${prefix}Uploading to server...`);
    const formData = new FormData();
    formData.append("file", targetFile);
    if (targetSubmissionId) {
      formData.append("submission_id", targetSubmissionId);
    }
    if (deferProcessing) {
      formData.append("defer_processing", "true");
    }

    const res = await apiClient.post(`/api/v1/projects/${project.id}/upload/`, formData, {
      onUploadProgress: (progressEvent) => {
        if (progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          updateThisFile(percent, "uploading");
          const loadedMB = (progressEvent.loaded / (1024 * 1024)).toFixed(1);
          const totalMB = (progressEvent.total / (1024 * 1024)).toFixed(1);
          setUploadStatusText(`${prefix}${percent}% (${loadedMB} MB / ${totalMB} MB)`);
        }
      },
    });

    updateThisFile(100, "done");
    return res.data;
  };

  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setErrorMsg(null);
    setPackageActionMsg(null);
    setUploadProgress(0);

    const isMultiBatch = files.length > 1;
    let currentSubId = appendToActive && activeSubmissionId ? activeSubmissionId : undefined;
    const createdJobIds: string[] = [];
    const failedFiles: File[] = [];
    let firstErrStr: string | null = null;
    let firstFailedUrl = `${getBaseUrl()}/api/v1/projects/${project.id}/get-upload-url/`;
    let firstFailedStatus = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const currentFile = files[i];
        const key = fileKey(currentFile);
        try {
          const resData = await uploadSingleArchive(
            currentFile,
            i,
            files.length,
            currentSubId,
            isMultiBatch
          );
          if (!currentSubId && resData?.zip_package_id) {
            // Ensure all remaining archives in this batch share the exact same SUB-xxx
            currentSubId = resData.zip_package_id;
          }
          if (resData?.job_id) {
            createdJobIds.push(resData.job_id);
          }
        } catch (err: any) {
          const errStr = toErrorString(
            err?.response?.data?.error ?? err?.response?.data?.detail ?? err?.message ?? err
          );
          failedFiles.push(currentFile);
          setFileProgressMap((prev) => ({
            ...prev,
            [key]: { progress: prev[key]?.progress ?? 0, status: "error", error: errStr },
          }));
          if (!firstErrStr) {
            firstErrStr = `${currentFile.name}: ${errStr}`;
            firstFailedStatus = err?.response?.status ?? 0;
            if (err?.config?.url) {
              firstFailedUrl = err.config.url.startsWith("http")
                ? err.config.url
                : `${getBaseUrl()}${err.config.url}`;
            }
          }
        }
      }

      if (isMultiBatch && createdJobIds.length > 0) {
        setUploadStatusText(`Starting sequential AI pipeline for ${createdJobIds.length} package(s)...`);
        await apiClient.post(
          `/api/v1/projects/${project.id}/start-batch-processing/`,
          { job_ids: createdJobIds },
          { timeout: 60_000 }
        );
      }

      if (createdJobIds.length > 0) {
        setUploadProgress(100);
        setFiles(failedFiles);
        if (firstErrStr) {
          setErrorMsg(
            `Started processing for ${createdJobIds.length} package(s), but ${failedFiles.length} failed to upload (${firstErrStr}).`
          );
        }
        window.dispatchEvent(new Event("zip-upload-started"));
        onUploadSuccess(createdJobIds[0], createdJobIds);
      } else if (firstErrStr) {
        setErrorMsg(firstErrStr);
        dispatchApiError({
          title: "Archive Upload Failed",
          status: firstFailedStatus,
          url: firstFailedUrl,
          method: "POST",
          message: firstErrStr,
          data: firstErrStr,
        });
      }
    } catch (err: any) {
      const errStr = toErrorString(
        err?.response?.data?.error ?? err?.response?.data?.detail ?? err?.message ?? err
      );
      setErrorMsg(errStr);
      dispatchApiError({
        title: "Batch Processing Dispatch Failed",
        status: err?.response?.status ?? 0,
        url: `${getBaseUrl()}/api/v1/projects/${project.id}/start-batch-processing/`,
        method: "POST",
        message: errStr,
        data: err?.response?.data ?? String(err),
      });
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!packageToDelete) return;
    const target = packageToDelete;
    setDeletingId(target.id);
    setPackageActionMsg(null);
    try {
      const res = await apiClient.delete(`/api/v1/projects/${project.id}/submissions/${target.id}/`);
      setPackageToDelete(null);
      setPackageActionMsg({
        text: res.data?.message || `Deleted '${target.original_filename}' and cleaned related register data.`,
        type: "success",
      });
      await Promise.all([fetchUploadedPackages(), refreshWorkspace()]);
      window.dispatchEvent(new Event("zip-processing-completed"));
    } catch (err: any) {
      setPackageToDelete(null);
      setPackageActionMsg({
        text: extractErrorMessage(err, "Failed to delete uploaded package."),
        type: "error",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleRetryPackage = async (pkg: UploadedPackageItem) => {
    if (!pkg.job_id) return;
    setRetryingJobId(pkg.job_id);
    setPackageActionMsg(null);
    try {
      await apiClient.post(`/api/v1/projects/${project.id}/retry-processing/`, {
        job_id: pkg.job_id,
      });
      onUploadSuccess(pkg.job_id, [pkg.job_id]);
    } catch (err: any) {
      setPackageActionMsg({
        text: extractErrorMessage(err, "Failed to retry processing."),
        type: "error",
      });
    } finally {
      setRetryingJobId(null);
    }
  };

  const batchSummary = lastJob?.batch_summary;

  return (
    <div className="space-y-6">
      {/* Last job / batch: Completed banner */}
      {lastJob?.job_state === "Completed" && !lastJob?.is_processing && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-lg flex items-center gap-3">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <div>
            <p className="font-semibold text-sm">
              {batchSummary && batchSummary.total > 1
                ? `Last Batch Completed (${batchSummary.completed}/${batchSummary.total} packages in ${batchSummary.submission_no})`
                : "Last Processing Job Completed"}
            </p>
            <p className="text-xs text-emerald-700 mt-1">
              {batchSummary && batchSummary.total > 1
                ? `Latest package "${lastJob.filename}" finished on ${
                    lastJob.completed_at ? new Date(lastJob.completed_at).toLocaleString() : "—"
                  }.`
                : `Package "${lastJob.filename}" was processed on ${
                    lastJob.completed_at ? new Date(lastJob.completed_at).toLocaleString() : "—"
                  }.`}
            </p>
          </div>
        </div>
      )}

      {/* Last job: Failed banner */}
      {lastJob?.job_state === "Failed" && !lastJob?.is_processing && (
        <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-lg flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 shrink-0" />
          <div>
            <p className="font-semibold text-sm">
              Last Processing Job Failed ({lastJob.filename})
            </p>
            <p className="text-xs text-red-700 mt-1">
              {toErrorString(lastJob.error_reason || lastJob.last_error_message)}
            </p>
          </div>
        </div>
      )}

      {/* Upfront Submission Destination Card (shown whenever an active draft submission exists) */}
      {activeSubmissionNo && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Step 1 · Where should this upload go?
            </p>
            <span className="text-[11px] font-medium text-slate-500">
              Choose before dropping your archive files
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={uploading}
              onClick={() => setAppendToActive(true)}
              className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-all cursor-pointer ${
                appendToActive
                  ? "bg-blue-50 border-blue-400 text-blue-900 shadow-xs ring-1 ring-blue-300"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <FolderInput className="w-5 h-5 text-blue-600 shrink-0" />
              <div>
                <p className="text-xs font-bold leading-tight">
                  Add to Draft {activeSubmissionNo}
                </p>
                <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                  Combines into the current open submission &amp; single email
                </p>
              </div>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => setAppendToActive(false)}
              className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-all cursor-pointer ${
                !appendToActive
                  ? "bg-blue-50 border-blue-400 text-blue-900 shadow-xs ring-1 ring-blue-300"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <PlusCircle className="w-5 h-5 text-slate-600 shrink-0" />
              <div>
                <p className="text-xs font-bold leading-tight">Start New Submission</p>
                <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                  Creates the next SUB sequence for separate dispatch
                </p>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center transition-colors ${
          isDragOver
            ? "border-blue-500 bg-blue-50/60"
            : "border-slate-300 bg-slate-50 hover:bg-slate-100"
        }`}
      >
        <div className="h-14 w-14 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mb-3 shadow-sm">
          <UploadCloud className="h-7 w-7" />
        </div>
        <h3 className="text-lg font-bold text-slate-800">Upload Archive Package(s)</h3>
        <p className="text-sm text-slate-500 mb-5 text-center max-w-lg mt-1">
          Select or drop <strong className="text-slate-700 font-semibold">one or multiple .ZIP, .RAR, .TAR, .TAR.GZ, or .7Z files</strong> (up to{" "}
          <strong className="text-slate-700 font-semibold">500 MB</strong> each). Multiple archives process sequentially and combine cleanly into one submission.
        </p>

        <input
          type="file"
          accept=".zip,.rar,.7z,.tar,.tgz,.tar.gz,.tar.bz2,.tbz2,.tar.xz,.txz"
          multiple
          onChange={handleFileChange}
          className="hidden"
          id="zip-upload"
          disabled={uploading}
        />

        {files.length === 0 ? (
          <label
            htmlFor="zip-upload"
            className="cursor-pointer bg-white border border-slate-200 px-6 py-2.5 rounded-lg text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-colors inline-flex items-center gap-2"
          >
            <CloudUpload className="w-4 h-4 text-blue-600" />
            Select Archive File(s) (0MB – 500MB)
          </label>
        ) : (
          <div className="flex flex-col items-center gap-4 w-full max-w-xl">
            {/* Selected files queue */}
            <div className="w-full space-y-2 max-h-60 overflow-y-auto pr-0.5">
              {files.map((f, idx) => {
                const key = fileKey(f);
                const fp = fileProgressMap[key];
                const arcType = getArchiveTypeLabel(f.name);
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between bg-white border border-slate-200 px-3.5 py-2.5 rounded-lg w-full shadow-xs gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="text-[11px] font-bold text-slate-400 w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${getArchiveBadgeClass(arcType)}`}
                      >
                        {arcType}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-700 truncate">{f.name}</p>
                        {fp?.error && (
                          <p className="text-[11px] text-red-600 truncate">{fp.error}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                        {(f.size / 1024 / 1024).toFixed(2)} MB
                      </span>
                      {fp?.status === "uploading" && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-blue-600">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {fp.progress}%
                        </span>
                      )}
                      {fp?.status === "done" && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      )}
                      {fp?.status === "error" && (
                        <AlertCircle className="w-4 h-4 text-red-600" />
                      )}
                      {!uploading && (
                        <button
                          type="button"
                          onClick={() => removeFile(f)}
                          title="Remove from queue"
                          className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {!uploading && files.length < MAX_BATCH_FILES && (
              <div className="w-full flex justify-between items-center text-xs text-slate-500">
                <span>
                  {files.length} package{files.length > 1 ? "s" : ""} queued
                  {activeSubmissionNo && appendToActive
                    ? ` → will be added to ${activeSubmissionNo}`
                    : " → will create 1 combined submission"}
                </span>
                <label
                  htmlFor="zip-upload"
                  className="cursor-pointer font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Add More Files
                </label>
              </div>
            )}

            {/* Live Upload Progress Bar */}
            {uploading && (
              <div className="w-full space-y-2 bg-white p-3.5 rounded-lg border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span className="truncate">{uploadStatusText || "Uploading..."}</span>
                  <span className="text-blue-600 font-bold ml-2">{uploadProgress}%</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div
                    className="bg-blue-600 h-2.5 rounded-full transition-all duration-300 ease-out"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setFiles([]);
                  setFileProgressMap({});
                  setErrorMsg(null);
                  setUploadProgress(0);
                }}
                disabled={uploading}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
              >
                <X className="h-4 w-4" /> Clear All
              </button>
              <button
                type="button"
                onClick={handleUpload}
                disabled={uploading}
                className="px-6 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-colors shadow-sm cursor-pointer"
              >
                {uploading && (
                  <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                )}
                {uploading
                  ? "Uploading Batch..."
                  : files.length > 1
                  ? `Start Processing (${files.length} Packages)`
                  : "Start Processing"}
              </button>
            </div>
          </div>
        )}

        {/* Upload error */}
        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm font-medium mt-4 w-full max-w-xl text-center">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Uploaded Packages History & Safe Delete Panel */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <FileArchive className="w-4 h-4 text-blue-600" />
              Uploaded Packages ({uploadedPackages.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Review previously uploaded archive files (ZIP, RAR, TAR, 7Z), extracted counts, and safely remove mistaken draft uploads.
            </p>
          </div>
        </div>

        {packageActionMsg && (
          <div
            className={`px-5 py-2.5 text-xs font-semibold flex items-center justify-between border-b ${
              packageActionMsg.type === "success"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : "bg-red-50 text-red-800 border-red-200"
            }`}
          >
            <span>{packageActionMsg.text}</span>
            <button
              type="button"
              onClick={() => setPackageActionMsg(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loadingPackages ? (
          <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading uploaded packages...
          </div>
        ) : uploadedPackages.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No archive packages uploaded for this project yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {uploadedPackages.map((pkg) => {
              const arcType = getArchiveTypeLabel(pkg.original_filename);
              const sizeMB = pkg.file_size ? (pkg.file_size / (1024 * 1024)).toFixed(2) : "0.00";
              const isSent = Boolean(pkg.is_dispatched) || pkg.lifecycle_status === "Closed";
              const canDelete = pkg.can_delete !== undefined ? pkg.can_delete : !isSent;
              const jState = pkg.job_state || "Queued";

              return (
                <div
                  key={pkg.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {pkg.submission_no || "SUB-—"}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${getArchiveBadgeClass(arcType)}`}
                      >
                        {arcType}
                      </span>
                      <span className="text-sm font-semibold text-slate-800 truncate max-w-md" title={pkg.original_filename}>
                        {pkg.original_filename}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-500 flex-wrap">
                      <span>{sizeMB} MB</span>
                      <span>·</span>
                      <span>{new Date(pkg.created_at).toLocaleString()}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                        <FileText className="w-3 h-3 text-slate-400" />
                        {pkg.drawing_count ?? 0} Drawings / {pkg.bbs_count ?? 0} BBS
                      </span>
                      {(pkg.total_weight ?? 0) > 0 && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                            <Scale className="w-3 h-3 text-slate-400" />
                            {Number(pkg.total_weight).toFixed(3)} T
                          </span>
                        </>
                      )}
                    </div>

                    {jState === "Failed" && pkg.error_reason && (
                      <p className="text-[11px] text-red-600 truncate max-w-xl" title={pkg.error_reason}>
                        Error: {pkg.error_reason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {/* Processing status pill */}
                    {jState === "Completed" ? (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" /> Extracted
                      </span>
                    ) : jState === "Failed" ? (
                      <button
                        type="button"
                        disabled={retryingJobId === pkg.job_id}
                        onClick={() => handleRetryPackage(pkg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 cursor-pointer"
                        title="Retry extraction"
                      >
                        <RotateCcw className={`w-3 h-3 ${retryingJobId === pkg.job_id ? "animate-spin" : ""}`} />
                        Retry
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                        <Loader2 className="w-3 h-3 animate-spin" /> {jState.replace(/_/g, " ")}
                      </span>
                    )}

                    {/* Dispatch status pill */}
                    {isSent ? (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200"
                        title={`Transmittal sent (${pkg.mail_number || "Closed"})`}
                      >
                        <Lock className="w-3 h-3 text-slate-500" />
                        Sent{pkg.mail_number ? ` · ${pkg.mail_number}` : ""}
                      </span>
                    ) : (
                      <span className="px-2 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        Draft
                      </span>
                    )}

                    {/* Safe Delete button */}
                    <button
                      type="button"
                      disabled={!canDelete || deletingId === pkg.id}
                      onClick={() => setPackageToDelete(pkg)}
                      title={
                        canDelete
                          ? "Delete package and clean register / relationship data"
                          : "Cannot delete — transmittal already dispatched to client"
                      }
                      className={`p-1.5 rounded-lg border transition-colors ${
                        canDelete
                          ? "border-slate-200 text-slate-500 hover:text-red-600 hover:bg-red-50 hover:border-red-200 cursor-pointer"
                          : "border-slate-100 text-slate-300 cursor-not-allowed"
                      }`}
                    >
                      {deletingId === pkg.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {packageToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-red-100 text-red-600 rounded-xl shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-900">Delete Uploaded Package?</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Package <span className="font-semibold text-slate-700">{packageToDelete.original_filename}</span> ({packageToDelete.submission_no})
                </p>
              </div>
            </div>

            <div className="bg-red-50/70 border border-red-200 rounded-xl p-3.5 text-xs text-red-900 space-y-1">
              <p className="font-semibold">This will cleanly remove:</p>
              <p>• Extracted drawings, BBS schedules &amp; pending/confirmed relationships</p>
              <p>• Any rows from this package in Register Review &amp; Excel Export</p>
              <p>• Draft transmittal entries &amp; stored cloud archive</p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setPackageToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {deletingId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {deletingId ? "Deleting..." : "Delete Package"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
