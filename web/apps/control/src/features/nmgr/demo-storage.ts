import { useEffect, useRef, useState } from "react";
import { accounts, seed, type State } from "./model";
import { measureStorageKey, readMeasure } from "./measure/measure-store";
import { completeDemoState } from "./mock-data";

// Mock data never migrates from the legacy workspace or uses live credentials.
export const demoStorageKey = "nmgr-v2-mock-state";
export const ownerStorageKey = "nmgr-v2-mock-owner";

export function readDemoState(raw: string): State {
  const state = JSON.parse(raw);
  if (!Array.isArray(state.entities) || !Array.isArray(state.audit))
    throw new Error("Invalid workspace data");
  return completeDemoState(state);
}

export function initialOwner(): string {
  try {
    const requested = new URLSearchParams(window.location.search).get("role");
    const roles: Record<string, string> = {
      user: "User",
      approver: "User Admin",
      tech: "IT Admin",
    };
    const linked = roles[requested ?? ""];
    const value =
      linked ??
      sessionStorage.getItem(ownerStorageKey) ??
      localStorage.getItem(ownerStorageKey);
    return value && accounts.some((account) => account === value)
      ? value
      : "User";
  } catch {
    return "User";
  }
}

export function saveOwner(owner: string) {
  try {
    sessionStorage.setItem(ownerStorageKey, owner);
    const url = new URL(window.location.href);
    url.searchParams.set(
      "role",
      owner === "IT Admin"
        ? "tech"
        : owner === "User Admin"
          ? "approver"
          : "user",
    );
    window.history.replaceState(window.history.state, "", url);
  } catch {}
}

// Persist only local mutations. Incoming storage events must never write back,
// otherwise open tabs can overwrite each other or enter a storage-event loop.
export function useDemoState(onNotice: (message: string) => void, isolated?: State) {
  const [state, setState] = useState<State>(() => isolated ?? seed());
  const [ready, setReady] = useState(false);
  const current = useRef(state);
  const notice = useRef(onNotice);
  notice.current = onNotice;

  useEffect(() => {
    if (isolated) {
      setReady(true);
      return;
    }
    let next = current.current;
    try {
      const raw = localStorage.getItem(demoStorageKey);
      if (raw) next = readDemoState(raw);
      const serialized = JSON.stringify(next);
      if (raw !== serialized) localStorage.setItem(demoStorageKey, serialized);
    } catch {
      notice.current("Saved workspace data could not be read. Default records loaded.");
    }
    current.current = next;
    setState(next);
    setReady(true);
    const receive = (event: StorageEvent) => {
      if (
        event.key !== demoStorageKey ||
        (event.storageArea && event.storageArea !== localStorage)
      )
        return;
      try {
        // Read the latest value, even when several events have been queued.
        const raw = localStorage.getItem(demoStorageKey);
        if (!raw) return;
        const incoming = readDemoState(raw);
        current.current = incoming;
        setState(incoming);
      } catch {
        notice.current(
          "Changes from another tab could not be loaded. Please refresh this page.",
        );
      }
    };
    window.addEventListener("storage", receive);
    return () => window.removeEventListener("storage", receive);
  }, []);

  function updateState(change: (latest: State) => State, requirePersistence = false) {
    if (isolated) {
      current.current = change(current.current);
      setState(current.current);
      return true;
    }
    let latest = current.current;
    try {
      const raw = localStorage.getItem(demoStorageKey);
      if (requirePersistence && raw === null) {
        notice.current("Workspace storage was reset. Refresh before importing configurations.");
        return false;
      }
      if (raw) latest = readDemoState(raw);
    } catch {
      if (requirePersistence) {
        notice.current("The latest workspace could not be read. Existing data was retained.");
        return false;
      }
    }
    const next = change(latest);
    let persisted = true;
    try {
      localStorage.setItem(demoStorageKey, JSON.stringify(next));
    } catch {
      persisted = false;
      notice.current(
        "Browser storage is unavailable. Changes in this tab cannot be synchronized.",
      );
    }
    if (requirePersistence && !persisted) return false;
    current.current = next;
    setState(next);
    return persisted;
  }
  // Keep one recoverable snapshot in this tab only. Other tabs receive native
  // storage events for both keys. Never clear unrelated site or live settings.
  const backup = useRef<{ workspace: State; measure: string | null } | null>(null);
  const [resetId, setResetId] = useState(0);
  function restoreDemo(undo = false) {
    const raw = localStorage.getItem(demoStorageKey);
    const measure = localStorage.getItem(measureStorageKey);
    const before = { workspace: raw ? readDemoState(raw) : current.current, measure };
    if (measure !== null) readMeasure(measure);
    const target = undo ? backup.current : { workspace: seed(), measure: null };
    if (!target) throw new Error("No reset to undo.");
    const writeMeasure = (value: string | null) => {
      if (value === null) localStorage.removeItem(measureStorageKey);
      else localStorage.setItem(measureStorageKey, value);
    };
    const next = JSON.stringify(target.workspace);
    try {
      writeMeasure(target.measure);
      localStorage.setItem(demoStorageKey, next);
    } catch {
      writeMeasure(measure);
      throw new Error("Browser storage is unavailable. The demo was not changed.");
    }
    backup.current = undo ? null : before;
    current.current = target.workspace;
    setState(target.workspace);
    setResetId(n => n + 1);
  }
  return { state, ready, updateState, restoreDemo, resetId };
}
