import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "../web/node_modules/vite/dist/node/index.js";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("./ui/", import.meta.url));
const web = resolve(root, "../../web");
const server = await createServer({
  configFile: false,
  root,
  envDir: false,
  publicDir: false,
  resolve: { alias: { "@": resolve(web, "apps/control/src") } },
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, fs: { allow: [root, web] } },
});
try {
  const { scenes, snapshot, guardId, profileId } =
    await server.ssrLoadModule("/scenes.ts");
  const { mockAllowed } = await server.ssrLoadModule("@/features/nmgr/model");
  const expected = [
    "",
    "DRAFT",
    "TEST PASSED",
    "SIGNOFF REQUESTED",
    "DEPLOYED",
    "DRAFT",
    "TEST READY",
    "TEST PASSED",
    "SIGNOFF REQUESTED",
    "SIGNED OFF",
  ];
  for (const [index, scene] of scenes.entries()) {
    const state = snapshot(scene);
    if (index === 0) {
      assert.equal(state.entities.length, 5);
      continue;
    }
    const entity = state.entities.find(
      (x) => x.id === (index < 5 ? guardId : profileId),
    );
    assert.equal(entity.status, expected[index]);
    assert.equal(
      mockAllowed(entity, "request", "User"),
      [2, 7].includes(index),
    );
    assert.equal(
      mockAllowed(entity, "approve", "User Admin"),
      [3, 8].includes(index),
    );
    assert.equal(mockAllowed(entity, "approve", "User"), false);
    if (index === 9) assert.equal(entity.activeBindings.length, 2);
    console.log(scene, entity.status);
  }
} finally {
  await server.close();
}
