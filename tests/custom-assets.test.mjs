import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {gunzipSync,gzipSync} from "node:zlib";
import {applyCustomAssets} from "../scripts/custom-assets.mjs";
import {CUSTOM_BUILD_INPUT,GAME_DIRECTORY,gameFingerprint,isCustomAsset} from "../scripts/game-content.mjs";
import {stagePages} from "../scripts/stage-pages.mjs";
import {loadStartupAssets} from "../ro-survivors-frontend-2026-12-02/standalone-startup-assets.js";

const digest=body=>createHash("sha256").update(body).digest("hex");
const png=text=>Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),Buffer.from(text)]);
const sheet=image=>({image,frames:[[0,0,4,4,2,2]],actions:{idle:{delay:100,dirs:[[0]]}}});
const template="const SHELL = 'ro-shell-__SHELL__';\nconst ASSETS = 'ro-assets-__ASSETS__';\nconst PRECACHE = JSON.parse(atob('__PRECACHE__'));\nconst RELEASE = '__RELEASE__';\n";

function fixture(run){
  const root=mkdtempSync(join(tmpdir(),"ro-custom-assets-")),game=join(root,GAME_DIRECTORY),assets=join(game,"assets");
  const write=(base,file,body)=>{
    mkdirSync(dirname(join(base,file)),{recursive:true});
    writeFileSync(join(base,file),Buffer.isBuffer(body) || typeof body==="string"?body:JSON.stringify(body));
  };
  const pack=(type,data,extra={})=>{
    const body=gzipSync(JSON.stringify(data)),sha256=digest(body),file=`packs/${type}-${sha256.slice(0,16)}.bin`;
    write(assets,file,body);
    return {file,sha256,...extra};
  };
  const keyed=(type,...keys)=>pack(`entry-${type}`,Object.fromEntries(keys.map(key=>[key,"old"])),{keys});
  const manifest={
    sprites:{poring:"sprites/poring.json",npc_kafra:"sprites/npc_kafra.json"},
    icons:{gem:"icons/gem.png"},items:{"501":{icon:"items/501.png"}},cards:{"4001":{image:"cards/4001.png"}},
    maps:{prontera_plaza:"maps/prontera_plaza/map.json"},
  };
  const files={
    "manifest.json":manifest,"sprites/poring.json":sheet("poring.png"),"sprites/poring.png":png("poring"),
    "sprites/npc_kafra.json":sheet("npc_kafra.png"),"sprites/npc_kafra.png":png("kafra"),
    "icons/gem.png":png("gem"),"items/501.png":png("501"),"items/502.png":png("502"),"cards/4001.png":png("4001"),
    "maps/prontera_plaza/map.json":{},"maps/prontera_plaza/atlas.png":png("atlas"),
    "parts/body.json":{image:"body.png",palette:"body_pal.png"},"parts/body.png":png("body"),"parts/body_pal.png":png("pal"),
    "parts/head.json":{image:"head.png",palette:"head_pal.png"},"parts/head.png":png("head"),"parts/head_pal.png":png("pal"),
    "parade/poring.json":{frames:[],actions:{},images:["old"]},
  };
  for(const [file,body] of Object.entries(files))write(assets,file,body);
  const packed=file=>[file,file.endsWith(".json")?{json:files[file]}:{type:"image/png",base64:files[file].toString("base64")}];
  const startup=pack("startup",Object.fromEntries(["sprites/poring.json","sprites/npc_kafra.json","sprites/npc_kafra.png"].map(packed)));
  const battle=pack("startup",Object.fromEntries(["icons/gem.png"].map(packed)));
  const parts={parts:{"parts/body.json":{old:1},"parts/head.json":{old:1}}};
  const index={
    version:2,manifestHash:digest(JSON.stringify(manifest)),silentMaps:["prontera_plaza"],
    media:{
      portraits:keyed("faces","poring"),morePortraits:[keyed("faces","npc_kafra")],rewards:keyed("rewards","cards/4001.png"),
      items:keyed("items","items/501.png","items/502.png"),cards:[],banners:keyed("banners","stages/a.jpg"),
      maps:{prontera_plaza:[keyed("plaza","atlas.png")]},
      selection:{roster:pack("entry-roster",parts,{keys:["parts"]}),poses:{novice:pack("entry-pose",parts,{keys:["parts"]})}},
    },
    startup:{entries:3,packs:[startup]},battle:{entries:1,packs:[battle]},
  };
  write(assets,"startup-packs.json",index);
  write(game,"index.html",`<link data-startup-pack href="./assets/${startup.file}" />`);
  write(game,"standalone-startup-assets.js","export {};");
  write(game,"sw.js",template);
  const context={
    root,game,assets,index,manifest,
    custom:(file,body)=>write(join(root,"custom-assets"),file,body),
    apply:()=>applyCustomAssets(game,join(root,"custom-assets")),
    json:file=>JSON.parse(readFileSync(join(assets,file),"utf8")),
    unpack:entry=>{
      const body=readFileSync(join(assets,entry.file));
      assert.equal(digest(body),entry.sha256);
      assert.ok(entry.file.endsWith(`-${entry.sha256.slice(0,16)}.bin`));
      return JSON.parse(gunzipSync(body));
    },
  };
  const done=()=>rmSync(root,{recursive:true,force:true});
  let result;
  try{result=run(context);}catch(error){done();throw error;}
  return result?.then?result.finally(done):done();
}

test("a site without custom files is published unchanged",()=>fixture(({root,assets,apply,custom})=>{
  const before=readFileSync(join(assets,"startup-packs.json"),"utf8");
  assert.deepEqual(apply(),{replaced:[],added:[],manifest:false});
  custom("README.md","說明");custom(".DS_Store","x");custom("cards/.gitkeep","");
  assert.deepEqual(apply(),{replaced:[],added:[],manifest:false});
  assert.equal(readFileSync(join(assets,"startup-packs.json"),"utf8"),before);
  assert.ok(!existsSync(join(assets,"README.md")) && existsSync(join(root,"custom-assets/README.md")));
}));

test("replaced files are updated in packs that hold original bytes",()=>fixture(({game,assets,index,custom,apply,json,unpack})=>{
  custom("sprites/npc_kafra.png",png("mine"));custom("icons/gem.png",png("my gem"));
  assert.deepEqual(apply(),{replaced:["icons/gem.png","sprites/npc_kafra.png"],added:[],manifest:false});
  const next=json("startup-packs.json");
  const startup=unpack(next.startup.packs[0]);
  assert.equal(startup["sprites/npc_kafra.png"].base64,png("mine").toString("base64"));
  assert.deepEqual(startup["sprites/poring.json"],{json:sheet("poring.png")});
  assert.equal(unpack(next.battle.packs[0])["icons/gem.png"].base64,png("my gem").toString("base64"));
  // The page must preload the new pack, and the stale one must be gone.
  assert.ok(readFileSync(join(game,"index.html"),"utf8").includes(`./assets/${next.startup.packs[0].file}"`));
  assert.ok(!existsSync(join(assets,index.startup.packs[0].file)));
}));

test("derived previews of replaced files are dropped so the game reads the originals",()=>fixture(({index,custom,apply,json,unpack})=>{
  custom("sprites/poring.png",png("mine"));custom("items/501.png",png("mine"));custom("cards/4001.png",png("mine"));
  custom("maps/prontera_plaza/atlas.png",png("mine"));custom("parts/body_pal.png",png("mine"));
  apply();
  const {media,startup}=json("startup-packs.json");
  assert.deepEqual(media.portraits.keys,[]);
  assert.deepEqual(media.morePortraits[0].keys,["npc_kafra"]);
  assert.deepEqual(media.items.keys,["items/502.png"]);
  assert.deepEqual(media.rewards.keys,[]);
  assert.deepEqual(media.maps.prontera_plaza[0].keys,[]);
  for(const pack of [media.selection.roster,media.selection.poses.novice])assert.deepEqual(Object.keys(unpack(pack).parts),["parts/head.json"]);
  assert.deepEqual(json("parade/poring.json"),{frames:sheet("").frames,actions:sheet("").actions,image:"sprites/poring.png"});
  assert.deepEqual(startup,index.startup,"packs without replaced files keep their names");
}));

test("a partial manifest adds entries without hiding upstream ones, and the game accepts the packs",()=>fixture(async({assets,custom,apply,json,manifest})=>{
  custom("sprites/my_poring.json",sheet("my_poring.png"));custom("sprites/my_poring.png",png("mine"));
  custom("sprites/npc_kafra.png",png("mine"));
  custom("manifest.json",{sprites:{my_poring:"sprites/my_poring.json"},items:{"501":{name:"我的藥水"}}});
  const result=apply();
  assert.deepEqual(result,{replaced:["sprites/npc_kafra.png"],added:["sprites/my_poring.json","sprites/my_poring.png"],manifest:true});
  const merged=json("manifest.json");
  assert.deepEqual(merged.sprites,{...manifest.sprites,my_poring:"sprites/my_poring.json"});
  assert.deepEqual(merged.items["501"],{icon:"items/501.png",name:"我的藥水"});
  const base="https://game.test/fork/";
  const catalog=await loadStartupAssets(merged,{base,fetcher:async url=>new Response(readFileSync(join(assets,new URL(url).pathname.slice("/fork/assets/".length))))});
  assert.equal(catalog.packed,3);
  assert.equal(catalog.image("assets/sprites/npc_kafra.png"),`data:image/png;base64,${png("mine").toString("base64")}`);
  assert.deepEqual(await catalog.json("assets/sprites/my_poring.json"),sheet("my_poring.png"));
}));

test("pointing an existing sprite at a new sheet drops its old portrait",()=>fixture(({custom,apply,json})=>{
  custom("sprites/mine.json",sheet("mine.png"));custom("sprites/mine.png",png("mine"));
  custom("manifest.json",{sprites:{poring:"sprites/mine.json"}});
  apply();
  assert.deepEqual(json("startup-packs.json").media.portraits.keys,[]);
  assert.equal(json("parade/poring.json").image,"sprites/mine.png");
}));

test("added ambience enables sound on a silent map",()=>fixture(({custom,apply,json})=>{
  custom("maps/prontera_plaza/birds.mp3","sound");apply();
  assert.deepEqual(json("startup-packs.json").silentMaps,[]);
}));

test("mistakes name the file instead of publishing a broken game",()=>{
  for(const [file,body,message] of [
    ["sprites/poring.json","{broken",/sprites\/poring\.json：JSON 格式錯誤/],
    ["cards/4001.png","RIFFwebp",/cards\/4001\.png：內容不是 PNG/],
    ["cards/4001.PNG",png("x"),/大小寫.*cards\/4001\.png/],
    ["packs/startup-0000000000000000.bin","x",/自動產生/],
    ["startup-packs.json","{}",/自動產生/],
    ["manifest.json",{sprites:{x:"sprites/none.json"}},/sprites\/none\.json/],
    ["sprites/poring.json",sheet("none.png"),/sprites\/none\.png/],
  ])fixture(({custom,apply})=>{custom(file,body);assert.throws(apply,message,file);});
  fixture(({root,custom,apply})=>{
    custom("cards/4001.png",png("x"));symlinkSync("4001.png",join(root,"custom-assets/cards/link.png"));
    assert.throws(apply,/符號連結/);
  });
});

test("staging publishes a valid worker and leaves the repository untouched",()=>fixture(({root,assets,custom})=>{
  custom("sprites/npc_kafra.png",png("mine"));custom("manifest.json",{icons:{mine:"icons/gem.png"}});
  const snapshot=join(root,"before");cpSync(assets,snapshot,{recursive:true});
  // precache.py rejects a stale manifestHash or a pack that fails its checksum.
  const staged=stagePages(join(root,"pages"),{root});
  assert.deepEqual(readFileSync(join(staged,"assets/sprites/npc_kafra.png")),png("mine"));
  assert.ok(!existsSync(join(staged,"custom-assets")));
  const files=folder=>readdirSync(folder,{recursive:true}).sort();
  assert.deepEqual(files(assets),files(snapshot));
  assert.deepEqual(readFileSync(join(assets,"startup-packs.json")),readFileSync(join(snapshot,"startup-packs.json")));
}));

test("adding, changing or removing custom files redeploys a fork; the README does not",()=>{
  const blob=(path,digit)=>({path,mode:"100644",type:"blob",sha:digit.repeat(40)});
  const base=[blob(`${GAME_DIRECTORY}/index.html`,"a"),blob("scripts/precache.py","b"),blob(CUSTOM_BUILD_INPUT,"c")];
  const plain=gameFingerprint(base);
  assert.equal(gameFingerprint([...base,blob("custom-assets/README.md","d")]),plain);
  assert.equal(gameFingerprint([...base.slice(0,2),blob(CUSTOM_BUILD_INPUT,"d")]),plain,"upstream does not redeploy for the script");
  const mine=gameFingerprint([...base,blob("custom-assets/cards/4001.png","d")]);
  assert.notEqual(mine,plain);
  assert.notEqual(gameFingerprint([...base,blob("custom-assets/cards/4001.png","e")]),mine);
  assert.notEqual(gameFingerprint([...base.slice(0,2),blob(CUSTOM_BUILD_INPUT,"d"),blob("custom-assets/cards/4001.png","d")]),mine);
  assert.ok(!isCustomAsset("custom-assets/cards/.gitkeep") && !isCustomAsset("custom-assets-old/a.png"));
});
