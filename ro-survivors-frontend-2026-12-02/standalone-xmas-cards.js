// Snow Festival T4 cards (docs/xmas-cards.md). Normal monsters drop their cards in battle; the
// boss cards come out of the Christmas balls at Santa's, like the Lantern Festival's boss cards.
// Christmas Jakk uses the unused Jakk card ID and art; Christmas Goblin and Christmas Orc get new
// IDs whose manifest entries point at the Goblin and Orc Warrior art.

export const XMAS_CARDS = Object.freeze({
  cookie_xmas: 4235, marin: 4196, garm_baby: 4323, cookie: 4293, cruiser: 4297, mystcase: 4206,
  xmas_jakk: 4109, ice_titan: 4417, snowier: 4415, antonio: 4243, xmas_goblin: 95101, xmas_orc: 95102,
  knight_of_windstorm: 4318, garm: 4324,
});

// Ball index (standalone-xmas.js XMAS_BALLS) -> cards and the chance that one opening gives a card.
// Same odds as the Lantern Festival: festival ball 1%, the two MVP balls 2%.
export const XMAS_BALL_CARDS = Object.freeze({
  3: Object.freeze([4109, 4417, 4415, 4243, 95101, 95102]),
  4: Object.freeze([4318]),
  5: Object.freeze([4324]),
});
export const XMAS_BALL_CARD_RATES = Object.freeze({ 3: .01, 4: .02, 5: .02 });

export const COOKIE_FEAST = Object.freeze({ kills: 25, heal: .05 });
export const MARIN_CHILL = Object.freeze({ chance: .05, seconds: 2 });
export const GARM_BABY_BITE = .25;
export const CRUISER_RANGE = Object.freeze({ distance: 240, damage: .12 });
export const PUMPKIN = Object.freeze({ crit: .03, radius: 90, cooldown: 3, delay: .12 });
export const ICE_TITAN_GUARD = Object.freeze({ chance: .10, seconds: 2 });
export const ANTONIO_GIFT = Object.freeze({ every: 20, heal: .05, distance: 70 });
export const GOBLIN_SNOWBALL = Object.freeze({ chance: .05, seconds: 3 });
export const ORC_RAGE = Object.freeze({ reduction: .10, damage: .05 });
export const STORM_GUST = Object.freeze({ damage: .10, chance: .03, radius: 140, power: 3, freeze: 2, cooldown: 8, delay: .1 });
export const GARM_HOWL = Object.freeze({ hp: .04, speed: .05, threshold: .30, radius: 300, freeze: 3, immune: 2, cooldown: 60 });

// The two MVP cards count once per character, like Timeholder.
export const XMAS_UNIQUE_CARDS = Object.freeze([4318, 4324]);

const percent = value => `${Math.round(value * 1000) / 10}%`;

export function registerXmasCards(define, { vit, agi, str, armor, flee, crit, speed, damage, reduction, maxHpPct, zeny, lowHpDamage, extra, text }) {
  define(4235, "cookie_xmas", "headgear", [
    vit(1), extra("xmasCookieHeal", amount => text(
      `Cada ${COOKIE_FEAST.kills} monstruos derrotados recuperas el ${percent(amount)} de tus PS máximos.`,
      `Every ${COOKIE_FEAST.kills} monsters defeated restores ${percent(amount)} of max HP.`,
      `每擊殺 ${COOKIE_FEAST.kills} 隻怪物，回復最大 HP 的 ${percent(amount)}。`,
      `A cada ${COOKIE_FEAST.kills} monstros derrotados, recupera ${percent(amount)} do HP máximo.`,
      `モンスターを${COOKIE_FEAST.kills}体倒すごとに最大HPの${percent(amount)}を回復。`
    ))(COOKIE_FEAST.heal),
  ]);
  define(4196, "marin", "weapon", [
    extra("xmasChillChance", chance => text(
      `${percent(chance)} de probabilidad al golpear de enfriar al objetivo ${MARIN_CHILL.seconds} s: se mueve a la mitad de velocidad (jefes, ${MARIN_CHILL.seconds / 2} s).`,
      `${percent(chance)} chance on hit to chill the target for ${MARIN_CHILL.seconds}s, halving its movement speed (bosses: ${MARIN_CHILL.seconds / 2}s).`,
      `攻擊命中時有 ${percent(chance)} 機率使目標冰冷 ${MARIN_CHILL.seconds} 秒，移動速度減半（首領 ${MARIN_CHILL.seconds / 2} 秒）。`,
      `${percent(chance)} de chance ao acertar de congelar levemente o alvo por ${MARIN_CHILL.seconds} s, reduzindo a velocidade pela metade (chefes: ${MARIN_CHILL.seconds / 2} s).`,
      `攻撃命中時、${percent(chance)}の確率で対象を${MARIN_CHILL.seconds}秒間冷やし、移動速度を半減（ボスは${MARIN_CHILL.seconds / 2}秒）。`
    ))(MARIN_CHILL.chance),
  ]);
  define(4323, "garm_baby", "weapon", [
    extra("xmasFrozenDamage", amount => text(
      `+${percent(amount)} de daño a enemigos congelados o enfriados.`,
      `+${percent(amount)} damage to frozen or chilled enemies.`,
      `對凍結或冰冷中的敵人傷害 +${percent(amount)}。`,
      `+${percent(amount)} de dano contra inimigos congelados ou resfriados.`,
      `凍結または冷却中の敵へのダメージ+${percent(amount)}。`
    ))(GARM_BABY_BITE),
  ]);
  define(4293, "cookie", "shoes", [speed(.05)]);
  define(4297, "cruiser", "accessory", [
    extra("xmasFarDamage", amount => text(
      `+${percent(amount)} de daño si el objetivo está a ${CRUISER_RANGE.distance} o más al recibir el golpe.`,
      `+${percent(amount)} damage when the target is at least ${CRUISER_RANGE.distance} away as the hit lands.`,
      `命中時與目標距離 ${CRUISER_RANGE.distance} 以上，傷害 +${percent(amount)}。`,
      `+${percent(amount)} de dano quando o alvo está a ${CRUISER_RANGE.distance} ou mais no momento do acerto.`,
      `命中時に対象との距離が${CRUISER_RANGE.distance}以上ならダメージ+${percent(amount)}。`
    ))(CRUISER_RANGE.damage),
  ]);
  define(4206, "mystcase", "garment", [flee(.02), zeny(.15)]);
  define(4109, "xmas_jakk", "headgear", [
    crit(PUMPKIN.crit), extra("xmasPumpkin", amount => text(
      `<strong>Al hacer un crítico</strong>, una calabaza explota en el objetivo e inflige a los demás enemigos a ${PUMPKIN.radius} el ${percent(amount)} de ese golpe.\nRecarga de ${PUMPKIN.cooldown} s.`,
      `<strong>On a critical hit</strong>, a pumpkin bursts on the target and deals ${percent(amount)} of that hit to other enemies within ${PUMPKIN.radius}.\n${PUMPKIN.cooldown}-second cooldown.`,
      `<strong>暴擊時</strong>，在目標處炸出南瓜，對半徑 ${PUMPKIN.radius} 內的其他敵人造成該次傷害 ${percent(amount)} 的傷害。\n冷卻 ${PUMPKIN.cooldown} 秒。`,
      `<strong>Ao acertar um crítico</strong>, uma abóbora explode no alvo e causa ${percent(amount)} desse golpe aos outros inimigos a até ${PUMPKIN.radius}.\nRecarga de ${PUMPKIN.cooldown} s.`,
      `<strong>クリティカル時</strong>、対象でカボチャが破裂し、半径${PUMPKIN.radius}内の他の敵にその攻撃の${percent(amount)}のダメージ。\n再使用まで${PUMPKIN.cooldown}秒。`
    ))(1),
  ]);
  define(4417, "ice_titan", "armor", [
    vit(2), extra("xmasIceGuard", chance => text(
      `${percent(chance)} de probabilidad al recibir un ataque cuerpo a cuerpo de congelar al atacante ${ICE_TITAN_GUARD.seconds} s. Los jefes son inmunes.`,
      `${percent(chance)} chance when hit in melee to freeze the attacker for ${ICE_TITAN_GUARD.seconds}s. Bosses are immune.`,
      `受到近戰攻擊時有 ${percent(chance)} 機率使攻擊者凍結 ${ICE_TITAN_GUARD.seconds} 秒。首領免疫。`,
      `${percent(chance)} de chance ao sofrer um ataque corpo a corpo de congelar o atacante por ${ICE_TITAN_GUARD.seconds} s. Chefes são imunes.`,
      `近接攻撃を受けた時、${percent(chance)}の確率で攻撃者を${ICE_TITAN_GUARD.seconds}秒間凍結。ボスは無効。`
    ))(ICE_TITAN_GUARD.chance),
  ]);
  define(4415, "snowier", "garment", [maxHpPct(.08)]);
  define(4243, "antonio", "shield", [
    reduction(.03), extra("xmasGiftHeal", amount => text(
      `Cada ${ANTONIO_GIFT.every} s cae una carne a tu lado; al recogerla recuperas el ${percent(amount)} de tus PS máximos.`,
      `Every ${ANTONIO_GIFT.every}s a piece of meat drops beside you; picking it up restores ${percent(amount)} of max HP.`,
      `每 ${ANTONIO_GIFT.every} 秒在身旁掉落一份補血肉，拾取回復最大 HP 的 ${percent(amount)}。`,
      `A cada ${ANTONIO_GIFT.every} s cai uma carne ao seu lado; ao pegá-la, recupera ${percent(amount)} do HP máximo.`,
      `${ANTONIO_GIFT.every}秒ごとに足元に肉が落ち、拾うと最大HPの${percent(amount)}を回復。`
    ))(ANTONIO_GIFT.heal),
  ]);
  define(95101, "xmas_goblin", "shoes", [
    agi(2), extra("xmasSnowball", chance => text(
      `${percent(chance)} de probabilidad al golpear de pegar una bola de nieve que ralentiza al objetivo ${GOBLIN_SNOWBALL.seconds} s (jefes, ${GOBLIN_SNOWBALL.seconds / 2} s).`,
      `${percent(chance)} chance on hit to stick a snowball that slows the target for ${GOBLIN_SNOWBALL.seconds}s (bosses: ${GOBLIN_SNOWBALL.seconds / 2}s).`,
      `攻擊命中時有 ${percent(chance)} 機率黏上雪球，使目標減速 ${GOBLIN_SNOWBALL.seconds} 秒（首領 ${GOBLIN_SNOWBALL.seconds / 2} 秒）。`,
      `${percent(chance)} de chance ao acertar de grudar uma bola de neve que deixa o alvo lento por ${GOBLIN_SNOWBALL.seconds} s (chefes: ${GOBLIN_SNOWBALL.seconds / 2} s).`,
      `攻撃命中時、${percent(chance)}の確率で雪玉をくっつけ、対象を${GOBLIN_SNOWBALL.seconds}秒間減速（ボスは${GOBLIN_SNOWBALL.seconds / 2}秒）。`
    ))(GOBLIN_SNOWBALL.chance),
  ]);
  define(95102, "xmas_orc", "shield", [
    str(1), armor(1), lowHpDamage(ORC_RAGE.damage), extra("xmasLowHpGuard", amount => text(
      `Con menos del 40% de vida recibes un ${percent(amount)} menos de daño.`,
      `Below 40% HP, damage taken -${percent(amount)}.`,
      `HP 低於 40% 時，受到的傷害 -${percent(amount)}。`,
      `Com menos de 40% de HP, dano recebido -${percent(amount)}.`,
      `HPが40%未満の時、被ダメージ-${percent(amount)}。`
    ))(ORC_RAGE.reduction),
  ]);
  define(4318, "knight_of_windstorm", "weapon", [
    damage(STORM_GUST.damage), extra("xmasStormGust", chance => text(
      `<strong>Al golpear</strong>, ${percent(chance)} de probabilidad de lanzar Tormenta de nieve en el objetivo: inflige 3 veces tu mayor valor entre ATK y MATK a los enemigos a ${STORM_GUST.radius} y congela ${STORM_GUST.freeze} s a los monstruos normales y de élite.\nRecarga de ${STORM_GUST.cooldown} s. Solo se aplica una carta por personaje.`,
      `<strong>On hit</strong>, ${percent(chance)} chance to cast Storm Gust on the target: deals 3× the higher of ATK and MATK to enemies within ${STORM_GUST.radius} and freezes normal and elite monsters for ${STORM_GUST.freeze}s.\n${STORM_GUST.cooldown}-second cooldown. Only one copy counts per character.`,
      `<strong>攻擊命中時</strong>有 ${percent(chance)} 機率在目標處施放暴風雪：對半徑 ${STORM_GUST.radius} 內的敵人造成 ATK 或 MATK 較高者 ×3 的傷害，並凍結一般及菁英怪物 ${STORM_GUST.freeze} 秒。\n冷卻 ${STORM_GUST.cooldown} 秒。同名卡片只計一次。`,
      `<strong>Ao acertar</strong>, ${percent(chance)} de chance de lançar Nevasca no alvo: causa 3× o maior entre ATK e MATK aos inimigos a até ${STORM_GUST.radius} e congela monstros normais e de elite por ${STORM_GUST.freeze} s.\nRecarga de ${STORM_GUST.cooldown} s. Apenas uma carta por personagem.`,
      `<strong>攻撃命中時</strong>、${percent(chance)}の確率で対象にストームガストを発動：半径${STORM_GUST.radius}内の敵にATKとMATKの高い方の3倍のダメージを与え、一般・エリートモンスターを${STORM_GUST.freeze}秒間凍結。\n再使用まで${STORM_GUST.cooldown}秒。同名カードは1枚のみ有効。`
    ))(STORM_GUST.chance),
  ]);
  define(4324, "garm", "accessory", [
    maxHpPct(GARM_HOWL.hp), speed(GARM_HOWL.speed), extra("xmasHowl", () => text(
      `<strong>Cuando tus PS bajan del ${percent(GARM_HOWL.threshold)}</strong>, aúllas: congelas ${GARM_HOWL.freeze} s a los monstruos normales y de élite a ${GARM_HOWL.radius} y no recibes daño durante ${GARM_HOWL.immune} s.\nRecarga de ${GARM_HOWL.cooldown} s. Solo se aplica una carta por personaje.`,
      `<strong>When your HP drops below ${percent(GARM_HOWL.threshold)}</strong>, you howl: normal and elite monsters within ${GARM_HOWL.radius} freeze for ${GARM_HOWL.freeze}s and you take no damage for ${GARM_HOWL.immune}s.\n${GARM_HOWL.cooldown}-second cooldown. Only one copy counts per character.`,
      `<strong>HP 降到 ${percent(GARM_HOWL.threshold)} 以下時</strong>發出冰原長嚎：凍結半徑 ${GARM_HOWL.radius} 內的一般及菁英怪物 ${GARM_HOWL.freeze} 秒，自己 ${GARM_HOWL.immune} 秒內不受傷害。\n冷卻 ${GARM_HOWL.cooldown} 秒。同名卡片只計一次。`,
      `<strong>Quando seu HP cai abaixo de ${percent(GARM_HOWL.threshold)}</strong>, você uiva: monstros normais e de elite a até ${GARM_HOWL.radius} congelam por ${GARM_HOWL.freeze} s e você não sofre dano por ${GARM_HOWL.immune} s.\nRecarga de ${GARM_HOWL.cooldown} s. Apenas uma carta por personagem.`,
      `<strong>HPが${percent(GARM_HOWL.threshold)}未満になった時</strong>、遠吠え：半径${GARM_HOWL.radius}内の一般・エリートモンスターを${GARM_HOWL.freeze}秒間凍結し、${GARM_HOWL.immune}秒間ダメージを受けない。\n再使用まで${GARM_HOWL.cooldown}秒。同名カードは1枚のみ有効。`
    ))(1),
  ]);
}

const alive = (game, enemy) => enemy && !enemy.dead && !enemy.removed && enemy.hp > 0 && !(enemy.hiddenUntil > game.time) && !enemy.trap;

function freeze(game, enemy, seconds) {
  if (!alive(game, enemy) || enemy.def.boss) return false;
  enemy.freezeUntil = Math.max(enemy.freezeUntil, game.time + seconds);
  enemy.petrified = false;
  return true;
}

// Damage the card deals itself skips crits, lifesteal, on-hit effects and other cards, so it never chains.
function cardDamage(game, enemy, amount, cardId) {
  if (alive(game, enemy) && amount > 0) game.cardCounterDamage(enemy, Math.max(1, Math.round(amount)), cardId);
}

// In PvP only the plain stat bonuses of these cards apply, as with Timeholder.
export function xmasCardDamage(game, enemy) {
  const { xmasFrozenDamage = 0, xmasFarDamage = 0 } = game.stats.ext;
  if (game.pvp) return 1;
  let mult = 1;
  if (xmasFrozenDamage && (enemy.freezeUntil > game.time || enemy.chillUntil > game.time)) mult *= 1 + xmasFrozenDamage;
  if (xmasFarDamage) {
    const dx = enemy.x - game.player.x, dy = enemy.y - game.player.y;
    if (dx * dx + dy * dy >= CRUISER_RANGE.distance ** 2) mult *= 1 + xmasFarDamage;
  }
  return mult;
}

// Below 40% HP (the game's lowHp, which Berserk also turns on). Added to the damage reduction sum, under its cap.
export function xmasCardResistance(game) {
  const guard = game.stats.ext.xmasLowHpGuard ?? 0;
  return guard && !game.pvp && game.lowHp() ? guard : 0;
}

export function xmasCardOnHit(game, enemy, damage, fx) {
  const ext = game.stats.ext;
  if (damage <= 0 || game.pvp || !alive(game, enemy)) return;
  if (ext.xmasChillChance && Math.random() < ext.xmasChillChance) {
    const until = game.time + MARIN_CHILL.seconds * (enemy.def.boss ? .5 : 1);
    enemy.slowUntil = Math.max(enemy.slowUntil, until);
    enemy.chillUntil = Math.max(enemy.chillUntil, until);
  }
  if (ext.xmasSnowball && Math.random() < ext.xmasSnowball) game.applyStatus(enemy, { slow: GOBLIN_SNOWBALL.seconds });
  if (ext.xmasStormGust && !(game.xmasStormReadyAt > game.time) && Math.random() < ext.xmasStormGust) {
    game.xmasStormReadyAt = game.time + STORM_GUST.cooldown;
    const { x, y } = enemy;
    const amount = STORM_GUST.power * Math.max(game.stats.atk, game.stats.matk);
    fx?.impact(game, "water", x, y, STORM_GUST.radius);
      // Resolve after the current hit so a kill here never races the hit that triggered it.
    game.schedule(STORM_GUST.delay, () => {
      if (game.player.dead) return;
      for (const target of game.enemiesInRadius(x, y, STORM_GUST.radius)) {
        if (!alive(game, target)) continue;
        freeze(game, target, STORM_GUST.freeze);
        cardDamage(game, target, amount, 4318);
      }
      fx?.ring(game, x, y, STORM_GUST.radius, 0x9fd8ff, 420);
    });
  }
}

export function xmasCardOnCrit(game, enemy, damage, fx) {
  const share = game.stats.ext.xmasPumpkin;
  if (!share || damage <= 0 || game.pvp || game.xmasPumpkinReadyAt > game.time) return false;
  const { x, y } = enemy;
  const targets = game.enemiesInRadius(x, y, PUMPKIN.radius).filter(target => target !== enemy && alive(game, target));
  if (!targets.length) return false;
  game.xmasPumpkinReadyAt = game.time + PUMPKIN.cooldown;
  fx?.impact(game, "fire", x, y, PUMPKIN.radius);
  game.schedule(PUMPKIN.delay, () => {
    for (const target of targets) cardDamage(game, target, damage * share, 4109);
  });
  return true;
}

export function xmasCardOnKill(game) {
  const heal = game.stats.ext.xmasCookieHeal;
  if (!heal || game.pvp || game.player.dead) return;
  game.xmasCookieKills = (game.xmasCookieKills ?? 0) + 1;
  if (game.xmasCookieKills < COOKIE_FEAST.kills) return;
  game.xmasCookieKills = 0;
  game.healPlayer(game.stats.maxHp * heal);
}

export function xmasCardTick(game, fx) {
  const heal = game.stats.ext.xmasGiftHeal;
  if (!heal || game.pvp || game.player.dead) return;
  if (game.xmasGiftAt == null) game.xmasGiftAt = game.time + ANTONIO_GIFT.every;
  if (game.time < game.xmasGiftAt) return;
  game.xmasGiftAt = game.time + ANTONIO_GIFT.every;
  const angle = Math.random() * Math.PI * 2;
  let x = game.player.x + Math.cos(angle) * ANTONIO_GIFT.distance;
  let y = game.player.y + Math.sin(angle) * ANTONIO_GIFT.distance;
  if (game.walk) [x, y] = game.walk.nearestWalkable(x, y);
  fx?.meat(game, x, y, heal);
}

// Runs among the damage-taken hooks: this hit still lands, the next ones for 2 s do not.
export function xmasCardHurt(game, damage, fx) {
  if (!game.stats.ext.xmasHowl || game.pvp || damage <= 0 || game.xmasHowlReadyAt > game.time) return damage;
  const max = game.stats.maxHp, line = max * GARM_HOWL.threshold;
  if (game.hp <= line || game.hp - damage > line || game.hp - damage <= 0) return damage;
  game.xmasHowlReadyAt = game.time + GARM_HOWL.cooldown;
  const { x, y } = game.player;
  for (const enemy of game.enemiesInRadius(x, y, GARM_HOWL.radius)) freeze(game, enemy, GARM_HOWL.freeze);
  game.addBuff("immune", 1, GARM_HOWL.immune);
  fx?.ring(game, x, y, GARM_HOWL.radius, 0xd8f4ff, 600);
  fx?.impact(game, "water", x, y, GARM_HOWL.radius * .5);
  fx?.sound("xmas_garm_stand");
  return damage;
}

// Melee, as for High Orc's reflect: the attacker stands against the player.
export function xmasIceTitanGuard(game, attacker) {
  const chance = game.stats.ext.xmasIceGuard;
  if (!chance || !attacker?.def || game.pvp || attacker.def.boss || !alive(game, attacker)) return false;
  const reach = attacker.def.radius + 16;
  if (Math.hypot(attacker.x - game.player.x, attacker.y - game.player.y) >= reach) return false;
  if (Math.random() >= chance) return false;
  return freeze(game, attacker, ICE_TITAN_GUARD.seconds);
}

export function installXmasCardHooks(hooks, fx) {
  hooks.damageMult.push((game, enemy) => xmasCardDamage(game, enemy));
  hooks.hit.push((game, enemy, damage) => xmasCardOnHit(game, enemy, damage, fx));
  hooks.kill.push(game => xmasCardOnKill(game));
  hooks.tick.push(game => xmasCardTick(game, fx));
  hooks.hurt.push((game, damage) => xmasCardHurt(game, damage, fx));
}

const timers = { xmasStormReadyAt: STORM_GUST.cooldown, xmasPumpkinReadyAt: PUMPKIN.cooldown,
  xmasHowlReadyAt: GARM_HOWL.cooldown, xmasGiftAt: ANTONIO_GIFT.every };

export function captureXmasCardState(game) {
  const left = {};
  for (const key of Object.keys(timers)) {
    if (game[key] > game.time) left[key] = game[key] - game.time;
  }
  if (game.xmasCookieKills > 0) left.xmasCookieKills = game.xmasCookieKills;
  return Object.keys(left).length ? { xmasCardState: left } : {};
}

export function restoreXmasCardState(game, saved) {
  if (!saved) return;
  for (const [key, max] of Object.entries(timers)) {
    if (Number.isFinite(saved[key]) && saved[key] > 0) game[key] = game.time + Math.min(saved[key], max);
  }
  if (Number.isInteger(saved.xmasCookieKills) && saved.xmasCookieKills > 0) {
    game.xmasCookieKills = Math.min(saved.xmasCookieKills, COOKIE_FEAST.kills - 1);
  }
}
