import {createHash} from "node:crypto";
import {cpSync,existsSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {dirname,join,posix} from "node:path";
import {gunzipSync,gzipSync} from "node:zlib";
import {CUSTOM_DIRECTORY,isCustomAsset} from "./game-content.mjs";

// Fork owners put their own artwork in custom-assets/, which mirrors assets/.
// Upstream never ships files there, so Auto Sync merges cannot conflict. The
// files are applied to the staged copy only; nothing generated is committed.
//
// The game prefers prebuilt packs over the original files, so a replaced file
// must also leave (or be updated in) every pack that carries its old content.
// The deploy job has no npm packages or cwebp: derived previews are dropped,
// and the game then falls back to the original file it finds in assets/.
const MANIFEST="manifest.json",INDEX="startup-packs.json";
const PNG_SIGNATURE=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
const digest=body=>createHash("sha256").update(body).digest("hex");
const isObject=value=>value!==null && typeof value==="object" && !Array.isArray(value);
const fail=(file,reason)=>{throw new Error(`${CUSTOM_DIRECTORY}/${file}：${reason}`);};

function listFiles(root,prefix=""){
  return readdirSync(join(root,prefix),{withFileTypes:true}).flatMap(entry=>{
    const path=prefix+entry.name;
    return entry.isDirectory()?listFiles(root,`${path}/`):[{path,regular:entry.isFile()}];
  });
}

function customFiles(source){
  if(!existsSync(source))return [];
  return listFiles(source).filter(({path})=>isCustomAsset(`${CUSTOM_DIRECTORY}/${path}`)).map(({path,regular})=>{
    if(!regular)fail(path,"只能放一般檔案，不能使用符號連結。");
    if(path===INDEX || /^(?:packs|parade)\//.test(path))fail(path,"這是自動產生的檔案，請改放原始素材。");
    return path;
  }).sort();
}

function parseCustom(source,file){
  let value;
  try{value=JSON.parse(readFileSync(join(source,file),"utf8"));}
  catch(error){fail(file,`JSON 格式錯誤（${error.message}）`);}
  if(value===null || typeof value!=="object")fail(file,"JSON 內容必須是物件或陣列。");
  return value;
}

// Only additions and overrides are listed in a fork's manifest, so entries
// added by later upstream releases stay available.
function merge(base,extra){
  const result={...base};
  for(const [key,value] of Object.entries(extra))result[key]=isObject(value) && isObject(base[key])?merge(base[key],value):value;
  return result;
}

function checkReferences(value,assets){
  if(typeof value==="string"){
    if(/^[\w./-]+\.(?:json|png|jpe?g|webp|mp3|wav|ogg)$/i.test(value) && !assets.has(value))fail(MANIFEST,`找不到清單指定的檔案 ${value}（大小寫須相同）。`);
  }else if(value && typeof value==="object")for(const child of Object.values(value))checkReferences(child,assets);
}

export function applyCustomAssets(game,source){
  const files=customFiles(source);
  if(!files.length)return {replaced:[],added:[],manifest:false};
  const assets=join(game,"assets");
  const readJson=file=>JSON.parse(readFileSync(join(assets,file),"utf8"));
  const shipped=new Set(listFiles(assets).map(({path})=>path));
  const spelling=new Map([...shipped].map(path=>[path.toLowerCase(),path]));
  const original=readJson(MANIFEST);
  const changed=new Set(files.filter(file=>file!==MANIFEST));

  for(const file of changed){
    const same=spelling.get(file.toLowerCase());
    if(same && same!==file)fail(file,`檔名大小寫與遊戲的 ${same} 不同，不會生效，請改成相同名稱。`);
    if(file.endsWith(".json"))parseCustom(source,file);
    if(file.endsWith(".png") && !readFileSync(join(source,file)).subarray(0,8).equals(PNG_SIGNATURE))fail(file,"內容不是 PNG，請重新匯出，不要只改副檔名。");
  }
  for(const file of changed){
    mkdirSync(dirname(join(assets,file)),{recursive:true});
    cpSync(join(source,file),join(assets,file));
  }

  let manifest=original;
  const present=new Set([...shipped,...changed]);
  if(files.includes(MANIFEST)){
    const extra=parseCustom(source,MANIFEST);
    if(!isObject(extra))fail(MANIFEST,"最外層必須是物件。");
    checkReferences(extra,present);
    manifest=merge(original,extra);
    writeFileSync(join(assets,MANIFEST),JSON.stringify(manifest));
  }
  if(shipped.has(INDEX))refreshPacks({game,assets,changed,present,original,manifest,readJson});
  return {
    replaced:[...changed].filter(file=>shipped.has(file)),
    added:[...changed].filter(file=>!shipped.has(file)),
    manifest:files.includes(MANIFEST),
  };
}

function refreshPacks({game,assets,changed,present,original,manifest,readJson}){
  const index=readJson(INDEX),media=index.media??{};
  const renamed=new Map();
  // Packs are content-addressed. The old file stays until every index entry
  // has moved, because two entries can share one pack.
  function rewrite(pack,edit){
    const data=JSON.parse(gunzipSync(readFileSync(join(assets,pack.file))));
    if(!edit(data))return;
    const body=gzipSync(JSON.stringify(data),{level:9}),sha256=digest(body);
    const file=pack.file.replace(/[0-9a-f]{16}\.bin$/,`${sha256.slice(0,16)}.bin`);
    writeFileSync(join(assets,file),body);
    renamed.set(pack.file,file);
    Object.assign(pack,{file,sha256});
  }
  const dropKeys=(packs,stale)=>{
    for(const pack of packs)if(pack)pack.keys=pack.keys.filter(key=>!stale(key));
  };

  // Startup and battle packs carry the original bytes, so update them in place.
  for(const pack of [...index.startup.packs,...index.battle.packs])rewrite(pack,data=>{
    const stale=Object.keys(data).filter(file=>changed.has(file));
    for(const file of stale)data[file]=file.endsWith(".json")?{json:readJson(file)}
      :{type:"image/png",base64:readFileSync(join(assets,file)).toString("base64")};
    return stale.length>0;
  });
  index.manifestHash=digest(JSON.stringify(manifest));

  // Monster portraits and title-screen artwork are cropped from sprite sheets.
  const sprites=new Set();
  for(const [id,file] of Object.entries(manifest.sprites??{})){
    const sheet=readJson(file),image=posix.join(posix.dirname(file),String(sheet.image));
    if(file===original.sprites?.[id] && !changed.has(file) && !changed.has(image))continue;
    if(!present.has(image))fail(file,`找不到圖集圖片 ${image}。`);
    if(!Array.isArray(sheet.frames) || !isObject(sheet.actions))fail(file,"圖集必須包含 frames 與 actions。");
    sprites.add(id);
    if(present.has(`parade/${id}.json`))writeFileSync(join(assets,"parade",`${id}.json`),JSON.stringify({frames:sheet.frames,actions:sheet.actions,image})+"\n");
  }
  dropKeys([media.portraits,...media.morePortraits??[]],id=>sprites.has(id));
  dropKeys([media.items,media.rewards,media.banners,...media.cards??[]],file=>changed.has(file));
  for(const [id,packs] of Object.entries(media.maps??{})){
    const folder=posix.dirname(manifest.maps[id]);
    dropKeys(packs,file=>folder!==posix.dirname(original.maps[id]) || changed.has(posix.join(folder,file)));
  }

  // Character previews are keyed by part; the slot then composes full parts.
  if([...changed].some(file=>file.startsWith("parts/"))){
    const stale=file=>{
      const {image,palette}=readJson(file),folder=posix.dirname(file);
      return [file,...[image,palette].filter(Boolean).map(name=>posix.join(folder,name))].some(name=>changed.has(name));
    };
    for(const pack of [media.selection?.roster,...Object.values(media.selection?.poses??{})].filter(Boolean))rewrite(pack,data=>{
      const parts=Object.keys(data.parts).filter(stale);
      for(const file of parts)delete data.parts[file];
      return parts.length>0;
    });
  }

  // A map without shipped ambience may gain some.
  index.silentMaps=(index.silentMaps??[]).filter(id=>{
    const folder=posix.dirname(manifest.maps[id]);
    return ![...changed].some(file=>file.startsWith(`${folder}/`) && /\.(?:mp3|wav|ogg)$/i.test(file));
  });

  const body=JSON.stringify(index,null,2)+"\n";
  writeFileSync(join(assets,INDEX),body);
  const page=join(game,"index.html");
  let html=readFileSync(page,"utf8");
  for(const [before,after] of renamed){
    html=html.replaceAll(`./assets/${before}"`,`./assets/${after}"`);
    if(!body.includes(before))rmSync(join(assets,before),{force:true});
  }
  writeFileSync(page,html);
}
