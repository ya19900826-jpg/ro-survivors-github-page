const ADVANCEMENTS = Object.freeze({
  knight: { id: "lord_knight", en: "Lord Knight", zh: "騎士領主", pt: "Lorde" },
  crusader: { id: "paladin", en: "Paladin", zh: "聖殿十字軍", pt: "Paladino" },
  wizard: { id: "high_wizard", en: "High Wizard", zh: "超魔導師", pt: "Arquimago" },
  sage: { id: "professor", en: "Professor", zh: "智者", pt: "Professor" },
  hunter: { id: "sniper", en: "Sniper", zh: "神射手", pt: "Atirador de Elite" },
  bard: { id: "clown", en: "Clown", zh: "搞笑藝人", pt: "Menestrel" },
  priest: { id: "high_priest", en: "High Priest", zh: "神官", pt: "Sumo Sacerdote" },
  monk: { id: "champion", en: "Champion", zh: "武術宗師", pt: "Mestre" },
  assassin: { id: "assassin_cross", en: "Assassin Cross", zh: "十字刺客", pt: "Algoz" },
  rogue: { id: "stalker", en: "Stalker", zh: "神行太保", pt: "Desordeiro" },
  blacksmith: { id: "whitesmith", en: "Mastersmith", zh: "神工匠", pt: "Mestre-Ferreiro" },
  alchemist: { id: "creator", en: "Biochemist", zh: "創造者", pt: "Criador" },
});
const gypsy = { id: "gypsy", en: "Gypsy", zh: "冷豔舞姬", pt: "Cigana" };

export function glastAdvancement(character) {
  if (character.dev || !Object.hasOwn(ADVANCEMENTS, character.job)) return null;
  return character.job === "bard" && character.look?.gender === "f" ? gypsy : ADVANCEMENTS[character.job];
}

export function hasGlastAdvancement(character) {
  return !!character.advancedJob && character.advancedJob === glastAdvancement(character)?.id;
}

export function glastStoryCleared(character) {
  return !!character.glastRescued && (!glastAdvancement(character) || hasGlastAdvancement(character));
}

const GLAST_PRINCESS_SPRITE = "npc_princess_traveler";
// Half the story engine's default NPC walk speed of 150 world units per second.
const PRINCESS_ESCORT_SPEED = 75;
const PRINCESS_STRIDE = 78;
const ESCORT_GATE_RADIUS = 106;
export const GLAST_STORY_SPRITES = [GLAST_PRINCESS_SPRITE, "npc_princess", "khalitzburg"];
export const GLAST_EPILOGUE_MAP = "prt_throne";

export function createGlastHeimStory(Base, { text, cell, actor, sound, enterThrone, startDuel, pick, glow }) {
  return class GlastHeimStory extends Base {
    phase = "arrival";
    actors = [];
    rescued = false;
    advanceTo = null;
    disposed = false;
    princessStride = 0;
    princessIdleTime = 0;
    followPath = [];
    nextFollowPathAt = 0;

    constructor(game, { snapshot, character, assets }) {
      super(game);
      this.character = character;
      this.approach = cell(150, 272);
      this.escortGoal = cell(147.25, 275.375);
      this.entry = cell(150, 89);
      this.prison = cell(147, 80);
      this.speakers = {
        lain: { name: "Lain", color: "#e68baa", actor: () => this.lain },
        haru: { name: "Haru", color: "#84baf4", actor: () => this.haru },
        selene: { name: "Selene", color: "#be9ce8", actor: () => this.selene },
        princess: { name: text("Princess", "公主", "Princesa"), color: "#e68baa", sprite: GLAST_PRINCESS_SPRITE },
        darkLord: { name: text("Dark Lord", "黑暗之王", "Senhor das Trevas"), color: "#ec8a83", sprite: "dark_lord" },
      };
      this.sheets = assets;
      if (snapshot?.time > 0) {
        this.restoreRoute(snapshot);
        return;
      }
      this.runScene(this.opening(), () => this.startWagonSearch());
    }

    runScene(scene, recover) {
      scene.catch(error => {
        if (this.disposed) return;
        console.error("Glast Heim scene failed", error);
        this.fadeEl.classList.remove("on");
        recover();
      });
    }

    destroy() {
      this.disposed = true;
      this.clearEscortRing();
      super.destroy();
    }

    addActor(name, job, at) {
      const [x, y] = this.walkable(at.x, at.y);
      const member = actor(this.sheets[name], x, y, job);
      this.g.entityLayer.addChild(member.p.view);
      this.actors.push(member);
      return member;
    }

    addPrincess(at) {
      this.princess = this.npc(GLAST_PRINCESS_SPRITE, at.x, at.y, at.x + 32, at.y + 60);
      this.actors.push(this.princess);
    }

    placeActor(member, at, face) {
      [member.p.x, member.p.y] = this.walkable(at.x, at.y);
      member.face(face.x, face.y);
    }

    placePlayer(at, face) {
      const player = this.g.player;
      [player.x, player.y] = this.walkable(at.x, at.y);
      player.facingX = face.x - player.x;
      player.facingY = face.y - player.y;
      this.g.movePath = null;
    }

    view(at, wide = false) {
      const offset = wide ? 10 : 6.4;
      return { eye: { x: at.x + offset * 32, y: at.y + offset * 32 }, at, h: wide ? 8 : 4.8, fov: 44 };
    }

    async opening() {
      this.begin();
      await this.blackout(1, 0);
      await this.atTheGate();
      await this.blackout(1, 0.45);
      await this.findTheWagon();
      this.hush();
      await this.backToPlayer(0.6);
      this.startWagonSearch();
    }

    async atTheGate() {
      const gate = cell(150, 264);
      this.placePlayer(cell(150, 274), this.approach);
      this.haru = this.addActor("haru", "gunslinger", cell(148, 271.5));
      this.lain = this.addActor("lain", "gunslinger", cell(152.3, 271.8));
      this.selene = this.addActor("selene", "mage", cell(150, 269.8));
      for (const member of [this.haru, this.lain, this.selene]) {
        member.face(this.g.player.x, this.g.player.y);
      }
      const wide = { eye: cell(152, 287), at: cell(150, 266.5), h: 7, fov: 46 };
      const group = { eye: cell(155, 285), at: this.approach, h: 5.6, fov: 47 };
      this.cut(wide);
      await this.blackout(0, 0.65);
      await this.pan(wide, group, 0.95);
      await this.say("haru", text(
        "We found the transfer order in the Orc Village. It says they brought the princess here, to Glast Heim.",
        "我們在獸人村找到押送令。上面寫得很清楚，公主被押到克雷斯特漢姆古城了。",
          "Encontramos a ordem de transferência na Vila dos Orcs. Diz que trouxeram a princesa para cá, para Glast Heim.",
      ));
      this.lain.face(gate.x, gate.y);
      await this.say("lain", text(
        "Look at the wheel tracks. They go straight through the south gate. The wagon must still be inside.",
        "地上的車轍一路進了南門。囚車應該還在裡面。",
          "Olhe as marcas das rodas. Passam direto pelo portão sul. A carroça ainda deve estar lá dentro.",
      ));
      await this.say("selene", text(
        "Haru, Lain, go with our friend and find the princess. I'll hold the gate so you have a way out.",
        "Haru、Lain，你們跟冒險者進去找公主。我守在門外，替你們留一條退路。",
          "Haru, Lain, acompanhem nosso amigo e encontrem a princesa. Vou guardar o portão para garantir a saída de vocês.",
      ));
      this.hush();
    }

    async findTheWagon() {
      this.selene.p.view.visible = false;
      this.placePlayer(this.entry, this.prison);
      this.placeActor(this.lain, cell(144, 85), this.prison);
      this.placeActor(this.haru, cell(150, 86), this.prison);
      this.stageWagon();
      const { x, y } = this.prison;
      const distant = this.view(cell(148, 89), true);
      const close = this.view({ x: x + 14, y: y - 12 }, true);
      this.cut(distant);
      await this.blackout(0, 0.5);
      await this.pan(distant, close, 0.9);
      await this.say("princess", text(
        "You made it. Keep your voices down. Every time that bell rings, more of the dead rise.",
        "你們找到這裡了。小聲一點，鐘每響一次，就有更多亡兵從墓裡爬起來。", "Vocês conseguiram! Falem baixo. A cada badalada, mais mortos se levantam.",
      ));
      this.hush();
      sound("bell_toll");
      const guardAt = cell(153, 76);
      const shadow = this.npc("khalitzburg", guardAt.x, guardAt.y, x, y);
      shadow.sprite.tint = 0x798abc;
      shadow.view.alpha = 0.6;
      this.actors.push(shadow);
      this.portal(shadow.x, shadow.y, [0.45, 0.7, 1], 0.8);
      await this.fadeOut([shadow.view], 0.65);
      this.cut(this.view({ x: this.lain.x, y: this.lain.y }));
      await this.say("lain", text(
        "Cover us while we open the wagon. Then lead the princess south. We'll go on ahead and clear the way to Selene.",
        "掩護我們開門，你再帶公主往南走。我和 Haru 先去找 Selene，替你們探路。",
          "Dê cobertura enquanto abrimos a carroça. Depois, leve a princesa para o sul. Vamos na frente abrir caminho até Selene.",
      ));
    }

    stageWagon() {
      this.addPrincess(this.prison);
      const { world3d: world } = this.g;
      const { x, y } = this.prison;
      this.wagon = world.addSceneryModels(this.sheets.wagon, [0, 1], x, y);
      this.wagonDoor = world.addSceneryModels(this.sheets.wagon, [2], x, y, 12.5, 7);
      this.wagonFloor = 5.4 * world.hScale;
    }

    startWagonSearch() {
      this.phase = "wagon";
      this.quest(text("Reach the wagon and free the princess", "靠近囚車，救出公主", "Alcance a carroça e liberte a princesa"), this.prison);
      this.end();
    }

    snapshotRoute() {
      if (this.phase === "duel" || this.phase === "confrontation") return { phase: "duel" };
      if (this.phase === "escort" || this.phase === "evacuation") {
        const { x, y } = this.princess;
        return { phase: "escort", princess: { x, y }, deadline: this.escortDeadline };
      }
      if (this.phase === "wagon" || this.phase === "freeing") return { phase: "wagon" };
    }

    restoreRoute(snapshot) {
      const route = snapshot.glastRoute;
      if (route?.phase === "duel" || this.g.mvpsKilled.includes("dark_lord") ||
          this.g.bosses.some(boss => boss.def.id === "dark_lord")) {
        this.phase = "duel";
        this.g.bossArena = true;
        this.quest(text("Defeat Dark Lord", "擊敗黑暗之王", "Derrote o Senhor das Trevas"));
        return;
      }
      if (route?.phase === "escort") {
        const at = route.princess;
        this.addPrincess(Number.isFinite(at?.x) && Number.isFinite(at?.y) ? at : this.g.player);
        this.beginEscort(Number.isFinite(route.deadline) ? route.deadline : this.g.time + 180, true);
        return;
      }
      if (route?.phase !== "wagon") this.placePlayer(this.entry, this.prison);
      this.stageWagon();
      this.phase = "wagon";
      this.quest(text("Reach the wagon and free the princess", "靠近囚車，救出公主", "Alcance a carroça e liberte a princesa"), this.prison);
    }

    step(dt, cutscene) {
      const princessX = this.princess?.x, princessY = this.princess?.y;
      if (!cutscene && this.g.state === "playing" && this.phase === "escort" && !this.g.player.dead) this.followPrincess(dt);
      for (const member of this.actors) member.update(dt);
      if (this.princess) {
        const distance = Math.hypot(this.princess.x - princessX, this.princess.y - princessY);
        const sprite = this.princess.sprite;
        if (distance > 0.01) {
          this.princessIdleTime = 0;
          sprite.play("walk");
          this.princessStride = (this.princessStride + distance) % PRINCESS_STRIDE;
        } else if ((this.princessIdleTime += dt) >= 0.12) {
          sprite.play("idle");
          this.princessStride = 0;
        }
        if (sprite.actionName === "walk") {
          // Tie the footfalls to travel so slow walking and brief stops do not slide.
          sprite.time = sprite.duration * this.princessStride / PRINCESS_STRIDE;
          sprite.refresh();
        }
      }
      if (this.wagon && this.princess) {
        const distance = Math.abs(this.princess.y - this.prison.y);
        this.princess.view.groundLift = this.wagonFloor * Math.max(0, Math.min(1, (62 - distance) / 26));
      }
      if (cutscene || this.g.state !== "playing" || this.phase !== "wagon" || this.g.player.dead) return;
      const { x, y } = this.g.player;
      if (Math.hypot(x - this.prison.x, y - this.prison.y) > 100) return;
      this.phase = "freeing";
      this.openWagonDoor();
      sound("bell_ding");
      void this.leaveWagon();
    }

    openWagonDoor() {
      if (!this.wagonDoor) return;
      const start = this.clock;
      this.loop("wagon door", 0, () => {
        const progress = Math.min(1, (this.clock - start) / 0.5);
        this.wagonDoor.rotation.y = Math.PI * 0.57 * (1 - (1 - progress) ** 2);
        if (progress === 1) this.loops.delete("wagon door");
      });
    }

    async leaveWagon() {
      await this.walk(this.princess, this.princess.x, this.prison.y + 68, 140);
      if (!this.disposed && !this.g.player.dead) this.beginEscort(this.g.time + 180);
    }

    beginEscort(deadline, resumed = false) {
      this.phase = "escort";
      this.escortDeadline = deadline;
      const game = this.g;
      game.mvpUntil = deadline;
      game.eliteEvery = 10;
      game.nextEliteAt = resumed && Number.isFinite(game.nextEliteAt)
        ? Math.min(game.nextEliteAt,game.time + game.eliteEvery) : game.time + 2;
      if (!resumed) game.openingWave(game.script.waves[0].pool,game.mobHp,15);
      for (const member of [this.haru, this.lain]) {
        if (member) member.p.view.visible = false;
      }
      const ring = this.escortRing = game.zoneDecal("ring", 0.956);
      ring.x = this.escortGoal.x;
      ring.y = this.escortGoal.y;
      ring.w = ring.h = 2 * ESCORT_GATE_RADIUS;
      // Keep the destination outline visible over terrain and combat effects.
      ring.floor = game.world3d.heightAt(ring.x, ring.y);
      ring.mat.depthTest = false;
      ring.mesh.renderOrder = 10;
      ring.setTint(0.38, 0.88, 1);
      ring.progress = 1;
      this.quest(text("Escort the princess into the south gate ring within 3 minutes", "三分鐘內護送公主踏進南門光圈", "Leve a princesa até o círculo do portão sul em 3 minutos"), this.escortGoal);
    }

    clearEscortRing() {
      this.escortRing?.dispose();
      this.escortRing = null;
    }

    async confrontation(boss) {
      this.phase = "confrontation";
      // The game has already spawned Dark Lord. Freeze combat without removing loot.
      this.g.state = "cutscene";
      this.begin();
      this.cut(this.view({ x: boss.x, y: boss.y }));
      sound("bell_toll");
      await this.say("darkLord", text(
        "A pity. I wanted to see if the king would give up the crown of Prontera to bring his daughter home safely.",
        "可惜。我還想看看，國王肯不肯拿普隆德拉的王冠，換他女兒平安回家。",
          "Que pena. Queria ver se o rei abriria mão da coroa de Prontera para ter a filha de volta em segurança.",
      ));
      this.hush();
      this.target = null;
      this.quest(text("Defeat Dark Lord", "擊敗黑暗之王", "Derrote o Senhor das Trevas"));
      await this.backToPlayer(0.6);
      this.phase = "duel";
      this.end();
    }

    checkVictory() {
      const game = this.g;
      if (this.phase !== "duel" || game.state !== "playing" ||
          game.player.dead || !game.mvpsKilled.includes("dark_lord")) return false;
      game.collectGlastVictoryLoot();
      // Persist the rolled rewards in the checkpoint before staging the actors.
      // Resuming the ending preserves the rewards without collecting them twice.
      this.checkpoint = game.snapshot();
      this.phase = "ending";
      this.runScene(this.rescue(), () => this.finish());
      return true;
    }

    async rescue() {
      this.begin();
      this.g.fadeMobs();
      this.target = null;
      this.questText("");
      this.rescued = true;
      await this.epilogue();
      this.finish();
    }

    async evacuate() {
      const game = this.g, gate = this.escortGoal;
      this.target = null;
      this.questText("");
      game.releaseKeys();
      game.movePath = null;
      game.collectGlastVictoryLoot();
      this.begin();
      game.fadeMobs();
      this.haru ??= this.addActor("haru", "gunslinger", gate);
      this.lain ??= this.addActor("lain", "gunslinger", gate);
      this.selene ??= this.addActor("selene", "mage", gate);
      for (const [member, at] of [
        [this.haru, cell(144.5, 274)], [this.lain, cell(151, 274)], [this.selene, cell(147, 277)],
      ]) {
        this.placeActor(member, at, gate);
        member.p.view.visible = true;
      }
      this.cut(this.view(gate, true));
      await this.say("haru", text(
        "The princess is here. Selene, can you take her?",
        "公主平安到南門了。Selene，麻煩妳帶她離開。", "A princesa chegou. Selene, pode levá-la?",
      ));
      await this.say("princess", text(
        "We're almost out. Come with us.",
        "就快出去了。你也跟我們一起走吧。", "Estamos quase lá. Venha conosco.",
      ));
      sound("bell_toll");
      await this.say("lain", text(
        "Watch out! It's the Dark Lord! You're staying to hold him off? We'll get the princess out. Come back to us.",
        "不好，是黑暗之王！你要留下斷後？好，我們先護送公主出去。你一定要回來。",
          "Cuidado! É o Senhor das Trevas! Você vai ficar para detê-lo? Vamos tirar a princesa daqui. Volte para nós!",
      ));
      this.hush();
      await Promise.all([
        this.walk(this.haru, cell(145, 281).x, cell(145, 281).y, 200),
        this.walk(this.lain, cell(152, 280).x, cell(152, 280).y, 200),
        this.walk(this.selene, cell(149, 282).x, cell(149, 282).y, 200),
        this.walk(this.princess, cell(147, 281).x, cell(147, 281).y, 175),
      ]);
      const companions = [this.haru.p.view, this.lain.p.view, this.selene.p.view, this.princess.view];
      await this.fadeOut(companions, 0.35);
      await this.beginDuel();
    }

    async beginDuel() {
      const playerSpot = cell(149, 249);
      const bossSpot = cell(150, 242);
      this.placePlayer(playerSpot, bossSpot);
      const [x, y] = this.walkable(bossSpot.x, bossSpot.y);
      const boss = startDuel(this.g, x, y);
      await this.confrontation(boss);
    }

    guideLegs(player, target) {
      if (this.phase !== "escort") return super.guideLegs(player, target);
      const path = this.g.walk.pathTo(player.x, player.y, target.x, target.y);
      return path?.length ? [[{ x: player.x, y: player.y }, ...path]] : super.guideLegs(player, target);
    }

    followPrincess(dt) {
      const { player, walk } = this.g;
      const princess = this.princess, gate = this.escortGoal;
      if (Math.hypot(princess.x - gate.x, princess.y - gate.y) <= ESCORT_GATE_RADIUS) {
        this.phase = "evacuation";
        this.clearEscortRing();
        this.runScene(this.evacuate(), () => this.beginDuel());
        return;
      }
      const playerAtGate = Math.hypot(player.x - gate.x, player.y - gate.y) <= ESCORT_GATE_RADIUS;
      const goal = playerAtGate ? gate : player;
      const distance = Math.hypot(princess.x - goal.x, princess.y - goal.y);
      const followDistance = playerAtGate ? 0 : 70;
      const direct = !walk || walk.lineClear(princess.x, princess.y, goal.x, goal.y);
      if (direct && distance <= followDistance) return;

      let next = goal;
      if (!direct) {
        if (this.clock >= this.nextFollowPathAt) {
          this.followPath = walk.pathTo(princess.x, princess.y, goal.x, goal.y) ?? [];
          this.nextFollowPathAt = this.clock + 0.2;
        }
        while (this.followPath.length && Math.hypot(
          princess.x - this.followPath[0].x, princess.y - this.followPath[0].y,
        ) < 7) this.followPath.shift();
        next = this.followPath[0];
        if (!next) return;
      } else {
        this.followPath = [];
        this.nextFollowPathAt = 0;
      }
      const dx = next.x - princess.x, dy = next.y - princess.y;
      const range = Math.hypot(dx, dy);
      if (range < 0.01) return;
      const amount = Math.min(direct ? range - followDistance : range, PRINCESS_ESCORT_SPEED * dt) / range;
      const x = princess.x + dx * amount, y = princess.y + dy * amount;
      const [walkX, walkY] = walk ? walk.resolveSwept(princess.x, princess.y, x, y) : [x, y];
      princess.face(walkX, walkY);
      princess.x = walkX;
      princess.y = walkY;
    }

    async epilogue() {
      await this.blackout(1, 0.6);
      for (const member of this.actors) (member.p?.view ?? member.view).visible = false;
      await enterThrone(this.g, () => this.disposed);
      if (this.disposed) return;
      const hall = cell(75, 46);
      this.placePlayer(hall, cell(70, 46));
      const princess = cell(72, 46);
      this.npc("npc_princess", princess.x, princess.y, hall.x, hall.y);
      this.speakers.princess.sprite = "npc_princess";
      this.selene = this.addActor("selene", "mage", cell(77, 45));
      this.haru = this.addActor("haru", "gunslinger", cell(74, 48.5));
      this.selene.face(hall.x, hall.y);
      this.haru.face(hall.x, hall.y);
      this.cut(this.view(cell(75, 46)));
      await this.blackout(0, 0.65);
      await this.say("haru", text(
        "The princess, Lain, Selene... and you're back too. That's everyone.",
        "公主、Lain、Selene……你也回來了。人都到齊了。", "A princesa, Lain, Selene… e você também voltou. Estamos todos aqui.",
      ));
      await this.say("princess", text(
        "Thank you for bringing me home. One of the guards dropped the original transfer order. It bears the royal counterseal that went missing the night of the wedding. I'll find out who used it to let the wagons through.",
        "謝謝你救我回來。我撿到了守衛掉下的押送令正本，上面蓋著婚禮那晚失竊的王室副印。我會查清楚是誰用它替押送隊放行。",
          "Obrigada por me trazer de volta. Um dos guardas deixou cair a ordem original de transferência. Ela traz o contrasselo real que sumiu na noite do casamento. Vou descobrir quem o usou para liberar a passagem das carroças.",
      ));
      const next = glastAdvancement(this.character);
      if (next && !hasGlastAdvancement(this.character)) {
        await this.say("selene", text(
          "Adventurer, you brought the princess home and kept the team together, even after the last bell. Hold out your hand. Let's see how far you can take the power you've earned.",
          "冒險者，最後一聲鐘響過後，你帶回了公主，也讓隊伍平安撤離。把手伸出來，讓我看看你能把現在的力量推到哪一步。",
            "Aventureiro, você trouxe a princesa para casa e manteve o grupo unido, mesmo após a última badalada. Estenda a mão. Vamos ver até onde você pode chegar com o poder que conquistou.",
        ));
        this.hush();
        document.getElementById("story").classList.add("hidden");
        this.advanceTo = await pick(this.character, next);
        if (this.disposed) return;
        document.getElementById("story").classList.remove("hidden");
        await glow(this.g, this.character, this.advanceTo);
        if (this.disposed) return;
        await this.wait(0.9);
        await this.say("selene", text(`Rise, ${next.en}.`, `起身吧，${next.zh}。`, `Levante-se, ${next.pt}.`));
      } else {
        await this.say("selene", text("You brought the princess home. I'll see that she gets safely to the king.", "你把公主帶回來了。我會護送她去見國王。", "Você trouxe a princesa de volta. Vou garantir que ela chegue ao rei em segurança."));
      }
      this.hush();
    }

    finish() {
      if (this.disposed) return;
      this.phase = "done";
      this.end();
      this.g.storyWin();
    }
  };
}
