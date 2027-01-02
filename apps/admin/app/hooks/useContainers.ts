"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface Container {
  id: string;
  name: string;
  image: string;
  status: string;
  cpu_percent: number;
  memory_usage: number;
  memory_limit: number;
}

export function useContainers() {
  const [containers, setContainers] = useState<Container[]>([]);
  const [loading, setLoading] = useState(true);
  const inFlight = useRef(new Set<string>());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set<string>());
  const [actionErrors, setActionErrors] = useState<ReadonlyMap<string, string>>(() => new Map());

  function setActionError(id: string, message?: string) {
    setActionErrors(previous => {
      const next = new Map(previous);
      if (message) next.set(id, message);
      else next.delete(id);
      return next;
    });
  }

  const fetchContainers = useCallback(async () => {
    try {
      const res = await fetch("/api/docker/containers");
      if (res.ok) {
        const data = await res.json();
        setContainers(Array.isArray(data) ? data : []);
      } else {
        setContainers([]);
      }
    } catch {
      setContainers([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchContainers();
    const interval = setInterval(fetchContainers, 5000);
    return () => clearInterval(interval);
  }, [fetchContainers]);

  async function performAction(id: string, action: "start" | "stop" | "restart") {
    // Guard synchronously: two events can arrive before React renders disabled buttons.
    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setPendingIds(new Set(inFlight.current));
    setActionError(id);
    const label = action[0].toUpperCase() + action.slice(1);
    try {
      const res = await fetch("/api/docker/containers/" + id + "/" + action, { method: "POST" });
      if (!res.ok) {
        setActionError(id, `${label} failed (HTTP ${res.status}).`);
        return;
      }
      await fetchContainers();
    } catch {
      setActionError(id, `${label} could not be confirmed. Check the container status before retrying.`);
    } finally {
      inFlight.current.delete(id);
      setPendingIds(new Set(inFlight.current));
    }
  }

  return { containers, loading, pendingIds, actionErrors, performAction };
}
