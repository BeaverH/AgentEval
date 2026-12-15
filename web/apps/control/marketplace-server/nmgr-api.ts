import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
import { guardConfig, guardProxy } from "./guard-api";
import { hasNemoCredentials, nemoServiceFetch } from "./nemo-session";
import { StoreError } from "./marketplace-db";
import { databaseCacheKey, databaseConfig } from "./storage/config";
import { DeploymentError, diagnosticResponse, reportFailure, upstreamFailure, type Component } from "./diagnostics";
import { openDatabase } from "./storage/database";
import { NmgrService, type NmgrActor, type NmgrRemote } from "./nmgr";
import { createF5Client, f5Configuration } from "./f5-client";
import { resumeEvaluations } from "./nmgr-evaluation-worker";
import { dashboardTelemetry } from "./nmgr-dashboard";
import { profileProtectionMode } from "./nmgr-dashboard-mode";
import { nmgrRestApi, type DashboardRequest } from "./nmgr-rest-api";
import { currentActorPath, restBase } from "./nmgr-rest-contract";
import { EvaluationError, guardrailEvaluation } from "./guardrail-evaluation";
import { browserOriginsDocument, browserOriginsPath, browserOriginsSchema, browserOriginsStatus, crossOriginResource, deploymentBrowserOrigins } from "./nmgr-browser-origins";

const stores = new Map<string, ReturnType<typeof openDatabase>>();
const accountSchema = z.record(z.string().min(1), z.object({ name: z.string().min(1).max(160), role: z.enum(["User", "User Admin", "IT Admin"]), unit: z.string().min(1).max(100) }).strict());
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export function nmgrConfiguration(env: NodeJS.ProcessEnv) {
  const config = guardConfig(env);
  const demo = env.MARKETPLACE_V3_DEMO === "true";
  const localAccess = env.MARKETPLACE_V2_LOCAL_ACCESS === "true";
  if (localAccess && (!config.publicOrigin || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(config.publicOrigin).hostname))) throw new DeploymentError("identity", "local_access_unsafe", "Fixed-identity access is restricted to a loopback local test deployment. Disable MARKETPLACE_V2_LOCAL_ACCESS in deployed services.", ["MARKETPLACE_V2_LOCAL_ACCESS", "MARKETPLACE_PUBLIC_ORIGIN"]);
  if (config.mode !== "live") throw new DeploymentError("runtime", "live_mode_required", "Real V3 requires MARKETPLACE_DATA_MODE=live. Use /v2/guardrails for Mock.");
  if (!demo && !config.publicOrigin) throw new DeploymentError("origin", "public_origin_missing", "Configure MARKETPLACE_PUBLIC_ORIGIN to the browser origin.");
  try { databaseConfig(env); } catch { throw new DeploymentError("database", "database_config_invalid", "Configure a valid PostgreSQL or MariaDB URL, database credentials and readable TLS CA file."); }
  if (!config.base?.endsWith("/api/v1")) throw new DeploymentError("nemo", "nemo_url_invalid", "GUARD_API_URL must end with /api/v1.", ["GUARD_API_URL"]);
  if (env.MARKETPLACE_CRUD_ONLY === "true") throw new DeploymentError("runtime", "crud_only_enabled", "Real V3 requires MARKETPLACE_CRUD_ONLY=false for evaluations and publishing.", ["MARKETPLACE_CRUD_ONLY"]);
  if (demo || localAccess || hasNemoCredentials(env)) nemoServiceFetch(env); // Validate selected credential source, without a network request.
  let accounts: z.infer<typeof accountSchema>;
  try { accounts = demo ? {} : accountSchema.parse(JSON.parse(env.MARKETPLACE_V2_ACCOUNTS_FILE ? readFileSync(env.MARKETPLACE_V2_ACCOUNTS_FILE, "utf8") : env.MARKETPLACE_V2_ACCOUNTS_JSON ?? "{}")); }
  catch { throw new DeploymentError("identity", "account_mapping_invalid", "Configure valid account-role JSON and a readable MARKETPLACE_V2_ACCOUNTS_FILE when selected."); }
  if (!demo && !Object.keys(accounts).length) throw new DeploymentError("identity", "account_mapping_missing", "Configure NeMo account IDs and Marketplace roles in MARKETPLACE_V2_ACCOUNTS_FILE or MARKETPLACE_V2_ACCOUNTS_JSON.");
  if (localAccess && !Object.hasOwn(accounts, env.MARKETPLACE_V2_LOCAL_ACTOR_ID ?? "")) throw new DeploymentError("identity", "local_actor_invalid", "MARKETPLACE_V2_LOCAL_ACTOR_ID must match an account in the mapping.");
  const namespace = env.MARKETPLACE_WORKSPACE_ID ?? "uat";
  if (!/^[a-z0-9-]{1,24}$/.test(namespace)) throw new DeploymentError("workspace", "workspace_id_invalid", "MARKETPLACE_WORKSPACE_ID must use 1–24 lowercase letters, numbers or hyphens.");
  let f5: ReturnType<typeof f5Configuration>, f5Error: Omit<ReturnType<typeof reportFailure>, "status"> | undefined;
  try { f5 = f5Configuration(env); }
  catch (error) { const { status: _, ...details } = reportFailure(error, "f5", "configuration.f5", "F5 configuration is unavailable."); f5Error = details; }
  return { ...config, demo, localAccess, accounts, f5, f5Error, workspace: createHash("sha256").update(`${namespace}:${config.base}`).digest("hex").slice(0, 12) };
}
function store(env: NodeJS.ProcessEnv) {
  const key = databaseCacheKey(env);
  let opening = stores.get(key);
  if (!opening) {
    if (stores.size >= 8) throw new DeploymentError("database", "connection_limit_reached", "Too many active database configurations. Retry after the previous connection is closed.");
    opening = openDatabase(env).catch(error => { stores.delete(key); throw error; }); stores.set(key, opening);
  }
  return opening;
}
export async function closeNmgrDatabase(env: NodeJS.ProcessEnv) {
  const key = databaseCacheKey(env), opening = stores.get(key);
  if (!opening) return;
  stores.delete(key);
  await (await opening).close?.();
}
export async function nmgrApi(request: Request, env = process.env, fetcher: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(`${restBase}/`)) return nmgrWorkspaceApi(request, env, fetcher);
  const dispatch = (accepted: Request) => nmgrRestApi(accepted, (legacy, dashboard) => nmgrWorkspaceApi(legacy, env, fetcher, dashboard));
  const origin = request.headers.get("origin");
  const crossSite = request.headers.get("sec-fetch-site") === "cross-site";
  if (env.MARKETPLACE_V3_DEMO !== "false" || env.MARKETPLACE_V2_LOCAL_ACCESS === "true"
      || !(request.method === "OPTIONS" || crossSite || origin !== null && origin !== env.MARKETPLACE_PUBLIC_ORIGIN))
    return dispatch(request);
  try {
    const config = nmgrConfiguration(env);
    return await crossOriginResource(request, async () => {
      const deployment = deploymentBrowserOrigins(env);
      const saved = await (await store(env)).readDocument(browserOriginsDocument(config.workspace));
      return browserOriginsStatus(deployment, saved).origins;
    }, dispatch);
  } catch (error) {
    return diagnosticResponse(error, "runtime", "nmgr.workspace", "Cannot connect to the configured dependency. Check the listed settings, network and TLS CA.");
  }
}

async function nmgrWorkspaceApi(request: Request, env: NodeJS.ProcessEnv, fetcher: typeof fetch, dashboard?: DashboardRequest): Promise<Response> {
  const url = new URL(request.url);
  let component: Component = "runtime";
  try {
    const origin = request.headers.get("origin");
    const config = nmgrConfiguration(env);
    const accessMode = config.demo ? "demo" : config.localAccess ? "local" : "authenticated";
    const currentActor = url.pathname === currentActorPath;
    const origins = url.pathname === browserOriginsPath;
    const saveOrigins = origins && request.method === "PUT";
    const restoreOrigins = origins && request.method === "DELETE";
    const updateOrigins = saveOrigins || restoreOrigins;
    const resource = url.searchParams.get("resource");
    const evaluation = url.pathname === "/api/nmgr/guardrail-evaluation";
    if (origins && (config.demo || config.localAccess)) throw new StoreError(403, "Only authenticated Tech can configure browser origins in strict V3.");
    if (!dashboard && !evaluation && (url.search && (url.pathname !== "/api/nmgr/workspace" || [...url.searchParams].length !== 1 || !resource || !/^[a-z][a-z0-9-]{2,63}$/.test(resource)) || !["/api/nmgr/workspace", "/api/nmgr/commands", "/api/nmgr/ready", browserOriginsPath, currentActorPath].includes(url.pathname))) throw new StoreError(404, "Route not found.");
    if (url.pathname === "/api/nmgr/ready" && request.method === "GET") {
      component = "database";
      await (await store(env)).readDocument(`nmgr:${config.workspace}`);
      return reply({ ready: true, workspace: "v3", backend: "configured", checks: { database: "reachable", nemo: "not_probed", f5: config.f5Error ? "configuration_error" : config.f5 ? "not_probed" : "not_configured", identity: "mapping_configured" } });
    }
    const write = url.pathname === "/api/nmgr/commands" || (evaluation || dashboard) && request.method === "POST" || updateOrigins;
    if (!updateOrigins && request.method !== (write ? "POST" : "GET")) throw new StoreError(405, "Method not allowed.");
    if (request.headers.get("origin") && request.headers.get("origin") !== config.publicOrigin || request.headers.get("sec-fetch-site") === "cross-site") throw new DeploymentError("origin", "origin_mismatch", "Cross-origin requests are not allowed. Check MARKETPLACE_PUBLIC_ORIGIN and the browser URL.", undefined, 403);
    if (config.localAccess && (url.origin !== config.publicOrigin || write && request.headers.get("origin") !== config.publicOrigin)) throw new DeploymentError("origin", "origin_mismatch", "Local test requests must use the configured origin.", undefined, 403);
    if ((evaluation || dashboard) && config.demo && write && request.headers.get("origin") !== config.publicOrigin)
      throw new DeploymentError("origin", "origin_mismatch", "Submit this operation from the Marketplace origin.", undefined, 403);
    if (updateOrigins && origin !== config.publicOrigin)
      throw new DeploymentError("origin", "origin_mismatch", "Save browser origins from the Marketplace origin.", undefined, 403);
    component = "nemo";
    const serviceFetch = config.demo || config.localAccess || hasNemoCredentials(env) ? nemoServiceFetch(env, fetcher) : undefined;
    let actor: NmgrActor;
    let canDrive = config.demo || config.localAccess;
    if (config.demo) {
      let response: Response;
      try { response = await serviceFetch!(`${config.base}/account/identity`, { headers: { Accept: "application/json" } }); }
      catch (error) { if (error instanceof DeploymentError) throw error; throw new DeploymentError("nemo", "nemo_unreachable", "Cannot reach NeMo. Check the URL, network and TLS settings.", undefined, 503, error); }
      if (!response.ok) throw await upstreamFailure("nemo", "nemo_identity_rejected", "NeMo identity request failed. Check the URL, gateway and token permissions.", response, 503);
      if (!response.headers.get("content-type")?.includes("application/json")) throw await upstreamFailure("nemo", "nemo_response_invalid", "NeMo identity returned non-JSON content. Check the URL and API routing.", response);
      let identity: any;
      try { identity = await response.json(); } catch (error) { throw new DeploymentError("nemo", "nemo_response_invalid", "NeMo identity returned invalid JSON. Check the URL and API routing.", undefined, 503, error); }
      if (typeof identity.userId !== "string" || !identity.userId) throw new DeploymentError("nemo", "nemo_response_invalid", "NeMo identity is incompatible. Check the URL and API version.");
      const requested = request.headers.get("x-marketplace-role") ?? "User";
      if (!["User", "User Admin", "IT Admin"].includes(requested)) throw new StoreError(422, "Choose a supported demo workbench role.");
      const role = requested as NmgrActor["role"];
      actor = { id: `demo-${createHash("sha256").update(`${identity.userId}:${role}`).digest("hex").slice(0, 24)}`, name: role === "IT Admin" ? "Demo Tech" : role === "User Admin" ? "Demo Approver" : "Demo User", role, unit: "ISS" };
    } else if (config.localAccess) {
      const id = env.MARKETPLACE_V2_LOCAL_ACTOR_ID ?? "";
      if (!Object.hasOwn(config.accounts, id)) throw new StoreError(503, "Configure a fixed local actor ID from the Marketplace account mapping.");
      const identityResponse = await serviceFetch!(`${config.base}/account/identity`, { headers: { Accept: "application/json" } });
      if (!identityResponse.ok) throw new DeploymentError("nemo", "nemo_identity_rejected", "Cannot verify the configured NeMo service account. Check credentials and NeMo permissions.");
      const identity = await identityResponse.json();
      if (identity.authentication !== "session" || identity.role !== "user") throw new DeploymentError("nemo", "nemo_account_invalid", "Configure a NeMo business user account for backend operations.");
      actor = { id, ...config.accounts[id]! };
    } else {
      const identityResponse = await guardProxy(new Request(new URL("/api/guard/account/identity", url), { headers: request.headers }), { ...env, MARKETPLACE_DEMO_TOKEN: "" }, fetcher);
      if (!identityResponse.ok) {
        if (identityResponse.status >= 500) {
          const body = await identityResponse.json().catch(() => ({}));
          const code = ["upstream_redirect", "invalid_response", "upstream_unavailable"].includes(body.error?.code) ? body.error.code : "nemo_identity_failed";
          throw new DeploymentError("nemo", code, "Cannot verify user identity through NeMo. Check GUARD_API_URL, gateway routing, DNS/network and trusted TLS CA.", undefined, identityResponse.status);
        }
        throw new DeploymentError("identity", "identity_unavailable", identityResponse.status === 401 ? "No authenticated Marketplace user. Configure the user authentication/SSO integration; a server NeMo token does not sign in the browser user." : "Cannot verify the Marketplace user. Check user permissions and authentication forwarding.", ["GUARD_API_URL", "MARKETPLACE_V2_ACCOUNTS_FILE", "MARKETPLACE_V2_ACCOUNTS_JSON"], identityResponse.status);
      }
      const identity = await identityResponse.json();
      const mapping = Object.hasOwn(config.accounts, identity.userId) ? config.accounts[identity.userId] : undefined;
      if (!mapping) throw new DeploymentError("identity", "identity_role_unmapped", "This NeMo account is not assigned a Marketplace role. Check the account mapping.", undefined, 403);
      for (const module of ["policies", "guardrails"]) {
        const grant = identity.effectivePermissions?.[module];
        if (identity.role !== "user" || !["read", "write"].includes(grant) || write && grant !== "write") throw new StoreError(403, "Use a NeMo business user token with policies and guardrails permissions.");
      }
      canDrive = identity.effectivePermissions.policies === "write" && identity.effectivePermissions.guardrails === "write";
      actor = { id: identity.userId, ...mapping };
    }
    if (currentActor) return reply({ actor, accessMode });
    // Sign-off approver routing. Demo mode offers the sample names used by the
    // legacy form; strict/local mode offers real User Admin accounts in the unit.
    const approvers = config.demo
      ? ["Control Unit Approver", "Feng ZONG", "Narandra", "Rajesh", "Matthew"]
      : [...new Set(Object.values(config.accounts).filter(account => account.role === "User Admin" && account.unit === actor.unit).map(account => account.name))];
    const upstream = (raw: string | undefined) => {
      if (!raw?.trim()) return undefined;
      try {
        const parsed = new URL(raw.trim());
        return { host: parsed.host, local: ["127.0.0.1", "localhost", "[::1]", "::1"].includes(parsed.hostname) };
      } catch { return undefined; }
    };
    const upstreams = { nemo: upstream(env.GUARD_API_URL), f5: upstream(env.F5_API_URL), evaluation: upstream(env.MARKETPLACE_EVALUATION_URL) };
    component = "database";
    if (origins) {
      if (actor.role !== "IT Admin") throw new StoreError(403, "Only Tech can configure browser origins.");
      const deployment = deploymentBrowserOrigins(env);
      let candidate: { origins: string[] } | null = null;
      if (saveOrigins) {
        if (!request.headers.get("content-type")?.startsWith("application/json")) throw new StoreError(415, "JSON is required.");
        const raw = await request.text();
        if (Buffer.byteLength(raw) > 18_000) throw new StoreError(413, "Origin settings exceed the size limit.");
        try { candidate = browserOriginsSchema.parse(JSON.parse(raw)); }
        catch { throw new StoreError(422, "Enter up to 32 distinct HTTPS origins without paths or trailing slashes. Local loopback HTTP is allowed."); }
      }
      const database = await store(env);
      const key = browserOriginsDocument(config.workspace);
      if (!updateOrigins) return reply(browserOriginsStatus(deployment, await database.readDocument(key)));
      await database.writeDocument(key, candidate);
      return reply(browserOriginsStatus(deployment, candidate));
    }
    const database = await store(env);
    const service = new NmgrService(database, config.workspace, config.f5 ? createF5Client(config.f5, fetcher) : undefined, config.f5Error ? { F5: config.f5Error } : undefined);
    if (evaluation) {
      if (!config.demo && actor.role !== "IT Admin") throw new StoreError(403, "Only Tech may run or view independent Guardrail evaluations in strict V3.");
      const snapshot = await service.snapshot(actor);
      return guardrailEvaluation(request, env, input => {
        const item = snapshot.state.entities.find(record => record.id === input.guardrail && record.version === input.version && record.kind === "Guardrail" && !record.imported);
        const job = item ? snapshot.jobs[item.id] : undefined;
        if (!item || item.sourcePending || !item.provider || !["TEST READY", "TEST PASSED", "TEST FAILED", "DEPLOYED"].includes(item.status))
          throw new EvaluationError(404, "evaluation_guardrail_missing", "The implemented guardrail revision was not found.");
        if (write && !input.target && job && (job.status === "pending" || job.status === "uncertain" || job.inflight || job.purpose === "draft-sync" && job.status !== "done"))
          throw new EvaluationError(409, "evaluation_guardrail_pending", "Wait for the Guardrail revision to finish synchronizing before starting an evaluation.");
        return { provider: item.provider, workspace: config.workspace, database };
      }, fetcher);
    }
    // Dashboard reads and approvals use the caller's NeMo permissions in strict mode.
    const providerFetch = dashboard && accessMode === "authenticated" ? fetcher : (serviceFetch ?? fetcher);
    const providerHeaders: Record<string, string> = (dashboard && accessMode === "authenticated") || !serviceFetch
      ? { Authorization: request.headers.get("authorization")! } : {};
    if (dashboard?.kind === "summary") {
      const snapshot = await service.snapshot(actor);
      const visible = snapshot.state.entities.filter(e => !dashboard.unit || e.unit === dashboard.unit);
      const published = visible.filter(e => e.deployed !== null);
      const profiles = published.filter(e => e.kind === "Profile").map(e => {
        const binding = snapshot.bindings[`${e.id}@${e.deployed}`];
        const linked = e.provider !== "F5" && !e.sourcePending && binding?.released &&
          (!e.imported || e.imported.available && e.imported.remoteId === binding.guardrailId);
        return { id: e.id, remoteId: linked ? binding.guardrailId : undefined };
      });
      if (dashboard.detailProfile && !profiles.some(p => p.id === dashboard.detailProfile))
        throw new StoreError(404, "Published Profile not found in this scope.");
      component = "nemo";
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]);
      const telemetry = await dashboardTelemetry(profiles, async path => {
        try {
          return await providerFetch(config.base + path, {
            headers: { ...providerHeaders, Accept: "application/json" }, redirect: "manual",
            signal,
          });
        } catch (error) {
          if (error instanceof DeploymentError && error.upstream?.httpStatus)
            return new Response(null, { status: error.upstream.httpStatus });
          throw error;
        }
      }, Date.now(), dashboard.detailProfile);
      return reply({ revision: snapshot.revision, actor, sources: snapshot.sources, accessMode, ...telemetry,
        counts: { guardrails: published.filter(e => e.kind === "Guardrail").length, profiles: profiles.length,
          pendingApprovals: visible.filter(e => e.status === "SIGNOFF REQUESTED").length,
          failedJobs: visible.filter(e => ["failed", "uncertain"].includes(snapshot.jobs[e.id]?.status ?? "")).length } });
    }
    const remote: NmgrRemote = { async request(path, method = "GET", body) {
      // Paths originate exclusively in the workflow, never from client input.
      let response: Response;
      try { response = await providerFetch(`${config.base}${path}`, { method, redirect: "manual", signal: AbortSignal.timeout(20_000),
        headers: { ...providerHeaders, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) }); }
      catch (error) { if (error instanceof DeploymentError) throw error; throw new DeploymentError("nemo", "nemo_unreachable", "Cannot reach NeMo. Check URL, DNS, network, TLS settings and authentication. Reconcile before retrying a write.", undefined, 502, error); }
      if (!response.ok) throw await upstreamFailure("nemo", `nemo_http_${response.status}`, `NeMo rejected the operation (HTTP ${response.status}). Check token permissions, request configuration and NeMo logs. Reconcile before retrying a write.`, response);
      if (!response.headers.get("content-type")?.includes("application/json")) throw await upstreamFailure("nemo", "nemo_response_invalid", "NeMo returned a non-JSON response. Check GUARD_API_URL, gateway routing and API compatibility.", response);
      let result: any;
      try { result = await response.json(); } catch (error) { throw new DeploymentError("nemo", "nemo_response_invalid", "NeMo returned invalid JSON. Check the gateway and API compatibility.", undefined, 502, error); }
      return result;
    } };
    if (dashboard?.kind === "profile-mode") {
      component = "nemo";
      return reply(await profileProtectionMode(database, config.workspace, actor, dashboard.id, remote, dashboard.command));
    }
    function resume(snapshot: Awaited<ReturnType<NmgrService["snapshot"]>>) {
      if (canDrive) resumeEvaluations(databaseCacheKey(env) + ":" + config.workspace, service, actor, remote, snapshot);
      return snapshot;
    }
    if (!write) {
      if (!resource && request.headers.get("x-marketplace-import") === "f5") {
        component = "f5";
        if (config.f5Error) throw new DeploymentError("f5", config.f5Error.code, config.f5Error.message);
        return reply({ ...await service.importF5Resources(actor), accessMode, upstreams });
      }
      if (!resource && request.headers.get("x-marketplace-import") === "true") {
        component = "nemo";
        try { return reply({ ...await service.importResources(actor, remote), accessMode, upstreams }); }
        catch (error) { if (error instanceof z.ZodError) throw new DeploymentError("nemo", "nemo_catalog_invalid", "NeMo catalog or resource definitions are incompatible. Existing workspace data was retained."); throw error; }
      }
      return reply(resource ? await service.resourceStatus(actor, resource, remote) : { ...resume(await service.snapshot(actor)), accessMode, approvers: approvers.length ? approvers : ["Control Unit Approver"], upstreams });
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new StoreError(415, "JSON is required.");
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 1_000_000) throw new StoreError(413, "Request is too large.");
    let command: unknown; try { command = JSON.parse(raw); } catch { throw new StoreError(422, "Invalid JSON."); }
    return reply({ ...resume(await service.command(actor, command, remote)), upstreams });
  } catch (error) {
    if (error instanceof z.ZodError) return diagnosticResponse(new StoreError(422, "Invalid command fields. Check the record, configuration and test cases."), "workspace", "nmgr.request", "Invalid command.");
    if (error instanceof StoreError && !(error instanceof DeploymentError) && error.status < 500) component = "workspace";
    const endpoint = dashboard?.kind ?? (url.pathname === currentActorPath ? "me" : url.pathname.endsWith("/ready") ? "ready" : url.pathname.endsWith("/commands") ? "commands" : "workspace");
    return diagnosticResponse(error, component, `nmgr.${endpoint}`, component === "database" ? "Cannot connect to Marketplace database. Check database URL/password, network, TLS CA and schema permissions." : "Cannot connect to the configured dependency. Check the listed settings, network and TLS CA.");
  }
}
