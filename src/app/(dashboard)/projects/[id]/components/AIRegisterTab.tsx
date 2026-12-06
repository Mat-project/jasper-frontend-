"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import UploadZIP from "./UploadZIP";
import ProcessingStatus from "./ProcessingStatus";
import ActiveSubmissionBanner from "./ActiveSubmissionBanner";
import { getAccessToken, getBaseUrl } from "@/lib/api/client";
import { useProjectWorkspace } from "../WorkspaceProvider";

export default function AIRegisterTab({ project }: { project: any }) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [batchJobIds, setBatchJobIds] = useState<string[]>([]);
  const [jobState, setJobState] = useState<any>({ state: "IDLE", job_state: "IDLE" });
  const prevJobState = useRef<any>(null);

  // Shared workspace context — single source of truth for the active
  // submission across all Register AI tabs.
  const { workspace } = useProjectWorkspace();

  const isUserUploadingRef = useRef(false);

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

  // Fetch status helper — tracks single job or multi-ZIP batch cleanly
  const fetchStatus = useCallback(
    async (explicitJobIds?: string[]) => {
      try {
        const token = getAccessToken();
        const baseUrl = getBaseUrl();
        const idsToQuery =
          explicitJobIds && explicitJobIds.length > 0 ? explicitJobIds : batchJobIds;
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

        if (res.ok) {
          const data = await res.json();
          return data;
        }
        return { state: "IDLE", job_state: "IDLE" };
      } catch {
        return { state: "IDLE", job_state: "IDLE" };
      }
    },
    [project.id, batchJobIds]
  );

  // Check for any in-flight or latest job/batch on initial page mount
  useEffect(() => {
    let isMounted = true;
    fetchStatus([]).then((data) => {
      if (!isMounted || !data) return;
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
            setBatchJobIds(data.jobs.map((j: any) => j.job_id || j.id));
          }
          setJobId(data.job_id || data.id || "active");
        }
      }
    });
    return () => {
      isMounted = false;
    };
  }, [fetchStatus]);

  // Polling effect: active while jobId is set, stops only when entire batch reaches terminal state
  useEffect(() => {
    if (!jobId) return;

    let isMounted = true;

    const poll = async () => {
      const data = await fetchStatus();
      if (!isMounted) return;

      if (!data || data.state === "IDLE" || data.job_state === "IDLE") {
        setJobState({ state: "IDLE", job_state: "IDLE" });
        setJobId(null);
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
      }
    };

    poll();
    const intervalId = setInterval(poll, 3000);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, [jobId, fetchStatus]);

  // Callback executed after single or multi-ZIP upload starts processing
  const handleUploadSuccess = (newJobId?: string, newJobIds?: string[]) => {
    const ids = newJobIds && newJobIds.length > 0 ? newJobIds : newJobId ? [newJobId] : [];
    if (ids.length > 0) {
      isUserUploadingRef.current = true;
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

  return (
    <div className="space-y-4">
      {/* Active Submission banner — shared across all tabs */}
      <ActiveSubmissionBanner />

      <div className="p-6 bg-white rounded-xl border border-gray-200 shadow-sm">
        <div className="mb-6 border-b border-gray-100 pb-4 space-y-3">
          <div>
            <h2 className="text-xl font-bold text-gray-900">AI Register Automation</h2>
            <p className="text-slate-500 text-sm mt-1">
              Upload one or multiple archive packages (ZIP, RAR, TAR, TAR.GZ, 7Z) containing engineering drawings and BBS schedules for automated extraction.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600 flex-wrap">
            <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              1. Upload Archive(s)
            </span>
            <span className="text-slate-300">→</span>
            <span className="px-2.5 py-1 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
              2. Confirm Drawing Links
            </span>
            <span className="text-slate-300">→</span>
            <span className="px-2.5 py-1 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
              3. Review Register
            </span>
            <span className="text-slate-300">→</span>
            <span className="px-2.5 py-1 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
              4. Send Email
            </span>
          </div>
        </div>

        {isProcessing ? (
          <ProcessingStatus jobState={jobState} />
        ) : (
          <UploadZIP
            project={project}
            onUploadSuccess={handleUploadSuccess}
            lastJob={jobState}
          />
        )}
      </div>
    </div>
  );
}
