import {execFileSync} from "node:child_process";
import {cpSync,mkdirSync,statSync,writeFileSync} from "node:fs";
import {join,relative,resolve,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {writeSummary} from "./actions-context.mjs";
import {applyCustomAssets} from "./custom-assets.mjs";
import {CUSTOM_DIRECTORY,GAME_DIRECTORY} from "./game-content.mjs";

const EXCLUDED_DIRECTORY="backup-info";

// Copy the game into the Pages staging folder. The game folder name lives in
// GAME_DIRECTORY, shared with the content fingerprint, not in pages.yml.
export function stagePages(destination,{root=process.cwd()}={}){
  if(!destination)throw new Error("Missing Pages staging folder");
  const source=join(root,GAME_DIRECTORY);
  if(!statSync(source).isDirectory())throw new Error(`Missing game folder ${GAME_DIRECTORY}`);
  mkdirSync(destination,{recursive:true});
  cpSync(source,destination,{
    recursive:true,
    verbatimSymlinks:true,
    // Only the top-level backup folder is skipped, matching the fingerprint.
    filter:path=>{
      const inside=relative(source,path);
      return inside!==EXCLUDED_DIRECTORY && !inside.startsWith(`${EXCLUDED_DIRECTORY}${sep}`);
    },
  });
  const custom=applyCustomAssets(destination,join(root,CUSTOM_DIRECTORY));
  reportCustomAssets(custom);
  // sw.js in git keeps placeholders; its cache versions come from the files actually published.
  writeFileSync(join(destination,"sw.js"),renderWorker(destination));
  return destination;
}

function reportCustomAssets({replaced,added,manifest}){
  if(!replaced.length && !added.length && !manifest)return;
  const lines=[`自製素材：取代 ${replaced.length} 個檔案，新增 ${added.length} 個檔案${manifest?"，已合併 manifest.json":""}。`,
    ...replaced.map(file=>`- 取代 ${file}`),...added.map(file=>`- 新增 ${file}`)];
  console.log(lines.join("\n"));
  writeSummary(`### 自製素材\n\n${lines[0]}\n\n${lines.slice(1,101).join("\n")}\n`);
}

export function renderWorker(gameRoot){
  const script=fileURLToPath(new URL("./precache.py",import.meta.url));
  return execFileSync("python3",[script,"--root",gameRoot],{encoding:"utf8",maxBuffer:16*1024*1024});
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const destination=stagePages(process.argv[2]??join(process.env.RUNNER_TEMP??".","pages"));
    console.log(`Staged ${GAME_DIRECTORY} in ${destination}.`);
  }catch(error){console.error(error.message);process.exitCode=1;}
}
