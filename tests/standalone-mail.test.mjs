import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {mailStore, publicLetters} from "../ro-survivors-frontend-2026-12-02/standalone-mail.js";
import {isProgressKey, mailKey, validMailState} from "../ro-survivors-frontend-2026-12-02/save-storage.js";
import {selectSaveSlot} from "../ro-survivors-frontend-2026-12-02/save-slots.js";

const feed = JSON.parse(readFileSync(new URL("../ro-survivors-frontend-2026-12-02/mail.json", import.meta.url)));
const storage = () => {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key,value) => data.set(key, value) };
};

test("published letters are plain localized notices, sorted by date with unique IDs", () => {
  for (const language of ["zh-TW","en","es","pt-BR","ja"]) {
    const letters = publicLetters(feed, language);
    assert.ok(letters.length);
    assert.ok(letters.every(letter => letter.title && letter.body && !letter.attach));
  }
  const older = {id:"older", date:"2026-02-16", title:{en:"News"}, body:{en:"<b>Body</b>"}, attach:{kafra:1000}};
  const newer = {...older, id:"newer", date:"2026-02-17"};
  const letters = publicLetters([older, newer], "zh-TW");
  assert.deepEqual(letters.map(m => m.id), ["newer","older"]);
  assert.equal(letters[0].body, "<b>Body</b>");
  assert.equal(letters[0].attach, undefined);
  assert.throws(() => publicLetters([older,older],"en"));
  for (const invalid of [{id:"__proto__"}, {date:"2026-02-31"}, {title:{}}, {body:null}])
    assert.throws(() => publicLetters([{...older, ...invalid}],"en"));
});

test("reading and deleting individual letters persists across visits but leaves new arrivals unread", () => {
  const disk = storage(), box = mailStore(disk), letters = [{id:"a"},{id:"b"}];
  assert.ok(isProgressKey(mailKey));
  assert.equal(box.read("a"),true);
  assert.equal(box.read("a"),false);
  assert.deepEqual(box.list(letters),[{id:"a",read:true},{id:"b",read:false}]);
  assert.equal(box.remove("b"),true);
  assert.equal(box.read("b"),false);
  assert.equal(box.remove("b"),false);
  assert.deepEqual(mailStore(disk).list([{id:"c"}, ...letters]), [{id:"c",read:false},{id:"a",read:true}]);
  assert.deepEqual(JSON.parse(disk.getItem(mailKey)), {a:"read",b:"deleted"});
});

test("guest and signed-in mail status are isolated, including delayed actions after switching saves", () => {
  const disk = storage(), guest = mailStore(disk), letters = [{id:"notice"}];
  try {
    guest.read("notice");
    selectSaveSlot("site","alice");
    assert.throws(() => guest.remove("notice"));
    assert.equal(mailStore(disk).list(letters)[0].read,false);
    mailStore(disk).remove("notice");
    selectSaveSlot("site","bob");
    assert.equal(mailStore(disk).list(letters)[0].read,false);
    selectSaveSlot("site","alice");
    assert.deepEqual(mailStore(disk).list(letters),[]);
  } finally { selectSaveSlot("site",null); }
  assert.equal(guest.list(letters)[0].read,true);
});

test("invalid save state and failed writes do not silently reset mail", () => {
  const disk = storage();
  for (const value of [null, [], {a:"other"}, {a:{read:true}}, {constructor:"read"}]) {
    assert.equal(validMailState(value),false);
    disk.setItem(mailKey,JSON.stringify(value));
    assert.throws(() => mailStore(disk).read("notice"));
    assert.equal(disk.getItem(mailKey),JSON.stringify(value));
  }
  disk.setItem(mailKey,"{}");
  disk.setItem = () => {throw Error("No space");};
  assert.throws(() => mailStore(disk).remove("notice"));
  assert.equal(disk.getItem(mailKey),"{}");
});
