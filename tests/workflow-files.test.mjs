import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync,readdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {GAME_DIRECTORY} from "../scripts/game-content.mjs";

// GitHub refuses to let Auto Sync push workflow-file changes into forks, so
// each edit to .github/workflows makes every fork owner press Sync fork once.
// These checks keep decisions in scripts/, where changes reach forks freely.
const root=new URL("../",import.meta.url);
const workflowDirectory=new URL(".github/workflows/",root);
const workflows=readdirSync(workflowDirectory).filter(name=>/\.ya?ml$/.test(name))
  .map(name=>({name,text:readFileSync(new URL(name,workflowDirectory),"utf8")}));
const allowedCommand=/^(?:node (?:\.\.\/)?(?:tools\/)?scripts\/[\w.-]+\.mjs(?: [\w-]+)?|npm run [\w:-]+|sleep \d+)$/;

test("workflow steps run one short script command, not inline logic",()=>{
  for(const {name,text} of workflows){
    for(const match of text.matchAll(/^\s*run:(.*)$/gm)){
      const command=match[1].trim();
      assert.doesNotMatch(command,/^[|>]/,`${name}: multi-line run block; move it into scripts/`);
      assert.match(command,allowedCommand,`${name}: "${command}" should be a script under scripts/`);
    }
  }
});

test("scripts started by the workflows exist",()=>{
  for(const {name,text} of workflows){
    for(const [,script] of text.matchAll(/node (?:\.\.\/)?(?:tools\/)?(scripts\/[\w.-]+\.mjs)/g)){
      assert.ok(existsSync(new URL(script,root)),`${name} starts missing ${script}`);
    }
  }
  const scripts=JSON.parse(readFileSync(new URL("package.json",root),"utf8")).scripts;
  for(const {name,text} of workflows){
    for(const [,script] of text.matchAll(/npm run ([\w:-]+)/g))assert.ok(scripts[script],`${name} runs missing npm script ${script}`);
  }
});

test("the game folder name is not repeated in a workflow",()=>{
  for(const {name,text} of workflows)assert.ok(!text.includes(GAME_DIRECTORY),`${name} names ${GAME_DIRECTORY}; use scripts/stage-pages.mjs`);
});

test("conditions read script outputs instead of repeating repository or branch names",()=>{
  for(const {name,text} of workflows){
    assert.doesNotMatch(text,/Unknown-ai-game/,`${name} names the upstream repository; decide in scripts/ci-policy.mjs`);
    assert.doesNotMatch(text,/refs\/heads\/(?:dev|published|main)/,`${name} names a branch; decide in scripts/`);
  }
});

test("every CI test file is part of the Validate routing check",()=>{
  const list=JSON.parse(readFileSync(new URL("package.json",root),"utf8")).scripts["test:ci"];
  for(const file of ["ci-policy","game-content","release-channel","auto-sync","workflow-files","custom-assets"]){
    assert.ok(list.includes(`tests/${file}.test.mjs`),file);
    assert.ok(existsSync(fileURLToPath(new URL(`tests/${file}.test.mjs`,root))),file);
  }
});
