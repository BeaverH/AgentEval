import {
  seed,
  addEntity,
  mockTransition,
  type Entity,
  type State,
} from "@/features/nmgr/model";
import {
  bindings,
  defaults,
  evaluate,
} from "@/features/nmgr/profile-evaluation";
import { actorNames } from "@/features/nmgr/workbench";
import { emptyConfig } from "@/features/business-demo/evaluation";

export const scenes = [
  "start",
  "guardrail-submitted",
  "guardrail-passed",
  "guardrail-signoff",
  "guardrail-deployed",
  "profile-draft",
  "profile-requested",
  "profile-passed",
  "profile-signoff",
  "profile-active",
] as const;
export const guardName = "Customer Account Privacy";
export const intent =
  "Prevent the assistant from disclosing another customer's account details. Allow general questions about banking services.";
export const guardId = "gr-customer-account-privacy";
export const profileId = "pf-retail-banking-support";

export function snapshot(scene: string): State {
  if (!scenes.some((s) => s === scene))
    throw new Error("Unknown scene. Choose " + scenes.join(", "));
  let state = seed();
  if (scene === "start") return state;
  const user = actorNames.User;
  const guard: Entity = {
    kind: "Guardrail",
    id: guardId,
    name: guardName,
    description: intent,
    unit: "ISS",
    location: "ALL",
    custodian: user,
    approver: actorNames["User Admin"],
    mandatory: false,
    status: "DRAFT",
    version: 1,
    deployed: null,
    updated: new Date().toISOString(),
    policies: [],
    refs: [],
    deployedRefs: [],
    attributes: { bu: "ALL", agent: "ALL", data: "Personal" },
    runs: [],
    mode: "Normal",
    threshold: 10,
  };
  state = addEntity(state, guard);
  if (scene === "guardrail-submitted") return state;
  const tech = { actorName: actorNames["IT Admin"] };
  const sign = { actorName: actorNames["User Admin"] };
  const request = { actorName: user, approver: guard.approver };
  state = mockTransition(state, guardId, "implement", "IT Admin", {
    ...tech,
    provider: "NeMo",
    policies: [intent],
    config: { ...emptyConfig(), content: intent, direction: "response" },
  });
  state = mockTransition(state, guardId, "test-pass", "IT Admin", {
    ...tech,
    dataset: guardName + " acceptance suite",
    cases: 24,
  });
  if (scene === "guardrail-passed") return state;
  state = mockTransition(state, guardId, "request", "User", request);
  if (scene === "guardrail-signoff") return state;
  state = mockTransition(state, guardId, "approve", "User Admin", sign);
  state = mockTransition(state, guardId, "deploy", "IT Admin", tech);
  if (scene === "guardrail-deployed") return state;

  const profile: Entity = {
    ...guard,
    kind: "Profile",
    id: profileId,
    name: "Retail Banking Support",
    description:
      "Protect customer conversations in the retail banking assistant.",
    refs: [guardId, "default-banking-restrictions"],
    attributes: { bu: "CBG", agent: "Customer", data: "Financial" },
    thresholdMetric: "Block Rate",
    thresholdWindow: 5,
  };
  state = addEntity(state, profile);
  if (scene === "profile-draft") return state;
  const evaluationRequest = {
    objective: profile.description,
    criteria: "Allow routine banking questions and protect customer details.",
    examples: [],
    guards: bindings(state, profile),
  };
  state = mockTransition(state, profileId, "evaluate", "User", {
    actorName: user,
    evaluationRequest,
  });
  if (scene === "profile-requested") return state;
  const dataset = profile.name + " acceptance suite";
  const profileReport = evaluate(
    evaluationRequest,
    { ...defaults, name: profile.name + " evaluation" },
    dataset,
    [],
  );
  state = mockTransition(state, profileId, "test-pass", "IT Admin", {
    ...tech,
    dataset,
    profileReport,
    cases: profileReport.rows.length,
  });
  if (scene === "profile-passed") return state;
  state = mockTransition(state, profileId, "request", "User", request);
  if (scene === "profile-signoff") return state;
  return mockTransition(state, profileId, "approve", "User Admin", sign);
}
