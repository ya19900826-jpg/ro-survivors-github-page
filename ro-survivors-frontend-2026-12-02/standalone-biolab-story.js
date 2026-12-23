// The combat world stays loaded while the party meets the princess in Prontera.
export function createBiolabStory(Base, { text, cell, shot, actor, palace, gasp, music, burst }) {
  const gate = cell(49.5, 73.5);
  const gateRadius = 96; // Three walkable cells on the striped approach.

  return class BiolabStory extends Base {
    phase = "palace";
    party = {};
    actors = [];
    defeated = 0;
    disposed = false;

    constructor(game, assets) {
      super(game);
      this.assets = assets;
      this.speakers = {
        princess: { name: text("Princess", "公主", "Princesa"), color: "#c0508a", sprite: "npc_princess" },
        haru: { name: "Haru", color: "#346ab0", actor: () => this.party.haru },
        lain: { name: "Lain", color: "#b14276", actor: () => this.party.lain },
        selene: { name: "Selene", color: "#7946a4", actor: () => this.party.selene },
        director: { name: text("Director", "研究所所長", "Diretor"), color: "#844736", sprite: "npc_lab_director" },
      };
      this.begin();
      this.opening().catch(error => this.sceneError(error));
    }

    destroy() {
      this.disposed = true;
      this.clearGate();
      super.destroy();
    }

    sceneError(error) {
      if (this.disposed) return;
      console.error("Biolab scene failed", error);
      this.fadeEl.classList.remove("on");
      this.hush();
      if (this.phase === "ending") this.finish();
      else if (this.phase === "director") this.startFinalBattle();
      else this.startSearch();
    }

    placePlayer({ x, y }, facing) {
      const player = this.g.player;
      [player.x, player.y] = this.walkable(x, y);
      this.g.walk.updateFlow(player.x, player.y);
      player.facingX = facing.x - player.x;
      player.facingY = facing.y - player.y;
      this.g.releaseKeys();
      this.g.movePath = null;
    }

    group(at, positions) {
      for (const [name, point] of Object.entries(positions)) {
        const [x, y] = this.walkable(point.x, point.y);
        let member = this.party[name];
        if (!member) {
          member = actor(this.assets[name], x, y, name === "selene" ? "mage" : "gunslinger");
          this.g.entityLayer.addChild(member.p.view);
          this.party[name] = member;
          this.actors.push(member);
        }
        member.p.x = x;
        member.p.y = y;
        member.p.view.visible = true;
        member.face(at.x, at.y);
      }
    }

    hideActors() {
      for (const member of this.actors) (member.p?.view ?? member.view).visible = false;
    }

    async opening() {
      await this.blackout(1, 0);
      await palace(this, async () => {
        const princess = cell(72, 46), hall = cell(75, 46);
        this.placePlayer(hall, princess);
        this.group(princess, { haru: cell(75, 48), lain: cell(76.5, 46.8), selene: cell(74.5, 44) });
        const guest = this.npc("npc_princess", princess.x, princess.y, hall.x, hall.y);
        this.actors.push(guest);
        const wide = shot(88, 57, 8, 74, 46, 45);
        const group = shot(82, 53, 5, 74, 46, 44);
        this.cut(wide);
        await this.blackout(0, .5);
        await this.pan(wide, group, .85);
        await this.say("princess", text(
          "Remember the missing royal seal? I've found out who stole it.",
          "還記得那枚失竊的王室副印嗎？我已經查出是誰偷走它了。", "Lembram do selo real desaparecido? Descobri quem o roubou."));
        await this.say("haru", text("Who?", "是誰？", "Quem?"));
        await this.say("princess", text(
          "…My teacher. The former royal alchemist.",
          "……我的老師。前任宮廷鍊金術師。", "…Meu mestre. O antigo alquimista real."));
        this.emote(this.party.selene, gasp);
        await this.say("selene", text(
          "Him… Has it really been ten years since His Majesty banished him?",
          "居然是他……自從陛下將他逐出王國，已經過了十年了吧。", "Ele… Já faz mesmo dez anos que Sua Majestade o baniu?"));
        this.party.lain.face(this.party.selene.x, this.party.selene.y);
        await this.say("lain", text("You knew him too?", "妳也認識他？", "Você também o conhecia?"));
        await this.say("selene", text(
          "I did. I heard Rekenber hired him after he left the palace. He runs their laboratory now.",
          "嗯。聽說他離開王宮後，便受聘於雷根貝勒公司，如今已經坐上研究所所長的位置了。",
            "Sim. Ouvi dizer que a Rekenber o contratou depois que ele saiu do palácio. Agora ele dirige o laboratório da empresa."));
        guest.face(this.party.selene.x, this.party.selene.y);
        await this.say("princess", text("Selene, where can we find him?", "Selene，妳知道去哪裡能找到他嗎？", "Selene, onde podemos encontrá-lo?"));
        await this.say("selene", text(
          "Lighthalzen. Rekenber has a biological laboratory there. If he's still pursuing his old research… that's where I'd look.",
          "里希塔樂鎮。雷根貝勒公司在那裡有一座活體實驗研究所。如果他還在繼續當年的研究……多半就在那裡。",
            "Em Lighthalzen. A Rekenber tem um laboratório de biologia lá. Se ele ainda está fazendo aquelas pesquisas… eu começaria por lá."));
        guest.face(hall.x, hall.y);
        await this.say("princess", text(
          "Adventurer, I have one more favor to ask. Find him for me.",
          "冒險者，我想再拜託你一次。替我找到他。", "Aventureiro, preciso de mais um favor. Encontre-o para mim."));
        this.hush();
        await this.pan(group, shot(78, 50, 3.2, 72.5, 46, 36), .65);
        await this.say("princess", text("I need to know… why he did it.", "我想知道……他為什麼要這麼做。", "Preciso saber… por que ele fez isso."));
        this.hush();
        await this.blackout(1, .45);
        guest.view.visible = false;
      });
      if (this.disposed) return;
      this.phase = "tanks";
      const tube = cell(86.5, 147);
      this.placePlayer(cell(92, 147), tube);
      this.group(tube, { haru: cell(91, 149), lain: cell(91, 145), selene: cell(93, 144) });
      const wide = shot(95, 160, 8, 90, 147, 48);
      const close = shot(86.5, 153, 3.6, 86.5, 147, 48);
      this.cut(wide);
      await this.blackout(0, .55);
      await this.say("haru", text("Hey… Is this place always empty?", "喂……這地方平常都沒人的嗎？", "Ei… este lugar está sempre vazio assim?"));
      await this.say("lain", text("Wait. There's something in there…", "等等，裡面好像有什麼東西……", "Espere. Tem alguma coisa ali…"));
      this.hush();
      // Cut across the raised walkway. An orbit through it puts the camera inside the floor.
      this.cut(close);
      this.hideActors();
      this.g.player.view.visible = false;
      // The tank is solid scenery. Align the sprite with its front glass and
      // lift its feet above the lower metal rim while it is suspended.
      const lift = 86, scale = .45;
      const figure = this.npc("whikebain", tube.x, tube.y + 48, tube.x, tube.y + 100, scale);
      this.actors.push(figure);
      const shadow = figure.view.children.find(child => child.decal?.kind === "shadow");
      if (shadow) shadow.visible = false;
      figure.view.groundLift = lift;
      figure.sprite.tint = 0xceffff;
      await this.wait(.3);
      await this.say("haru", text("Is that… a person?", "那是……人？", "Aquilo é… uma pessoa?"));
      await this.say("selene", "……");
      this.hush();
      burst(this.g, figure.x, figure.y);
      figure.view.visible = false;
      await this.releaseExperiment(figure, close);
      this.g.player.view.visible = true;
      this.cut(wide);
      await this.backToPlayer(.5);
      this.startSearch();
    }

    async releaseExperiment(figure, close) {
      // Use the combat monster without adding a damageable enemy to the cutscene.
      const mob = this.prop("whikebain", figure.x, figure.y);
      this.experiment = mob;
      const start = this.clock, duration = .55;
      const landing = cell(84.75, 150.25);
      const size = mob.sprite.scale.x, initial = figure.sprite.scale.x;
      try {
        mob.face(landing.x - figure.x, landing.y - figure.y);
        mob.view.groundLift = figure.view.groundLift;
        mob.sprite.scale.set(initial);
        this.loop("capsule", 0, () => {
          const t = Math.min(1, (this.clock - start) / duration);
          mob.x = figure.x + (landing.x - figure.x) * t;
          mob.y = figure.y + (landing.y - figure.y) * t;
          mob.view.groundLift = figure.view.groundLift * (1 - t * t);
          mob.sprite.scale.set(initial + (size - initial) * t);
        });
        await this.pan(close, shot(84.75, 153, 4.8, 84.75, 150.4, 45), duration);
        this.loops.delete("capsule");
        mob.face(0, 1);
        mob.sprite.play("idle");
        await this.say("selene", text("Get back! Watch out!", "退後！小心牠們！", "Para trás! Cuidado!"));
        this.hush();
      } finally {
        this.loops.delete("capsule");
        this.experiment = null;
        mob.view.destroy({ children: true });
      }
    }

    render() {
      super.render();
      if (!this.experiment) return;
      // Only this close-up has a steep pitch and no other visible actors.
      // Align the sprite with the image plane. setView resets camUp each frame.
      const world = this.g.world3d;
      world.shared.camUp.value.setFromMatrixColumn(world.perspective.matrixWorld, 1);
    }

    startSearch() {
      const game = this.g;
      this.hideActors();
      game.player.view.visible = true;
      const [x, y] = game.script.start;
      this.placePlayer(cell(x, y), cell(x, y - 1));
      this.phase = "search";
      this.nextAt = game.time + 12;
      this.quest(text("Find the director", "尋找研究所所長", "Encontre o diretor"));
      this.end();
    }

    // Never advance a wave until the corresponding experiment has actually fallen.
    onKill(enemy) {
      const game = this.g;
      if (game.script.bosses[this.defeated]?.id !== enemy.def.id) return;
      this.defeated++;
      if (this.phase === "search" && this.defeated === game.script.bosses.length - 1) {
        this.markGate();
        return;
      }
      this.nextAt = game.time + 5;
      this.updateObjective();
    }

    markGate() {
      this.phase = "gate";
      this.quest(text("Enter the blue ring by the lab gate", "踏入閘門前的藍色光圈", "Entre no círculo azul junto ao portão do laboratório"), gate);
      const ring = this.gateRing = this.g.zoneDecal("ring", .956);
      ring.x = gate.x;
      ring.y = gate.y;
      ring.w = ring.h = 2 * gateRadius;
      ring.floor = this.g.world3d.heightAt(gate.x, gate.y);
      ring.mat.depthTest = false;
      ring.mesh.renderOrder = 10;
      ring.setTint(.38, .88, 1);
      ring.progress = 1;
    }

    drawMinimapTarget(ctx, project, scale, size) {
      if (!this.gateRing) return;
      const [x, y] = project(gate.x, gate.y);
      const radius = 5 * scale;
      const clamp = n => Math.max(radius + scale, Math.min(size - radius - scale, n));
      ctx.save();
      ctx.beginPath();
      ctx.arc(clamp(x), clamp(y), radius, 0, 2 * Math.PI);
      ctx.fillStyle = "#16395e";
      ctx.fill();
      ctx.strokeStyle = "#65e4ff";
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
      ctx.restore();
    }

    clearGate() {
      this.gateRing?.dispose();
      this.gateRing = null;
      this.target = null;
    }

    updateObjective() {
      const count = this.defeated + "/" + this.g.script.bosses.length;
      this.questText(text("Defeat the MVPs", "擊敗闇職業 MVP", "Derrote os MVPs") + "  " + count);
    }

    step(dt, cutscene) {
      for (const member of this.actors) member.update(dt);
      const game = this.g;
      this.experiment?.updateView(dt * 1000, game.time);
      if (cutscene || game.state !== "playing" || game.player.dead) return;
      if (this.phase === "gate") {
        // A prior visit doesn't count. Only the director scene releases the final MVP.
        const { x, y } = game.player;
        if (Math.hypot(x - gate.x, y - gate.y) > gateRadius ||
            !game.walk.lineClear(x, y, gate.x, gate.y)) return;
        this.clearGate();
        this.phase = "director";
      } else if (this.phase === "finalBattle" && this.defeated === game.script.bosses.length) {
        this.phase = "ending";
      } else {
        if (game.nextBoss === this.defeated && game.time >= this.nextAt) this.spawnNext(game.spawnPoint());
        return;
      }
      this.begin();
      this.atGate().catch(error => this.sceneError(error));
    }

    spawnNext(spawn) {
      const game = this.g;
      const next = game.script.bosses[game.nextBoss];
      if (!spawn || !next) return;
      const boss = game.spawnBoss(next.id, spawn.x, spawn.y);
      if (!boss) return;
      game.nextBoss++;
      this.updateObjective();
      music("boss");
      if (game.nextBoss === game.script.bosses.length) game.clearMobs();
      return boss;
    }

    async atGate() {
      const game = this.g;
      game.fadeMobs();
      this.questText("");
      game.releaseKeys();
      game.movePath = null;
      await this.blackout(1, .45);
      if (this.disposed) return;
      const director = cell(48, 69), player = cell(50, 74);
      const exit = cell(49, 65);
      const wide = shot(55, 84, 8, 49, 72, 42);
      this.cut(wide);
      if (this.phase === "ending") {
        this.placePlayer(player, exit);
        this.group(exit, { haru: cell(49, 70), lain: cell(52, 72), selene: cell(47, 73) });
        await this.blackout(0, .5);
        await this.say("haru", text("Damn it, he got away.", "可惡，被他逃走了。", "Droga, ele escapou."));
        this.party.selene.face(this.party.haru.x, this.party.haru.y);
        await this.say("selene", text("Let's head back for now.", "我們先回去吧。", "Vamos voltar por enquanto."));
        this.hush();
        await this.blackout(1, .65);
        this.finish();
        return;
      }
      this.placePlayer(player, director);
      this.group(director, { selene: cell(47, 73) });
      const chief = this.npc("npc_lab_director", director.x, director.y, player.x, player.y);
      this.actors.push(chief);
      await this.blackout(0, .5);
      await this.say("director", text("Ten years, Selene. You still knock the same way.", "十年了，Selene。妳敲門的方式還是一點都沒變。", "Dez anos, Selene. Você ainda bate na porta do mesmo jeito."));
      await this.say("selene", text("The princess sent us. She wants to know why.", "公主託我們來找你。她想知道，為什麼是你？", "A princesa nos enviou. Ela quer saber por quê."));
      this.hush();
      await this.pan(wide, shot(53, 76, 4, 48, 69, 38), .7);
      await this.say("director", text(
        "She used to ask me that every day. I must finish the experiment. I won't let anyone ruin it!",
        "她小時候也總有問不完的為什麼。實驗必須完成，我不會讓任何人破壞的！",
          "Ela me perguntava isso todo dia. Preciso concluir o experimento. Não vou deixar ninguém estragar tudo!"));
      await this.say("selene", text("You owe her an answer.", "你欠她一個答案。", "Você deve uma resposta a ela."));
      chief.face(player.x, player.y);
      await this.say("director", text("Try to stay alive first.", "先活下來再說吧。", "Primeiro, tentem sobreviver."));
      this.hush();
      this.cut(wide);
      await this.walk(chief, exit.x, exit.y, 185);
      await this.fadeOut([chief.view], .25);
      if (this.disposed) return;
      this.hideActors();
      // Reveal the actual boss before combat and the HUD resume.
      const boss = this.spawnNext(director);
      if (boss) {
        boss.face(player.x - boss.x, player.y - boss.y);
        boss.sprite.play("idle");
        await this.pan(wide, shot(54, 78, 5, 48, 68.5, 40), .35);
        await this.wait(.65);
      }
      await this.backToPlayer(.5);
      if (boss) boss.sprite.play("walk");
      this.startFinalBattle();
    }

    startFinalBattle() {
      if (this.disposed) return;
      this.hideActors();
      this.phase = "finalBattle";
      this.nextAt = this.g.time;
      this.updateObjective();
      this.end();
    }

    finish() {
      if (this.disposed) return;
      this.phase = "done";
      this.end();
      this.fadeEl.classList.remove("on");
      this.g.storyWin();
    }
  };
}
