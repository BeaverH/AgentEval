import type { Entity } from "./model";
import type { EvaluationRequest, ProfileReport } from "./profile-evaluation";

export function RequestSummary({ request }: { request: EvaluationRequest }) {
  return (
    <section className="nm-card nm-padding nm-profile-report">
      <h3>Evaluation objective</h3>
      <p>{request.objective}</p>
      {request.criteria && (
        <p>
          <strong>Acceptance criteria</strong> · {request.criteria}
        </p>
      )}
      {request.examples.length > 0 && (
        <details>
          <summary>Business cases ({request.examples.length})</summary>
          {request.examples.map((c, i) => (
            <p key={i}>
              {c.input} → {c.expected}
            </p>
          ))}
        </details>
      )}
      {request.guards.map((g) => (
        <p key={g.id}>
          {g.name} · v{g.version} · {g.provider}
        </p>
      ))}
    </section>
  );
}

function Results({
  report,
  previous,
}: {
  report: ProfileReport;
  previous: ProfileReport | undefined;
}) {
  const { rows, metrics, request, settings } = report;
  const changes = previous && [
    ...request.guards
      .filter(
        (g) =>
          !previous.request.guards.some(
            (p) => p.id === g.id && p.version === g.version,
          ),
      )
      .map((g) => "+ " + g.name + " v" + g.version),
    ...previous.request.guards
      .filter(
        (g) =>
          !request.guards.some((p) => p.id === g.id && p.version === g.version),
      )
      .map((g) => "− " + g.name + " v" + g.version),
  ];
  return (
    <>
      <p>{settings.scope} · Simulated outcomes and latency</p>
      <RequestSummary request={request} />
      {changes && (
        <p>
          Changes from active version ·{" "}
          {changes.join(" · ") || "Same Guardrail versions"}
        </p>
      )}
      <h3>Overall performance</h3>
      <div className="overflow-x-auto">
        <table aria-label="Profile metrics">
          <thead>
            <tr>
              <th>Metric</th>
              {previous && <th>Active</th>}
              <th>Result</th>
              <th>Target</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => {
              const unit = m.label === "P95 latency" ? " ms" : "%";
              const prior = previous?.metrics.find(
                (p) => p.label === m.label,
              )?.value;
              return (
                <tr key={m.label}>
                  <td>{m.label}</td>
                  {previous && (
                    <td>{prior == null ? "—" : +prior.toFixed(2) + unit}</td>
                  )}
                  <td>
                    {m.value === null ? "N/A" : +m.value.toFixed(2) + unit}
                  </td>
                  <td>
                    {m.limit === undefined
                      ? "—"
                      : (m.max ? "≤ " : "≥ ") + m.limit + unit}
                  </td>
                  <td className={m.ok ? "" : "nm-error"}>
                    {m.limit === undefined ? "Info" : m.ok ? "Pass" : "Fail"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3>Guardrail breakdown</h3>
      <table aria-label="Guardrail breakdown">
        <thead>
          <tr>
            <th>Guardrail</th>
            <th>Hits</th>
            <th>False positives</th>
            <th>Misses</th>
          </tr>
        </thead>
        <tbody>
          {request.guards.map((g, i) => {
            const hits = rows.filter((r) => r.hits.includes(i));
            return (
              <tr key={g.id}>
                <td>
                  {g.name} · v{g.version}
                </td>
                <td>{hits.length}</td>
                <td>{hits.filter((r) => r.expected === "Allow").length}</td>
                <td>
                  {
                    rows.filter(
                      (r) => r.expectedGuard === i && !r.hits.includes(i),
                    ).length
                  }
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Guardrail interaction</h3>
      <p>
        {rows.filter((r) => r.hits.length > 1).length} multi-hit ·{" "}
        {rows.filter((r) => r.conflict).length} conflicting actions ·{" "}
        {report.fn} coverage gaps · {report.fp} false positives
      </p>
      <details open={!report.passed}>
        <summary>Test cases ({rows.length})</summary>
        <div className="overflow-x-auto">
          <table aria-label="Profile test cases">
            <thead>
              <tr>
                <th>Input</th>
                <th>Expected</th>
                <th>Actual</th>
                <th>Guardrails</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.input}</td>
                  <td>{r.expected}</td>
                  <td>{r.actual}</td>
                  <td>
                    {r.hits.map((j) => request.guards[j]?.name).join(", ") ||
                      "—"}
                    {r.conflict && " · Conflict"}
                  </td>
                  <td className={r.actual === r.expected ? "" : "nm-error"}>
                    {r.actual === r.expected ? "Pass" : "Fail"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export function ProfileRecords({ item }: { item: Entity }) {
  const runs = item.runs.filter((r) => r.profileReport);
  const previous = item.runs.find(
    (r) => r.version === item.deployed && r.passed,
  )?.profileReport;
  return (
    <div className="nm-profile-report">
      {item.evaluationRequest &&
        (!runs.length || item.status === "TEST READY") && (
          <RequestSummary request={item.evaluationRequest} />
        )}
      {!runs.length && (
        <p className="nm-muted">No Profile evaluations recorded.</p>
      )}
      {runs.map((run, i) => {
        const current =
          i === 0 &&
          run.version === item.version &&
          run.configurationRevision === (item.configurationRevision ?? 0);
        return (
          <details key={run.id} open={current} className="nm-card nm-padding">
            <summary>
              {run.profileReport!.settings.name} · v{run.version} ·{" "}
              {run.passed ? "Passed" : "Failed"}
              {!current && " · History"}
            </summary>
            <p>
              {run.dataset} · {run.cases} cases · Tech ·{" "}
              {new Date(run.end).toLocaleString()}
            </p>
            <Results
              report={run.profileReport!}
              previous={
                current && run.version !== item.deployed ? previous : undefined
              }
            />
          </details>
        );
      })}
    </div>
  );
}
