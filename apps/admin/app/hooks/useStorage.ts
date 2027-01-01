"use client";

import { useCallback, useEffect, useState } from "react";

export interface StorageRoot {
  name: string;
  available: boolean;
  total: number | null;
  used: number | null;
}

export interface StorageEntry {
  name: string;
  is_dir: boolean;
  size: number | null;
  modified: number;
}

export function useStorageRoots() {
  const [roots, setRoots] = useState<StorageRoot[]>([]);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/storage/roots");
        if (res.ok) {
          const data = await res.json();
          setRoots(Array.isArray(data) ? data : []);
        } else {
          setRoots([]);
        }
      } catch {
        setRoots([]);
      }
    }
    load();
  }, []);

  return roots;
}

export function useStorageBrowser(root: string, path: string) {
  const [revision, setRevision] = useState(0);
  const [listing, setListing] = useState<{
    root: string;
    path: string;
    revision: number;
    entries: StorageEntry[];
    error: string | null;
  } | null>(null);

  const refresh = useCallback(() => {
    setRevision(value => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      let entries: StorageEntry[] = [];
      let error: string | null = null;
      try {
        const res = await fetch(
          "/api/storage/browse?root=" + encodeURIComponent(root) + "&path=" + encodeURIComponent(path),
          { signal: controller.signal }
        );
        if (!res.ok) {
          error = "Could not load folder (HTTP " + res.status + ").";
        } else {
          const data = await res.json();
          if (Array.isArray(data)) entries = data;
          else error = "Could not load folder (invalid response).";
        }
      } catch {
        error = "Could not load folder. Check the connection and retry.";
      }
      if (!controller.signal.aborted) {
        setListing({ root, path, revision, entries, error });
      }
    }

    void load();
    return () => controller.abort();
  }, [root, path, revision]);

  // Never expose a previous directory's entries under a new directory path,
  // even during the render before the replacement effect runs.
  const current = listing?.root === root && listing.path === path && listing.revision === revision;
  const entries = current ? listing.entries : [];
  const error = current ? listing.error : null;
  const loading = !current;

  async function deleteItem(name: string) {
    const itemPath = path ? path + "/" + name : name;
    await fetch(
      "/api/storage/item?root=" + root + "&path=" + encodeURIComponent(itemPath),
      { method: "DELETE" }
    );
    refresh();
  }

  async function makeDir(name: string) {
    await fetch(
      "/api/storage/mkdir?root=" +
        root +
        "&path=" +
        encodeURIComponent(path) +
        "&name=" +
        encodeURIComponent(name),
      { method: "POST" }
    );
    refresh();
  }

  async function uploadFile(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    await fetch(
      "/api/storage/upload?root=" + root + "&path=" + encodeURIComponent(path),
      { method: "POST", body: formData }
    );
    refresh();
  }

  function downloadUrl(name: string) {
    const itemPath = path ? path + "/" + name : name;
    return "/api/storage/download?root=" + root + "&path=" + encodeURIComponent(itemPath);
  }

  return { entries, loading, error, refresh, deleteItem, makeDir, uploadFile, downloadUrl };
}
