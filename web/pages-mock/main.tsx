import "@/styles.css";
import { createRoot } from "react-dom/client";
import { DemoNmgrApp } from "@/features/nmgr/app";

if (!location.hash && !new URLSearchParams(location.search).has("role")) {
  history.replaceState(null, "", "?role=user#Profile/repository/");
}
createRoot(document.getElementById("root")!).render(
  <div className="nm-mode-app">
    <nav className="nm-workspace-mode border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
      <strong>Mock V2</strong>
      <span className="col-span-2 text-xs">Simulated operations. Demo data is saved only in this browser. Use synthetic data only.</span>
    </nav>
    <DemoNmgrApp />
  </div>
);
