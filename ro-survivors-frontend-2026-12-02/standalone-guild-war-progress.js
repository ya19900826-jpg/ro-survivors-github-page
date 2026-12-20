import {warXpNext,guaranteedChests,chestLimit} from "./standalone-guild-war-rules.js";
import {chestHand,addChest,levelHand,addLevel} from "./standalone-guild-war-rolls.js";

// Personal and shared XP are awarded on the server. Only the owner receives
// seed, picks and progress, including on a resumed connection.
export function warProgress(game,session,native,send){
  const {kit,training,deity}=session.progress;
  let base=session.level,bonus=session.progress.bonus,personalXP=session.progress.personalXP;
  const owned={},levels={};
  let trained=0;
  const choose=game.choose.bind(game),setDeity=game.setSkillDeity.bind(game);
  // Elemental infusion can rename the local basic weapon. Its server identity
  // remains the attack on the issued weapon, including in the upgrade log.
  const issued=id=>id===game.basicAttack?kit[0]:id;
  const local=id=>id===kit[0]?game.basicAttack??id:id;
  const hand=()=>levelHand(session.rollSeed,trained,kit,levels);
  const display=card=>({...card,id:local(card.id)});
  game.rollChoices=()=>hand().map(display);
  game.choose=card=>{
    const options=hand(),choice=options.findIndex(c=>c.id===issued(card.id));
    if(choice<0)return;
    const index=trained++;
    addLevel(levels,options[choice]);
    training.push(choice);
    send({t:"upgrade",index,choice});
    choose(display(options[choice]));
  };
  game.setSkillDeity=id=>{send({t:"upgrade",deity:issued(id)});setDeity(id);};
  let history=session.picks,offer=null,pending=null;
  const gems=new Set(),food=new Set();
  let gemRetryAt=0,nextBatch=0,pickRetryAt=0;
  const chestCost=game.chestCost.bind(game);
  const open=game.tryOpenChest.bind(game);
  const select=game.chooseChest.bind(game);
  const show=game.events.onChest;
  const collect=game.collect.bind(game);
  const drop=game.dropPickup.bind(game);

  // Associate the base gem with its confirmed kill. Extra gems and XP
  // modifiers aid the collector without counting the same kill twice.
  let source=null;
  game.dropGem=(x,y,value)=>{
    const id=source;
    if(!id)return;
    source=null;
    // Keep the pickup list bounded without losing the IDs of merged gems.
    if(game.pickups.length>500){
      let pile,distance=Infinity;
      for(const p of game.pickups){
        if(!p.warGems||p.dead)continue;
        const d=(p.x-x)**2+(p.y-y)**2;
        if(d<distance){pile=p;distance=d;}
      }
      if(pile){
        pile.value+=value;
        if(id)pile.warGems.push(id);
        return;
      }
    }
    drop(value<=2?"gem_blue":value<=10?"gem_yellow":"gem_red",x,y,value);
    game.pickups.at(-1).warGems=id?[id]:[];
  };
  game.collect=(pickup,...rest)=>{
    for(const id of pickup.warGems??[])gems.add(id);
    if(pickup.warFood){
      food.add(pickup.warFood);pickup.dead=true;
      return;
    }
    return collect(pickup,...rest);
  };
  function reward(enemy,event){
    source=event.id;
    try{
      native.rewardMonster(game,enemy,()=>{
        if(event.food){
          drop("meat",enemy.x-14,enemy.y+4,0);
          game.pickups.at(-1).warFood=event.id;
        }
        if(!event.chest)return;
        drop("chest",enemy.x,enemy.y+6,0);
        game.pickups.at(-1).warBox=event.id;
      });
    }finally{source=null;}
  }
  function levelUp(initial=false){
    const target=base+bonus,delta=target-game.level;
    if(delta<=0)return;
    game.level=target;
    game.pendingLevelUps+=delta;
    // Catch-up grants every skill choice, but never heals by rejoining.
    if(initial)game.recomputeStats();
    else game.leveledUp(delta);
  }
  game.gainExp=()=>{};
  function personal(progress){
    bonus=progress.bonus;personalXP=progress.personalXP;
    levelUp();
  }
  function sync(state,initial=false){
    if(state.level<base)return;
    base=state.level;
    game.exp=state.exp;
    game.expNext=warXpNext(base);
    levelUp(initial);
  }
  sync(session,true);
  for(const pick of training){
    const card=hand()[pick];
    if(!card)break;
    addLevel(levels,card);trained++;
    game.weapons.find(w=>w.id===local(card.id))?.applyUpgrade(card.upgrade);
    game.pendingLevelUps--;
  }
  if(deity)setDeity(local(deity));

  // Roll n always uses the same seat seed, starting kit and previous choices.
  // Replay accepted indices in order. Neither leaving an open hand nor
  // re-entering with a different combat RNG state can generate new cards.
  game.rollChest=()=>chestHand(session.rollSeed,game.chestsOpened,session.rollKit,owned);
  game.chestCost=()=>game.chestsOpened<guaranteedChests(base)?0:chestCost();
  game.tryOpenChest=chest=>{
    if(game.chestsOpened<guaranteedChests(base)||game.chestsOpened>=chestLimit(base)||
       !chest.warBox||pending||offer)return;
    open(chest);
  };
  function settle(index,choice){
    if(!offer||offer.index!==index||!offer.cards[choice])return;
    const card=offer.cards[choice];
    history[index]=choice;
    pending=offer=null;
    addChest(owned,card);
    select(card);
  }
  function submit(){
    pickRetryAt=performance.now()+1500;
    send(pending);
  }
  game.events.onChest=(cards,cost)=>{
    const index=game.chestsOpened-1;
    offer={index,cards};
    if(history[index]!==undefined)return settle(index,history[index]);
    show(cards,cost);
  };
  game.chooseChest=card=>{
    if(!offer||pending)return;
    const choice=offer.cards.indexOf(card);
    if(choice<0)return;
    pending={t:"chest",index:offer.index,choice,box:game.openingChest?.warBox};
    submit();
  };
  function receive(packet){
    if(packet.t==="chest"){
      if(pending)settle(packet.index,packet.choice);
      return true;
    }
    if(packet.t==="gems"){
      personal(packet);
      for(const id of packet.ids)gems.delete(id);
      for(const id of packet.food??[])food.delete(id);
      gemRetryAt=0;
      return true;
    }
    return false;
  }
  function reconnect(next){
    history=next.picks;
    personal(next.progress);
    for(let index=next.progress.training.length;index<training.length;index++)
      send({t:"upgrade",index,choice:training[index]});
    const god=game.runItems?.slots.get("skill")?.item;
    if(god&&!next.progress.deity)send({t:"upgrade",deity:issued(god)});
    gemRetryAt=nextBatch=0;
    if(pending){
      if(history[pending.index]!==undefined)settle(pending.index,history[pending.index]);
      else submit();
    }
  }
  function update(){
    if(game.guildWar.waiting)return;
    const now=performance.now();
    if(pending&&now>=pickRetryAt)submit();
    if((gems.size||food.size)&&now>=nextBatch&&now>=gemRetryAt){
      nextBatch=now+100;
      gemRetryAt=now+1500;
      send({t:"gems",ids:[...gems].slice(0,64),...food.size?{food:[...food].slice(0,64)}:{}});
    }
    if(game.player.dead||game.state!=="playing"||offer)return;
    if(game.pendingLevelUps>0)game.openLevelUp();
    else if(game.chestsOpened<guaranteedChests(base)){
      // A virtual chest never consumes a nearby physical drop or any Zeny.
      open({kind:"chest",guaranteed:true});
    }
  }
  return {sync,reward,receive,update,reconnect,
    get base(){return base;},get bonus(){return bonus;},get personalXP(){return personalXP;},
    get floor(){return guaranteedChests(base);},get limit(){return chestLimit(base);}};
}
