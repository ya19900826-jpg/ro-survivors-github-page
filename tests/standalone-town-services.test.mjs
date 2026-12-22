import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTownArea} from '../ro-survivors-frontend-2026-12-02/standalone-town-protocol.js';
import {townCaptainPosition} from '../ro-survivors-frontend-2026-12-02/standalone-town-captain.js';
import {TOWN_GATE_DX,TOWN_PLAZA_LAYOUT,TOWN_SERVICE_LAYOUT,TOWN_ARRIVAL,TOWN_TALK_RANGE,townArrivalPoint,townServicePosition,mountTownServices,requestSoloLaunch,soloLaunchBlock} from '../ro-survivors-frontend-2026-12-02/standalone-town-services.js';

const SERVICES=['vendor','armory','smith','jeweler','chronicle','petkeeper','presets','stylist','librarian','postman','festival','xmas','event'];

test('every south-gate service has a slot on reachable ground, apart from the captain and each other',()=>{
  assert.deepEqual(Object.keys(TOWN_SERVICE_LAYOUT).sort(),[...SERVICES].sort());
  const mask=new Uint8Array(readFileSync(new URL('../ro-survivors-frontend-2026-12-02/assets/maps/prt_fild08/walk.bin',import.meta.url)));
  const area=createTownArea({w:400,h:400,mask},1);
  const points=[townCaptainPosition(area),...SERVICES.map(id=>townServicePosition(area,id))];
  for(const [index,point]of points.entries()){
    assert.equal(area.contains(point.x,point.y),true);
    // nearest() must not have pulled the NPC far from its planned slot.
    const slot=TOWN_PLAZA_LAYOUT[index?SERVICES[index-1]:'captain'];assert.ok(Math.hypot(point.x-area.spawn.x-TOWN_GATE_DX-slot.x,point.y-area.spawn.y-slot.y)<1.5,index?SERVICES[index-1]:'captain');
    for(const other of points.slice(index+1))assert.ok(Math.hypot(point.x-other.x,point.y-other.y)>=4,'NPCs keep their name labels apart');
  }
  assert.ok(area.lineClear(townArrivalPoint(area,()=>0.5),townServicePosition(area,'postman')));
  assert.equal(townServicePosition(area,'captain'),null,'the captain module owns its NPC');
  // The gate passage is a four-cell gap in the wall row north of the plaza;
  // the layout's centre line runs through its middle.
  const axis=area.spawn.x+TOWN_GATE_DX,wall=area.spawn.y-24;
  assert.deepEqual([-2.5,-1.5,-0.5,0.5,1.5,2.5].map(dx=>area.contains(axis+dx,wall)),[false,true,true,true,true,false]);
  const dungeon=townServicePosition(area,'event'),host=townServicePosition(area,'festival');
  assert.ok(dungeon.y<host.y && Math.abs(dungeon.x-host.x)<=2,'the special dungeon is behind the festival host');
  assert.equal(area.contains(dungeon.x,dungeon.y-1),false,'the dungeon stands on the last walkable row before the wall');
  assert.ok(area.lineClear(host,dungeon));
});

test('the plaza mirrors the fountain plaza: two arcs around the gate path, each side with its Prontera company',()=>{
  const east=['captain','smith','jeweler','vendor','armory'],west=['chronicle','petkeeper','stylist','presets','librarian'];
  // The battle NPCs stand east of the gate path; Santa to the festival host's right.
  assert.deepEqual(Object.keys(TOWN_PLAZA_LAYOUT).sort(),[...east,...west,'event','festival','xmas','postman'].sort());
  const {postman,armory}=TOWN_PLAZA_LAYOUT;
  assert.ok(postman.x>armory.x && postman.y>=armory.y,'the postman stands southeast of the weapon merchant');
  assert.ok(TOWN_PLAZA_LAYOUT.event.x>0 && TOWN_PLAZA_LAYOUT.festival.x>0);
  assert.ok(TOWN_PLAZA_LAYOUT.xmas.x>TOWN_PLAZA_LAYOUT.festival.x && TOWN_PLAZA_LAYOUT.xmas.y===TOWN_PLAZA_LAYOUT.festival.y);
  const arcTop=Math.min(...[...east,...west].map(id=>TOWN_PLAZA_LAYOUT[id].y));
  for(const id of ['event','festival','xmas'])assert.ok(TOWN_PLAZA_LAYOUT[id].y<=arcTop,id);
  for(const id of east)assert.ok(TOWN_PLAZA_LAYOUT[id].x>0,id);
  for(const id of west)assert.ok(TOWN_PLAZA_LAYOUT[id].x<0,id);
  const slots=id=>`${Math.abs(TOWN_PLAZA_LAYOUT[id].x)},${TOWN_PLAZA_LAYOUT[id].y}`;
  assert.deepEqual(east.map(slots).sort(),west.map(slots).sort(),'every east slot has a mirrored west slot');
  // Players arrive between the arcs, below the top pair and above the bottom pair.
  const top=Math.min(...Object.values(TOWN_PLAZA_LAYOUT).map(slot=>slot.y)),bottom=Math.max(...Object.values(TOWN_PLAZA_LAYOUT).map(slot=>slot.y));
  assert.equal(TOWN_ARRIVAL.x,0);assert.ok(TOWN_ARRIVAL.y-TOWN_ARRIVAL.spreadY/2>top+2&&TOWN_ARRIVAL.y+TOWN_ARRIVAL.spreadY/2<bottom-2);
  // Nobody arrives inside an NPC's talking range (its prompt would pop up).
  for(const [id,slot]of Object.entries(TOWN_PLAZA_LAYOUT)){
    const dx=Math.max(0,Math.abs(slot.x-TOWN_ARRIVAL.x)-TOWN_ARRIVAL.spreadX/2),dy=Math.max(0,Math.abs(slot.y-TOWN_ARRIVAL.y)-TOWN_ARRIVAL.spreadY/2);
    assert.ok(Math.hypot(dx,dy)>TOWN_TALK_RANGE+0.1,id);
  }
});

test('arrival points land on walkable ground inside the plaza',()=>{
  const mask=new Uint8Array(readFileSync(new URL('../ro-survivors-frontend-2026-12-02/assets/maps/prt_fild08/walk.bin',import.meta.url)));
  const area=createTownArea({w:400,h:400,mask},1);
  for(const value of [0,0.25,0.5,0.75,0.999]){
    const point=townArrivalPoint(area,()=>value);assert.equal(area.contains(point.x,point.y),true);
    assert.ok(Math.abs(point.x-area.spawn.x-TOWN_GATE_DX)<=TOWN_ARRIVAL.spreadX/2&&Math.abs(point.y-area.spawn.y-TOWN_ARRIVAL.y)<=TOWN_ARRIVAL.spreadY/2);
  }
});

test('services open their own panel, skip missing sprites and duplicates, and go quiet after destroy',()=>{
  const opened=[],alerts=[],labels=[];let moved=0;
  const label=()=>{const node={listeners:{},classList:{add(){}},dataset:{},setAttribute(){},addEventListener(type,fn){this.listeners[type]=fn;},removeEventListener(type){delete this.listeners[type];}};labels.push(node);return node;};
  const lobby={keys:new Set(['w']),movePath:[1],center:{x:0,y:0},npcs:[{id:'captain'}],closeMenu(){},moveTo(){moved++;},
    setNpcAlert(id,value){alerts.push([id,value]);},
    addNpc(id,sheet,name,action,x,y,dir,onTalk){if(sheet==='broken')return;this.npcs.push({id,sheet,name,x,y,dir,label:label(),onTalk});}};
  const area={spawn:{x:100,y:100},cellSize:10,nearest:(x,y)=>({x,y})};
  let unread=true;
  const services=[
    {id:'smith',sheet:'npc_smith',name:'鐵匠',action:'與鐵匠交談',open:()=>opened.push('smith')},
    {id:'chronicle',sheet:'npc_minister',name:'史官',action:'與史官交談',alert:()=>unread,open:()=>opened.push('chronicle')},
    {id:'stylist',sheet:'broken',name:'造型師',action:'與造型師交談',open:()=>opened.push('stylist')},
    {id:'postman',sheet:'npc_postman',name:'郵差',action:'看信',open:()=>opened.push('postman')},
  ];
  const controller=mountTownServices({lobby,area,services});
  assert.deepEqual(controller.ids,['smith','chronicle','postman']);
  const smith=lobby.npcs.find(npc=>npc.id==='smith');
  const slot=TOWN_SERVICE_LAYOUT.smith;
  assert.deepEqual([smith.x,smith.y,smith.dir],[100+(TOWN_GATE_DX+slot.x)*10,100+slot.y*10,slot.dir]);
  assert.deepEqual(alerts,[['chronicle',true]]);
  smith.onTalk();assert.deepEqual(opened,['smith']);assert.equal(lobby.keys.size,0);assert.equal(lobby.movePath,null);
  smith.label.listeners.click({type:'click',preventDefault(){},stopPropagation(){}});assert.equal(moved,1);
  unread=false;controller.refresh();assert.deepEqual(alerts.at(-1),['chronicle',false]);
  assert.equal(mountTownServices({lobby,area,services}).ids.length,0,'a second mount never stacks NPCs');
  lobby.npcs.find(npc=>npc.id==='postman').onTalk();
  assert.deepEqual(opened,['smith','postman']);
  controller.destroy();smith.onTalk();assert.deepEqual(opened,['smith','postman']);assert.equal(smith.label.listeners.click,undefined);
  const count=alerts.length;controller.refresh();assert.equal(alerts.length,count);
});

test('avatar NPCs mount from loaded parts, skip a failed look, and receive the solo context',()=>{
  const label=()=>({classList:{add(){}},dataset:{},setAttribute(){},addEventListener(){},removeEventListener(){}});
  const lobby={keys:new Set(),movePath:null,center:{x:0,y:0},npcs:[],closeMenu(){},moveTo(){},setNpcAlert(){},
    addNpc(){throw Error('avatar services never use sprite sheets');},
    addAvatarNpc(id,classDef,parts,name,action,x,y,dir,onTalk){this.npcs.push({id,classDef,parts,x,y,dir,label:label(),onTalk});}};
  const area={spawn:{x:100,y:100},cellSize:10,nearest:(x,y)=>({x,y})},seen=[];
  const context={solo(){}};
  const controller=mountTownServices({lobby,area,context,services:[
    {id:'event',avatar:{classDef:{id:'ms008'},parts:['body']},name:'特殊副本',action:'交談',open:value=>seen.push(value)},
    {id:'festival',avatar:{classDef:{id:'x'},parts:null},name:'燈籠節',action:'交談',open(){}},
  ]});
  assert.deepEqual(controller.ids,['event']);
  const npc=lobby.npcs[0];assert.deepEqual([npc.classDef.id,npc.parts,npc.dir],['ms008',['body'],TOWN_PLAZA_LAYOUT.event.dir]);
  npc.onTalk();assert.equal(seen[0],context);
});

test('a solo battle from the south gate asks before leaving a party and re-checks right before starting',()=>{
  const dialogs=[],launches=[];
  const show=(title,html,buttons)=>dialogs.push({title,html,buttons});
  let party=null;
  assert.equal(requestSoloLaunch({getParty:()=>party,showDialog:show,title:'燈籠節',launch:guard=>launches.push(guard)}),'ready');
  assert.equal(launches.length,1);assert.equal(launches[0](),null);assert.equal(dialogs.length,0);
  party={working:true};assert.equal(requestSoloLaunch({getParty:()=>party,showDialog:show,title:'燈籠節',launch:guard=>launches.push(guard)}),'working');
  assert.equal(launches.length,1);assert.equal(dialogs.at(-1).title,'燈籠節');
  let left=0;party={room:{code:'ABC234'},working:false,leave(){left++;this.room=null;return true;}};
  assert.equal(requestSoloLaunch({getParty:()=>party,showDialog:show,title:'燈籠節',launch:guard=>launches.push(guard)}),'room');
  assert.deepEqual(dialogs.at(-1).buttons.map(button=>button.label),['留在隊伍','離隊並出發']);
  dialogs.at(-1).buttons[0].run?.();assert.equal(left,0);assert.equal(launches.length,1,'staying keeps the party and starts nothing');
  dialogs.at(-1).buttons[1].run();assert.equal(left,1);assert.equal(launches.length,2);assert.equal(launches[1](),null);
  party.room={code:'NEW234'};assert.equal(launches[1](),soloLaunchBlock(party),'joining a party while choosing blocks the start');
  party={room:{code:'ABC234'},leave:()=>false};requestSoloLaunch({getParty:()=>party,showDialog:show,title:'燈籠節',launch:guard=>launches.push(guard)});
  dialogs.at(-1).buttons[1].run();assert.equal(launches.length,2);assert.match(dialogs.at(-1).html,/隊伍正在出發/);
});
