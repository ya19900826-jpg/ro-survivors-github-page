// Runs against the actual game classes in a browser. It observes HP, movement and
// native combat methods. Damage observers forward to the unchanged native implementation.
export async function auditAdvancedSkills(api, expected) {
  const report={routes:[],failures:[],checks:0,uniqueSkills:[],environment:'native game combat'};
  const close=(a,b,message,tolerance=1e-6)=>{if(Math.abs(a-b)>tolerance)throw Error(message+': '+a+' != '+b);};
  const require=(condition,message)=>{if(!condition)throw Error(message);};
  const routes=['knight','crusader','wizard','sage','hunter','bard','priest','monk','assassin','rogue','blacksmith','alchemist']
    .flatMap(job=>(job==='bard'?['m','f']:['m']).map(gender=>({job,gender})));
  const catalog=routes.flatMap(route=>api.skills(api.hero(route)));
  const actualIds=[...new Set(catalog.map(skill=>skill.id))].sort();
  require(actualIds.length===73&&catalog.length===78,'Expected all 73 skills / 78 route slots');
  require(JSON.stringify(actualIds)===JSON.stringify(Object.keys(expected).sort()),'Audit fixture must cover the complete skill catalog');
  report.uniqueSkills=actualIds;
  for(const route of routes) {
    const hero=api.hero(route),game=await api.start(hero),origin={x:game.player.x,y:game.player.y};
    const nativeDamage=game.damageEnemy,nativeSpawn=game.spawn;
    game.spawn=()=>{};game.walk=null;game.mvpUntil=1e9;game.nextEnvCheck=1e9;game.incenseNote=null;
    game.bounds={x0:origin.x-3000,x1:origin.x+3000,y0:origin.y-3000,y1:origin.y+3000};
    const routeReport={job:hero.advancedJob,name:api.jobName(hero),gender:route.gender,skills:[]};
    report.routes.push(routeReport);
    let hits=[],weapon,mobs;
    game.damageEnemy=function(enemy,damage,status){
      const before=enemy.hp;const value=nativeDamage.call(this,enemy,damage,status);
      hits.push({enemy,src:status.src,part:status.part??null,raw:damage,lost:before-enemy.hp,time:this.time});return value;
    };
    const neutral=()=>{
      Object.assign(game.stats,{maxHp:10000,damageMult:1,haste:0,castHaste:0,speedMult:1,
        areaMult:1,areaBase:0,areaRun:0,areaSkillDmg:0,hybridDmg:0,
        powerMelee:1,powerRanged:1,powerMagic:1,powerHybrid:1,
        skillMelee:1,skillRanged:1,skillMagic:1,skillHybrid:1,
        critChance:0,critMult:1.6,flee:0,armor:0,def:0,damageReduction:0,
        regen:0,regenStill:0,regenMoving:0,regen5:0,lifesteal:0,
        bossEliteMult:1,bossUndeadMult:1,lowHpDamage:0,doubleChance:0,
        stunChance:0,petrifyChance:0,critStun:0,poisonDmg:0,poisonTime:0,
        poisonFast:0,poisonIntX:1,poisonVuln:0,poisonSlow:0,dotDmg:0});
      game.stats.ext={};game.god=false;game.hp=5000;game.pickShieldUntil=0;
    };
    const make=(dx,dy,boss=false)=>{
      const enemy=game.spawnEnemy('poring',1,false,{x:origin.x+dx,y:origin.y+dy});
      enemy.def={...enemy.def,boss:boss?'mvp':undefined,speed:0,damage:0};
      enemy.damage=1000;enemy.hp=enemy.maxHp=1e9;enemy.hiddenUntil=0;return enemy;
    };
    const reset=(id,mastery=0,bossPrimary=false)=>{
      for(const w of game.weapons)w.destroy(game);game.weapons=[];game.slots=[];
      game.buffs.clear();game.scheduled.length=0;game.dueNow.length=0;game.hiddenUntil=0;game.pendingReveal=undefined;
      for(const enemy of game.enemies){enemy.setState('dead');enemy.removed=true;}
      game.updateEnemies(0,0);game.time=100;game.state='playing';game.closeAt=-1;game.lootUntil=-1;
      game.keys.clear();game.touchMove={x:0,y:0};game.movePath=null;game.deterministic=false;
      game.player.x=origin.x;game.player.y=origin.y;
      const skill=api.skills(hero).find(skill=>skill.id===id);
      game.loadout=api.loadout({...hero,spec:skill.branch,secondarySpec:(skill.branch+1)%3,
        talents:mastery?{[id+'.mastery']:mastery}:{}});
      game.recomputeStats();neutral();
      game.addWeapon(id);weapon=game.weapons.find(w=>w.id===id);weapon.timer=Infinity;
      mobs={primary:make(80,0,bossPrimary),secondary:make(100,18),boss:make(120,-18,true),
        far:make(450,0),side:make(80,350)};
      game.rebuildGrid();hits=[];return {weapon,mobs,skill};
    };
    const advance=(seconds,holdTargets=false)=>{
      const positions=holdTargets?Object.values(mobs).map(enemy=>({enemy,x:enemy.x,y:enemy.y})):[];
      const until=game.time+seconds;
      while(game.time<until-1e-8){for(const {enemy,x,y} of positions){enemy.x=x;enemy.y=y;enemy.kx=enemy.ky=0;}game.pendingLevelUps=0;game.step(Math.min(.05,until-game.time));
        require(game.state==='playing','Audit arena unexpectedly stopped: '+game.state);}
    };
    const roll=(predicate,index=0)=>{
      for(let seed=0;seed<10000;seed++){
        api.seed(seed);let value;for(let i=0;i<=index;i++)value=api.random();
        if(predicate(value)){api.seed(seed);return;}
      }
      throw Error('Could not select deterministic native RNG');
    };
    const probe=(enemy=mobs.far,critical=false)=>{
      game.stats.critChance=critical?1:0;api.seed(12345);
      const hp=enemy.hp;game.hitElem.set('audit_probe','neutral');
      game.damageEnemy(enemy,10000,{src:'audit_probe'});game.stats.critChance=0;return hp-enemy.hp;
    };
    const hurt=(enemy=mobs.primary)=>{
      game.hp=10000;api.seed(12345);game.hurtPlayer(1000,enemy);return 10000-game.hp;
    };
    const moved=()=>{
      const x=game.player.x,y=game.player.y;game.keys.add('d');advance(.05);game.keys.clear();
      const distance=Math.hypot(game.player.x-x,game.player.y-y);
      game.player.x=origin.x;game.player.y=origin.y;return distance;
    };
    const enemyMoved=enemy=>{
      enemy.x=origin.x+300;enemy.y=origin.y;enemy.kx=enemy.ky=0;
      enemy.def={...enemy.def,speed:100,damage:0};enemy.setState('move');
      const x=enemy.x;game.updateEnemies(.05,50);return x-enemy.x;
    };
    const direct=(id,enemy)=>hits.filter(hit=>hit.src===id&&hit.enemy===enemy&&!hit.part);
    for(const skill of api.skills(hero)) {
      const id=skill.id,spec=expected[id],entry={id,name:skill.name[1],branch:api.branchName(hero,skill.branch),layer:skill.row+1,checks:[]};routeReport.skills.push(entry);
      const check=(name,fn)=>{
        try{const evidence=fn();entry.checks.push({name,passed:true,...(evidence?{evidence}:{})});}
        catch(error){const failure={job:hero.advancedJob,id,name,error:error.message};
          entry.checks.push({name,passed:false,error:error.message,...(error.evidence?{evidence:error.evidence}:{})});report.failures.push(failure);}
        report.checks++;
      };
      check('原生自動施放、詠唱與冷卻',()=>{
        reset(id);weapon.timer=0;const start=game.time;
        close(weapon.finalCooldown(game),spec.cd,'Base cooldown');
        weapon.update(.001,game);
        if(spec.cast){require(weapon.casting,'Casting phase missing');require(!hits.length,'Hit happened before casting');}
        for(let i=0;weapon.casts<1&&i<100;i++){game.time+=.02;weapon.update(.02,game);}
        require(weapon.casts===1,'Native auto-cast did not complete');
        require(game.time-start<2,'Auto-cast stalled');
        const casts=weapon.casts;weapon.update(Math.max(0,weapon.timer-.001),game);
        require(weapon.casts===casts,'Skill cast again before cooldown elapsed');
        return {casts,castSeconds:game.time-start,cooldown:weapon.cdTotal};
      });
      check('沒有目標／超出範圍／遮蔽物時的施放條件',()=>{
        reset(id);for(const enemy of Object.values(mobs))enemy.setState('dead');game.rebuildGrid();
        require(weapon.fire(game)===!!spec.noEnemy,'Wrong behavior without enemies');
        reset(id);for(const enemy of Object.values(mobs)){enemy.x=origin.x+2000;enemy.y=origin.y;}
        game.rebuildGrid();require(weapon.fire(game)===!!spec.noEnemy,'Wrong range gate');
        reset(id);game.walk={lineClear:()=>false};
        try{require(weapon.fire(game)===!!spec.noEnemy,'Cast through an opaque obstacle');}
        finally{game.walk=null;}
      });
      check('遠端視覺不造成傷害、治療或增益',()=>{
        reset(id);const before=game.hp,enemyHp=Object.values(mobs).map(m=>m.hp),aim=weapon.aim(game);
        require(aim,'Missing visual aim');require(weapon.fire(game,aim,true),'Visual cast failed');
        advance(2.1);
        close(game.hp,before,'Visual changed caster HP');require(!game.buffs.size,'Visual granted a buff');
        Object.values(mobs).forEach((enemy,i)=>close(enemy.hp,enemyHp[i],'Visual damaged an enemy'));
        require(!mobs.primary.stopped(game.time)&&!mobs.primary.poisons.size,'Visual applied a status');
      });
      if(spec.base) {
        const base=(spec.base+500*(spec.damagePerHp??0))*weapon.dmgScale;
        check('實際扣血、連擊次數、間隔與範圍',()=>{
          reset(id);if(spec.tarot){roll(value=>value<1/3);}
          const at=game.time;
          require(weapon.fire(game),'Attack did not fire');
          advance((spec.delay??0)+(spec.count-1)*spec.interval+.08,spec.knock&&spec.count>1);
          const events=direct(id,mobs.primary);
          require(events.length===spec.count,'Wrong primary hit count: '+events.length);
          for(const [i,event] of events.entries()){
            let factor=i===spec.count-1&&spec.finisher?spec.finisher:spec.primaryFactor??1;
            if(spec.acid&&i>0)factor=.32;
            if(spec.tarot)factor=1.35;
            close(event.raw,base*factor,'Wrong primary damage');require(event.lost>0,'HP did not decrease');
            close(event.time-at,(spec.delay??0)+i*spec.interval,'Wrong hit timing',.052);
          }
          const secondary=direct(id,mobs.secondary);
          require(secondary.length===(spec.single?0:spec.count),'Wrong secondary hit count');
          if(!spec.single&&!spec.tarot&&!spec.acid){
            close(secondary[0].raw,base*(spec.splash??1),'Wrong splash damage');
          }
          require(!direct(id,mobs.side).length,'Hit an enemy outside the area');
          require(direct(id,mobs.far).length===(spec.line?1:0),'Wrong distant target behavior');
          if(spec.damagePerHp)close(game.hp,4500,'Wrong HP cost');
          return {primaryHits:events.length,primaryHpLost:events.reduce((sum,e)=>sum+e.lost,0),secondaryHits:secondary.length};
        });
        check('天賦與遠征升級會實際強化傷害及冷卻',()=>{
          reset(id);if(spec.tarot)roll(value=>value<1/3);require(weapon.fire(game),'Base cast failed');
          if(spec.delay)advance(spec.delay+.01);const before=direct(id,mobs.primary)[0].raw;
          reset(id,5);if(spec.tarot)roll(value=>value<1/3);require(weapon.fire(game),'Mastered cast failed');
          if(spec.delay)advance(spec.delay+.01);const mastered=direct(id,mobs.primary)[0].raw;
          close(mastered,before*1.4,'Mastery damage did not increase by 40%');
          close(weapon.finalCooldown(game),spec.cd/1.15,'Mastery cooldown bonus did not apply');
          reset(id);weapon.applyUpgrade({aspect:'dmg',amount:.25,rarity:1});if(spec.tarot)roll(value=>value<1/3);
          require(weapon.fire(game),'Upgraded cast failed');if(spec.delay)advance(spec.delay+.01);
          require(direct(id,mobs.primary)[0].raw>before,'Expedition upgrade did not increase damage');
          return {before,mastered};
        });
        if(skill.radius||spec.line)check('範圍強化會實際命中原本範圍外的敵人',()=>{
          const position=()=>{
            if(spec.line){mobs.secondary.x=origin.x+100;mobs.secondary.y=origin.y+60;}
            else{mobs.secondary.x=origin.x+(spec.self?0:80)+skill.radius*1.1;mobs.secondary.y=origin.y;}
            game.rebuildGrid();
          };
          reset(id);position();if(spec.tarot)roll(value=>value<1/3);require(weapon.fire(game),'Base area cast failed');
          if(spec.delay)advance(spec.delay+.01);require(!direct(id,mobs.secondary).length,'Area boundary fixture was already inside');
          reset(id);position();weapon.applyUpgrade({aspect:'area',amount:.5,rarity:1});
          if(spec.tarot)roll(value=>value<1/3);require(weapon.fire(game),'Area upgrade cast failed');
          if(spec.delay)advance(spec.delay+.01);require(direct(id,mobs.secondary).length>0,'Area upgrade did not reach a new enemy');
        });
        check('首領傷害與控場抗性',()=>{
          reset(id,0,true);if(spec.tarot)roll(value=>value<1/3);
          require(weapon.fire(game),'Boss cast failed');advance((spec.delay??0)+(spec.count-1)*spec.interval+.08);
          const events=direct(id,mobs.primary);require(events.length===spec.count,'Boss was not hit');
          let factor=spec.bossFactor??spec.primaryFactor??1;if(spec.acid)factor=1.5;if(spec.tarot)factor=1.35;
          close(events[0].raw,base*factor,'Boss damage modifier');
          require(!mobs.primary.stopped(game.time),'Boss was stunned or frozen');
          require(mobs.primary.blindUntil<=game.time,'Boss was blinded');
          if(spec.knock)close(mobs.primary.kx,0,'Boss was knocked back');
          return {hits:events.length,firstDamage:events[0].raw};
        });
        if(spec.field)check('地面範圍固定且離開範圍後不再命中',()=>{
          reset(id);require(weapon.fire(game),'Field cast failed');
          if(spec.delay)advance(spec.delay+.01);
          const first=direct(id,mobs.primary).length;
          mobs.primary.x=origin.x+1500;game.rebuildGrid();
          advance((spec.count-1)*spec.interval+.15);
          require(direct(id,mobs.primary).length===first,'Field followed a target outside its area');
        });
        if(spec.stun||spec.freeze||spec.primaryStun)check('暈眩／凍結實際阻止移動，結束後恢復',()=>{
          reset(id);require(weapon.fire(game),'Control cast failed');
          const statusSeconds=spec.stun??spec.freeze??spec.primaryStun;
          close(enemyMoved(mobs.primary),0,'Controlled enemy moved');
          game.time=Math.max(mobs.primary.stunUntil,mobs.primary.freezeUntil)+.01;
          require(enemyMoved(mobs.primary)>0,'Enemy did not move after control expired');
          return {duration:statusSeconds};
        });
        if(spec.slow)check('緩速實際降低移動速度並對首領縮短時間',()=>{
          reset(id);require(weapon.fire(game),'Slow cast failed');
          for(const enemy of [mobs.primary,mobs.boss]){enemy.stunUntil=enemy.freezeUntil=enemy.blindUntil=0;}
          const normalUntil=mobs.primary.slowUntil,bossUntil=mobs.boss.slowUntil;
          close(normalUntil-game.time,spec.slow,'Slow duration');
          if(!spec.single)close(bossUntil-game.time,spec.slow/2,'Boss slow duration');
          const slowed=enemyMoved(mobs.primary);mobs.primary.slowUntil=0;
          close(slowed/enemyMoved(mobs.primary),.5,'Slow did not halve actual movement',.002);
        });
        if(spec.blind)check('失明實際阻止近身攻擊',()=>{
          reset(id);require(weapon.fire(game),'Blind cast failed');
          mobs.primary.x=origin.x;mobs.primary.y=origin.y;mobs.primary.attackCd=0;
          mobs.primary.def={...mobs.primary.def,speed:0,damage:1000};game.hp=10000;
          game.updateEnemies(.01,10);close(game.hp,10000,'Blind enemy still attacked');
          game.time=mobs.primary.blindUntil+.01;mobs.primary.attackCd=0;
          game.updateEnemies(.01,10);require(game.hp<10000,'Enemy did not attack after blindness expired');
        });
        if(spec.knock)check('擊退實際推開敵人',()=>{
          reset(id);require(weapon.fire(game),'Knockback cast failed');if(spec.delay)advance(spec.delay+.01);
          const before=mobs.primary.x;game.updateEnemies(.05,50);
          require(mobs.primary.x>before,'Knockback did not move the enemy away');
          reset(id);mobs.primary.x=origin.x;mobs.primary.y=origin.y;game.rebuildGrid();
          require(weapon.fire(game),'Point-blank knockback cast failed');if(spec.delay)advance(spec.delay+.01);
          game.updateEnemies(.05,50);
          require(Math.hypot(mobs.primary.x-origin.x,mobs.primary.y-origin.y)>0,'Point-blank knockback had no direction');
        });
        if(spec.mark)check('易傷實際增加後續傷害並準時結束',()=>{
          reset(id);const base=probe(mobs.primary),bossBase=probe(mobs.boss);
          require(weapon.fire(game),'Mark cast failed');
          const marked=probe(mobs.primary),bossMarked=probe(mobs.boss);
          close(marked,base*(1+spec.mark),'Mark did not increase damage',2);
          close(bossMarked,bossBase*(1+spec.bossMark),'Boss mark damage',2);
          game.time+=spec.markSeconds+.01;close(probe(mobs.primary),base,'Mark persisted after expiry');
          return {base,marked,bossBase,bossMarked};
        });
        if(spec.weaken)check('弱化實際降低敵人造成的傷害並準時結束',()=>{
          reset(id);const before=hurt(),bossBefore=hurt(mobs.boss);require(weapon.fire(game),'Weaken cast failed');
          const after=hurt();close(after,before*(1-spec.weaken),'Enemy damage was not weakened',1);
          close(hurt(mobs.boss),bossBefore*(1-spec.weaken),'Boss damage was not weakened',1);
          game.time+=spec.weakenSeconds+.01;close(hurt(),before,'Weakness persisted after expiry');
          return {before,after};
        });
        if(spec.poison)check('中毒在範圍傷害結束後仍實際扣血，結束後停止',()=>{
          reset(id);require(weapon.fire(game),'Poison cast failed');advance((spec.count-1)*spec.interval+.08);
          const hp=mobs.primary.hp,number=direct(id,mobs.primary).length;advance(.55);
          require(direct(id,mobs.primary).length===number,'Unexpected additional direct hit');
          require(mobs.primary.hp<hp,'Poison did not tick HP');
          game.time=mobs.primary.poisonUntil+.01;const expired=mobs.primary.hp;advance(.55);
          close(mobs.primary.hp,expired,'Poison damaged after expiry');
        });
        if(spec.killHeal)check('擊殺才回復生命，未擊殺不回復',()=>{
          reset(id);require(weapon.fire(game),'Soul Drain cast failed');close(game.hp,5000,'Nonlethal Soul Drain healed');
          reset(id);mobs.primary.hp=mobs.secondary.hp=1;
          require(weapon.fire(game),'Lethal Soul Drain failed');close(game.hp,5600,'Two kills did not heal 6% max HP');
        });
      }
      if(spec.duration) {
        const e=spec.effects;
        check('增益持續時間及天賦延長',()=>{
          for(const rank of [0,5]){
            reset(id,rank);require(weapon.fire(game),'Buff did not cast');
            const buffs=[...game.buffs.values()].filter(buff=>buff.skill===id);
            require(buffs.length>0||e.stealth,'No timed effect');
            const until=e.stealth?game.hiddenUntil:buffs[0].until;
            close(until-game.time,spec.duration*(rank?1.5:1),'Wrong effect duration');
          }
        });
        if(e.damage)check('增傷實際提高扣血，結束後恢復',()=>{
          reset(id);const before=probe();require(weapon.fire(game),'Damage buff failed');
          const during=probe();close(during,before*(1+e.damage),'Damage buff had no correct effect',2);
          game.time+=spec.duration+.01;close(probe(),before,'Damage buff persisted');return {before,during};
        });
        if(e.haste)check('冷卻加速實際縮短技能冷卻，結束後恢復',()=>{
          reset(id);const test=api.weapons.advanced_spiral.create(),before=test.finalCooldown(game);
          require(weapon.fire(game),'Haste cast failed');const during=test.finalCooldown(game);
          close(during,before/(1+e.haste/100),'Haste did not reduce cooldown');
          game.time+=spec.duration+.01;close(test.finalCooldown(game),before,'Haste persisted');return {before,during};
        });
        if(e.castHaste)check('詠唱加速實際縮短詠唱，結束後恢復',()=>{
          reset(id);const test=api.weapons.advanced_gravity.create(),before=test.finalCastTime(game);
          require(weapon.fire(game),'Cast haste failed');const during=test.finalCastTime(game);
          require(during<before,'Casting speed did not increase');
          game.time+=spec.duration+.01;close(test.finalCastTime(game),before,'Cast haste persisted');return {before,during};
        });
        if(e.reduction||e.armor)check('減傷／護甲實際減少扣血，結束後恢復',()=>{
          reset(id);const before=hurt();require(weapon.fire(game),'Protection cast failed');
          const during=hurt();close(during,Math.round((1000-(e.armor??0))*(1-(e.reduction??0))),'Protection did not prevent expected damage');
          game.time+=spec.duration+.01;close(hurt(),before,'Protection persisted');return {before,during};
        });
        if(e.heal||e.regen)check('立即回復與持續回復會實際增加 HP',()=>{
          reset(id);require(weapon.fire(game),'Healing cast failed');
          close(game.hp,5000+(e.heal??0)*10000,'Immediate healing was wrong');
          const before=game.hp;if(e.regen){advance(1);close(game.hp-before,e.regen*10000,'Regeneration did not heal over one second',.01);}
          game.time=100+spec.duration+.01;const expired=game.hp;advance(.5);
          close(game.hp,expired,'Regeneration persisted after expiry');
        });
        if(e.speed)check('加速會實際增加移動距離，結束後恢復',()=>{
          reset(id);const before=moved();require(weapon.fire(game),'Speed cast failed');
          const during=moved();close(during/before,1+e.speed,'Wrong actual movement multiplier',.002);
          game.time+=spec.duration+.01;close(moved(),before,'Speed persisted',.01);return {before,during};
        });
        if(e.crit)check('暴擊率增益實際觸發暴擊，結束後恢復',()=>{
          reset(id);roll(value=>value<e.crit&&value>0,1);
          // Use the same random draw for a normal hit and the buffed hit.
          let chosen;for(let seed=0;seed<10000;seed++){api.seed(seed);api.random();const value=api.random();if(value<e.crit&&value>0){chosen=seed;break;}}
          const shot=()=>{api.seed(chosen);const hp=mobs.far.hp;game.damageEnemy(mobs.far,10000,{src:'audit_probe'});return hp-mobs.far.hp;};
          game.hitElem.set('audit_probe','neutral');const before=shot();require(weapon.fire(game),'Critical buff failed');
          const during=shot();require(during>before*1.5,'Crit chance did not produce a critical hit');
          game.time+=spec.duration+.01;close(shot(),before,'Critical buff persisted');return {before,during};
        });
        if(e.critDamage)check('暴擊傷害增益實際提高暴擊扣血',()=>{
          reset(id);const before=probe(mobs.far,true);require(weapon.fire(game),'Critical damage buff failed');
          const during=probe(mobs.far,true);close(during,before*(1.6+e.critDamage)/1.6,'Wrong critical damage modifier',2);
          game.time+=spec.duration+.01;close(probe(mobs.far,true),before,'Critical damage bonus persisted');
        });
        if(e.reflect)check('反射會實際扣敵人 HP，結束後停止',()=>{
          reset(id);require(weapon.fire(game),'Reflection cast failed');const enemyHp=mobs.primary.hp;
          hurt();const reflected=direct(id,mobs.primary);require(reflected.length===1,'Reflection did not fire once');
          close(reflected[0].raw,1000*e.reflect,'Wrong reflection ratio');require(mobs.primary.hp<enemyHp,'Reflection did not damage attacker');
          game.time+=spec.duration+.01;hits=[];hurt();require(!direct(id,mobs.primary).length,'Reflection persisted after expiry');
        });
        if(e.block||e.dodge)check('防禦機率實際阻止扣血，未觸發與到期後仍會受傷',()=>{
          reset(id);require(weapon.fire(game),'Defensive chance cast failed');
          const chance=e.block??e.dodge;
          const receive=success=>{game.hp=10000;let seed;
            for(let i=0;i<10000;i++){api.seed(i);const a=api.random(),b=api.random();if([a,b].every(n=>success?n<chance:n>=chance)){seed=i;break;}}
            api.seed(seed);game.hurtPlayer(1000,mobs.primary);return 10000-game.hp;};
          close(receive(true),0,'Defense success still lost HP');close(receive(false),1000,'Defense failure did not lose normal HP');
          game.time+=spec.duration+.01;close(receive(true),1000,'Defense chance persisted after expiry');
        });
        if(e.stealth)check('隱身實際阻止敵人接觸攻擊，結束後恢復',()=>{
          reset(id);require(weapon.fire(game),'Stealth cast failed');
          mobs.primary.x=origin.x;mobs.primary.y=origin.y;mobs.primary.attackCd=0;
          mobs.primary.def={...mobs.primary.def,speed:0,damage:1000};game.hp=10000;
          game.updateEnemies(.01,10);close(game.hp,10000,'Hidden player was attacked');
          game.time+=spec.duration+.01;mobs.primary.attackCd=0;game.updateEnemies(.01,10);
          require(game.hp<10000,'Enemy did not resume attacking after hiding ended');
        });
      }
      if(id==='advanced_overthrust_max') {
        const prepareForge=()=>{
          reset(id);
          game.loadout=api.loadout({...hero,spec:1,secondarySpec:2,talents:{
            'blacksmith.1.s1':1,'blacksmith.1.s1b1':3,'blacksmith.1.s1b2':3,
            'blacksmith.1.s1b3':2,'blacksmith.1.s1bf':1,
            'advanced_shatter.mastery':1,'advanced_overthrust_max.mastery':5,
          }});
          game.recomputeStats();
          game.stats.critMult=1; // The right path also grants crit. Isolate its damage bonus.
          game.addWeapon('weapon_perfection');game.addWeapon('advanced_shatter');
          return game.weapons.find(w=>w.id==='weapon_perfection');
        };
        const cast=w=>{
          // fire() alone skips the on-cast talents, including War Forge.
          w.timer=0;w.update(.001,game);
          require(w.casts===1,'Could not auto-cast '+w.id);
        };
        const active=skill=>game.activeBuffs().find(buff=>buff.skill===skill);
        const left=skill=>active(skill)?.left??0;
        check('無視體型攻擊的主效果持續 14 秒，右側天賦在第 8 秒獨立結束',()=>{
          const wp=prepareForge(),before=probe();
          cast(wp);
          close(left(wp.id),14,'Right path shortened Weapon Perfection');
          const tooltip=active(wp.id).text;
          require(tooltip.includes('12%')&&tooltip.includes('15%'),'Missing main or talent damage in tooltip');
          close(game.buffValue('crit'),.06,'Missing right path crit');
          close(game.buffValue('speed'),.08,'Missing right path speed');
          close(probe(),before*1.15,'Wrong War Forge damage',2);
          game.time+=8;
          close(game.buffValue('crit'),0,'Crit persisted');
          close(game.buffValue('speed'),0,'Speed persisted');
          close(left(wp.id),6,'Base timer disappeared with War Forge');
          require(!active(wp.id).text.includes('15%'),'Expired War Forge still shown in tooltip');
          close(probe(),before*1.12,'War Forge removed base damage',2);
          game.time+=6;
          close(left(wp.id),0,'Base timer persisted');
          close(probe(),before,'Base damage persisted');
        });
        check('無視體型攻擊與凶砍最大值的延長各自生效，不受施放順序或野蠻凶砍影響',()=>{
          for(const maxFirst of [true,false]){
            const wp=prepareForge(),before=probe();
            wp.applyUpgrade({aspect:'duration',amount:.25,rarity:0});
            for(const w of maxFirst?[weapon,wp]:[wp,weapon])cast(w);
            cast(game.weapons.find(w=>w.id==='advanced_shatter'));
            close(left(wp.id),17.5,'Wrong upgraded Weapon Perfection timer');
            close(left(id),10.5,'Wrong mastered Maximum Overthrust timer');
            close(probe(),before*1.3,'Wrong overlapping damage',2);
            game.time+=8;
            close(left(wp.id),9.5,'Upgrade lost after War Forge');
            close(left(id),2.5,'Mastery lost after War Forge');
            close(probe(),before*1.3,'Maximum Overthrust ended early',2);
            game.time+=2.5;
            close(left(id),0,'Mastery persisted');
            close(probe(),before*1.12,'Weapon Perfection lost after Maximum Overthrust',2);
            game.time+=7;
            close(left(wp.id),0,'Upgrade persisted');
            close(probe(),before,'Damage persisted after all effects expired');
          }
        });
      }
      if(id==='advanced_katar_mastery') {
        const deadly='advanced_deadly_poison',enchant='enchant_poison',cloak='cloaking';
        // One mastery point extends both advanced timers by 10%. Use only two
        // specializations at once and include the on-cast talents of each branch.
        const duration={[id]:8.8,[deadly]:6.6,[enchant]:12,[cloak]:6};
        for(const [a,b] of [[id,deadly],[id,cloak],[id,enchant],[deadly,cloak],[enchant,cloak]]) {
          check(`${api.weapons[a].name}與${api.weapons[b].name}依各自時間結束，施放順序不影響傷害`,()=>{
            const pair=[a,b],spec=pair.includes(id)?0:1,secondarySpec=pair.includes(cloak)?2:1;
            const talents={};
            for(const branch of [spec,secondarySpec]){
              const prefix='assassin.'+branch+'.';
              for(let i=0;i<4;i++)talents[prefix+'p'+i]=5;
              if(branch!==0)Object.assign(talents,{[prefix+'s1']:1,[prefix+'s1b1']:3,
                [prefix+'s1b2']:3,[prefix+'s1b3']:2,[prefix+'s1bf']:1});
            }
            for(const skill of pair)if(skill.startsWith('advanced_'))talents[skill+'.mastery']=1;
            for(const order of [pair,[b,a]]){
              reset(id);
              game.loadout=api.loadout({...hero,spec,secondarySpec,talents});
              game.recomputeStats();
              game.stats.critMult=1;
              const before=probe(),start=game.time;
              for(const skill of order)require(api.weapons[skill].create().release(game),'Cast failed '+skill);
              for(const time of [0,4,6,6.6,8,8.8,12]){
                game.time=start+time;
                const active=skill=>pair.includes(skill)&&time<duration[skill];
                const poisonTalent=active(enchant)&&time<8,hidden=active(cloak)&&time<4;
                const damage=Math.max(hidden ? .35 : 0, active(deadly) ? .30 : 0,
                  active(cloak) ? .20 : 0, active(id) ? .12 : 0, poisonTalent ? .06 : 0);
                const crit=Math.max(active(id) ? .08 : 0, poisonTalent ? .06 : 0, active(cloak) ? .04 : 0);
                const speed=hidden ? .20 : (active(cloak)||poisonTalent) ? .12 : 0;
                const where=order.join(' -> ')+' at '+time+'s';
                close(probe(),before*(1+damage),'Damage '+where,2);
                close(game.buffValue('crit'),crit,'Crit '+where);
                close(game.buffValue('speed'),speed,'Speed '+where);
                close(game.buffValue(enchant),active(enchant)?1:0,'Poison on hit '+where);
                const hud=game.activeBuffs();
                for(const skill of pair){
                  const icons=hud.filter(buff=>buff.skill===skill);
                  require(icons.length===(active(skill)?1:0),'Wrong icons for '+skill+' '+where);
                  if(icons.length)close(icons[0].left,duration[skill]-time,'Timer '+skill+' '+where);
                }
                if(active(deadly)&&hidden)require(hud.find(buff=>buff.skill===deadly).text.includes('35%'),
                  'Tooltip must show the stronger Cloaking bonus');
              }
            }
          });
        }
        check('偽裝續接期間保留拳刃爆擊，現身加成結束後恢復拳刃爆擊',()=>{
          reset(id,5);
          game.stats.ext.cloakCrit=.30;
          const cloakSkill=api.weapons[cloak].create();
          require(weapon.release(game)&&cloakSkill.release(game),'Katar or Cloaking failed');
          advance(2,true);
          require(cloakSkill.release(game),'Cloaking refresh failed');
          advance(2.1,true);
          close(game.buffValue('crit'),.08,'Crit triggered before reveal');
          advance(2,true);
          close(game.buffValue('crit'),.30,'Missing reveal crit');
          advance(2,true);
          close(game.buffValue('crit'),.08,'Katar crit lost after reveal bonus');
        });
      }
      if(spec.lowHp||spec.minHp)check('HP 觸發門檻',()=>{
        reset(id);game.hp=(spec.lowHp??spec.minHp)*10000;
        require(!weapon.fire(game),'Skill fired exactly at forbidden HP threshold');
        game.hp+=(spec.lowHp?-1:1);require(weapon.fire(game),'Skill did not fire on allowed side of threshold');
      });
      if(spec.acid)check('菁英的首爆增傷不會錯誤套用到後續酸池',()=>{
        reset(id);mobs.primary.elite=true;require(weapon.fire(game),'Elite acid cast failed');advance(1.9);
        const events=direct(id,mobs.primary);require(events.length===4,'Elite acid hit count');
        close(events[0].raw,78,'Elite initial blast did not gain 50% damage');
        for(const event of events.slice(1))close(event.raw,16.64,'Elite acid pool used the wrong multiplier');
      });
      if(spec.tarot)check('三種塔羅牌均有實際傷害與各自效果，首領抗性正確',()=>{
        const seen=new Set();
        for(let seed=0;seed<100&&seen.size<3;seed++){
          reset(id);api.seed(seed);require(weapon.fire(game),'Tarot cast failed');
          const event=direct(id,mobs.primary)[0];let kind;
          if(Math.abs(event.raw-59*weapon.dmgScale*1.35)<1e-6)kind='damage';
          else if(mobs.primary.slowUntil>game.time)kind='slow';else kind='knock';
          if(seen.has(kind))continue;seen.add(kind);
          if(kind==='damage')close(event.raw,79.65*weapon.dmgScale,'Wrong damage card');
          else close(event.raw,53.1*weapon.dmgScale,'Wrong control card damage');
          if(kind==='slow'){
            close(mobs.primary.slowUntil-game.time,2,'Wrong tarot slow duration');
            const slow=enemyMoved(mobs.primary);mobs.primary.slowUntil=0;
            close(slow/enemyMoved(mobs.primary),.5,'Tarot slow did not change movement',.002);
          }
          if(kind==='knock'){
            const before=mobs.primary.x;game.updateEnemies(.05,50);
            require(mobs.primary.x>before,'Tarot knock card did not push its primary target');
          }
          reset(id,0,true);api.seed(seed);require(weapon.fire(game),'Boss tarot cast failed');
          require(!mobs.primary.stopped(game.time),'Tarot disabled a boss');
          if(kind==='slow')close(mobs.primary.slowUntil-game.time,1,'Boss tarot slow duration');
          if(kind==='knock')close(mobs.primary.kx,0,'Tarot knocked back a boss');
        }
        require(seen.size===3,'Not all tarot outcomes were exercised');return {outcomes:[...seen]};
      });
      if(spec.critChance)check('銳利射擊的額外暴擊率會實際產生暴擊',()=>{
        reset(id);let seed;
        for(let i=0;i<10000;i++){api.seed(i);api.random();const roll=api.random();if(roll>0&&roll<.15){seed=i;break;}}
        api.seed(seed);const hp=mobs.primary.hp;game.damageEnemy(mobs.primary,74*weapon.dmgScale,{src:id});
        const normal=hp-mobs.primary.hp;hits=[];api.seed(seed);require(weapon.fire(game),'Sharp Shooting failed');
        const critical=direct(id,mobs.primary)[0].lost;
        close(critical,normal*1.6,'Sharp Shooting bonus did not produce a critical hit',2);
        return {normal,critical};
      });
      if(spec.effects?.stealth)check('原有隱匿移速規則仍正常，重新隱匿會接手效果',()=>{
        reset(id);const before=moved();game.hidePlayer(3);
        close(moved()/before,1.3,'Native hiding speed changed',.002);
        reset(id);require(weapon.fire(game),'Chase Walk failed');game.hidePlayer(3);
        close(moved()/before,1.56,'A subsequent native hide did not take over the hiding speed',.002);
      });
      if(spec.effects?.repeat)check('雙倍投擲會追加兩次實際施放，用盡與到期後停止',()=>{
        const attack=()=>{
          const attack=api.weapons.advanced_chain_crush.create();attack.timer=Infinity;
          game.weapons.push(attack);return attack;
        };
        reset(id);require(weapon.fire(game),'Double Casting failed');const combo=attack();
        for(const expectedHits of [12,12,6]){
          hits=[];require(combo.release(game),'Combo release failed');advance(1);
          const count=direct(combo.id,mobs.primary).length;
          require(count===expectedHits,'Wrong echoed hit count: '+count+' != '+expectedHits);
        }
        close(game.buffValue('windWalk'),0,'Repeat charges were not consumed');
        reset(id);require(weapon.fire(game),'Double Casting failed');const expired=attack();
        game.time+=10.01;hits=[];require(expired.release(game),'Expired combo failed');advance(1);
        require(direct(expired.id,mobs.primary).length===6,'Expired repeat charges still duplicated an attack');
      });
      if(spec.effects?.targets)check('狂蓄氣會讓三次攻擊命中額外目標，用盡與到期後停止',()=>{
        reset(id);require(weapon.fire(game),'Zen failed');
        for(const attackId of ['advanced_spiral','advanced_falcon_assault','advanced_shield_chain','advanced_investigate']){
          const attack=api.weapons[attackId].create();attack.timer=Infinity;game.weapons.push(attack);hits=[];
          require(attack.release(game),'Charged attack failed');attack.startCooldown(game);advance(.7);
          const secondary=direct(attackId,mobs.secondary).length;
          require(secondary===(attackId==='advanced_investigate'?0:5),'Wrong extra target hits for '+attackId+': '+secondary);
        }
        close(game.buffValue('targets'),0,'Zen charges were not consumed');
        reset(id);require(weapon.fire(game),'Zen failed');game.time+=10.01;
        const expired=api.weapons.advanced_investigate.create();game.weapons.push(expired);expired.timer=Infinity;
        hits=[];require(expired.release(game),'Expired target attack failed');expired.startCooldown(game);
        require(!direct(expired.id,mobs.secondary).length,'Expired Zen still added a target');
      });
      if(spec.copy)check('自由保護實際複製攻擊並以 65% 威力命中',()=>{
        reset(id);for(const enemy of [mobs.secondary,mobs.boss,mobs.far,mobs.side])enemy.setState('dead');game.rebuildGrid();const copied=api.weapons.bash.create();copied.timer=Infinity;game.weapons.push(copied);
        require(copied.fire(game,{kind:'enemy',e:mobs.primary,all:[mobs.primary]}),'Original copied skill failed');advance(.6);
        const original=direct(copied.id,mobs.primary);require(original.length>0,'Original skill dealt no damage: '+JSON.stringify({hits:hits.map(h=>({src:h.src,part:h.part,raw:h.raw,lost:h.lost})),scheduled:game.scheduled.length,projectiles:game.projectiles.length}));
        const raw=original[0].raw;hits=[];require(weapon.fire(game),'Preserve failed');advance(.6);
        const repeated=direct(copied.id,mobs.primary);require(repeated.length===original.length,'Copy did not cast the same attack');
        close(repeated[0].raw,raw*.65,'Wrong copied attack strength');require(repeated[0].lost>0,'Copied attack did not reduce HP');
        require(!direct(id,mobs.primary).length,'Preserve used fallback despite a copyable attack');
        hits=[];require(copied.fire(game,{kind:'enemy',e:mobs.primary,all:[mobs.primary]}),'Original attack failed after copying');advance(.6);
        close(direct(copied.id,mobs.primary)[0].raw,raw,'Copying changed the original attack strength');
        reset(id,5);for(const enemy of [mobs.secondary,mobs.boss,mobs.far,mobs.side])enemy.setState('dead');game.rebuildGrid();const masteredCopy=api.weapons.bash.create();masteredCopy.timer=Infinity;game.weapons.push(masteredCopy);
        hits=[];require(weapon.fire(game),'Mastered Preserve failed');advance(.6);
        const mastered=direct(masteredCopy.id,mobs.primary)[0];require(mastered,'Mastered copy did not hit');
        close(mastered.raw,raw*.65*1.4,'Preserve mastery did not strengthen its copied attack');
        reset(id,5);for(const enemy of [mobs.secondary,mobs.boss,mobs.far,mobs.side])enemy.setState('dead');game.rebuildGrid();
        game.stats.powerRanged=2;game.stats.powerMelee=3;
        const differentPower=api.weapons.bash.create();differentPower.timer=Infinity;game.weapons.push(differentPower);
        require(weapon.fire(game),'Mixed-power Preserve failed');advance(.6);
        close(direct(differentPower.id,mobs.primary)[0].raw,raw*3*.65*1.4,'Copy multiplied attack power twice');
        reset(id);for(const enemy of [mobs.secondary,mobs.boss,mobs.far,mobs.side])enemy.setState('dead');game.rebuildGrid();const upgradedCopy=api.weapons.bash.create();upgradedCopy.timer=Infinity;game.weapons.push(upgradedCopy);
        weapon.applyUpgrade({aspect:'dmg',amount:.25,rarity:1});hits=[];
        require(weapon.fire(game),'Upgraded Preserve failed');advance(.6);
        require(direct(upgradedCopy.id,mobs.primary)[0].raw>raw*.65,'Preserve upgrade did not strengthen its copied attack');
        return {original:raw,copied:repeated[0].raw,mastered:mastered.raw};
      });
      if(spec.copy)check('同職系可學攻擊的複製相容性',()=>{
        const results=[],copyFailures=[];
        const poison=copyId=>Object.values(mobs).reduce((sum,enemy)=>sum+[...enemy.poisons.values()].filter(p=>p.src===copyId).reduce((n,p)=>n+p.dps,0),0);
        for(const copyId of api.copyCandidates(hero)){
          if(expected[copyId])continue;
          try {
          reset(id);const nativeCopy=api.weapons[copyId].create();
          if(nativeCopy.id===game.basicAttack||nativeCopy.type==='buff'||!nativeCopy.cfg?.dmg)continue;
          nativeCopy.timer=Infinity;game.weapons.push(nativeCopy);api.seed(123);
          require(nativeCopy.fire(game),'Original copy candidate did not fire: '+copyId);advance(2.1);
          const original=hits.filter(hit=>hit.src===copyId);
          const base=original.reduce((sum,hit)=>sum+hit.raw,0),poisonBase=poison(copyId);
          require(base>0,'Original candidate did not damage any target: '+copyId);
          reset(id);const copied=api.weapons[copyId].create();copied.timer=Infinity;game.weapons.push(copied);api.seed(123);
          require(weapon.fire(game),'Preserve failed with '+copyId);advance(2.1);
          const repeat=hits.filter(hit=>hit.src===copyId);
          require(repeat.some(hit=>hit.lost>0),'Copied attack did not reduce any target HP: '+copyId);
          close(repeat.reduce((sum,hit)=>sum+hit.raw,0),base*.65,'Wrong copied strength for '+copyId,.01);
          if(poisonBase>0)close(poison(copyId),poisonBase*.65,'Wrong copied poison strength for '+copyId,.01);
          results.push({id:copyId,passed:true,hits:repeat.length,poisonBase,poisonCopied:poison(copyId)});
          } catch(error){copyFailures.push(copyId+': '+error.message);results.push({id:copyId,passed:false,error:error.message});}
        }
        require(results.length>0,'No native Rogue/Thief attacks were exercised');
        if(copyFailures.length){const error=Error(copyFailures.join('; '));error.evidence={copied:results};throw error;}
        return {copied:results};
      });
      if(spec.copy)check('原有地面傷害與複製地面傷害各自保留正確威力',()=>{
        reset(id);const trap=api.weapons.caltrops.create();trap.timer=Infinity;game.weapons.push(trap);
        require(trap.fire(game),'Original trap failed');require(weapon.fire(game),'Copied trap failed');
        hits=[];advance(.1);const values=[...new Set(hits.filter(hit=>hit.src==='caltrops').map(hit=>hit.raw))].sort((a,b)=>a-b);
        require(values.length===2,'Original and copied zones did not retain separate damage strengths');
        close(values[0]/values[1],.65,'Copy weakened or strengthened the original trap');return {zoneDamage:values};
      });
      if(spec.healing) {
        check('纖細藥水會實際回復生命，天賦強化與治療倍率正確',()=>{
          reset(id);require(weapon.fire(game),'Healing cast failed');close(game.hp,6200,'Base healing was not 12% max HP');
          reset(id,5);require(weapon.fire(game),'Mastered healing failed');close(game.hp,6680,'Mastery did not increase healing');
          reset(id);game.stats.powerMagic=3;require(weapon.fire(game),'Amplified healing failed');close(game.hp,7400,'Healing strength did not cap at twice its base value');
          reset(id);game.hp=8000;require(!weapon.fire(game),'Potion cast despite no eligible injured target');
          game.hp=7999;require(weapon.fire(game),'Potion did not cast below the solo healing threshold');
        });
        check('附近受傷隊友可觸發治療，實際接收回復並排除範圍外／倒地隊友',()=>{
          reset(id);const packets=[];
          const mate={hp:3000,mhp:10000,down:false,avatar:{player:{},x:origin.x+100,y:origin.y}};
          game.standaloneParty=true;game.coop={started:true,link:{online:true},mates:new Map([['mate',mate]]),shareParty:effect=>packets.push(effect)};
          try{
            game.hp=10000;require(weapon.fire(game),'Injured ally did not trigger casting at full self HP');
            require(packets.length===1,'Healing was not sent to party');const effect=packets[0];require(api.validHelp(effect),'Party transport protocol rejected healing');
            close(effect.heal,1200,'Wrong party healing amount');
            game.player.x=origin.x+100;game.hp=5000;game.receiveParty(effect,origin.x,origin.y);
            close(game.hp,6200,'Native receiver did not apply nearby healing');
            game.player.x=origin.x+300;game.hp=5000;game.receiveParty(effect,origin.x,origin.y);
            close(game.hp,5000,'Out-of-range receiver was healed');
            game.player.x=origin.x;game.hp=10000;mate.avatar.x=origin.x+300;
            require(!weapon.fire(game),'An ally outside the healing area triggered casting');
            mate.avatar.x=origin.x+100;mate.down=true;require(!weapon.fire(game),'A downed ally triggered casting');
            mate.down=false;mate.hp=mate.mhp;require(!weapon.fire(game),'An uninjured ally triggered casting');
          }finally{game.coop=null;game.standaloneParty=false;game.player.x=origin.x;}
        });
      }

    }
    game.damageEnemy=nativeDamage;game.spawn=nativeSpawn;
    api.progress({job:hero.advancedJob,checked:routeReport.skills.length,failures:report.failures.filter(f=>f.job===hero.advancedJob).length});
  }
  report.passed=report.failures.length===0;return report;
}
