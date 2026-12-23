import {saveKey} from "./save-slots.js";
import {DUEL_PICKS,DUEL_SECONDS,DUEL_DRAFT_KEY,duelComplete} from "./standalone-duel-protocol.js";

export function mountDuelBattle({game:g,coop,client,room,native,onStarted=()=>{},onFinish,onAbort}){
  const me=room.members.find(m=>m.mid===client.me),opponent=room.members.find(m=>m.mid!==client.me),identity=JSON.stringify([room.id,room.run,client.me]);
  let snapshot=null,received=performance.now(),finished=false,started=false,loaded=false,seq=0,lastFrame=0,lastBuild=0,shieldId=0,reacting=false,reactionDamage=0,peer=null,target=null,localHp=0;
  const entrance={x:g.player.x,y:g.player.y};
  let draft={identity,skills:0,chests:0,ready:false,offer:null};
  const panel=document.createElement("section");panel.id="pvp-scoreboard";panel.className="ro-window duel-panel";panel.setAttribute("aria-label","1v1 決鬥狀態");
  const title=document.createElement("b"),progress=document.createElement("p"),status=document.createElement("p"),health=document.createElement("meter"),ready=document.createElement("button");
  health.min=0;health.max=1;health.value=1;health.setAttribute("aria-label",`${opponent.name} 血量`);status.setAttribute("role","status");ready.className="ro-btn primary";ready.type="button";ready.dataset.duelReady="";ready.textContent="準備決鬥";panel.append(title,progress,health,status,ready);document.getElementById("hud").append(panel);
  const key=saveKey(DUEL_DRAFT_KEY);
  function save(){
    try{sessionStorage.setItem(key,JSON.stringify({...draft,snapshot:g.snapshot()}));}
    catch{abort("無法保存決鬥選卡，請確認瀏覽器儲存空間後重新邀請。");}
  }
  try{const saved=JSON.parse(sessionStorage.getItem(key)??"null");if(saved?.identity===identity&&saved.snapshot){draft=saved;g.restore({...saved.snapshot,hand:undefined,pendingLevelUps:0});g.hand=null;}}
  catch{abort("無法還原決鬥配置，請返回南門重新邀請。");}
  const clock=()=>snapshot? snapshot.serverNow+performance.now()-received:0;
  const active=()=>started&&!finished&&client.online&&snapshot?.startAt!==null&&clock()>=snapshot.startAt;
  function mine(){return snapshot?.players.find(p=>p.mid===client.me);}
  function theirs(){return snapshot?.players.find(p=>p.mid!==client.me);}
  function build(){return {t:"duelBuild",skills:draft.skills,chests:draft.chests,ready:draft.ready,mhp:g.stats.maxHp,stats:{def:g.stats.def??0,mdef:g.stats.mdef??0,armor:g.stats.armor??0,reduction:g.stats.damageReduction??0,...Object.fromEntries(["magicResist","magicWardChance","spellBreakChance"].map(k=>[k,Math.max(0,Math.min(1,g.stats.ext?.[k]??0))]))}};}
  function announce(){if(loaded&&client.online)client.sendPvp(build());}
  function render(){
    const other=theirs(),own=mine(),complete=duelComplete(draft);
    title.textContent=started?`1v1 決鬥 · ${Math.max(0,Math.ceil(DUEL_SECONDS-(clock()-snapshot.startAt)/1000))} 秒`:`1v1 決鬥 · 開場配裝`;
    progress.textContent=`技能 ${draft.skills}/${DUEL_PICKS} · 寶箱 ${draft.chests}/${DUEL_PICKS}`;
    if(other){health.max=other.mhp;health.value=other.hp;}
    ready.hidden=started;ready.disabled=!complete||draft.ready||!client.online||!peer?.player;
    ready.textContent=draft.ready?"已準備":"準備決鬥";
    status.textContent=!client.online?"連線中斷，正在重連…":started?`${opponent.name}：${Math.ceil(other?.hp??0)} / ${other?.mhp??1}`:!complete?`對手：技能 ${other?.skills??0}/20 · 寶箱 ${other?.chests??0}/20；選卡期間不會開戰。`:snapshot?.startAt?`雙方準備完成，${Math.max(0,Math.ceil((snapshot.startAt-clock())/1000))} 秒後開始`:`${draft.ready?"等待對手完成並準備":"配置完成，按準備決鬥"} · 對手${other?.ready?"已準備":"尚未準備"}`;
    if(own)seq=Math.max(seq,own.seq);
  }
  function next(){
    if(finished||started)return;
    g.releaseKeys();g.state="levelup";coop.waitEl.classList.add("hidden");
    if(draft.skills<DUEL_PICKS){
      draft.offer??={kind:"skill",cards:g.rollChoices()};save();
      native.skill(draft.offer.cards,()=>{if(finished)return;draft.skills++;g.level++;g.recomputeStats();draft.offer=null;save();announce();next();});
    }else if(draft.chests<DUEL_PICKS){
      draft.offer??={kind:"chest",cards:g.rollChest()};
      if(!draft.offer.cards.length){abort("沒有可用寶箱卡，請返回南門重新邀請。");return;}
      save();native.chest(draft.offer.cards,()=>{if(finished)return;draft.chests++;g.chestsOpened++;draft.offer=null;save();announce();next();});
    }else{g.hand=null;g.pendingLevelUps=0;g.state="partywait";native.close();save();announce();}
    render();
  }
  ready.onclick=()=>{if(!duelComplete(draft)||!client.online||draft.ready||finished)return;draft.ready=true;save();announce();render();};
  g.pvp={team:me.team,duel:true,remaining:()=>started?Math.max(0,DUEL_SECONDS-(clock()-snapshot.startAt)/1000):DUEL_SECONDS,destroy};
  // All changes are confined to this disposable battle instance.
  g.script={...g.script,bosses:[],rare:undefined,runLength:DUEL_SECONDS};g.mvpUntil=-1;g.nextBoss=0;g.nextHordeAt=1e9;
  g.spawn=()=>{};g.dropPickup=()=>{};g.gainExp=()=>{};g.revivePlayer=()=>{};g.askSkillDeity=()=>false;g.needsSkillDeity=()=>false;
  g.stats.revives=0;g.revivesUsed=Number.MAX_SAFE_INTEGER;g.autoPick=g.autoChest=g.autoDeity=false;
  const baseSpawn=g.spawnEnemy.bind(g);g.spawnEnemy=()=>null;
  const startX=entrance.x+(me.team===0?-90:90),startY=entrance.y;
  [g.player.x,g.player.y]=g.walk?g.walk.nearestWalkable(startX,startY):[startX,startY];
  const raiseBastion=g.raiseBastion.bind(g);g.raiseBastion=(...args)=>{shieldId=Math.max(shieldId,mine()?.shieldId??0)+1;return raiseBastion(...args);};
  const weapons=g.updateRunWeapons.bind(g);g.updateRunWeapons=dt=>{if(active()&&(mine()?.controlUntil??0)<=clock())weapons(dt);};
  const damage=g.damageEnemy.bind(g),kill=g.killEnemy.bind(g),numbers=g.addNumber.bind(g);let collecting=0;
  function healWith(method,args){
    const before=g.hp;g.addNumber=()=>{};
    try{method(...args);}finally{g.addNumber=numbers;}
    if(active()&&g.hp>before){const amount=g.hp-before;g.hp=before;localHp=before;client.sendPvp({t:"duelHeal",seq:++seq,amount});}
    g.healShown=0;
  }
  const heal=g.healPlayer.bind(g),trickle=g.trickleHeal.bind(g);
  g.healPlayer=(...args)=>healWith(heal,args);g.trickleHeal=(...args)=>healWith(trickle,args);g.flushHeal=()=>{};
  function resetTarget(){if(!target)return;const other=theirs();target.maxHp=theirs()?.mhp??g.stats.maxHp;target.hp=Math.max(.001,theirs()?.hp??target.maxHp);target.killed=target.removed=false;if(target.dead)target.setState("move");target.def={...target.def,damage:0,def:other?.def??0,mdef:other?.mdef??0};target.busyUntil=Infinity;}
  function hit(raw,reactionTo,magic=false){
    if(reacting){reactionDamage+=raw;return;}
    if(!active()||!target)return;
    const control=Math.max(0,target.stunUntil-g.time,target.freezeUntil-g.time),slow=Math.max(0,target.slowUntil-g.time);
    const weak=Math.max(0,target.weakUntil-g.time);
    if(raw>0||control>0||slow>0||weak>0)client.sendPvp({t:"duelHit",seq:++seq,damage:Math.min(1e12,Math.max(0,raw)),control:Math.min(30,control),slow:Math.min(30,slow),weak:{value:Math.max(0,Math.min(1,target.weak??0)),seconds:Math.min(30,weak)},...magic?{magic}:{},...reactionTo?{reactionTo}:{}});
    target.stunUntil=target.freezeUntil=target.slowUntil=target.weakUntil=0;
  }
  g.damageEnemy=(enemy,amount,options)=>{
    if(enemy!==target)return damage(enemy,amount,options);
    if(!active())return;
    resetTarget();const before=enemy.hp;collecting++;g.addNumber=()=>{};
    try{damage(enemy,amount,options);const raw=Math.max(0,before-enemy.hp);hit(raw,undefined,!!native.magic?.(options?.src));}
    finally{collecting--;g.addNumber=numbers;resetTarget();}
  };
  g.killEnemy=(enemy,...args)=>{if(enemy===target){if(!collecting){hit(target.maxHp);resetTarget();}return;}return kill(enemy,...args);};
  const updateEnemies=g.updateEnemies.bind(g);
  g.updateEnemies=(dt,ms)=>{if(!target||!active())return;resetTarget();const before=target.hp;collecting++;g.addNumber=()=>{};try{updateEnemies(dt,ms);hit(Math.max(0,before-target.hp));}finally{collecting--;g.addNumber=numbers;resetTarget();}};
  const hurt=g.hurtPlayer.bind(g);g.hurtPlayer=()=>{};
  const nativeUpdate=coop.update.bind(coop);
  coop.skillCast=weapon=>{if(active())client.sendPvp({t:"duelCast",cast:native.cast(weapon)});};
  coop.updateDown=()=>{};coop.end=(_,message)=>{if(message)abort(message);};g.events.onGameOver=()=>{};
  coop.holdStart=()=>{
    if(snapshot?.startAt!==null&&snapshot&&clock()>=snapshot.startAt&&duelComplete(draft)&&draft.ready){
      if(!started){started=true;coop.begin();g.hp=mine().hp;localHp=g.hp;native.close();onStarted();}
    }else if(duelComplete(draft)){g.state="partywait";coop.waitEl.classList.add("hidden");}
  };
  function receive(message){
    if(finished)return;
    if(message.t==="pvp"&&message.d.duel){
      snapshot=message.d;received=performance.now();const own=mine(),other=theirs();
      seq=Math.max(seq,own.seq);
      if(loaded&&duelComplete(own)&&!duelComplete(draft)){abort("本場配置無法還原，請返回南門重新邀請。");return;}
      shieldId=Math.max(shieldId,own.shieldId??0);
      if(started){g.hp=own.hp;localHp=g.hp;if(g.bastion&&own.shieldHp!==undefined)g.bastion.hp=own.shieldHp;if(own.hp>0&&g.player.dead)g.player.revive();}
      if(peer&&other.x){peer.push(other.x,other.y,other.f);}
      if(snapshot.cancelled){abort(snapshot.cancelled);return;}
      if(snapshot.result){finished=true;coop.over=true;g.state="over";g.releaseKeys();native.close();if(own.hp<=0)g.player.die();g.pvp.result=snapshot.result;onFinish(snapshot.result,me.team);}
      render();
    }else if(message.t==="duelCast"){
      peer?.cast(message.d);
    }else if(message.t==="duelHealAck"){
      const healed=message.d;
      if(healed.to===client.me){g.hp=healed.hp;localHp=g.hp;if(healed.amount>0)native.healed(g.player,healed.amount);}
      else if(peer?.player&&healed.amount>0)native.healed(peer.player,healed.amount);
    }else if(message.t==="duelFrame"){
      peer?.push(message.d.x,message.d.y,message.d.f);
    }else if(message.t==="duelImpact"){
      if(message.d.to===client.me){
        const impact=message.d;g.hp=impact.hp;localHp=g.hp;
        if(g.bastion){g.bastion.hp=impact.shieldHp;g.bastion.absorbed+=impact.absorbed??0;if(impact.absorbed)g.bastion.dome.hit();}
        if(impact.missed)native.miss(g.player);if(impact.warded)native.warded?.(g.player);
        if(impact.damage>0){g.player.hurtFlash=150;numbers(Math.ceil(impact.damage),g.player.x,g.player.y,90,16732240,1.4);
          if(!impact.reaction&&active()&&target){resetTarget();const before=target.hp;collecting++;reacting=true;reactionDamage=0;g.addNumber=()=>{};try{native.react(target,impact.damage);const total=reactionDamage+Math.max(0,before-target.hp);reacting=false;hit(total,impact.seq);}finally{reacting=false;collecting--;g.addNumber=numbers;resetTarget();}}
        }
      }
      else if(peer?.player){if(message.d.missed)native.miss(peer.player);if(message.d.warded)native.warded?.(peer.player);peer.player.hurtFlash=message.d.damage>0?150:0;if(message.d.damage>0)numbers(Math.ceil(message.d.damage),peer.x,peer.y,90,16732240,1.3);}
      if(message.d.from===opponent.mid)peer?.player?.attack();
    }
  }
  const unsubscribe=client.onPvp(receive);
  const persist=()=>{if(g.hand?.level)draft.offer={kind:"skill",cards:g.hand.level};else if(g.hand?.chest)draft.offer={kind:"chest",cards:g.hand.chest};save();};
  window.addEventListener("pagehide",persist);window.addEventListener("beforeunload",persist);
  coop.update=dt=>{
    if(finished)return;
    nativeUpdate(dt);if(finished)return;
    if(!loaded&&coop.me&&client.online&&mine()?.preparing===false){
      loaded=true;localHp=g.hp;if(mine().x){g.player.x=mine().x;g.player.y=mine().y;}peer=native.opponent(opponent);
      target=baseSpawn("orc_warrior",1,false,{x:g.player.x+(me.team===0?180:-180),y:g.player.y});
      if(!target){abort("無法建立決鬥目標，請返回南門重新邀請。");return;}
      target.view.visible=false;target.damage=0;target.def={...target.def,id:"pvp_player",name:opponent.name,hp:1e12,boss:undefined,elite:undefined,undead:false,speed:0,exp:0,radius:18};resetTarget();
      if(snapshot?.startAt!==null&&snapshot&&clock()>=snapshot.startAt&&!duelComplete(draft)){abort("本場選卡配置遺失，請返回南門重新邀請。");return;}
      announce();if(!duelComplete(draft))next();else{native.close();g.state=started?"playing":"partywait";render();}
    }
    if(peer){peer.update(dt);if(target){target.x=peer.x;target.y=peer.y;target.view.visible=false;}}
    if(!active()){g.releaseKeys();if(g.mouse)g.mouse.path=null;}
    else{
      const own=mine();if(own.controlUntil>clock()){g.releaseKeys();g.movePath=null;g.mouse?.release?.();}
      if(own.slowUntil>clock())g.addBuff("slow",.5,.15);
      const healing=Math.max(0,g.hp-localHp);if(healing>.01){g.hp=localHp;client.sendPvp({t:"duelHeal",seq:++seq,amount:healing});}
      localHp=g.hp;
    }
    const now=performance.now();
    if(loaded&&now-lastFrame>=50){lastFrame=now;client.sendPvp({t:"duelFrame",x:g.player.x,y:g.player.y,f:native.facing(),ward:{shield:g.bastion&&g.bastion.hp>0?{id:shieldId,hp:g.bastion.hp}:null,immune:g.buffValue("immune")>0,flee:Math.max(0,Math.min(.5,1-(1-(g.stats.flee??0))*(1-g.buffValue("flee")))),armor:Math.max(0,(g.stats.armor??0)+g.buffValue("armor")),reduction:Math.max(0,Math.min(.75,(g.stats.damageReduction??0)+g.buffValue("reduction")+g.buffValue("soulWard")+g.buffValue("advancedWard")+g.buffValue("brace")))}});}
    if(loaded&&!started&&now-lastBuild>=1000){lastBuild=now;announce();}
    g.closeAt=g.lootUntil=-1;render();
  };
  function abort(message){if(finished)return;finished=true;g.state="over";native.close();onAbort(message);}
  function destroy(){finished=true;window.removeEventListener("pagehide",persist);window.removeEventListener("beforeunload",persist);unsubscribe?.();peer?.destroy();panel.remove();g.hurtPlayer=hurt;}
  return g.pvp;
}
