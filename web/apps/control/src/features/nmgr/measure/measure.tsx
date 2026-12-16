import { useEffect, useState, type ReactNode } from "react";
import type { Role } from "../model";
import { actorNames } from "../workbench";
import {
  seedMeasure,
  type Decision,
  type MeasureState,
  type PolicyEvent,
} from "./measure-data";
import {
  commitMeasure,
  measureStorageKey,
  readMeasure,
  reportEvent,
  reviewReport,
} from "./measure-store";
import { BusinessMeasure } from "./measure-business";
import { TechnicalMeasure } from "./measure-technical";
import type { MeasureCenter } from "./measure-runner";
import "./measure.css";
import { TechWorkspace } from "./tech-workspace";
import { ScanJourney } from "./scan-journey";

export function Measure({
  isolated = false,
  role,
  onPolicyAdjustment,
  onDashboard,
  onBypass,
  center = "overview",
  onCenter,
  initialBusinessView = "activity",
  technicalPlaceholders = false,
  dashboardOverview,
}: {
  isolated?: boolean;
  role: Role;
  onPolicyAdjustment?: () => void;
  onDashboard?: () => void;
  onBypass?: () => void;
  center?: MeasureCenter;
  onCenter?: (center: MeasureCenter) => void;
  initialBusinessView?: "scans" | "activity";
  technicalPlaceholders?: boolean;
  dashboardOverview?: ReactNode;
}) {
  const [state, setState] = useState<MeasureState>(seedMeasure);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [localCenter, setLocalCenter] = useState<MeasureCenter>(center);
  useEffect(() => {
    if (isolated) return;
    function read() {
      try {
        const raw = localStorage.getItem(measureStorageKey);
        setState(raw ? readMeasure(raw) : seedMeasure());
        setLoadError("");
      } catch {
        setLoadError(
          "Saved Measure reports could not be read. Existing data was retained.",
        );
      }
    }
    read();
    const receive = (event: StorageEvent) => {
      if (
        event.key === measureStorageKey &&
        (!event.storageArea || event.storageArea === localStorage)
      )
        read();
    };
    window.addEventListener("storage", receive);
    return () => window.removeEventListener("storage", receive);
  }, []);
  useEffect(() => setError(""), [role]);
  function change(update: (current: MeasureState) => MeasureState) {
    try {
      const raw = isolated ? null : localStorage.getItem(measureStorageKey);
      const latest = raw ? readMeasure(raw) : state;
      const next = update(latest);
      if (!isolated) commitMeasure(next, localStorage);
      setState(next);
      setError("");
      return true;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The report could not be saved.",
      );
      return false;
    }
  }
  const report = (event: PolicyEvent, reason: string) =>
    change((current) =>
      reportEvent(current, event, actorNames[role], role, reason),
    );
  const review = (id: string, decision: Decision, reason: string) =>
    change((current) =>
      reviewReport(current, id, decision, reason, "Alex MORGAN · TEC", role),
    );
  return (
    <div className="nm-measure" data-figma-source="67c1etjhoxv02cH1nAh5SM/0:1">
      {loadError && (
        <p role="alert" className="nm-inline-notice nm-inline-error">
          {loadError}
        </p>
      )}
      {role === "IT Admin" && technicalPlaceholders ? (
        <TechWorkspace />
      ) : role === "IT Admin" ? (
        <TechnicalMeasure
          key={role}
          state={state}
          onReview={review}
          error={error}
          clearError={() => setError("")}
          center={onCenter ? center : localCenter}
          onCenter={onCenter ?? setLocalCenter}
          {...(onPolicyAdjustment ? { onPolicyAdjustment } : {})}
        />
      ) : initialBusinessView === "scans" ? (
        <ScanJourney
          dashboardOverview={dashboardOverview}
          key={role}
          state={state}
          role={role}
          change={change}
          error={error}
          clearError={() => setError("")}
          {...(onBypass ? { onBypass } : {})}
        />
      ) : (
        <BusinessMeasure
          key={role}
          role={role}
          state={state}
          onReport={report}
          error={error}
          clearError={() => setError("")}
          {...(onDashboard ? { onDashboard } : {})}
        />
      )}
    </div>
  );
}
