import "@/styles.css";
import { createRoot } from "react-dom/client";
import { DemoNmgrApp } from "@/features/nmgr/app";
import { snapshot, guardId, profileId } from "./scenes";
import "./recording.css";

function boot() {
  const url = new URL(location.href);
  const params = url.searchParams;
  const scene = params.get("scene") || "start";
  const role = params.get("role") || "user";
  if (!["user", "approver"].includes(role))
    throw new Error("Use role=user or role=approver.");
  const initial = snapshot(scene);
  params.set("role", role);
  params.delete("independentEvaluation");
  const kind = scene.startsWith("profile-") ? "Profile" : "Guardrail";
  const id = kind === "Profile" ? profileId : guardId;
  if (!url.hash) {
    const page = role === "approver" ? "signoff" : "repository";
    url.hash =
      scene === "start"
        ? "Profile/dashboard/"
        : kind + "/" + page + "/" + (params.get("list") === "1" ? "" : id);
  }
  history.replaceState(null, "", url);
  if (params.get("clicks") === "1") {
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        const ring = document.createElement("div");
        ring.className = "rec-ring";
        ring.style.left = event.clientX + "px";
        ring.style.top = event.clientY + "px";
        document.body.appendChild(ring);
        window.setTimeout(() => ring.remove(), 490);
      },
      true,
    );
  }
  createRoot(document.getElementById("root")!).render(
    <div className="nm-mode-app rec-stage">
      <DemoNmgrApp
        recording={{ initial, simulateTraffic: params.get("traffic") === "1" }}
      />
    </div>,
  );
}
try {
  boot();
} catch (error) {
  document.getElementById("root")!.textContent = String(error);
}
