"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { CheckCircle2 } from "lucide-react";
import UploadZIP from "./UploadZIP";
import ProcessingStatus from "./ProcessingStatus";
import ActiveSubmissionBanner from "./ActiveSubmissionBanner";
import { getAccessToken, getBaseUrl } from "@/lib/api/client";
import { useProjectWorkspace } from "../WorkspaceProvider";

export default function AIRegisterTab({
  project,
  onNavigateTab,
}: {
  project: any;
  onNavigateTab?: (tab: "Extraction" | "Relationships" | "Review" | "Transmittals") => void;
}) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [batchJobIds, setBatchJobIds] = useState<string[]>([]);
  const batchJobIdsRef = useRef<string[]>([]);
  const [jobState, setJobState] = useState<any>({ state: "IDLE", job_state: "IDLE" });
  const prevJobState = useRef<any>(null);

  // Shared workspace context — single source of truth for the active
  // submission across all Register AI tabs.
  const { workspace } = useProjectWorkspace();

  const isUserUploadingRef = useRef(false);

  useEffect(() => {
    batchJobIdsRef.current = batchJobIds;
  }, [batchJobIds]);

  useEffect(() => {
    const prevWasActive =
      prevJobState.current &&
      prevJobState.current.job_state !== "IDLE" &&
      (Boolean(prevJobState.current.is_processing) ||
        !["COMPLETED", "FAILED", "CANCELLED"].includes(
          (prevJobState.current.job_state || "").toUpperCase()
        ));

    const nowFinished =
      jobState &&
      jobState.job_state !== "IDLE" &&
      !jobState.is_processing &&
      ["COMPLETED", "FAILED", "CANCELLED"].includes((jobState.job_state || "").toUpperCase());

    const anyCompleted =
      jobState?.job_state === "Completed" ||
      (Array.isArray(jobState?.jobs) &&
        jobState.jobs.some((j: any) => j.job_state === "Completed"));

    if (isUserUploadingRef.current && prevWasActive && nowFinished) {
      isUserUploadingRef.current = false;
      if (anyCompleted) {
        window.dispatchEvent(new Event("zip-processing-completed"));
      }
    }
    prevJobState.current = jobState;
  }, [jobState]);

  // Fetch status helper — tracks single job or multi-file batch without re-creating on batchJobIds updates
  const fetchStatus = useCallback(
    async (explicitJobIds?: string[]) => {
      try {
        const token = getAccessToken();
        const baseUrl = getBaseUrl();
        const idsToQuery =
          explicitJobIds && explicitJobIds.length > 0 ? explicitJobIds : batchJobIdsRef.current;
        const query =
          idsToQuery.length > 0 ? `?job_ids=${encodeURIComponent(idsToQuery.join(","))}` : "";
        const res = await fetch(
          `${baseUrl}/api/v1/projects/${project.id}/processing-status/${query}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (res.status === 404) {
          return { state: "IDLE", job_state: "IDLE" };
        }

        if (res.status === 429 || res.status >= 500) {
          const retryHeader = Number(res.headers.get("Retry-After") || 0);
          return {
            __transientError: true,
            retryAfterMs: retryHeader > 0 ? retryHeader * 1000 : 8000,
          };
        }

        if (res.ok) {
          const data = await res.json();
          return data;
        }
        return { __transientError: true, retryAfterMs: 6000 };
      } catch {
        return { __transientError: true, retryAfterMs: 6000 };
      }
    },
    [project.id]
  );

  // Check for any in-flight or latest job/batch once on page mount
  useEffect(() => {
    let isMounted = true;
    fetchStatus([]).then((data) => {
      if (!isMounted || !data || data.__transientError) return;
      if (data.job_state && data.job_state !== "IDLE") {
        setJobState(data);
        const stateUpper = (data.job_state || "").toUpperCase();
        const activeBatch = Boolean(data.is_processing);
        if (
          activeBatch ||
          [
            "INITIALIZING",
            "UNPACKING",
            "VIRUS_SCAN",
            "READING_PDFS",
            "OCR",
            "EXTRACTING_METADATA",
            "BUILDING_RELATIONSHIPS",
            "QUEUED",
          ].includes(stateUpper)
        ) {
          if (Array.isArray(data.jobs) && data.jobs.length > 1) {
            const ids = data.jobs.map((j: any) => j.job_id || j.id);
            batchJobIdsRef.current = ids;
            setBatchJobIds(ids);
          }
          setJobId(data.job_id || data.id || "active");
        }
      }
    });
    return () => {
      isMounted = false;
    };
  }, [fetchStatus]);

  // Sequential polling effect with automatic 429/error backoff & visibility pause
  useEffect(() => {
    if (!jobId) return;

    let isMounted = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = (delayMs: number) => {
      if (!isMounted) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(poll, delayMs);
    };

    const poll = async () => {
      if (!isMounted) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        scheduleNext(3000);
        return;
      }

      const data = await fetchStatus();
      if (!isMounted) return;

      // Never wipe progress or stop polling on temporary 429 / network errors — back off cleanly
      if (data?.__transientError) {
        scheduleNext(data.retryAfterMs || 8000);
        return;
      }

      if (!data || data.state === "IDLE" || data.job_state === "IDLE") {
        setJobState({ state: "IDLE", job_state: "IDLE" });
        setJobId(null);
        batchJobIdsRef.current = [];
        setBatchJobIds([]);
        return;
      }

      setJobState(data);
      const stateUpper = (data.job_state || "").toUpperCase();
      const batchStillActive =
        Boolean(data.is_processing) ||
        Boolean(data.batch_summary?.is_processing);

      if (!batchStillActive && ["COMPLETED", "FAILED", "CANCELLED"].includes(stateUpper)) {
        setJobId(null);
        return;
      }

      scheduleNext(3000);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        poll();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    poll();

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [jobId, fetchStatus]);

  // Callback executed after single or multi-file upload starts processing
  const handleUploadSuccess = (newJobId?: string, newJobIds?: string[]) => {
    const ids = newJobIds && newJobIds.length > 0 ? newJobIds : newJobId ? [newJobId] : [];
    if (ids.length > 0) {
      isUserUploadingRef.current = true;
      batchJobIdsRef.current = ids;
      setBatchJobIds(ids);
      setJobId(ids[0]);
    }
  };

  const stateUpper = (jobState?.job_state || "").toUpperCase();
  const isProcessing =
    jobState &&
    jobState.job_state !== "IDLE" &&
    (Boolean(jobState.is_processing) ||
      Boolean(jobState.batch_summary?.is_processing) ||
      !["COMPLETED", "FAILED", "CANCELLED"].includes(stateUpper));

  const uploadStepDone = Boolean(
    !isProcessing &&
      (jobState?.job_state === "Completed" || Boolean(workspace?.active_submission))
  );

  return (
    <div className="space-y-4">
      {/* Active Submission banner — shared across all tabs */}
      <ActiveSubmissionBanner />

      <div className="p-6 bg-white rounded-xl border border-gray-200 shadow-sm">
        <div className="mb-6 border-b border-gray-100 pb-4 space-y-3">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Upload Drawings &amp; BBS</h2>
            <p className="text-slate-500 text-sm mt-1">
              Add one or more compressed files (.zip, .rar, .tar, .tar.gz, .7z) with your engineering drawings and BBS sheets.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 flex-wrap">
            <span
              className={`px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${
                uploadStepDone
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-blue-50 text-blue-700 border-blue-200"
              }`}
            >
              {uploadStepDone && <CheckCircle2 className="w-3 h-3" />}
              1. Upload Files{uploadStepDone ? " · Done" : ""}
            </span>
            <span className="text-slate-300">→</span>
            <button
              type="button"
              onClick={() => onNavigateTab?.("Relationships")}
              className="px-2.5 py-1 rounded-full bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 transition-colors cursor-pointer"
            >
              2. Match Drawings &amp; BBS
            </button>
            <span className="text-slate-300">→</span>
            <button
              type="button"
              onClick={() => onNavigateTab?.("Transmittals")}
              className="px-2.5 py-1 rounded-full bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 transition-colors cursor-pointer"
            >
              3. Send Email
            </button>
            <span className="text-slate-300">→</span>
            <button
              type="button"
              onClick={() => onNavigateTab?.("Review")}
              className="px-2.5 py-1 rounded-full bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 transition-colors cursor-pointer"
            >
              4. Check Register
            </button>
          </div>
        </div>

        {isProcessing ? (
          <ProcessingStatus jobState={jobState} />
        ) : (
          <UploadZIP
            project={project}
            onUploadSuccess={handleUploadSuccess}
            lastJob={jobState}
            onContinueNext={() => onNavigateTab?.("Relationships")}
          />
        )}
      </div>
    </div>
  );
}
