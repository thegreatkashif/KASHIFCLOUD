"use client";

import { useEffect, useRef, useState } from "react";

export interface SystemStats {
  cpu: { percent: number; per_core: number[]; temp_celsius: number | null };
  memory: { total: number; used: number; percent: number };
  disk: { total: number; used: number; percent: number };
  network: { bytes_sent: number; bytes_recv: number };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isUsage(value: unknown): boolean {
  return isRecord(value) &&
    isNonNegativeNumber(value.total) &&
    isNonNegativeNumber(value.used) &&
    isNonNegativeNumber(value.percent);
}

function parseSystemStats(data: unknown): SystemStats | null {
  if (typeof data !== "string") return null;
  try {
    const value: unknown = JSON.parse(data);
    if (!isRecord(value)) return null;
    const { cpu, memory, disk, network } = value;

    if (
      !isRecord(cpu) ||
      !isNonNegativeNumber(cpu.percent) ||
      !Array.isArray(cpu.per_core) ||
      !cpu.per_core.every(isNonNegativeNumber) ||
      !(cpu.temp_celsius === null || isFiniteNumber(cpu.temp_celsius)) ||
      !isUsage(memory) ||
      !isUsage(disk) ||
      !isRecord(network) ||
      !isNonNegativeNumber(network.bytes_sent) ||
      !isNonNegativeNumber(network.bytes_recv)
    ) return null;

    return value as unknown as SystemStats;
  } catch {
    return null;
  }
}

export function useSystemStats() {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function connect() {
      const tokenRes = await fetch("/api/token");
      if (!tokenRes.ok) return;
      const { token } = await tokenRes.json();

      if (cancelled) return;

      const host = 
        typeof window !== "undefined"
          ? window.location.hostname + ":8000"
          : process.env.NEXT_PUBLIC_API_HOST!;
      const ws = new WebSocket(`ws://${host}/monitoring/ws?token=${token}`);
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);
      ws.onclose = () => setConnected(false);
      ws.onerror = () => setConnected(false);
      ws.onmessage = (event) => {
        // A malformed frame must not replace the last usable snapshot.
        const snapshot = parseSystemStats(event.data);
        if (!cancelled && snapshot) setStats(snapshot);
      };
    }

    connect();

    return () => {
      cancelled = true;
      wsRef.current?.close();
    };
  }, []);
  return { stats, connected };
}
