import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { createServer } from "../web/node_modules/vite/dist/node/index.js";
import react from "../web/node_modules/@vitejs/plugin-react/dist/index.js";
import tailwindcss from "../web/node_modules/@tailwindcss/vite/dist/index.mjs";

const root = fileURLToPath(new URL("./ui/", import.meta.url));
const web = resolve(root, "../../web");
const server = await createServer({
  configFile: false,
  root,
  envDir: false,
  publicDir: false,
  cacheDir: resolve(web, "node_modules/.vite-recording"),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(web, "apps/control/src"),
      react: resolve(web, "node_modules/react"),
      "react-dom": resolve(web, "node_modules/react-dom"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 18083,
    strictPort: true,
    hmr: false,
    fs: { allow: [root, web] },
  },
});
await server.listen();
server.printUrls();
