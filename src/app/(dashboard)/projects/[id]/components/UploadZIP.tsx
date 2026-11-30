"use client";

import React, { useState } from "react";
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
} from "lucide-react";
import apiClient, { getBaseUrl } from "@/lib/api/client";
import { dispatchApiError } from "@/components/DiagnosticErrorModal";
import { useProjectWorkspace } from "../WorkspaceProvider";

const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB per ZIP
const MAX_BATCH_FILES = 10;

function fileKey(f: File): string {
  return `${f.name}-${f.size}-${f.lastModified}`;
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

  // Retrieve active submission info from shared WorkspaceContext
  const { activeSubmissionId, activeSubmissionNo } = useProjectWorkspace();

  const addIncomingFiles = (incoming: FileList | File[]) => {
    const incomingArr = Array.from(incoming);
    if (incomingArr.length === 0) return;

    const existingKeys = new Set(files.map(fileKey));
    const accepted: File[] = [];
    const rejectedNotes: string[] = [];

    for (const f of incomingArr) {
      if (!f.name.toLowerCase().endsWith(".zip")) {
        rejectedNotes.push(`${f.name} (not a .zip file)`);
        continue;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        rejectedNotes.push(`${f.name} (exceeds 500 MB)`);
        continue;
      }
      const key = fileKey(f);
      if (existingKeys.has(key)) continue;
      if (files.length + accepted.length >= MAX_BATCH_FILES) {
        rejectedNotes.push(`Batch limit is ${MAX_BATCH_FILES} ZIP files per upload`);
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

  const uploadSingleZip = async (
    targetFile: File,
    fileIndex: number,
    totalFiles: number,
    targetSubmissionId: string | undefined,
    deferProcessing: boolean
  ): Promise<{ job_id: string; zip_package_id?: string; submission_no?: string }> => {
    const key = fileKey(targetFile);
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
        content_type: targetFile.type || "application/zip",
      },
      { timeout: 120_000 }
    );

    const { direct_s3, upload_url, s3_key } = presignRes.data || {};

    if (direct_s3 && upload_url && s3_key) {
      setUploadStatusText(`${prefix}Uploading directly to Cloud Storage (S3)...`);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("PUT", upload_url, true);
        xhr.setRequestHeader("Content-Type", targetFile.type || "application/zip");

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
          const resData = await uploadSingleZip(
            currentFile,
            i,
            files.length,
            currentSubId,
            isMultiBatch
          );
          if (!currentSubId && resData?.zip_package_id) {
            // Ensure all remaining ZIPs in this batch share the exact same SUB-xxx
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
        setUploadStatusText(`Starting sequential AI pipeline for ${createdJobIds.length} ZIP(s)...`);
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
            `Started processing for ${createdJobIds.length} ZIP(s), but ${failedFiles.length} failed to upload (${firstErrStr}).`
          );
        }
        window.dispatchEvent(new Event("zip-upload-started"));
        onUploadSuccess(createdJobIds[0], createdJobIds);
      } else if (firstErrStr) {
        setErrorMsg(firstErrStr);
        dispatchApiError({
          title: "ZIP Upload Failed",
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
                ? `Last Batch Completed (${batchSummary.completed}/${batchSummary.total} ZIPs in ${batchSummary.submission_no})`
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

      {/* Drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!uploading) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-xl p-10 flex flex-col items-center justify-center transition-colors ${
          isDragOver
            ? "border-blue-500 bg-blue-50/60"
            : "border-slate-300 bg-slate-50 hover:bg-slate-100"
        }`}
      >
        <div className="h-16 w-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mb-4 shadow-sm">
          <UploadCloud className="h-8 w-8" />
        </div>
        <h3 className="text-lg font-bold text-slate-800">Upload ZIP Package(s)</h3>
        <p className="text-sm text-slate-500 mb-6 text-center max-w-md mt-1">
          Select or drop <strong className="text-slate-700 font-semibold">one or multiple ZIP files</strong> (up to{" "}
          <strong className="text-slate-700 font-semibold">500 MB</strong> each). Multiple ZIPs process sequentially and combine automatically into one submission.
        </p>

        <input
          type="file"
          accept=".zip"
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
            Select ZIP File(s) (0MB – 500MB)
          </label>
        ) : (
          <div className="flex flex-col items-center gap-4 w-full max-w-xl">
            {/* Selected files queue */}
            <div className="w-full space-y-2 max-h-60 overflow-y-auto pr-0.5">
              {files.map((f, idx) => {
                const key = fileKey(f);
                const fp = fileProgressMap[key];
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between bg-white border border-slate-200 px-3.5 py-2.5 rounded-lg w-full shadow-xs gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="text-[11px] font-bold text-slate-400 w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      <FileArchive className="w-4 h-4 text-blue-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-700 truncate">{f.name}</p>
                        {fp?.error && (
                          <p className="text-[11px] text-red-600 truncate">{fp.error}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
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
                  {files.length} ZIP package{files.length > 1 ? "s" : ""} selected
                  {files.length > 1 ? " (will share the same submission SUB-xxx)" : ""}
                </span>
                <label
                  htmlFor="zip-upload"
                  className="cursor-pointer font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Add More ZIPs
                </label>
              </div>
            )}

            {/* Destination Mode Selector (when an active submission exists) */}
            {activeSubmissionNo && (
              <div className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                <p className="text-xs font-semibold text-slate-700">Submission Assignment:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => setAppendToActive(true)}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition-all ${
                      appendToActive
                        ? "bg-blue-50 border-blue-400 text-blue-900 shadow-xs"
                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <FolderInput className="w-4 h-4 text-blue-600 shrink-0" />
                    <div>
                      <p className="text-xs font-bold leading-tight">
                        Append {files.length > 1 ? `All ${files.length} ZIPs ` : ""}to {activeSubmissionNo}
                      </p>
                      <p className="text-[11px] text-slate-500 leading-tight">
                        Combine into this active draft
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => setAppendToActive(false)}
                    className={`flex items-center gap-2 p-2.5 rounded-lg border text-left transition-all ${
                      !appendToActive
                        ? "bg-blue-50 border-blue-400 text-blue-900 shadow-xs"
                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <PlusCircle className="w-4 h-4 text-slate-600 shrink-0" />
                    <div>
                      <p className="text-xs font-bold leading-tight">Start New Submission</p>
                      <p className="text-[11px] text-slate-500 leading-tight">
                        Create next SUB sequence{files.length > 1 ? " for batch" : ""}
                      </p>
                    </div>
                  </button>
                </div>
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
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-lg text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
              >
                <X className="h-4 w-4" /> Clear All
              </button>
              <button
                type="button"
                onClick={handleUpload}
                disabled={uploading}
                className="px-6 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 transition-colors shadow-sm"
              >
                {uploading && (
                  <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                )}
                {uploading
                  ? "Uploading Batch..."
                  : files.length > 1
                  ? `Start Processing (${files.length} ZIPs)`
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
    </div>
  );
}
