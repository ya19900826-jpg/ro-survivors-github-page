import {createGuildWar} from "../../server/guild-war.mjs";
import {createWarCombat} from "../../server/guild-war-combat.mjs";

// For clock, ledger and persistence tests only. Supply fixed *resolved* blows
// directly to the ledger, never via a client message or production option.
export function createLedger(options={},live=false){
  let world,fixed=false;
  const arena=createGuildWar({...options,combatFactory(context){
    world=context;
    const combat=createWarCombat(context);
    return {...combat,
      defend:(p,n,at,from)=>fixed?n:combat.defend(p,n,at,from),
      sustain:live?combat.sustain:()=>{},
      step:live?combat.step:()=>{},
    };
  }});
  arena.blow=(id,hits)=>{
    const p=world.players.get(id);
    if(!p?.ready||p.offline||!p.hp)return;
    fixed=true;
    try{
      for(const [target,amount,epoch] of hits){
        if(target===0&&epoch!==arena.epoch)continue;
        if(target>0&&world.players.get(target)?.life!==epoch)continue;
        world.strike(p,target,amount,options.now());
      }
    }finally{fixed=false;}
  };
  arena.resolve=(id,{hits,...frame})=>{
    const p=world.players.get(id);
    if(!p||frame.seq<=p.seq||frame.life!==p.life)return;
    arena.control(id,frame);
    if(hits&&frame.seq===p.seq)arena.blow(id,hits);
  };
  return arena;
}
