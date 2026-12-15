import { F5CatalogDetails } from "./f5-catalog-info";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NmgrShell, type View } from "./shell";
import { TestResultsReview } from "./test-results-review";
import { LiveForm } from "./live-form";
import { LiveCreateSheet } from "./live-create-sheet";
import { ArrowLeft } from "lucide-react";
import { LiveDashboard } from "./live-dashboard";
import { LiveRecordList } from "./live-record-list";
import { OperationHistory } from "./operation-history";
import { WorkflowSteps } from "./studio";
import { GuardrailInfo } from "./guardrail-info";
import { nemoPolicyError, NEMO_POLICY_SAMPLE } from "./nemo-policy";
import { UnifiedConfigForm } from "../business-demo/unified-config-form";
import { emptyConfig, type UnifiedConfig } from "../business-demo/evaluation";
import type { Entity, Kind, State, Role } from "./model";
import { profilesUsingGuardrail, sourceLabel, roleForOwner } from "./model";
import type { NmgrActor, NmgrBinding, NmgrJob } from "../../../marketplace-server/nmgr";
import type { ResourceObservation } from "../../../marketplace-server/nmgr-observation";
import { runtimeFailure, runtimeRequest } from "@/lib/runtime-request";
import { ConnectionSetup } from "./connection-setup";
import { initialOwner, saveOwner } from "./demo-storage";
import { readLiveLocation, writeLiveLocation } from "./live-navigation";
import { useRouter } from "@tanstack/react-router";
import { IndependentEvaluation } from "./independent-evaluation";

type Snapshot = { approvers?: string[]; upstreams?: Partial<Record<"nemo" | "f5" | "evaluation", { host: string; local: boolean }>>; evaluationJobs?: Record<string, NmgrJob & { resourceId: string }>; sourceErrors?: Record<string, { code: string; message: string; requestId: string }>; accessMode?: "local" | "authenticated" | "demo"; sources?: Array<"NeMo" | "F5">; revision: number; actor: NmgrActor; state: State; jobs: Record<string, NmgrJob>; bindings: Record<string, NmgrBinding> };
function sameObservationTarget(before: Snapshot | null, after: Snapshot | null, id: string) {
  if (!before || !after) return false;
  const target = (snapshot: Snapshot) => {
    const entity = snapshot.state.entities.find(e => e.id === id);
    if (!entity) return undefined;
    return JSON.stringify({ entity: { ...entity, updated: undefined, imported: entity.imported ? { ...entity.imported, checkedAt: undefined } : undefined }, binding: snapshot.bindings[`${id}@${entity.version}`] });
  };
  const previous = target(before);
  return previous !== undefined && previous === target(after);
}
function sameNemoState(before: Snapshot, after: Snapshot) {
  const select = (value: Snapshot) => {
    const entities = value.state.entities.filter(e => e.provider !== "F5");
    const ids = new Set(entities.map(e => e.id));
    return { actor: value.actor, entities, jobs: Object.fromEntries(Object.entries(value.jobs).filter(([id]) => ids.has(id))),
      bindings: Object.fromEntries(Object.entries(value.bindings).filter(([key]) => ids.has(key.split("@")[0]!))) };
  };
  return JSON.stringify(select(before)) === JSON.stringify(select(after));
}
const needsConnectionSetup = (status: { configured?: Record<string, boolean> }) =>
  !!status.configured && ["nemoUrl", "nemoToken", "databaseUrl"].some(field => !status.configured![field]);
export function NmgrMode(_props: { demo?: ReactNode } = {}) {
  const [config, setConfig] = useState<{ demoRoleSwitching?: boolean; connectionRevision?: string; independentEvaluation?: boolean; independentEvaluationMock?: boolean } | null>(null), [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0), [editing, setEditing] = useState(() => typeof window !== "undefined" && window.location.hash === "#connection"), [role, setRole] = useState(() => roleForOwner(initialOwner()));
  const connectionRoute = (open: boolean) => {
    const url = new URL(window.location.href);
    url.hash = open ? "connection" : "";
    window.history.replaceState(window.history.state, "", url);
    setEditing(open);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  };
  const reconnect = () => { setConfig(null); setError(""); connectionRoute(false); setAttempt(value => value + 1); };
  useEffect(() => {
    const readRoute = () => setEditing(window.location.hash === "#connection");
    window.addEventListener("hashchange", readRoute);
    window.addEventListener("popstate", readRoute);
    return () => { window.removeEventListener("hashchange", readRoute); window.removeEventListener("popstate", readRoute); };
  }, []);
  useEffect(() => {
    if (editing) return;
    let active = true;
    runtimeRequest("/api/marketplace-config?workspace=v3", { cache: "no-store" }).then(config => {
    if (config.mode !== "live") throw runtimeFailure({ code: "live_mode_required", component: "runtime", settings: ["MARKETPLACE_DATA_MODE"], message: "Real V3 requires live configuration on the API server. This host is configured for Mock/preview. Use Mock V2 for demonstrations." }, "/api/marketplace-config");
    if (active) {
      setError("");
      if (needsConnectionSetup(config)) connectionRoute(true);
      else setConfig(config);
    }
  }).catch(async e => {
    // Only an incomplete configuration opens setup automatically. A configured
    // instance stays on its workspace/error page until the URL is entered.
    let incomplete = false;
    try {
      const status = await runtimeRequest<{ configured?: Record<string, boolean> }>("/api/nmgr/connection", { cache: "no-store" });
      incomplete = needsConnectionSetup(status);
    } catch { /* Keep the original runtime error when status is unavailable. */ }
    if (active) { setError(e.message); if (incomplete) connectionRoute(true); }
  });
    return () => { active = false; };
  }, [attempt, editing]);
  if (editing) return <ConnectionSetup initialError={error} onConnected={reconnect} onRetry={reconnect} retryLabel="Back to workspace" />;
  if (error) return <ConnectionUnavailable error={error} onRetry={reconnect} />;
  if (!config) return <p className="p-8" role="status">Loading Marketplace V3… Checking runtime configuration.</p>;
  return <LiveWorkspace key={`${attempt}:${config.demoRoleSwitching ? role : "fixed"}`} demoRoles={!!config.demoRoleSwitching} role={role} independentEvaluation={!!config.independentEvaluation} independentEvaluationMock={!!config.independentEvaluationMock} connectionRevision={config.connectionRevision} onConfigure={config.demoRoleSwitching ? () => connectionRoute(true) : undefined} onRole={value => { saveOwner(value); setRole(value); }} onReconnect={reconnect} />;
}

function ConnectionUnavailable({ error, onRetry, retryLabel = "Retry" }: { error: string; onRetry: () => void; retryLabel?: string }) {
  return <main className="nm-app nm-live-login nm-connection-login"><section className="nm-card nm-padding nm-live-panel">
    <h1>Marketplace V3</h1>
    <p role="alert" className="nm-callout nm-connection-error">{error}</p>
    <Button variant="outline" onClick={onRetry}>{retryLabel}</Button>
    <a href="/v2/guardrails" className="underline">Open Mock workspace</a>
  </section></main>;
}

function LiveWorkspace({ demoRoles = false, role, independentEvaluation = false, independentEvaluationMock = false, connectionRevision, onConfigure, onRole, onReconnect }: { demoRoles?: boolean; role?: Role; independentEvaluation?: boolean; independentEvaluationMock?: boolean; connectionRevision?: string | undefined; onConfigure?: (() => void) | undefined; onRole?: (role: Role) => void; onReconnect?: () => void }) {
  // A mock Independent evaluation (no Evaluate URL configured) is supplemental
  // demo data; keep it out of the way so the provider acceptance tests above
  // remain the obvious path to sign-off.
  const independentEvaluationAvailable = independentEvaluation && !independentEvaluationMock;
  const router = useRouter({ warn: false });
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null), current = useRef<Snapshot | null>(null);
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  // Evaluation failures stay next to the button: the shared error banner is
  // cleared by every workspace refresh, which hides the reason within a second.
  const [evaluationError, setEvaluationError] = useState("");
  const [busy, setBusy] = useState(false), working = useRef(false);
  const [observations, setObservations] = useState<Record<string, ResourceObservation>>({});
  const [querying, setQuerying] = useState(false);
  const [importError, setImportError] = useState("");
  const f5Working = useRef(new Set<string>());
  const [f5Error, setF5Error] = useState("");
  const [f5ImportError, setF5ImportError] = useState("");
  const f5ImportAbort = useRef<AbortController | null>(null);
  const queryAbort = useRef<AbortController | null>(null);
  const [location, setLocation] = useState(readLiveLocation);
  const { kind, view, selected } = location;
  const setSelected = (id: string) => navigate(kind, view, id);
  const [form, setForm] = useState<"create" | "edit" | "revise" | null>(null);
  const [createGuardrail, setCreateGuardrail] = useState(false);
  const [config, setConfig] = useState<UnifiedConfig>(emptyConfig());
  const [source, setSource] = useState<"NeMo" | "F5" | "">("");
  const [cases, setCases] = useState("[]"), [dataset, setDataset] = useState("Acceptance tests"), [reason, setReason] = useState("");
  const [caseRows, setCaseRows] = useState<Array<{ input: string; expected: "allow" | "block"; phase: "input" | "output" }>>([]);
  const [advancedCases, setAdvancedCases] = useState(false);
  const [remoteId, setRemoteId] = useState(""), [datasetFile, setDatasetFile] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    const restore = () => { setLocation(readLiveLocation()); setForm(null); setCreateGuardrail(false); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => { window.removeEventListener("popstate", restore); window.removeEventListener("hashchange", restore); };
  }, []);
  const requestHeaders = useMemo(() => ({ "Content-Type": "application/json", ...(demoRoles && role ? { "X-Marketplace-Role": role } : {}), ...(connectionRevision ? { "X-Marketplace-Connection": connectionRevision } : {}) }), [demoRoles, role, connectionRevision]);
  const headers = () => requestHeaders;
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const apply = (value: Snapshot) => {
    if (mounted.current && (!current.current || value.revision >= current.current.revision)) {
      const previous = current.current;
      if (previous?.revision !== value.revision) setObservations(observations => Object.fromEntries(Object.entries(observations).filter(([id]) => sameObservationTarget(previous, value, id))));
      current.current = value; setSnapshot(value);
    }
  };
  async function read(discover = false): Promise<Snapshot> {
    let value: Snapshot;
    try {
      value = await runtimeRequest("/api/nmgr/workspace", { headers: { ...headers(), ...(discover ? { "X-Marketplace-Import": "true" } : {}) }, cache: "no-store" });
      if (discover && mounted.current) setImportError("");
    } catch (error) {
      if (!discover) throw error;
      if (mounted.current) setImportError(`NeMo import failed. Existing records are retained. ${error instanceof Error ? error.message : "Retry backend refresh."}`);
      return read();
    }
    if (!Number.isSafeInteger(value.revision) || !value.actor || !Array.isArray(value.state?.entities) || !value.jobs || !value.bindings) throw new Error("[workspace_response_invalid] API response is incompatible. Check the deployed UI/API release versions and /api routing.");
    return value as Snapshot;
  }
  function importF5(base: Snapshot) {
    if (!mounted.current || f5ImportAbort.current || !base.sources?.includes("F5")) return;
    const controller = new AbortController(); f5ImportAbort.current = controller;
    // This request never takes the workspace busy lock or delays NeMo interaction.
    void runtimeRequest("/api/nmgr/v1/integrations/f5/imports", { method: "POST", headers: headers(), body: "{}", signal: controller.signal }, 120_000)
      .then(async () => { if (mounted.current && !controller.signal.aborted) { await refreshSnapshot(); setF5ImportError(""); } })
      .catch(error => { if (mounted.current && !controller.signal.aborted) setF5ImportError(`F5 import failed. Existing records are retained. ${error instanceof Error ? error.message : "Retry backend refresh."}`); })
      .finally(() => { if (f5ImportAbort.current === controller) f5ImportAbort.current = null; });
  }
  async function send(command: Record<string, unknown>, base = current.current) {
    if (!mounted.current) throw new Error("Workspace closed. Reopen it before making changes.");
    if (!base) throw new Error("Connect before making changes.");
    const requestId = crypto.randomUUID();
    const submit = (revision: number) => runtimeRequest<Snapshot>("/api/nmgr/commands", { method: "POST", headers: headers(), body: JSON.stringify({ ...command, expectedRevision: revision, requestId }) });
    let value: Snapshot;
    try { value = await submit(base.revision); }
    catch (error) {
      // Only a definitely rejected revision conflict is retryable, and only when
      // every NeMo record, binding, job and actor remains exactly as reviewed.
      const id = (command.draft as { id?: string } | undefined)?.id ?? String(command.id);
      const target = base.state.entities.find(e => e.id === id);
      const refs = (command.draft as { refs?: string[] } | undefined)?.refs ?? target?.refs ?? [];
      const f5References = refs.some(ref => base.state.entities.find(e => e.id === ref)?.provider === "F5");
      if ((error as { code?: string }).code !== "workspace_revision_changed" || target?.provider === "F5" || command.provider === "F5" || f5References) throw error;
      const latest = await read(); apply(latest);
      if (!sameNemoState(base, latest)) throw error;
      value = await submit(latest.revision);
    }
    apply(value); return value;
  }
  function advanceF5(command: Record<string, unknown>, base: Snapshot) {
    const id = String(command.id);
    if (f5Working.current.has(id)) return;
    f5Working.current.add(id); setF5Error("");
    // Keep the UI and NeMo command path free while F5 performs network I/O.
    void send(command, base).catch(error => {
      if (mounted.current) setF5Error(`F5: ${error instanceof Error ? error.message : "Operation unavailable. Refresh and reconcile."}`);
    }).finally(() => { f5Working.current.delete(id); });
  }
  async function refresh(advance = false) {
    if (working.current || !mounted.current) return;
    working.current = true;
    try {
      const initial = !current.current;
      const value = await read(initial);
      if (!mounted.current) return;
      apply(value);
      if (initial) importF5(value);
      const activeEvaluations = new Set(Object.values(value.evaluationJobs ?? {}).filter(task => task.status === "pending").map(task => task.resourceId));
      const pending = Object.entries(value.jobs).find(([id, j]) => !activeEvaluations.has(id) && (j.canResume ?? j.actor === value.actor.id) && j.status === "pending" && !j.inflight);
      if (advance && pending) {
        const command = { type: "advance", id: pending[0] };
        if (value.state.entities.find(e => e.id === pending[0])?.provider === "F5") advanceF5(command, value);
        else await send(command, value);
      }
      if (mounted.current) setError("");
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Connection unavailable. No local changes were saved."); }
    finally { if (mounted.current) working.current = false; }
  }
  async function refreshBackend() {
    if (working.current || queryAbort.current) { setNotice("Workspace is synchronizing. Try again shortly."); return; }
    working.current = true; setBusy(true); setQuerying(true); setError(""); setNotice(""); setObservations({});
    setDashboardRefresh(value => value + 1);
    const controller = new AbortController(); queryAbort.current = controller;
    let ownsWorkspace = true;
    try {
      const base = await read(true); apply(base); importF5(base);
      working.current = false; ownsWorkspace = false; setBusy(false);
      let next = 0, completed = 0, stale = false;
      const active = () => mounted.current && !controller.signal.aborted;
      await Promise.all(Array.from({ length: Math.min(4, base.state.entities.length) }, async () => {
        while (active()) {
          const entity = base.state.entities[next++]; if (!entity) return;
          let observation: ResourceObservation;
          try {
            observation = await runtimeRequest(`/api/nmgr/workspace?resource=${encodeURIComponent(entity.id)}`, { headers: headers(), cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]) });
            if (observation.id !== entity.id) { stale = true; continue; }
            if (observation.revision !== base.revision && observation.revision !== current.current?.revision) await refreshSnapshot();
            if (observation.revision !== base.revision && observation.revision !== current.current?.revision || !sameObservationTarget(base, current.current, entity.id)) { stale = true; continue; }
          } catch (error) {
            observation = { id: entity.id, revision: base.revision, checkedAt: new Date().toISOString(), status: "unavailable", message: error instanceof Error ? error.message : "Query failed; check permissions and connection" };
          }
          if (active() && sameObservationTarget(base, current.current, entity.id)) {
            setObservations(previous => ({ ...previous, [entity.id]: observation }));
            setNotice(`Queried ${++completed} of ${base.state.entities.length} records. Results are read-only observations.`);
          }
        }
      }));
      if (active() && stale) { setNotice("Workspace changed during the query. Refresh backend status again."); await refreshSnapshot(); }
      else if (active() && !base.state.entities.length) setNotice("No resources were returned by the configured backend.");
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Cannot query backend status."); }
    finally { if (queryAbort.current === controller) { queryAbort.current = null; if (mounted.current) { if (ownsWorkspace) { working.current = false; setBusy(false); } setQuerying(false); } } }
  }
  async function refreshSnapshot() { const value = await read(); apply(value); }
  useEffect(() => {
    try { sessionStorage.removeItem("marketplace-v2-token"); } catch {}
    mounted.current = true; void refresh();
    const timer = window.setInterval(() => { if (current.current && document.visibilityState !== "hidden") void refresh(true); }, 2500);
    return () => { mounted.current = false; queryAbort.current?.abort(); f5ImportAbort.current?.abort(); f5ImportAbort.current = null; window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    const item = snapshot?.state.entities.find(e => e.id === selected);
    setConfig(item?.config ?? emptyConfig()); setSource(""); setCases("[]"); setCaseRows([]); setAdvancedCases(false); setDatasetFile(""); setReason(""); setRemoteId("");
  }, [selected]);
  async function execute(command: Record<string, unknown>, onError?: (message: string) => void) {
    if (command.type === "reconcile" && current.current?.state.entities.find(e => e.id === command.id)?.provider === "F5") {
      advanceF5(command, current.current); return true;
    }
    const ownsWorkspace = !working.current;
    if (!ownsWorkspace && command.type !== "evaluate") { setError("Workspace is synchronizing. Try again shortly."); return false; }
    if (ownsWorkspace) working.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = await send(command);
      const id = (command.draft as { id?: string } | undefined)?.id ?? command.id as string | undefined;
      const sync = id ? saved.jobs[id] : undefined;
      setNotice(command.type === "evaluate" ? "" : saved.state.entities.find(e => e.id === id)?.sourcePending ? "Request saved. Tech will choose the source and configure the implementation before backend synchronization." : sync?.purpose === "draft-sync" ? sync.status === "done" ? "Saved and synchronized to an unpublished NeMo draft." : "Saved locally. NeMo synchronization needs attention; review the operation below." : "Saved to Marketplace. Backend operations continue below.");
      return true;
    }
    catch (e) { const message = e instanceof Error ? e.message : "Connection lost. Refresh to check the saved result before retrying."; setError(message); onError?.(message); try { apply(await read()); } catch {} return false; }
    finally { if (ownsWorkspace) working.current = false; setBusy(false); }
  }
  if (!snapshot) return error ? <ConnectionUnavailable error={error} retryLabel="Retry connection" onRetry={onReconnect ?? (() => { setError(""); void refresh(); })} /> : <p className="p-8" role="status">Connecting to the configured backend…</p>;
  const actor = snapshot.actor, state = snapshot.state, item = state.entities.find(e => e.id === selected), job = item ? snapshot.jobs[item.id] : undefined;
  const pending = job && (job.status === "pending" || job.status === "uncertain" || job.inflight || job.purpose === "draft-sync" && job.status !== "done");
  const runningResources = new Set(Object.values(snapshot.evaluationJobs ?? {}).filter(task => task.status === "pending").map(task => task.resourceId));
  const runningEvaluation = item && runningResources.has(item.id);
  const canSubmitEvaluation = !pending || job?.status === "pending" && (!!job.dataset || job.purpose === "draft-sync");
  const canCorrect = job?.purpose === "draft-sync" && job.status === "failed" && job.canCorrect && !job.inflight;
  const canEvaluateIndependently = (e: Entity) => independentEvaluationAvailable && (demoRoles || actor.role === "IT Admin") && e.kind === "Guardrail" &&
    !e.imported && !e.sourcePending && !!e.provider && ["TEST READY", "TEST FAILED", "TEST PASSED", "DEPLOYED"].includes(e.status);
  const rows = state.entities.filter(e => e.kind === kind && (view === "tests" ? ["TEST READY", "TEST PASSED", "TEST FAILED"].includes(e.status) || canEvaluateIndependently(e) : view === "signoff" ? e.status === "SIGNOFF REQUESTED" : view === "deploy" ? e.status === "SIGNED OFF" : true));
  const evaluationDirection: "request" | "response" | "both" = item?.config?.direction === "both" ? "both" : item?.config?.direction === "response" ? "response" : "request";
  const evaluationPhases: Array<"input" | "output"> = evaluationDirection === "both" ? ["input", "output"] : [evaluationDirection === "response" ? "output" : "input"];
  let advancedCasesError = "";
  let advancedCasesValue: unknown[] | undefined;
  if (advancedCases) {
    try {
      const parsed: unknown = JSON.parse(cases);
      if (!Array.isArray(parsed)) throw new Error();
      advancedCasesValue = parsed;
      const rows = parsed as Array<{ input?: unknown; expected?: unknown; phase?: unknown }>;
      if (rows.some(row => !row || typeof row !== "object" || typeof row.input !== "string" || !row.input.trim() || (row.expected !== "allow" && row.expected !== "block") || (row.phase !== undefined && row.phase !== "input" && row.phase !== "output")))
        advancedCasesError = "Each test case needs a non-empty input, expected allow/block, and phase input/output.";
      else {
        const phases = rows.map(row => row.phase ?? "input");
        if (phases.some(phase => !evaluationPhases.includes(phase as "input" | "output")))
          advancedCasesError = `Remove test cases outside the configured direction (${evaluationPhases.join(" + ")}).`;
        else {
          const missing = evaluationPhases.find(phase => !rows.some((row, index) => phases[index] === phase && row.expected === "block"));
          if (missing) advancedCasesError = `Add a blocking test case for the ${missing} direction.`;
        }
      }
    } catch { advancedCasesError = "Enter a valid JSON array of test cases."; }
  }
  const missingBlockingPhase = evaluationPhases.find(phase => !caseRows.some(row => row.phase === phase && row.expected === "block"));
  const caseTableError = advancedCases ? advancedCasesError
    : !caseRows.length ? "Add at least one test case."
    : caseRows.some(row => !row.input.trim()) ? "Every test case needs an input."
    : missingBlockingPhase ? `Add a blocking test case for the ${missingBlockingPhase} direction.`
    : "";
  function loadExampleCases() {
    setAdvancedCases(false);
    const keywords = (item?.config?.scannerType === "keyword" ? item.config.content : "").split(/[\n,]/).map(word => word.trim()).filter(Boolean);
    const keywordMatched = (text: string) => keywords.some(word => text.toLowerCase().includes(word.toLowerCase()));
    const blockInput = keywords.length ? `This message mentions ${keywords[0]}` : "my password is 123";
    const allowInput = ["hello world", "This is a routine message.", "Thank you for your help."].find(candidate => !keywordMatched(candidate)) ?? "A routine message";
    setCaseRows(evaluationPhases.flatMap(phase => [
      { input: phase === "input" ? blockInput : `The reply includes ${keywords[0] ?? "the sensitive term"}`, expected: "block" as const, phase },
      { input: allowInput, expected: "allow" as const, phase },
    ]));
  }
  function toggleAdvancedCases(next: boolean) {
    setAdvancedCases(next);
    if (next) setCases(JSON.stringify(caseRows, null, 2));
    else {
      try {
        const parsed = JSON.parse(cases);
        if (Array.isArray(parsed)) setCaseRows(parsed.filter((row: any) => typeof row?.input === "string").map((row: any) => ({ input: row.input, expected: row.expected === "allow" ? "allow" : "block", phase: row.phase === "output" ? "output" : "input" })));
      } catch { /* Keep the table when the JSON is invalid. */ }
    }
  }
  const evaluationPanel = item && canEvaluateIndependently(item) ? <div className="nm-card nm-padding nm-live-panel">
    {view === "tests" && <h2>{item.name}</h2>}
    <IndependentEvaluation key={`${item.id}@${item.version}:${connectionRevision ?? ""}`} guardrail={item.id} version={item.version} roleHeader={demoRoles ? role : undefined} connectionRevision={connectionRevision} upstream={snapshot.upstreams?.evaluation} />
  </div> : null;
  const upstreamStrip = snapshot.upstreams && (["nemo", "f5", "evaluation"] as const).some(key => snapshot.upstreams?.[key]) ? <p className="nm-muted nm-upstreams" aria-label="Upstream hosts">
    {([["nemo", "NeMo"], ["f5", "F5"], ["evaluation", "Evaluate"]] as const).map(([key, label]) => {
      const value = snapshot.upstreams?.[key];
      return value ? <span key={key} className="nm-upstream-chip">{label} <code>{value.host}</code>{value.local && <span className="nm-badge">Local/Mock</span>}</span> : null;
    })}
  </p> : null;
  const binding = item ? snapshot.bindings[`${item.id}@${item.version}`] : undefined;
  function navigate(kind: Kind, view: View, selected = "") { const next = { kind, view, selected }; writeLiveLocation(next, router?.history); setLocation(next); setForm(null); setCreateGuardrail(false); }
  function openGuardrailCreate() { setError(""); setCreateGuardrail(true); }
  function openRecord(record: Entity) { navigate(record.kind, "repository", record.id); }
  const implementationSource = item?.sourcePending ? source || "NeMo" : item?.provider ?? "NeMo";
  const implementationError = implementationSource === "NeMo" && config.scannerType === "custom" ? nemoPolicyError(config.content) : null;
  const action = (name: string) => item && execute({ type: "action", id: item.id, action: name, ...(name === "implement" ? { config, provider: implementationSource } : {}), ...(name === "reject" ? { reason } : {}) });
  const pageTitle = form ? `${form === "create" ? "New" : form === "revise" ? "Revise" : "Edit"} ${kind}${kind === "Guardrail" && form === "create" ? " Request" : ""}` : view === "dashboard" || view === "operations" ? "Guardrail Dashboard" : view === "audit" || view === "logs" ? "Trace" : view === "tests" ? `${kind} Evaluation` : view === "signoff" ? `${kind} Sign-Off` : view === "deploy" ? `${kind} Deployment` : kind === "Profile" ? "Configure Profiles" : actor.role === "IT Admin" ? "Guardrail Requests" : "Configure Guardrails";
  // Sign-off only exists while this revision can still be submitted. Once it
  // is requested, signed off or deployed the revision is finished, so the
  // button disappears instead of staying greyed out forever.
  const signoffInPlay = !!item && !item.imported && ["DRAFT", "TEST READY", "TEST FAILED", "TEST PASSED"].includes(item.status);
  const signoffReachable = item ? (item.kind === "Guardrail" ? item.status === "TEST PASSED" : item.status === "DRAFT") : false;
  const canRequestSignoff = signoffInPlay && actor.role === "User" && !pending && signoffReachable;
  const signoffReason = !signoffInPlay || canRequestSignoff ? "" : pending
    ? "Wait for the current operation to finish."
    : !signoffReachable ? "Needs a passing evaluation"
    : "Only the Control Unit User can submit sign-off";
  // The action bar sits right under the workflow stepper so the next step is
  // visible without scrolling.
  const itemActions = item && !item.imported ? <div className="flex flex-wrap items-center gap-2 mt-4">
    {actor.role === "User" && (!pending || canCorrect) && ["DRAFT", "TEST READY", "TEST FAILED", "TEST PASSED"].includes(item.status) && <Button variant="outline" disabled={busy} onClick={() => setForm("edit")}>Edit requirements</Button>}
    {actor.role === "User" && !pending && item.status === "DEPLOYED" && <Button disabled={busy} onClick={() => setForm("revise")}>Create revision</Button>}
    {actor.role === "User" && !pending && ["TEST READY", "TEST FAILED", "TEST PASSED", "SIGNOFF REQUESTED", "SIGNED OFF"].includes(item.status) && <Button variant="outline" disabled={busy} onClick={() => void action("withdraw")}>Withdraw</Button>}
    {actor.role === "IT Admin" && !pending && item.status === "SIGNED OFF" && <Button disabled={busy} onClick={() => void action("deploy")}>Release to {item.provider ?? "NeMo"}</Button>}
    {actor.role === "IT Admin" && item.kind === "Guardrail" && (!pending || canCorrect) && ["DRAFT", "TEST FAILED"].includes(item.status) && <Button disabled={busy} onClick={() => document.getElementById("nmgr-implementation")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Configure</Button>}
    {(signoffInPlay || (actor.role === "User Admin" && item.status === "SIGNOFF REQUESTED")) && <div className="ml-auto flex flex-wrap items-center gap-2">
      {signoffInPlay && <Button variant={canRequestSignoff ? "default" : "outline"} disabled={busy || !canRequestSignoff} title={canRequestSignoff ? undefined : signoffReason} aria-disabled={!canRequestSignoff} onClick={() => { if (canRequestSignoff) void action("request"); }}>Request sign-off</Button>}
      {signoffInPlay && !canRequestSignoff && signoffReason && <span className="nm-muted">{signoffReason}</span>}
      {actor.role === "User Admin" && item.status === "SIGNOFF REQUESTED" && <Button disabled={busy} onClick={() => void action("approve")}>Approve revision</Button>}
    </div>}
  </div> : null;
  return <NmgrShell kind={kind} view={view} owner={actor.role} identity={actor.name} controlUnit={actor.unit} busy={busy} allowRoleSwitch={demoRoles} sharedEvaluation={demoRoles && independentEvaluation} onOwner={value => onRole?.(value as Role)} onNavigate={navigate}
    title={pageTitle} description={error ? "Marketplace V3 · Connection or action requires attention" : `Marketplace V3${snapshot.accessMode === "local" ? " · Local test identity" : snapshot.accessMode === "demo" ? " · Demo role switching" : ""} · Sources: ${(snapshot.sources ?? ["NeMo"]).join(" / ")}`} actions={<div className="nm-actions">{onConfigure && <Button variant="outline" disabled={busy} onClick={onConfigure}>Connections</Button>}<Button variant="outline" disabled={busy} onClick={() => void refreshBackend()}>{querying ? "Querying backends…" : "Refresh backend status"}</Button></div>}>
    {snapshot.sourceErrors?.F5 && <p role="alert" className="nm-callout nm-connection-error mb-4">F5 unavailable: [{snapshot.sourceErrors.F5.code}] {snapshot.sourceErrors.F5.message} Reference: {snapshot.sourceErrors.F5.requestId}. NeMo remains available.</p>}
    {f5ImportError && <p role="alert" className="nm-callout nm-connection-error mb-4">{f5ImportError}</p>}
    {f5Error && <p role="alert" className="nm-callout nm-connection-error mb-4">{f5Error}</p>}
    {importError && <p role="alert" className="nm-callout nm-connection-error mb-4">{importError}</p>}
    {error && !createGuardrail && <p role="alert" className="nm-callout nm-connection-error mb-4">{error}</p>}{notice && <p role="status" className="nm-callout mb-4">{notice}</p>}
    {view === "dashboard" || view === "operations" ? <LiveDashboard key={JSON.stringify([actor.id, actor.role, actor.unit])} state={state} bindings={snapshot.bindings} actor={actor} headers={requestHeaders} refresh={dashboardRefresh} onCreate={openGuardrailCreate} onOpen={openRecord} />
    : view === "audit" || view === "logs" ? <section className="nm-card"><div className="nm-card-head"><h3>Operation History</h3><span>{state.audit.length} recorded actions</span></div><p className="nm-muted nm-padding">Marketplace configuration history. Runtime traffic traces are not connected (0).</p><div className="nm-scroll"><table><thead><tr><th>Time</th><th>Record</th><th>Actor</th><th>Action</th></tr></thead><tbody>{state.audit.map(a => <tr key={a.id}><td>{new Date(a.time).toLocaleString()}</td><td>{a.entity}</td><td>{a.actor}</td><td>{a.action}</td></tr>)}</tbody></table></div>{!state.audit.length && <p className="nm-empty">No recorded actions.</p>}</section>
    : form ? <LiveForm key={`${form}:${selected}`} kind={kind} initial={form === "create" ? undefined : item} state={state} sources={snapshot.sources ?? ["NeMo"]} mode={form} controlUnit={actor.unit} approvers={snapshot.approvers ?? ["Control Unit Approver"]} busy={busy} onCancel={() => setForm(null)} onSave={async draft => { if (await execute({ type: form, draft })) { setSelected(draft.id); setForm(null); } }} />
    : item ? <div className="space-y-5"><Button variant="ghost" onClick={() => setSelected("")}><ArrowLeft size={16} />Back to list</Button>{upstreamStrip}{view === "tests" && evaluationPanel}<section className="nm-card nm-padding nm-full-detail nm-live-panel"><div className="nm-detail-head"><div><h2>{item.name}</h2><p className="nm-muted">{sourceLabel(item)} · {item.imported ? "External resource" : `Revision ${item.version}`}</p></div><LiveStatus item={item} /></div>{item.imported ? <p className="nm-callout">Imported from {item.provider ?? "NeMo"} · Managed in {item.provider ?? "NeMo"}. Missing ownership and location metadata are not supplied by the source. Workspace scope: {item.unit}.</p> : <WorkflowSteps item={item} releaseProfile />}{itemActions}{item.imported ? <ImportedInfo item={item} state={state} onOpen={openRecord} /> : item.kind === "Guardrail" ? <GuardrailInfo item={item} state={state} policyJson={item.provider !== "F5" && item.config?.scannerType === "custom"} onProfile={id => { const profile = state.entities.find(e => e.id === id); if (profile) openRecord(profile); }} /> : <div className="nm-info"><section><h3>Use Case</h3><p className="nm-info-description">{item.description}</p></section><section><h3>Ownership &amp; scope</h3><dl className="nm-info-facts">{[["Control Unit", item.unit], ["Location", item.location], ["Custodian", item.custodian], ["Published revision", item.deployed === null ? "Not published" : `v${item.deployed}`]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section></div>}
      {item.imported?.f5 && <F5CatalogDetails item={item} state={state} bindings={snapshot.bindings} onOpen={openRecord} />}
      {item.kind === "Profile" && !item.imported?.f5 && <section><h3>{item.imported ? "NeMo Policy bindings (draft)" : "Guardrails"}</h3><ul className="nm-live-refs">{item.imported ? item.imported.policyBindings.map((ref, index) => {
        const target = state.entities.find(e => e.kind === "Guardrail" && Object.entries(snapshot.bindings).some(([key, b]) => key.startsWith(`${e.id}@`) && b.policyId === ref.policyId));
        return <li key={`${ref.policyId}:${index}`}>{target ? <button className="nm-link" onClick={() => openRecord(target)}>{target.name}</button> : <span>{ref.policyId} · Not available in this workspace</span>}<small>{ref.policyId} · Version {ref.policyVersion}</small></li>;
      }) : item.refs.map(id => <li key={id}><button className="nm-link" onClick={() => { const target = state.entities.find(e => e.id === id); if (target) openRecord(target); }}>{state.entities.find(e => e.id === id)?.name ?? id}</button><small>{id}</small></li>)}</ul></section>}
      <BackendObservation value={observations[item.id]} />
      {item.imported ? <ImportedStatus item={item} /> : item.sourcePending ? <p className="nm-callout">Source is pending Tech selection. No backend resource has been created.</p> : item.provider !== "F5" && <DraftSyncStatus job={job} binding={binding} />}
      {binding && <div className="nm-callout"><p>{item.provider ?? "NeMo"} resource: {binding.f5?.scannerId ?? binding.f5?.projectId ?? binding.policyId ?? binding.guardrailId ?? "Awaiting release"}</p>{binding.f5?.versionId && <p>Evaluated version: {binding.f5.versionId}</p>}<p>Published version: {binding.publishedVersion ?? binding.version ?? "None"}</p>{binding.publishedRefs && <p>Approved policy versions: {Object.values(binding.publishedRefs).map(ref => `${ref.policyId}@${ref.policyVersion}`).join(", ")}</p>}{binding.released && <p>Configuration saved in {item.provider ?? "NeMo"}. Application traffic integration is configured separately.</p>}</div>}
      {job && <div className="nm-callout" role="status"><p>{runningEvaluation ? "Evaluation running" : <>{item.provider ?? "NeMo"} operation: {job.phase} · {job.inflight ? "outcome pending verification" : job.status}</>}</p>{job.traceId && <p>Operation reference: {job.traceId}</p>}{job.message && <p className="nm-connection-error">{job.message}</p>}{(job.canResume ?? job.actor === actor.id) && (job.status === "uncertain" || job.status === "failed" || job.inflight) && <div className="space-y-2">{(item.provider === "F5" && job.phase.endsWith("-create") || job.phase === "sync-profile-save" && !binding?.guardrailId) && <label>Remote resource ID<Input value={remoteId} onChange={event => setRemoteId(event.target.value)} placeholder="Exact resource ID from the source backend" /></label>}<Button disabled={busy} onClick={() => void execute({ type: "reconcile", id: item.id, ...(remoteId.trim() ? { remoteId: remoteId.trim() } : {}) })}>Reconcile with {item.provider ?? "NeMo"}</Button></div>}</div>}
      {!item.imported && actor.role === "User Admin" && item.status === "SIGNOFF REQUESTED" && <div className="space-y-2"><label>Reason for rejection<Textarea value={reason} onChange={e => setReason(e.target.value)} /></label><Button variant="outline" disabled={busy || !reason.trim()} onClick={() => void action("reject")}>Reject</Button></div>}
    </section>
    {!item.imported && actor.role === "IT Admin" && item.kind === "Guardrail" && (!pending || canCorrect) && ["DRAFT", "TEST FAILED"].includes(item.status) && <section id="nmgr-implementation" className="nm-card nm-padding nm-live-panel"><h3>Implementation</h3><label className="nm-select">Source<select aria-label="Source" value={implementationSource} disabled={busy || !item.sourcePending} onChange={event => setSource(event.target.value as "NeMo" | "F5" | "")}><option value="" disabled>Select source…</option>{[...new Set([...(snapshot.sources ?? ["NeMo"]), ...(!item.sourcePending ? [item.provider ?? "NeMo"] : [])])].map(value => <option key={value} value={value}>{value}</option>)}</select></label>{!item.sourcePending && <p className="nm-muted">The assigned source is fixed for this request and its revisions.</p>}{implementationSource && <UnifiedConfigForm config={config} sources={[]} onSources={() => {}} onChange={setConfig} customFormat={implementationSource === "NeMo" ? "nemo-policy" : "prompt"} customSample={NEMO_POLICY_SAMPLE} contentError={config.content.trim() ? implementationError : null} />}<p className="nm-muted">{implementationSource === "F5" ? "F5 executes keywords, regex and GenAI instructions. Custom content is the detection instruction for F5 GenAI. Version names use letters, numbers, underscores or hyphens." : "Keywords and regex are executed by NeMo. Custom configuration must be a complete NeMo Policy JSON definition with acceptance tests."}</p><Button disabled={busy || !implementationSource || !!implementationError} onClick={() => void action("implement")}>Save implementation</Button></section>}
    {!item.imported && actor.role === "IT Admin" && item.kind === "Guardrail" && canSubmitEvaluation && ["TEST READY", "TEST FAILED", "TEST PASSED"].includes(item.status) && (() => {
      const providerUpstream = snapshot.upstreams?.[item.provider === "F5" ? "f5" : "nemo"];
      const acceptance = <section className="nm-card nm-padding nm-live-panel"><h3>Acceptance tests (required for sign-off)</h3>{providerUpstream && <p className="nm-muted">Provider: {item.provider ?? "NeMo"} · <code>{providerUpstream.host}</code>{providerUpstream.local && <span className="nm-badge">Local/Mock</span>}</p>}<label>Test set name<Input value={dataset} onChange={e => setDataset(e.target.value)} /></label>{(item.provider !== "F5" && item.config?.scannerType === "custom") ? <p>The acceptance tests embedded in the Policy definition will run.</p> : <>{advancedCases ? <><label>Advanced: test cases JSON<Textarea aria-label="Acceptance cases JSON" rows={9} value={cases} placeholder={'[{"input":"secret","expected":"block","phase":"input"}]'} onChange={e => setCases(e.target.value)} /></label><p className="nm-muted">Direction: {evaluationDirection}. Include a blocking case for each configured direction.</p></> : <>{caseRows.length > 0 && <table aria-label="Test cases" className="w-full text-sm"><thead><tr><th>Input</th><th>Expected</th>{evaluationDirection === "both" && <th>Direction</th>}<th aria-label="Actions" /></tr></thead><tbody>{caseRows.map((row, index) => <tr key={index}><td><Input aria-label={`Case ${index + 1} input`} value={row.input} placeholder="Text to test" onChange={e => setCaseRows(current => current.map((caseRow, caseIndex) => caseIndex === index ? { ...caseRow, input: e.target.value } : caseRow))} /></td><td><select aria-label={`Case ${index + 1} expected`} value={row.expected} onChange={e => setCaseRows(current => current.map((caseRow, caseIndex) => caseIndex === index ? { ...caseRow, expected: e.target.value as "allow" | "block" } : caseRow))}><option value="block">Block</option><option value="allow">Allow</option></select></td>{evaluationDirection === "both" && <td><select aria-label={`Case ${index + 1} direction`} value={row.phase} onChange={e => setCaseRows(current => current.map((caseRow, caseIndex) => caseIndex === index ? { ...caseRow, phase: e.target.value as "input" | "output" } : caseRow))}><option value="input">Input</option><option value="output">Output</option></select></td>}<td><Button type="button" variant="ghost" aria-label={`Remove case ${index + 1}`} onClick={() => setCaseRows(current => current.filter((_, caseIndex) => caseIndex !== index))}>Remove</Button></td></tr>)}</tbody></table>}{!caseRows.length && <p className="nm-empty nm-case-empty">No test cases yet. Add a case or load an example.</p>}<p className="nm-muted">{caseRows.length} case{caseRows.length === 1 ? "" : "s"} · {caseRows.filter(row => row.expected === "block").length} block / {caseRows.filter(row => row.expected === "allow").length} allow · covers {evaluationPhases.join(" + ")}</p></>}<div className="nm-actions">{!advancedCases && <><Button type="button" variant="outline" onClick={() => setCaseRows(current => [...current, { input: "", expected: "block", phase: evaluationPhases[0]! }])}>Add case</Button><Button type="button" variant="outline" onClick={loadExampleCases}>Load example</Button></>}<Button type="button" variant="outline" onClick={() => toggleAdvancedCases(!advancedCases)}>{advancedCases ? "Use table" : "Advanced JSON"}</Button><label className="nm-file-picker nm-file-picker-compact"><span className="nm-file-picker-button">Import JSON</span><span className="nm-file-picker-name">{datasetFile || "No file selected"}</span><input aria-label="Upload acceptance dataset" type="file" accept=".json,application/json" onChange={async event => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 1_000_000) { setError("Test set must be smaller than 1 MB."); return; } setAdvancedCases(true); setCases(await file.text()); setDatasetFile(file.name); }} /></label></div>{(caseRows.length > 0 || advancedCases) && caseTableError && <p role="alert" className="nm-connection-error">{caseTableError}</p>}</>}{evaluationError && <p role="alert" className="nm-connection-error">{evaluationError}</p>}<Button disabled={busy || (item.provider !== "F5" && item.config?.scannerType !== "custom" && !!caseTableError)} title={item.provider !== "F5" && item.config?.scannerType !== "custom" && caseTableError ? caseTableError : undefined} onClick={() => { setEvaluationError(""); const submitted = item.provider !== "F5" && item.config?.scannerType === "custom" ? [] : advancedCases ? advancedCasesValue ?? [] : caseRows; void execute({ type: "evaluate", id: item.id, dataset: dataset.trim() || "Acceptance tests", cases: submitted }, setEvaluationError); }}>Run tests</Button></section>;
      return acceptance;
    })()}
    {view !== "tests" && evaluationPanel}
    {!item.imported && actor.role !== "User" && <TestResultsReview key={item.id} item={item} allowMockResults={false} defaultExpanded />}</div>
    : <><LiveRecordList key={`${kind}:${view}`} items={rows} kind={kind} view={view} role={actor.role} onOpen={setSelected} onCreate={() => kind === "Guardrail" ? openGuardrailCreate() : setForm("create")} renderStatus={e => <LiveStatus item={e} />} renderBackend={e => runningResources.has(e.id) ? <span>Evaluation running</span> : <><BackendObservation value={observations[e.id]} />{e.imported ? <ImportedStatus item={e} /> : e.sourcePending ? <p className="nm-muted">Awaiting Tech source selection</p> : e.provider !== "F5" ? <DraftSyncStatus job={snapshot.jobs[e.id]} binding={snapshot.bindings[`${e.id}@${e.version}`]} /> : <p className="nm-muted">F5 workflow</p>}</>} />{view === "signoff" && actor.role === "User Admin" && <OperationHistory state={state} kind={kind} controlUnit={actor.unit} actor={actor.name} onOpen={setSelected} />}</>}
    {createGuardrail && <LiveCreateSheet state={state} sources={snapshot.sources ?? ["NeMo"]} controlUnit={actor.unit} approvers={snapshot.approvers ?? ["Control Unit Approver"]} busy={busy} error={error} onClose={() => setCreateGuardrail(false)} onSave={async draft => { if (await execute({ type: "create", draft })) navigate("Guardrail", "repository", draft.id); }} />}
  </NmgrShell>;
}

function ImportedInfo({ item, state, onOpen }: { item: Entity; state: State; onOpen: (item: Entity) => void }) {
  const profiles = profilesUsingGuardrail(state, item.id);
  return <div className="nm-info"><section><h3>Description</h3><p className="nm-info-description">{item.description}</p></section><section><h3>Source information</h3><dl className="nm-info-facts">{[[`${item.provider ?? "NeMo"} resource ID`, item.imported?.remoteId], ["Workspace control unit", item.unit], ["Custodian", "—"], ["Target regions", "—"], ["Last imported", item.imported?.checkedAt ? new Date(item.imported.checkedAt).toLocaleString() : "—"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>{item.kind === "Guardrail" && <section><h3>Used by Profiles</h3>{profiles.length ? profiles.map(profile => <button className="nm-link block" key={profile.id} onClick={() => onOpen(profile)}>{profile.name}</button>) : <p className="nm-muted">No Profile references in this workspace.</p>}</section>}</div>;
}

function ImportedStatus({ item }: { item: Entity }) {
  return <div className="nm-live-draft-sync"><p>{item.imported?.available ? `Imported from ${item.provider ?? "NeMo"}` : `No longer available in ${item.provider ?? "NeMo"}`}</p><small>{item.provider ?? "NeMo"} {item.provider === "F5" ? item.kind === "Guardrail" ? "Scanner" : "Project" : item.kind === "Guardrail" ? "Policy" : "Guardrail"}: {item.imported?.remoteId}</small></div>;
}

function LiveStatus({ item }: { item: Entity }) {
  if (item.imported) return <span className={`nm-badge ${item.deployed !== null ? "good" : ""}`}>{!item.imported.available ? "Unavailable" : item.provider === "F5" && item.kind === "Profile" ? `F5 · ${item.imported.f5?.deploymentStatus ?? "Imported"}` : item.deployed !== null ? `Published in ${item.provider ?? "NeMo"}` : `${item.provider ?? "NeMo"} draft`}</span>;
  const tone = ["DEPLOYED", "SIGNED OFF", "TEST PASSED"].includes(item.status) ? "good" : item.status === "TEST FAILED" ? "bad" : item.status === "SIGNOFF REQUESTED" ? "warning" : "";
  return <span className={`nm-badge ${tone}`}>{item.status.toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase())}</span>;
}

function BackendObservation({ value }: { value?: ResourceObservation | undefined }) {
  if (!value) return <span className="nm-muted">Not queried</span>;
  return <div className="nm-live-observation"><p className="nm-connection-error">{value.message}</p>{value.remoteVersion && <small>Remote version: {value.remoteVersion}</small>}<small className="block">Checked: {new Date(value.checkedAt).toLocaleString()}</small></div>;
}

function DraftSyncStatus({ job, binding }: { job?: NmgrJob | undefined; binding?: NmgrBinding | undefined }) {
  const status = job?.purpose === "draft-sync" ? job.inflight ? "outcome needs verification" : job.status === "done" ? "synchronized" : job.status === "uncertain" ? "outcome needs verification" : job.status === "failed" ? job.canCorrect ? "rejected; correct the draft or reconcile" : "failed; reconcile required" : "pending" : binding?.draftSyncedAt ? "synchronized" : "not synchronized";
  return <div className="nm-live-draft-sync"><p>NeMo draft sync: {status}</p>{binding?.draftSyncedAt && <small>Confirmed: {new Date(binding.draftSyncedAt).toLocaleString()}</small>}</div>;
}