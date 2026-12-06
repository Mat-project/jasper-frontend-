"use client";

import React from "react";
import {
  ShieldCheck,
  Search,
  FileText,
  Cpu,
  Network,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Clock,
  FileArchive,
  Loader2,
} from "lucide-react";

export default function ProcessingStatus({ jobState }: { jobState: any }) {
  const {
    progress_percentage,
    current_step_description,
    job_state,
    filename,
    failed_stage,
    error_reason,
    retry_count,
    retry_available,
    jobs,
    batch_summary,
  } = jobState;

  const isMultiBatch = Array.isArray(jobs) && jobs.length > 1;
  const displayProgress = isMultiBatch
    ? batch_summary?.overall_percentage ?? progress_percentage
    : progress_percentage;

  const steps = [
    { name: "Unpacking", label: "Opening Files", icon: Search },
    { name: "Virus_Scan", label: "Safety Check", icon: ShieldCheck },
    { name: "Reading_PDFs", label: "Reading PDFs", icon: FileText },
    { name: "OCR", label: "Scanning Text", icon: Search },
    { name: "Extracting_Metadata", label: "Reading Details", icon: Cpu },
    { name: "Building_Relationships", label: "Matching Files", icon: Network },
  ];

  const getStepStatus = (stepName: string) => {
    const stepIndex = steps.findIndex((s) => s.name === stepName);
    const currentIndex = steps.findIndex((s) => s.name === job_state);

    if (job_state === "Completed" || currentIndex > stepIndex) return "completed";
    if (currentIndex === stepIndex) return "active";
    return "pending";
  };

  // Show error state only if single job failed (in multi-batch, per-file errors appear in queue list)
  if (job_state === "Failed" && !isMultiBatch) {
    return (
      <div className="max-w-3xl mx-auto space-y-6 py-6">
        <div className="text-center space-y-2">
          <h3 className="text-2xl font-bold text-gray-900">Processing Failed</h3>
          <p className="text-slate-500 font-medium">{filename}</p>
        </div>

        <div className="bg-red-50 border border-red-200 rounded-xl p-6 space-y-4">
          <div className="flex gap-3">
            <AlertTriangle className="w-6 h-6 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="font-semibold text-red-900">
                {failed_stage
                  ? `Failed at: ${failed_stage.replace(/_/g, " ")}`
                  : "Processing encountered an error"}
              </h4>
              {error_reason && <p className="text-red-700 text-sm mt-2">{error_reason}</p>}
            </div>
          </div>

          <div className="bg-white rounded-lg p-4 border border-red-100">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-gray-900">Retry Status</p>
                <p className="text-sm text-gray-600 mt-1">
                  {retry_count && retry_available ? (
                    <>Retry attempt {retry_count} of 3. System will retry automatically.</>
                  ) : retry_count && !retry_available ? (
                    <>Failed after {retry_count} attempts. Manual intervention required.</>
                  ) : (
                    <>System will attempt to retry this job automatically.</>
                  )}
                </p>
              </div>
              {retry_available && (
                <div className="flex items-center gap-2 text-blue-600">
                  <RotateCcw className="w-4 h-4 animate-spin" />
                  <span className="text-sm font-semibold">Retrying...</span>
                </div>
              )}
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <p className="text-sm text-blue-900">
              ℹ️ The system automatically retries failed jobs with exponential backoff (60s, 120s, 240s).
              {retry_available && " Your job will be retried shortly."}
              {!retry_available && " Please contact support if this persists."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8 py-6">
      <div className="text-center space-y-2">
        <div className="flex items-center justify-center gap-2">
          <h3 className="text-2xl font-bold text-gray-900">
            {isMultiBatch ? "Processing Uploaded Files" : "Processing Your File"}
          </h3>
          {isMultiBatch && batch_summary?.submission_no && (
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              {batch_summary.submission_no}
            </span>
          )}
        </div>
        <p className="text-slate-500 font-medium">
          {isMultiBatch
            ? `Finished ${batch_summary?.completed ?? 0} of ${batch_summary?.total ?? jobs.length} files · Working on: ${filename}`
            : filename}
        </p>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-xl p-8">
        <div className="flex justify-between text-sm font-semibold mb-2">
          <span className="text-blue-700">{current_step_description || "Initializing..."}</span>
          <span className="text-blue-700">{displayProgress}%</span>
        </div>

        <div className="h-4 bg-slate-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-600 transition-all duration-500 ease-out relative"
            style={{ width: `${displayProgress}%` }}
          >
            <div className="absolute inset-0 bg-white/20 animate-pulse" />
          </div>
        </div>

        <div className="mt-10 grid grid-cols-2 md:grid-cols-3 gap-6">
          {steps.map((step) => {
            const status = getStepStatus(step.name);
            const Icon = step.icon;

            return (
              <div
                key={step.name}
                className={`flex flex-col items-center gap-3 p-4 rounded-lg border ${
                  status === "completed"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : status === "active"
                    ? "bg-white border-blue-200 shadow-sm text-blue-700"
                    : "bg-transparent border-transparent text-slate-400"
                }`}
              >
                <div
                  className={`p-3 rounded-full ${
                    status === "completed"
                      ? "bg-emerald-100"
                      : status === "active"
                      ? "bg-blue-100 animate-pulse"
                      : "bg-slate-100"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-sm font-semibold text-center">
                  {step.label}
                </span>
                {status === "active" && (
                  <span className="text-xs animate-pulse">Processing...</span>
                )}
              </div>
            );
          })}
        </div>

        {isMultiBatch && (
          <div className="mt-8 pt-6 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Batch Queue ({batch_summary?.completed ?? 0}/{jobs.length} Finished)
            </p>
            <div className="space-y-2">
              {jobs.map((j: any, idx: number) => {
                const jState = j.job_state || "Queued";
                const isDone = jState === "Completed";
                const isFail = jState === "Failed";
                const isWait = jState === "Queued";

                return (
                  <div
                    key={j.job_id || j.id || idx}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-lg border text-xs ${
                      isDone
                        ? "bg-emerald-50/70 border-emerald-200 text-emerald-900"
                        : isFail
                        ? "bg-red-50 border-red-200 text-red-900"
                        : isWait
                        ? "bg-white border-slate-200 text-slate-600"
                        : "bg-blue-50/70 border-blue-200 text-blue-900"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="font-bold text-slate-400 w-5 shrink-0">#{idx + 1}</span>
                      <FileArchive className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate">{j.filename}</p>
                        {isFail && j.error_reason && (
                          <p className="text-[11px] text-red-700 truncate">{j.error_reason}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-2 font-semibold">
                      {isDone ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                        </span>
                      ) : isFail ? (
                        <span className="inline-flex items-center gap-1 text-red-700">
                          <AlertTriangle className="w-3.5 h-3.5" /> Failed
                        </span>
                      ) : isWait ? (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Clock className="w-3.5 h-3.5" /> Queued
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-blue-700">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          {jState.replace(/_/g, " ")} ({j.progress_percentage ?? 0}%)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
