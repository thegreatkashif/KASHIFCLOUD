"use client";

import { useCallback, useEffect, useState } from "react";

export interface Job {
  id: number;
  name: string;
  job_type: string;
  cron_expression: string;
  config: string;
  enabled: boolean;
  last_run_at: string | null;
  last_status: string | null;
  last_message: string | null;
  created_at: string;
}

export function useJobs() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      if (res.ok) {
        const data = await res.json();
        setJobs(Array.isArray(data) ? data : []);
      } else {
        setJobs([]);
      }
    } catch {
      setJobs([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchJobs();
    const interval = setInterval(fetchJobs, 10000);
    return () => clearInterval(interval);
  }, [fetchJobs]);

  async function mutateJob(url: string, options: RequestInit, label: string) {
    setActionError(null);
    try {
      const res = await fetch(url, options);
      if (!res.ok) {
        setActionError(`${label} failed (HTTP ${res.status}).`);
        return false;
      }
    } catch {
      setActionError(`${label} could not be confirmed. Check the connection and job list before retrying.`);
      return false;
    }

    await fetchJobs();
    return true;
  }

  async function createJob(payload: {
    name: string;
    job_type: string;
    cron_expression: string;
    config: Record<string, string>;
  }) {
    return mutateJob("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }, "Create job");
  }

  async function toggleJob(id: number, enabled: boolean) {
    return mutateJob("/api/jobs/" + id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }, enabled ? "Enable job" : "Disable job");
  }

  async function deleteJob(id: number) {
    return mutateJob("/api/jobs/" + id, { method: "DELETE" }, "Delete job");
  }

  async function runJob(id: number) {
    return mutateJob("/api/jobs/" + id + "/run", { method: "POST" }, "Run job");
  }

  return { jobs, loading, actionError, createJob, toggleJob, deleteJob, runJob };
}
