import {build} from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import {fileURLToPath} from "node:url";
import {readFile,writeFile,mkdir} from "node:fs/promises";
const here = fileURLToPath(new URL(".",import.meta.url));
const src = fileURLToPath(new URL("../apps/control/src",import.meta.url));
const logo = "data:image/svg+xml;base64," + (await readFile(new URL("../apps/control/preview-public/api/branding/logo",import.meta.url))).toString("base64");
const result = await build({
  root: here, configFile:false, publicDir:false, envDir:false,
  resolve:{alias:{"@":src}},
  plugins:[{name:"local-brand",enforce:"pre",transform(code,id){
    if(id.endsWith("/brand/brand-logo.tsx")) return code.replaceAll("/api/branding/logo",logo);
  }},react(),tailwind()],
  build:{write:false,assetsInlineLimit:Infinity,cssCodeSplit:false,
    rolldownOptions:{input:here+"main.tsx",output:{codeSplitting:false}}}
});
const outputs = result.output;
const js = outputs.find(x=>x.type==="chunk" && x.isEntry);
const css = outputs.find(x=>x.fileName.endsWith(".css"));
if(!js || !css || outputs.length!==2) throw Error("Expected one JS and one CSS bundle: "+outputs.map(x=>x.fileName));
const dir = new URL("../../.artifacts/pages/guradrail_frontend_design/",import.meta.url);
await mkdir(dir,{recursive:true});
const html = ['<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>AgentEval | V2 Mock</title>',
  '<link rel="icon" href="'+logo+'"><style>',css.source,'</style></head><body><div id="root"></div><script type="module">',
  js.code.replace(/<\/script/gi,"<\\/script"),'</script></body></html>'].join("");
await writeFile(new URL("index.html",dir),html);
console.log("Built",Buffer.byteLength(html),"bytes");
