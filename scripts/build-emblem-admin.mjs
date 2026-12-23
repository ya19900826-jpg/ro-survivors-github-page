// Build a standalone static origin. Only browser-safe game assets are copied.
import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";

const game=new URL("../ro-survivors-frontend-2026-12-02/",import.meta.url);
const admin=new URL("../admin/",import.meta.url);
export async function buildEmblemAdmin(out) {
  const {supabaseUrl,publishableKey}=JSON.parse(await readFile(new URL("cloud-save-config.json",game),"utf8"));
  const endpoint=new URL(supabaseUrl);
  const {serverUrl}=JSON.parse(await readFile(new URL("standalone-party-config.json",game),"utf8"));
  const war=new URL("guild-war/control",serverUrl);
  if(war.protocol!=="https:"||war.username||war.password)throw Error("Invalid battle service URL");
  if (endpoint.protocol!=="https:" || endpoint.username || endpoint.password ||
      !publishableKey?.startsWith("sb_publishable_")) throw Error("Invalid public game configuration");
  await mkdir(out,{recursive:true});
  for(const file of ["admin.css","admin.js","guilds.css","guilds.js","war.css","war.js"]) await copyFile(new URL(file,admin),join(out,file));
  for(const file of ["vendor/supabase-client.js","vendor/supabase.LICENSE.txt","standalone-guild-war-emblem.js",
    "app-icons/favicon-ro-64.png","splash/geffen.jpg","splash/phone/poring.png"]) {
    await copyFile(new URL(file,game),join(out,file.split("/").at(-1)));
  }
  const html=await readFile(new URL("index.html",admin),"utf8");
  const policy="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; "+
    "style-src 'self'; img-src 'self' data:; connect-src 'self' "+endpoint.origin+" "+war.origin;
  await writeFile(join(out,"index.html"),html.replace("__ADMIN_CSP__",policy));
  await writeFile(join(out,"config.json"),JSON.stringify({supabaseUrl:endpoint.origin,publishableKey,warUrl:war.href,sharedBossUrl:new URL("shared-boss/control",serverUrl).href,bossUrl:new URL("world-boss/control",serverUrl).href}));
  await writeFile(join(out,"_headers"),"/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n"+
    "  Referrer-Policy: no-referrer\n  Cache-Control: no-store\n  Content-Security-Policy: "+policy+"; frame-ancestors 'none'\n");
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const out=resolve(process.argv[2] || "test-results/admin-site");
  await buildEmblemAdmin(out);
  console.log("Admin site written to",out);
}
