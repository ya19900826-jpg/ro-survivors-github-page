import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { updateControllerSource } from "./helpers/update-controller.mjs";

const results = new URL("../test-results/updates/", import.meta.url);
await mkdir(results, { recursive: true });
const source = await updateControllerSource();
let version = 1, browser;
// Versions 4 and 5 are two deploys of the same release.json version.
const releaseFor = value => `1.${Math.min(value, 4)}.0`;
const report = { errors: [] };
const controller = `
const NC=false,y4=false,initialScene=new URL(location.href).searchParams.get('scene')??'town';
let W=initialScene==='battle'?{}:null,ce=initialScene==='town'?{}:null;window.notices=[];
window.townSession=crypto.randomUUID();
const d=value=>value,S=value=>value,progressSaved=async()=>true;
function qe(title,text,choices){
  window.notices.push({title,text});
  const dialog=document.querySelector('#npc-dialog');
  dialog.querySelector('h2').textContent=title;
  dialog.querySelector('p').textContent=text;
  const actions=dialog.querySelector('nav');actions.replaceChildren();
  for(const choice of choices){const button=document.createElement('button');button.textContent=choice.label;button.onclick=()=>{dialog.classList.add('hidden');choice.run?.();};actions.append(button);}
  dialog.classList.remove('hidden');
}
${source}
window.setScene=scene=>{W=scene==='battle'?{}:null;ce=scene==='town'?{}:null;};
window.workerVersion=kind=>new Promise(resolve=>{
  const worker=kind==='waiting'?window.registration.waiting:navigator.serviceWorker.controller;
  if(!worker){resolve(null);return;}
  const channel=new MessageChannel();
  const timer=setTimeout(()=>{channel.port1.close();resolve(null);},500);
  channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();resolve(event.data);};
  worker.postMessage('version',[channel.port2]);
});
window.updateReady=__pwa.register().then(registration=>window.registration=registration);
`;
const server = createServer((request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.url === "/sw.js") {
    response.setHeader("Content-Type", "text/javascript; charset=utf-8");
    response.end(`const version=${version};self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));self.addEventListener('message',event=>{if(event.data==='skip-waiting')self.skipWaiting();if(event.data==='version')event.ports[0].postMessage(version);if(event.data?.t==='release?')event.ports[0].postMessage({t:'release',release:${JSON.stringify(releaseFor(version))}});});`);
  } else if (request.url === "/controller.js") {
    response.setHeader("Content-Type", "text/javascript; charset=utf-8"); response.end(`${controller}\nwindow.pageVersion=${version};`);
  } else {
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end('<!doctype html><html><head><style>.hidden{display:none}</style></head><body><input id="draft"><div id="npc-dialog" class="hidden"><h2></h2><p></p><nav></nav></div><script src="controller.js"></script></body></html>');
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
async function currentVersion(page) {
  return page.evaluate(() => window.workerVersion("controller"));
}
try {
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}), headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  let navigations = 0;
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations++; });
  page.on("pageerror", error => report.errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await currentVersion(page), 1);
  const session = await page.evaluate(() => window.townSession);
  await page.locator('#draft').fill('尚未送出的聊天草稿');
  await page.evaluate(() => window.__pwa.requestFresh());
  version = 2;
  await page.evaluate(() => window.registration.update());
  await page.locator("#npc-dialog:not(.hidden)").waitFor();
  assert.equal(await page.locator("#npc-dialog h2").textContent(), "Versión nueva");
  assert.equal(await currentVersion(page), 1, "the town must retain its active version until the user confirms");
  assert.equal(navigations, 1, "a ready update must not reload a connected town");
  report.townNotifiedWithoutReload = true;
  await page.getByRole("button", { name: "Más tarde" }).click();

  // A quiet tab can activate the shared worker, but cannot consent for the town.
  const title = await context.newPage();
  title.on("pageerror", error => report.errors.push(error.message));
  await title.goto(url + '?scene=title');
  await title.waitForFunction(() => window.workerVersion && window.workerVersion('controller').then(value => value === 2));
  await page.waitForFunction(() => window.workerVersion('controller').then(value => value === 2));
  await page.locator('#npc-dialog:not(.hidden)').waitFor();
  assert.equal(navigations, 1, 'a quiet tab must not reload another tab in town');
  assert.equal(await page.evaluate(() => window.townSession), session);
  assert.equal(await page.evaluate(() => window.pageVersion), 1, 'the existing game continues running its current code');
  assert.equal(await page.locator('#draft').inputValue(), '尚未送出的聊天草稿');
  report.otherTabActivationPreservesTownAndDraft = true;
  await page.getByRole('button', {name:'Más tarde'}).click();
  await title.close();

  await page.evaluate(() => window.setScene("battle"));
  version = 3;
  await page.evaluate(() => window.registration.update());
  await page.waitForFunction(() => window.workerVersion("waiting").then(value => value === 3));
  assert.equal(await page.locator("#npc-dialog").isVisible(), false);
  assert.equal(await currentVersion(page), 2);
  await page.evaluate(() => window.setScene("town"));
  await page.locator("#npc-dialog:not(.hidden)").waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => window.notices.length), 3);
  report.battleDeferredUntilTown = true;
  const acceptedNavigation = page.waitForNavigation();
  await page.getByRole('button', {name:'Recargar',exact:true}).click();
  await acceptedNavigation;
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await currentVersion(page), 3);
  assert.equal(await page.evaluate(() => window.pageVersion), 3);
  assert.equal(navigations, 2, 'only the player choosing Update leaves the existing town');
  report.playerConfirmedUpdateReloads = true;
  await page.evaluate(() => window.setScene("title"));
  version = 4;
  const navigation = page.waitForNavigation();
  await page.evaluate(() => window.registration.update());
  await navigation;
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await currentVersion(page), 4);
  report.quietTitleActivates = true;

  // A deploy that keeps the release.json version must not interrupt the town.
  assert.equal(await page.evaluate(() => new URL(location.href).searchParams.get("scene")), null);
  const noticesBefore = await page.evaluate(() => window.notices.length);
  version = 5;
  await page.evaluate(() => window.registration.update());
  await page.waitForFunction(() => window.workerVersion("waiting").then(value => value === 5));
  await page.waitForTimeout(500);
  assert.equal(await page.locator("#npc-dialog").isVisible(), false);
  assert.equal(await page.evaluate(() => window.notices.length), noticesBefore);
  assert.equal(await currentVersion(page), 4, "the town keeps running its current code");
  assert.equal(navigations, 3);
  await page.evaluate(() => window.setScene("title"));
  const sameReleaseNavigation = page.waitForNavigation();
  assert.equal(await page.evaluate(() => window.__pwa.activate()), true);
  await sameReleaseNavigation;
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await currentVersion(page), 5, "the title screen applies the waiting fix");
  report.sameReleaseWaitsSilently = true;
  assert.deepEqual(report.errors, []);
  report.ok = true;
} catch (error) {
  report.ok = false; report.error = error.stack; process.exitCode = 1;
} finally {
  let timer;
  await Promise.race([browser?.close(), new Promise(resolve => { timer = setTimeout(resolve, 10000); })]);
  clearTimeout(timer); server.closeAllConnections(); server.close();
  await writeFile(new URL("report.json", results), JSON.stringify(report, null, 2));
}
process.stdout.write(JSON.stringify(report, null, 2) + "\n", () => process.exit(process.exitCode ?? 0));
