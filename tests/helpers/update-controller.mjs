import { readFile } from "node:fs/promises";

// Exercise the exact native controller and scene policy shipped in the bundle.
export async function updateControllerSource() {
  const source = await readFile(new URL("../../ro-survivors-frontend-2026-12-02/build/main-B5fPZH1M.js", import.meta.url), "utf8");
  const start = source.indexOf("let pf=null,mf="), end = source.indexOf("const E4=", start);
  const policy = source.match(/b4\(\{quiet:\(\)=>!W&&!ce&&!towerDefense,playing:\(\)=>[^}]+\}\)/)?.[0];
  if (start < 0 || end < 0 || !policy) throw new Error("Native update controller or scene policy not found");
  return `let Mm=null,towerDefense=null;\n${source.slice(start, end)}\n${policy};\nglobalThis.__pwa={register:$4,notify:Nx,activate:Mg,requestFresh:FC};`;
}
