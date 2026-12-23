import { uiText } from "./standalone-pt-br.js";
import { cleanText, validPeerId } from './standalone-town-protocol.js';

export const ROOM_ERRORS = Object.freeze({
  offline:'聊天室服務暫時無法連線，廣場聊天仍可使用。',
  timeout:'等候回應逾時，請稍後再試。',
  invalid_title:'請輸入 1–32 字的聊天室名稱。',
  invalid_limit:'人數上限須為 2–20 人。',
  invalid_password:'密碼須為 4–32 字。',
  wrong_password:'密碼不正確。',
  password_wait:'密碼嘗試過於頻繁，請稍候再試。',
  already_in_room:'請先離開目前的聊天室。',
  room_missing:'這個聊天室已經關閉。',
  room_full:'聊天室已滿。',
  room_changed:'房間設定已變更，請重新加入。',
  not_in_room:'你目前沒有加入聊天室。',
  not_owner:'只有房主可以操作。',
  limit_too_small:'人數上限不能少於目前房內人數。',
  member_missing:'這位玩家已離開聊天室。',
  kicked:'你已被房主移出這個聊天室。',
  message_wait:'請稍候片刻再傳送。',
  invalid_message:'訊息須為 1–160 字。',
  server_error:'聊天室暫時無法處理，請稍後再試。',
  service_busy:'聊天室服務忙碌中，請稍後再試。',
});
export class TownRoomError extends Error {
  constructor(code){super(uiText(ROOM_ERRORS[code]??ROOM_ERRORS.server_error));this.code=code;}
}
const parseRoom = value => {
  if(!value||!validPeerId(value.id)||!validPeerId(value.ownerId)
    ||typeof value.title!=='string'||!Number.isInteger(value.limit)||value.limit<2||value.limit>20
    ||!Number.isInteger(value.count)||value.count<1||value.count>value.limit)return null;
  return {id:value.id,ownerId:value.ownerId,ownerName:cleanText(value.ownerName,24),title:cleanText(value.title,32),
    count:value.count,limit:value.limit,locked:value.locked===true};
};

export function createTownRoomClient({url,scope,name,identity,onStatus=()=>{},onCatalog=()=>{},onRoom=()=>{},onChat=()=>{},
  Socket=globalThis.WebSocket,requestTimeout=15000,reconnectDelay=1000}) {
  const catalog=new Map(),pending=new Map();
  let socket=null,disposed=false,suspended=false,ready=false,generation=0,requestId=0,current=null;
  let retry=null,connectTimeout=null,delay=reconnectDelay;
  const status=value=>{if(!disposed)onStatus(value);};
  const reset=(reason='offline')=>{
    ready=false;current=null;catalog.clear();onCatalog(catalog);onRoom(null,reason);
    for(const entry of pending.values()){clearTimeout(entry.timer);entry.reject(new TownRoomError('offline'));}pending.clear();
  };
  function connect(){
    if(disposed||suspended)return;
    const attempt=++generation;clearTimeout(retry);status('connecting');
    let ws;
    try{ws=socket=new Socket(url);}catch{status('error');retry=setTimeout(connect,delay);delay=Math.min(delay*2,15000);return;}
    let challenged=false;
    const active=()=>!disposed&&!suspended&&generation===attempt&&socket===ws;
    const send=value=>{if(active()&&ws.readyState===1)ws.send(JSON.stringify(value));};
    connectTimeout=setTimeout(()=>{if(active()&&!ready)ws.close();},12000);
    ws.addEventListener('open',()=>send({type:'hello',v:1,id:identity.id,publicKey:identity.publicKey,scope,name}));
    ws.addEventListener('message',async event=>{
      if(!active()||typeof event.data!=='string')return;
      let value;try{value=JSON.parse(event.data);}catch{return;}
      if(!value||typeof value!=='object')return;
      if(value.type==='challenge'){
        if(challenged)return;challenged=true;
        try{
          const nonce=await identity.open(value.publicKey,value.packet,'ro-town-rooms-auth-v1:'+scope);
          send({type:'authenticate',challengeId:value.packet.messageId,nonce});
        }catch{ws.close(4003,'invalid_identity');}
        return;
      }
      if(value.type==='ready'){
        if(!challenged||value.id!==identity.id){ws.close(4003,'invalid_identity');return;}
        ready=true;clearTimeout(connectTimeout);delay=reconnectDelay;status('online');return;
      }
      if(!ready)return;
      if(value.type==='catalog'){
        if(value.reset===true)catalog.clear();
        for(const id of Array.isArray(value.removes)?value.removes.slice(0,500):[])catalog.delete(id);
        for(const raw of Array.isArray(value.upserts)?value.upserts.slice(0,500):[]){const room=parseRoom(raw);if(room)catalog.set(room.id,room);}
        onCatalog(catalog);return;
      }
      if(value.type==='room'){
        if(value.room===null){current=null;onRoom(null,value.reason);return;}
        const room=parseRoom(value.room),members=value.room?.members;
        if(!room||!Array.isArray(members)||members.length!==room.count||members.length>20)return;
        const parsed=members.filter(member=>member&&validPeerId(member.id)&&typeof member.name==='string')
          .map(member=>({id:member.id,name:cleanText(member.name,24)}));
        if(parsed.length!==members.length||!parsed.some(m=>m.id===identity.id)||!parsed.some(m=>m.id===room.ownerId))return;
        current={...room,members:parsed};onRoom(current);return;
      }
      if(value.type==='chat'){
        if(!current||value.roomId!==current.id||!current.members.some(m=>m.id===value.id)
          ||!validPeerId(value.messageId)||typeof value.text!=='string')return;
        onChat({id:value.id,name:cleanText(value.name,24),text:cleanText(value.text),messageId:value.messageId,at:value.at});return;
      }
      if(value.type==='result'){
        const entry=pending.get(value.requestId);if(!entry)return;
        clearTimeout(entry.timer);pending.delete(value.requestId);
        if(value.ok)entry.resolve({ok:true});else entry.reject(new TownRoomError(value.code));
      }
    });
    ws.addEventListener('error',()=>{});
    ws.addEventListener('close',event=>{
      if(!active())return;
      clearTimeout(connectTimeout);socket=null;reset();status(event.code===4001?'replaced':'reconnecting');
      if(event.code!==4001){retry=setTimeout(connect,delay);delay=Math.min(delay*2,15000);}
    });
  }
  function request(type,data={}){
    if(!ready||!socket||socket.readyState!==1)return Promise.reject(new TownRoomError('offline'));
    if(pending.size>=8)return Promise.reject(new TownRoomError('message_wait'));
    const id=++requestId;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(new TownRoomError('timeout'));},requestTimeout);
      pending.set(id,{resolve,reject,timer});
      try{socket.send(JSON.stringify({...data,type,requestId:id}));}
      catch{clearTimeout(timer);pending.delete(id);reject(new TownRoomError('offline'));}
    });
  }
  connect();
  return Object.freeze({
    get online(){return ready&&!disposed;},get current(){return current;},get rooms(){return catalog;},
    request,
    create:settings=>request('create',settings),join:(roomId,password='')=>request('join',{roomId,password}),
    edit:settings=>request('edit',settings),kick:peerId=>request('kick',{peerId}),leave:()=>request('leave'),
    send:text=>request('chat',{text}),
    suspend(){if(disposed)return;suspended=true;generation++;clearTimeout(retry);clearTimeout(connectTimeout);socket?.close();socket=null;reset();status('offline');},
    resume(){if(disposed)return;suspended=false;if(!socket)connect();},
    reconnect(){if(disposed)return;generation++;clearTimeout(retry);clearTimeout(connectTimeout);socket?.close();socket=null;reset();suspended=false;connect();},
    close(){if(disposed)return;generation++;clearTimeout(retry);clearTimeout(connectTimeout);socket?.close(1000,'left_town');socket=null;reset('left');disposed=true;},
  });
}
