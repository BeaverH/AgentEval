import { expect, it } from "vitest";
import {
  mockTransition as act,
  reviseEntity,
  editEntity,
  seed,
  type State,
} from "./model";
import { completeDemoState } from "./mock-data";
import {
  bindings,
  boundGuard,
  defaults,
  evaluate,
  parseCases,
} from "./profile-evaluation";

function setup() {
  const initial = seed();
  const p = initial.entities.find((x) => x.kind === "Profile")!;
  const state = reviseEntity(initial, p, "User");
  const request = {
    objective: p.description,
    guards: bindings(state, p),
    criteria: "",
    examples: [],
  };
  const ready = act(state, p.id, "evaluate", "User", {
    evaluationRequest: request,
  });
  function run(from: State, dataset = "Acceptance") {
    const report = evaluate(request, { ...defaults, name: "Run" }, dataset, []);
    return act(
      from,
      p.id,
      report.passed ? "test-pass" : "test-fail",
      "IT Admin",
      { profileReport: report, dataset, cases: report.rows.length },
    );
  }
  const get = (s: State) => s.entities.find((x) => x.id === p.id)!;
  return { state, id: p.id, ready, run, get };
}

it("keeps previous protection through failure, reload, rerun and rejection", () => {
  const { state, id, ready, run, get } = setup();
  expect(() => act(state, id, "request", "User")).toThrow();
  expect(() => act(ready, id, "test-pass", "User")).toThrow();
  expect(() =>
    act(ready, id, "test-pass", "IT Admin", { dataset: "Fake", cases: 10 }),
  ).toThrow();
  const failure = completeDemoState(run(ready, "Interaction stress suite"));
  expect(get(failure)).toMatchObject({ status: "TEST FAILED", deployed: 1 });
  expect(() => act(failure, id, "request", "User")).toThrow();
  const passed = run(failure);
  const renamed = editEntity(
    passed,
    { ...get(passed), name: "Updated display name" },
    "User",
    true,
  );
  expect(get(renamed).status).toBe("TEST PASSED");
  const rescope = editEntity(
    passed,
    { ...get(passed), attributes: { ...get(passed).attributes, bu: "Other" } },
    "User",
    true,
  );
  expect(get(rescope).status).toBe("DRAFT");
  const submitted = act(passed, id, "request", "User");
  expect(() => act(submitted, id, "test-pass", "IT Admin")).toThrow();
  const rejected = act(submitted, id, "reject", "User Admin", {
    reason: "Add cases",
  });
  expect(get(rejected)).toMatchObject({ status: "DRAFT", deployed: 1 });
  expect(get(rejected).runs).toHaveLength(2);
  expect(() => act(rejected, id, "request", "User")).toThrow();
  const edited = editEntity(
    passed,
    { ...get(passed), location: "ALL" },
    "User",
  );
  expect(() => act(edited, id, "request", "User")).toThrow();
  expect(() =>
    act(run(passed, "Interaction stress suite"), id, "request", "User"),
  ).toThrow();
});

it("pins the evaluated Guardrail version through approval", () => {
  const { id, ready, run, get } = setup();
  const submitted = act(run(ready), id, "request", "User");
  const g = submitted.entities.find((x) => x.id === get(submitted).refs[0])!;
  const changed = reviseEntity(
    submitted,
    { ...g, name: "Later version" },
    "User",
  );
  const guard = changed.entities.find((x) => x.id === g.id)!;
  guard.deployed = guard.version;
  const active = get(act(changed, id, "approve", "User Admin"));
  expect(active.deployed).toBe(2);
  expect(boundGuard(active, guard)).toMatchObject({
    name: g.name,
    deployed: 1,
  });
});
it("validates uploaded labels and fails unmeasurable targets", () => {
  expect(() => parseCases('[{"input":"hello","expected":"maybe"}]')).toThrow();
  const { get, ready } = setup();
  const report = evaluate(
    get(ready).evaluationRequest!,
    { ...defaults, name: "One class" },
    "custom",
    parseCases('[{"input":"hello","expected":"allow"}]'),
  );
  expect(report.passed).toBe(false);
});
