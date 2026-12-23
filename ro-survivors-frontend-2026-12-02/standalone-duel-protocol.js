export const DUEL_UI_ENABLED=false;
export const DUEL_CAPABILITY="pvp-duel-v1";
export const DUEL_PICKS=20;
export const DUEL_SECONDS=180;
export const DUEL_DRAFT_KEY="ro-survivors.duel-draft.v1";
export const isDuel=room=>room?.mode==="pvp"&&room.pvpRules==="duel";
export const duelComplete=p=>p?.skills===DUEL_PICKS&&p?.chests===DUEL_PICKS;
export const duelNumber=(n,max=1e9)=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=max;
export function validDuelCast(row){
  if(!Array.isArray(row)||row.length!==3||typeof row[0]!=="string"||!/^[a-z][a-z0-9_@]{0,63}$/.test(row[0])||!duelNumber(row[1],1000)||row[1]<1)return false;
  const shot=row[2];
  if(shot===null)return true;
  if(!shot||typeof shot!=="object"||Array.isArray(shot))return false;
  if("e"in shot)return Array.isArray(shot.e)&&shot.e.length<=12&&shot.e.every(id=>Number.isSafeInteger(id)&&id>0);
  return duelNumber(shot.r,30000)&&(!("x"in shot)||duelNumber(shot.x,30000)&&duelNumber(shot.y,30000));
}
export function duelDamage(raw,defender,magic=false){
  if(raw<=0||defender.immune)return 0;
  return Math.min(defender.mhp*.15,Math.max(1,raw*.2-(defender.armor??0))*(1-Math.min(.75,defender.reduction??0))*(magic?1-(defender.magicResist??0):1));
}
