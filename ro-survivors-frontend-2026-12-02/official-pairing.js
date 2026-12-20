import {officialAPI, officialSite} from "./official-account.js";

const curve = {name:"ECDH",namedCurve:"P-256"};
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const decode = value => Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")),c => c.charCodeAt(0));
const utf8 = new TextEncoder();
const digest = async value => encode(await crypto.subtle.digest("SHA-256",utf8.encode(value)));

async function request(action, body) {
  const response = await fetch(officialAPI+"/ro-login/v1/"+action,{
    method:"POST", credentials:"omit", cache:"no-store", redirect:"error",
    headers:{"Content-Type":"application/json"}, body:JSON.stringify(body), signal:AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Object.assign(new Error("Pairing failed"),{status:response.status});
  return response.json();
}

async function identity() {
  const keys = await crypto.subtle.generateKey(curve,false,["deriveKey"]);
  return {privateKey:keys.privateKey,publicKey:encode(await crypto.subtle.exportKey("raw",keys.publicKey))};
}

async function keyFor(privateKey, peer, operation) {
  const publicKey = await crypto.subtle.importKey("raw",decode(peer),curve,false,[]);
  return crypto.subtle.deriveKey({name:"ECDH",public:publicKey},privateKey,{name:"AES-GCM",length:256},false,[operation]);
}

function parameters(iv, id, {site,code,canRemember,publicKey}) {
  return {name:"AES-GCM",iv,additionalData:utf8.encode(JSON.stringify(["ro-login/v1",id,site,code,canRemember,publicKey]))};
}

// Only the official embedded document keeps the private key and pickup
// verifier. Neither is written to storage, placed in a URL or sent to the game.
export async function startPairing(site, canRemember, prove) {
  const {privateKey,publicKey} = await identity();
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await digest(verifier);
  const binding = await digest(JSON.stringify([site,canRemember,publicKey,challenge]));
  const proof = await prove(binding);
  const {id,ticket,code} = await request("start",{site,canRemember,publicKey,challenge,proof});
  const pickup = {id,site,verifier};
  return {
    code, url:officialSite+"/authorize.html#pair/"+id+"/"+ticket,
    cancel:() => request("cancel",pickup),
    async poll() {
      const {status,grant} = await request("poll",pickup);
      if (status !== "approved") return {status};
      const key = await keyFor(privateKey,grant.publicKey,"decrypt");
      const params = parameters(decode(grant.iv),id,{site,code,canRemember,publicKey});
      const plain = await crypto.subtle.decrypt(params,key,decode(grant.ciphertext));
      return {status,session:JSON.parse(new TextDecoder().decode(plain))};
    },
  };
}

// The top-level official password page can approve or decline exactly once.
// The lookup ticket is consumed before displaying any account form.
export async function reviewPairing(id,ticket) {
  const info = await request("review",{id,ticket});
  const {decision,site,canRemember,code} = info;
  return {
    site,canRemember,code,
    async finish(session) {
      let grant = null;
      if (session) {
        const {privateKey,publicKey} = await identity();
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const key = await keyFor(privateKey,info.publicKey,"encrypt");
        const plain = utf8.encode(JSON.stringify(session));
        const ciphertext = await crypto.subtle.encrypt(parameters(iv,id,info),key,plain);
        grant = {publicKey,iv:encode(iv),ciphertext:encode(ciphertext)};
      }
      await request("decide",{id,decision,grant});
    },
  };
}
