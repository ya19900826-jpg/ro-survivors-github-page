import { advancedSkillsFor } from "./standalone-advanced-skills.js";
import { extensions } from "./extensions/index.js";
import { ALICE_PET, KNIGHTS_ID, KNIGHTS_STAGE, PRISON_ID } from "./standalone-glast-heim.js";
import { glastAdvancement } from "./standalone-glast-heim-story.js";
import { AWAKENING, AWAKENING_JOBS } from "./standalone-awakening.js";
import { PARTY_LIMIT, PARTY_STAGES } from "./standalone-party-protocol.js";
import { QUICK_PARTY_STAGES, QUICK_PARTY_PACE, QUICK_PARTY_WAIT } from "./standalone-town-quick-party.js";
import { TIME_STOP } from "./standalone-time-stop.js";
import { MAYA_CARD, MAYA_WORLD_LOOT, WORLD_BOSS_RANK_LIMIT, WORLD_BOSS_BURROW_BONUS,
  WORLD_BOSS_POINTS_PER_BAR, WORLD_BOSS_RUN_SECS, WORLD_BOSS_PACE } from "./standalone-world-boss-protocol.js";
import { FURY_SECONDS, BOSS_FURY_MULTIPLIER } from "./standalone-boss-fury.js";
import { ARENA_CAP } from "./standalone-world-boss-arena-protocol.js";
import { ANT_NEST_WORLD_WAVES, MAYA_EGGS, MAYA_PHASES, WORLD_BOSS_BURROW_LOOT_CHANCE } from "./standalone-ant-hell.js";
import { PVP_SECONDS, PVP_DELAY_MS, PVP_FORWARD_HP, PVP_FORWARD_DAMAGE, PVP_CHEST_SECONDS, PVP_TRIP } from "./standalone-pvp-protocol.js";
import { STANDALONE_TOWER_RESUME_WINDOW } from "./standalone-tower.js";

const percent = value => Math.round(value * 100) + "%";
const clock = seconds => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
// Keep the original slot, stat and combat references alongside the standalone
// guides. All names, portraits and tables are resolved in the current language.
export function createWikiLibrary(data) {
  const { tr, wikiLink, box, banner, paragraph: p, image, sprite, art, icon, item, card, mob, stages, jobs } = data;
  const t = (zh, en) => tr(en, en, zh, en, en);
  const pages = new Map(data.native.map(page => [page.id,{...page}]));
  const stage = id => stages.find(s => s.id === id);
  const face = id => image(sprite(id,1));
  const group = {
    basics: tr("Primeros pasos","Getting started","冒險入門","Primeiros passos","はじめに"),
    world: tr("Mundo","World","遠征與活動","Mundo","遠征とイベント"),
    character: tr("Personaje","Character","角色養成","Personagem","キャラクター"),
    loot: tr("Botín","Loot","裝備與收藏","Saque","装備と収集"),
    combat: tr("Combate","Combat","戰鬥機制","Combate","戦闘"),
    online: tr("En línea","Online","南門與公會","Online","オンライン"),
  };
  const groups = [
    ["",["home"]],
    [group.basics,["start","plaza","saves","more"]],
    [group.world,["stages","monsters","festival","special","tower"]],
    [group.character,["jobs","skills","talents","progress","stats","deity","pets"]],
    [group.loot,["equip","cards","gear","jewels","collection","quality"]],
    [group.combat,["run","damage","survival","curves"]],
    [group.online,["online","friends","pvp","guild","war"]],
  ];
  function add(id, name, sub, portrait, background, body) {
    const category = groups.find(([,ids]) => ids.includes(id))[0];
    pages.set(id, { id, name:()=>name, sub:()=>sub, face:()=>face(portrait),
      render: indexing => banner(name,sub,category,{art:art(background),face:indexing ? "" : image(sprite(portrait,1.8))}) + body(indexing) });
  }
  const links = (...ids) => `<div class="wk-links" data-wk-skip>${ids.map(id=>wikiLink(id,pages.get(id).name())).join("")}</div>`;
  const article = (title,...lines) => box(title, lines.map(p).join(""));
  function appendGuide(id, renderGuide) {
    const page = pages.get(id), render = page.render;
    page.render = indexing => render(indexing) + renderGuide();
  }
  const npc = (id,title,body,to) => `<div class="wk-npc"><span class="wk-npc-face">${face(id)}</span><div>
    <b>${title}</b><small>${body}</small>${to ? links(to) : ""}</div></div>`;
  const home = t("冒險百科","Adventurer’s guide");
  pages.set("home", {id:"home",name:()=>home,sub:()=>t("圖書館總覽","Library index"),face:()=>face("npc_librarian"),
    render() {
      const featured = [
        ["stages","payon","mastering",stages.length,t("張地圖","maps")],
        ["skills","glast_heim","npc_knight",jobs.length,t("種職業","jobs")],
        ["cards","xmas","marin",data.cardCount(),t("張卡片","cards")],
      ];
      return banner(home, t("從第一場遠征到普隆德拉公會戰","From your first expedition to the siege of Prontera"),
        "RO Survivors", {art:art("prontera"), face:image(sprite("npc_librarian",2))}) +
        `<div class="wk-featured">${featured.map(([id,map,portrait,count,unit])=>`
          <button type="button" data-wk-go="${id}" style="--art:url('${art(map)}')">${image(sprite(portrait,1.5))}
          <span><b>${pages.get(id).name()}</b><small>${count} ${unit} ›</small></span></button>`).join("")}</div>
        <div class="wk-directory">${groups.slice(1).map(([title,ids])=>`<section><h3>${title}</h3>
        ${ids.map(id=>`<button type="button" data-wk-go="${id}"><span>${pages.get(id).face()}</span>${pages.get(id).name()}<i>›</i></button>`).join("")}</section>`).join("")}</div>`;
    }});

  add("plaza",t("廣場與南門","Plaza & South Gate"),t("NPC 位置與服務","NPCs and services"),"npc_knight","prontera",()=>
    p(t("噴泉廣場可單人整備。南門能看到其他玩家，從出生點往上走，沿城門兩側就能找到同一批服務。靠近後按交談鍵，或直接點選 NPC。",
      "Prepare in the fountain plaza or meet other players at the South Gate. Walk toward the gate and interact with the NPCs on either side.")) +
    box(t("南門右側｜遠征與裝備","East side · Expeditions & gear"),`<div class="wk-npcs">` +
      npc("npc_knight",t("遠征隊長","Expedition Captain"),t("單人選關、續玩、組隊與快速組隊。","Solo, resume, party and quick party."),"stages") +
      npc("npc_vendor",t("礦石商人","Ore Merchant"),t("賣裝備與卡片換卡普拉點數，購買精煉礦石。選角畫面也能賣裝。","Sell gear and cards for Kafra Points and buy refine ores. Also available at character selection."),"gear") +
      npc("npc_weapons",t("武器商人","Weapon Merchant"),t("補買初始武器，或在收藏商店查找其他職業的裝備。","Buy starter weapons or browse the Collection shop."),"collection") +
      npc("npc_postman",t("郵差","Mail Carrier"),t("只在南門，位於武器商人右下方。訪客與登入玩家都能收到公告和活動信。登入後可在「管理員信箱」寫信、查看回覆及領取獎勵。驚嘆號表示有未讀信件或未領附件。","Only at the South Gate, southeast of the Weapon Merchant. Guests and signed-in players receive announcements and event letters. Sign in to contact the admin, read replies and claim rewards. An exclamation mark means unread mail or unclaimed attachments.")) +
      npc("npc_smith",t("鐵匠忽克連","Hollgrehenn"),t("精煉到 +4 安全。從 +5 起失敗會損毀裝備。","Refining is safe up to +4. Failure from +5 destroys the item."),"gear") +
      npc("npc_jeweler",t("珠寶商","Jeweler"),t("粉碎、製作與鑲嵌 T3 以上裝備的寶石。","Break, craft and socket jewels for T3+ gear."),"jewels") +
      npc("npc_lantern_girl",t("節慶主持人","Festival Host"),t("燈籠節與扭蛋。後方城牆旁是「特殊副本」。","Lantern Festival and capsules. Special Dungeons is by the wall behind her."),"special") +
      npc(data.santa,t("聖誕老人","Santa Claus"),t("在節慶主持人右側。開禮物、製作許願襪或前往薑餅城。","To the right of the host. Open gifts, craft stockings or visit Lutie."),"festival") + "</div>") +
    box(t("南門左側｜角色服務","West side · Character services"),'<div class="wk-npcs">' +
      npc("npc_minister",t("事蹟記錄者","Chronicler"),t("查成就，花事蹟點數解鎖重抽、放逐、專注與復活。","View achievements and spend points on rerolls, banish, focus and revival."),"more") +
      npc("npc_petkeeper",t("寵物管理員","Pet Keeper"),t("購買寵物配件、進化忠誠的寵物。","Buy accessories or evolve loyal pets."),"pets") +
      npc("npc_stylist",t("造型師","Stylist"),t("免費更換髮型、髮色與服裝染色。","Change hairstyle, hair color and dye for free.")) +
      npc("npc_kafra",t("預設組合卡普拉","Preset Kafra"),data.presetHelp()) +
      npc("npc_librarian",t("圖書館員","Librarian"),t("首頁的 Wiki 按鈕也能開啟這本百科。","You can also open this guide from the title screen."),"home") + "</div>") +
    article(t("技能測試場","Skill testing ground"),
      t("在噴泉廣場找遠征隊長右側的圖書館員。選一招技能、單隻或一群波利及寶箱道具，再選 15 張普通升級卡。測試沿用角色的裝備和天賦。",
        "Visit the librarian to the right of the Expedition Captain in the fountain plaza. Choose one skill, a single Poring or a group, chest items and 15 common upgrades. Your gear and talents carry over."),
      t("測試持續 5 分鐘。可複製總傷害、每秒傷害與每 30 秒的統計。測試沒有經驗或掉寶，也不會覆蓋未完成的遠征。",
        "After five minutes, copy your total damage, DPS and 30-second breakdown. Practice gives no EXP or loot and keeps your saved expedition intact.")) +
    article(t("噴泉廣場限定","Fountain plaza"),t("找塔之守護者挑戰無盡之塔。","Talk to the Tower Keeper to enter the Endless Tower.")) + links("skills","tower","online","friends"));

  add("saves",t("帳號與存檔","Accounts & saves"),t("訪客、雲端、備份與轉移","Guest, cloud, backup and transfer"),"npc_kafra","byalan",()=>
    article(t("訪客與登入","Guest or sign in"),
      t("訪客進度存在這台裝置的瀏覽器。換裝置或清除網站資料前，先匯出存檔。訪客與每個登入帳號各有自己的角色、倉庫與紀錄。",
        "Guest saves stay in this browser. Export before switching devices or clearing site data. Each guest profile and signed-in account has separate characters, storage and history."),
      t("有開放雲端存檔的站台可用 Email 和驗證碼註冊。換機後登入同一帳號，等待同步完成再開始。共用裝置用完記得登出。",
        "On sites with cloud saves, register by email and verification code. On another device, sign in and wait for sync. Sign out on shared devices.")) +
    article(t("南門郵差與管理員信箱","South Gate mail and admin replies"),
      t("從南門武器商人往右下走找郵差。訪客也能收公開信，已讀與刪除紀錄由同一存檔的角色共用。登入後選「管理員信箱」→「寫信給管理員」，按「重新整理」查看回覆。使用官方帳號的分站玩家請回官網收寄信。",
        "Find the Mail Carrier southeast of the South Gate Weapon Merchant. Guests can read public mail. Read and deleted status is shared across characters on one save. Sign in and choose Contact admin → Write. Refresh to see replies. If you use an official account on another site, visit the official site for private mail."),
      t("按「領取獎勵」將附件存入共用倉庫。私信與領取紀錄跟著帳號，不會隨存檔匯出。還原領獎前的存檔會覆蓋倉庫，已領過的附件無法再領。",
        "Claim attachments to your shared storage. Private messages and claims stay on your account and are excluded from exports. Restoring an older save replaces storage and does not let you claim the same reward again.")) +
    article(t("從手機主畫面登入分站","Sign in from a home screen shortcut"),
      t("只授權信任的分站。選「使用 RO Survivors 官方帳號登入」→「前往官方網站登入」。確認官方網址是 ro.philforge.com，分站網址與兩邊的六位配對號碼都相符，再於官網登入。號碼只需核對。",
        "Only authorize sites you trust. Choose the official RO Survivors account option and open the official site. Verify ro.philforge.com, the game site address and the matching six-digit numbers before signing in. You do not need to type the pairing number."),
      t("看到「授權完成」後，關閉官方頁面並切回原本的遊戲。配對期間請勿重新整理。也可選「使用 Email 驗證碼登入」，回到遊戲輸入收到的驗證碼。",
        "Once authorized, close the official page and return to the game. Do not refresh during pairing. Alternatively, choose email verification and enter the code in the game.")) +
    article(t("本機存檔自動搬移","Local save migration"),
      t("用原裝置、瀏覽器和網址開啟遊戲，舊進度會自動移到瀏覽器的本機資料庫，無須匯入。若搬移失敗，先檢查網站儲存權限和剩餘空間，再按「重試」。請勿清除網站資料。",
        "Open the same game URL in the same browser on your original device. Existing saves move to IndexedDB automatically. If migration fails, check site storage permissions and free space, then retry without clearing site data.")) +
    article(t("換機與同步","Sync and device changes"),
      t("同一帳號一次在一台裝置遊玩。換機時選「在此裝置接管」，等原裝置上傳進度。若選「從雲端接管」，只能取得最後一次上傳的存檔。",
        "Play on one device at a time. Take over and wait for the previous device to upload. Taking over from the cloud uses the last uploaded save."),
      t("換機前先在選角畫面確認「進度已同步」。只有本機有新進度時會自動補傳。兩邊都更新時，遊戲會先嘗試備份本機進度到「存檔紀錄」，再載入雲端存檔。若備份失敗，尚未上傳的進度可能遺失。",
        "Confirm sync at character selection before switching. Local-only changes upload automatically. If both saves changed, the game tries to back up your local progress in Save History, then loads the cloud save even if the backup failed. Unsynced progress may be lost.")) +
    article(t("把訪客進度帶到帳號","Transfer guest progress"),
      t("登入目標帳號，開啟「雲端存檔 → 轉移訪客進度」。核對信箱與角色後再確認。帳號原進度會先備份，再由訪客整份存檔取代。訪客原檔保留，兩份物品不會合併。",
        "Sign in to the destination account and choose Cloud Save → Transfer guest progress. Check the email and characters. This backs up and replaces the entire account save. The guest copy stays intact and items are not merged.")) +
    article(t("手動備份與還原","Back up and restore"),
      t("選角畫面可匯出 JSON 或複製存檔碼。到另一個瀏覽器匯入檔案或貼上存檔碼，預覽角色與裝備後再取代。存檔碼含完整進度，請勿貼在公開聊天。",
        "Export JSON or copy a save code at character selection. Import the file or paste the code in the other browser and preview the save before replacing it. Keep codes private."),
      t("「存檔紀錄」保留最近三份不同的本機備份。還原前確認目前是訪客或哪個帳號，也先把現況匯出留底。公會會籍與戰功由伺服器保存。",
        "Save History retains the last three distinct local backups. Check the active account and export a copy before restoring. Guild membership and merit stay on the server.")) + links("friends","guild"));

  add("more",t("成就與劇情","Achievements & story"),t("事蹟點數、劇情門檻與獎勵","Deeds, chapters and rewards"),"npc_minister","sunken",()=>
    article(t("四段劇情","Story chapters"),
      t("失事輪（沉船）先完成劇情再刷一般遠征。普隆德拉城是一次性的轉職劇情。古城救援與研究所劇情由單人進行，通過後一般遠征才套用各自的 GS 門檻。",
        "Complete the Sunken Ship story before its normal expedition. Prontera Castle is a one-time promotion chapter. Glast Heim rescue and the Biolab story are solo. Their GS gates apply to subsequent expeditions."),
      t("若選關時出現「跳過劇情」，可以直接選取提供的獎勵，跳過不會取得戰鬥經驗。","If Skip Story is available, you can choose the offered reward without earning combat EXP.")) + links("stages","jobs") +
    article(t("事蹟記錄者","Chronicler"),
      t("同一存檔的角色共用成就。首次達成取得事蹟點數，用來強化抽卡特權。點開分類可查每項條件與點數。",
        "Achievements are shared across characters in the same save. Spend the points from each first completion on run perks. Expand a category for its objectives.")) +
    data.achievements.map(({name,entries})=>`<details class="wk-fold"><summary>${name} · ${entries.length} <span>+${entries.reduce((n,a)=>n+a.points,0)}</span></summary>
      ${entries.map(entry=>`<div class="wk-ach" data-wk-entry><b>${entry.name}</b><small>${entry.desc}</small><strong>+${entry.points}</strong></div>`).join("")}</details>`).join("") + links("run"));

  const single = t("單人","Solo"), party = t("組隊","Party"), quick = t("快速組隊","Quick party");
  const story = t("劇情","Story"), rare = t("稀有","Rare");
  const bossList = s => [...s.minis,s.mvp,...(s.rare ? [{id:s.rare.id}] : [])];
  const locations = new Map();
  for (const s of stages) for (const id of new Set([...s.monsters, ...bossList(s).map(b => b.id)])) {
    if (!locations.has(id)) locations.set(id,[]);
    locations.get(id).push(s);
  }
  const world = {name:t("螞蟻地獄","Ant Hell")};
  for (const id of new Set(["maya","ant_egg", ...ANT_NEST_WORLD_WAVES.flatMap(wave=>wave.pool)])) {
    if (!locations.has(id)) locations.set(id,[]);
    locations.get(id).push(world);
  }
  const alice = KNIGHTS_STAGE.rareMob;
  const aliceNote = t(`${clock(alice.t)} 有 ${percent(alice.chance)} 機率出現一隻${mob(alice.id).name}。尚未擁有她時，各難度掉蛋機率皆為 ${percent(ALICE_PET.fixedEggChance)}。`,
    `At ${clock(alice.t)}, one ${mob(alice.id).name} has a ${percent(alice.chance)} chance to appear. If you don’t own her yet, the egg chance is ${percent(ALICE_PET.fixedEggChance)} on any difficulty.`);
  const notes = {
    prt_castle:t("僅有劇情。通關時選擇二轉，忍者與神槍手則覺醒。","Story only. Choose a second job on clear. Ninja and Gunslinger awaken."),
    sunken:t("首次進入先進行沉船劇情。","Complete the ship story first."),
    glast_heim:t(`先擊敗巴風特並達 Job Lv ${data.glastJob}，單人救援免 GS。完成劇情後才可組隊。`,`Defeat Baphomet and reach Job Lv ${data.glastJob}. Solo rescue has no GS requirement. Finish the story to party up.`),
    geffen_dungeon:t("死靈開啟狂暴後攻擊更快。避開扇形攻擊，保留撤退路線。","Doppelganger attacks faster during Frenzy. Leave room to retreat from frontal attacks."),
    clock_tower:t(`時間支配者的時鐘蓄力 ${TIME_STOP.warning} 秒，爆氣後更快。走出錶盤可避免被定住 ${TIME_STOP.duration} 秒。`,`Leave Timeholder’s dial before the ${TIME_STOP.warning}s warning ends or be stopped for ${TIME_STOP.duration}s. Fury shortens the warning.`),
    biolab_b1:t("擊敗時間支配者即可進入單人劇情，免 GS。一般遠征每次同時出兩位 MVP。闇●祭司會治療自己與闇●騎士，優先處理。","Defeat Timeholder for the solo story with no GS gate. Normal expeditions spawn MVP pairs. Prioritize the Dark Priest who heals both the Priest and Knight."),
    [KNIGHTS_ID]:t("須在研究所的一般遠征擊敗闇●獵人，劇情不計。","Defeat the Dark Hunter on a normal Biolab expedition. The story clear does not count. ") +
      aliceNote + " " + wikiLink("pets",t("愛麗絲進化","Evolving Alice"),"alice-guide"),
    [PRISON_ID]:t("須在古城騎士團 1 樓擊敗迷幻之王。艾斯恩魔女揮鞭前先離開扇形警示區；施放鎖鏈之舞時，站到鎖鏈之間的空隙。","Defeat Dark Illusion in Glast Heim Chivalry 1F. Leave the wedge before Zealotus's whip crosses it, and stand between the chains of the Chain Dance."),
    louyang:t("向節慶主持人出發。擊敗白素貞後有機會遇到稀有頭目。","Depart with the Festival Host. A rare boss can appear after White Lady."),
    xmas:t("向聖誕老人出發。冰面會滑行，雪盲時靠近亮著的聖誕樹或花圈。","Depart with Santa. Watch for slippery ice. Approach lit trees or wreaths to clear snow blindness."),
  };
  function mapCard(s,indexing) {
    const supportsParty = PARTY_STAGES.includes(s.id), supportsQuick = QUICK_PARTY_STAGES.includes(s.id);
    const modes = [single, supportsParty && party, supportsQuick && quick].filter(Boolean);
    const requirements = [s.previous && mob(s.previous.mvp.id).name,s.gsMin && "GS "+s.gsMin,s.jobLvMin && "Job Lv "+s.jobLvMin].filter(Boolean);
    const label = s.storyOnly ? story : t("一般","Normal");
    return `<article class="wk-map" data-wk-key="${s.id}" data-wk-entry="${s.name}" data-tier="${s.tier}" data-party="${supportsParty}" data-quick="${supportsQuick}" data-season="${!!s.season}">
      <div class="wk-map-cover" style="--art:url('${art(s.id)}')">
      ${indexing?"":image(sprite(s.mvp.id,1.25))}<span>T${s.tier} · ${s.levelsLabel}${!s.storyOnly ? " · "+clock(s.duration) : ""}</span><b>${s.name}</b><small>${modes.join(" · ")}</small></div>
      <div class="wk-map-body">
      <strong>${label} · ${requirements.join(" + ") || t("無門檻","Open")}</strong>
      ${s.challengeGS.length ? p(wikiLink("run", t("挑戰","Challenges"),"difficulty") + " · GS " + s.challengeGS.join(" / ")) : ""}
      ${notes[s.id]?p(notes[s.id]):""}
      ${bossList(s).map(b=>`<div class="wk-spawn"><time>${b.t == null ? rare : clock(b.t)}</time>${wikiLink("monsters",mob(b.id).name,b.id)}<small>${mob(b.id).boss === "mvp" ? "MVP" : t("小頭目","Mini")}</small></div>`).join("")}
      <div class="wk-links">${s.monsters.map(id=>wikiLink("monsters",mob(id).name,id)).join("")}</div>
      </div></article>`;
  }
  function filterable(id, choices) {
    const page = pages.get(id), render = page.render;
    page.render = indexing => `<div class="wk-filters">${choices.map(([label],i)=>`<button type="button" aria-pressed="${i===0}" data-filter="${i}">${label}</button>`).join("")}</div>` + render(indexing);
    page.bind = el => {
      const filters = [...el.querySelectorAll("[data-filter]")];
      filters.forEach((button,i)=>button.onclick=()=>{
        filters.forEach(other=>other.setAttribute("aria-pressed",String(other===button)));
        for (const row of el.querySelectorAll("[data-wk-entry]")) row.hidden = i>0 && !choices[i][1](row.dataset);
      });
    };
  }
  const all = t("全部","All");
  add("stages",t("關卡圖鑑","Stage atlas"),t("解鎖條件、隊伍模式與頭目時間","Requirements, modes and boss times"),"mastering","payon_cave",indexing=>
    p(t("用同一角色擊敗列出的前置 MVP，並達到裝備分數（GS）和職業等級門檻。時間以局內時鐘為準。點選魔物可查弱點與掉落物。T4 一般關卡的頭目在半血時會爆氣，攻擊節奏加快。",
      "Defeat the listed prerequisite MVP on this character and meet the GS and Job requirements. Times use the in-game clock. Select a monster for weaknesses and drops. T4 bosses enter Fury at half HP.")) +
    `<div class="wk-atlas">${stages.map(s=>mapCard(s,indexing)).join("")}</div>` + links("special","festival","online"));
  filterable("stages",[[all],...[...new Set(stages.map(s=>s.tier))].map(n=>["T"+n,row=>Number(row.tier)===n]),
    [party,row=>row.party==="true"],
    [quick,row=>row.quick==="true"],[t("節慶","Festivals"),row=>row.season==="true"]]);

  appendGuide("run",()=>
    `<div data-wk-key="difficulty">` +
    article(t("出發前的難度設定","Difficulty settings"),
      t(`一般遠征可選 ${data.speeds.join("／")} 倍速。一般難度的小怪與稀有怪基礎掉卡率為 0.1%，頭目為 1%。簡單模式下，小怪與稀有怪降至 0.05%，頭目不直接掉卡片，高品質裝備也較少。`,
        `Normal expeditions offer ${data.speeds.join("/")}× speed. On Normal, base card rates are 0.1% for regular and rare monsters and 1% for bosses. Easy lowers these to 0.05% and zero respectively, and reduces high-quality gear.`),
      t(`T${data.challengeTier} 起的一般遠征可額外勾選挑戰。關卡圖鑑依序列出勾選 1 到 ${data.challenges.length} 項所需的 GS。組隊看全隊最低 GS。每項讓傳說機率多 ${percent(data.legendaryBonus)}，全選才有機會掉聖物。`,
        `From T${data.challengeTier}, normal expeditions offer extra challenges. The atlas shows GS for 1 to ${data.challenges.length} choices. The lowest party GS counts. Each adds ${percent(data.legendaryBonus)} to the Legendary multiplier. Enable all for a chance at Relics.`),
      ...data.challenges.map(rule=>`<b>${rule.name}</b> · ${rule.desc}`)) +
    article(t("T4 頭目爆氣","T4 boss Fury"),
      t(`一般遠征的小頭目與 MVP 降到半血時會中斷攻擊，接下來 ${FURY_SECONDS} 秒不會受傷。之後傷害、移動速度和攻擊頻率都變為 ${BOSS_FURY_MULTIPLIER} 倍。趁爆氣動畫拉開距離。`,
        `At half HP, minis and MVPs interrupt attacks and ignore damage for ${FURY_SECONDS}s. Damage, movement and attack rate become ${BOSS_FURY_MULTIPLIER}×. Move away during the burst.`)) +
    "</div>" +
    article(t("戰鬥工具列","Battle toolbar"),
      t("單人遠征可隨時切換速度。組隊、世界王、副本王和公會戰的速度已固定。開啟「略過掉落展示」會以短提示取代掉落展示，獎勵照常入袋。",
        "Change speed during solo expeditions. Parties, world hunts and sieges use fixed speeds. Skip drop display replaces the presentation with a short notice and keeps your rewards."),
      t("自動技能、寶箱和神祇可分別開關。使用自動賣出前，先選好要賣的最高品質。想保留低階裝備時，再按一次關閉。",
        "Toggle automatic skills, chests and deity separately. Set the highest quality to sell automatically. Tap again to keep low-quality equipment.")) +
    p(t("手機上可以從底部道具欄、技能欄或按鈕開始拖曳來移動角色。","On mobile, start dragging on the bottom item bar, skill bar or buttons to move.")) +
    links("stages","quality","gear"));

  appendGuide("gear",()=>
    article(t("連續精煉","Auto-refine"),
      t("在鐵匠處選定目標等級，預設停在安全上限 +4。若選 +5 以上，確認前請先檢查裝備上的卡片與寶石。精煉失敗時會連同裝備一起損毀。",
        "Choose a target at the smith. The default stops at the safe limit of +4. Before confirming +5 or higher, check the socketed cards and jewels. A failed refine destroys them along with the gear.")) +
    article(t("背包與外觀","Inventory and appearance"),
      t("使用「僅限新物品」時，選取裝備後仍能直接穿戴。舞孃可裝備鞭子並解鎖外觀。若想隱藏盾牌，在「外觀」選擇盾牌，再點預覽右上角的眼睛。",
        "With New items only enabled, you can still equip the selected item after inspecting it. Dancers can equip whips and unlock their looks. To hide a shield, select it in Appearance and tap the eye at the top right of the preview.")));

  const combatTips = {
    whisper_boss:t("離開頭目身邊的警示圈。鬼火接連落下時，持續往空地移動。","Leave the circle around the boss. Keep moving into open space as the wisps land."),
    mighty_raydric:t("看到衝鋒路線就往側邊走，等扇形斬擊結束再靠近。","Step out of the charge lane and wait for the sweeping slash to end before closing in."),
    dark_illusion:t("幻影槍陣出現時，橫移到兩條警示線之間。開啟頭目強化後，遇到十字槍陣就斜走到空格。隕石術會連落 7 顆隕石，注意腳下，走出警示圈。",
      "Sidestep between the lance lines. With stronger bosses enabled, move diagonally into a gap when the lines cross. Watch your feet and leave the circles as seven meteors fall."),
  };
  add("monsters",t("魔物圖鑑","Bestiary"),t("屬性、弱點與出沒地點","Elements, weaknesses and locations"),"poring","labyrinth",indexing=>
    p(t("點擊地圖看進場條件，點擊掉落物看裝備屬性或卡片效果。節慶頭目的卡片從對應扭蛋或禮物取得。","Select a map for its requirements or an item for its bonuses. Festival boss cards come from capsules or gifts.")) +
    `<div class="wk-monsters">${[...locations].map(([id,maps])=>{
      const m = mob(id);
      const sources = maps.map(s=>{
        if (s===world) return wikiLink("special",s.name);
        const {level,hp} = data.encounter(s,id);
        return `<div class="wk-location">${wikiLink("stages",s.name,s.id)}
          ${level ? `<small>Lv ${level}</small>` : ""}${hp}</div>`;
      });
      const gear = id==="maya" ? MAYA_WORLD_LOOT.map(g=>g.id) : m.gear;
      const drops = gear.map(g=>wikiLink("equip",item(g),String(g)));
      const cardId = id==="maya" ? MAYA_CARD : m.card;
      if (cardId) drops.push(wikiLink("cards",card(cardId),String(cardId)));
      if (m.ball != null) drops.push(wikiLink("festival",data.ball(m.ball).name));
      if (m.pet) drops.push(wikiLink("pets",m.pet,id));
      return `<div class="wk-creature" data-kind="${m.boss || "normal"}" data-wk-entry="${m.name}" data-wk-key="${id}">
        <div class="wk-creature-head"><span>${indexing ? "" : face(id)}</span><div><b>${m.name}</b>
        <small>${[m.boss==="mvp"?"MVP":m.boss?t("小頭目","Mini"):null,...m.traits].filter(Boolean).join(" · ")}</small>
        ${m.weak ? `<small>${t("弱點","Weak to")} · ${m.weak}</small>` : ""}</div></div>
        ${combatTips[id] ? p(combatTips[id]) : ""}
        <div class="wk-links">${sources.join("")}</div>${drops.length?`<div class="wk-links wk-drops">${drops.join("")}</div>`:""}</div>`;
    }).join("")}</div>` + links("special","cards","equip"));
  filterable("monsters",[[all],[t("一般魔物","Regular"),row=>row.kind==="normal"],[t("小頭目","Mini"),row=>row.kind==="mini"],["MVP",row=>row.kind==="mvp"]]);

  appendGuide("pets",()=>`<div data-wk-key="alice-guide">` + box(t("愛麗絲女僕與愛麗莎","Alice and Aliza"),
    p(wikiLink("stages",stage(KNIGHTS_ID).name,KNIGHTS_ID) + " · " + aliceNote) +
    p(t("只要有人還沒有愛麗絲，擊敗她時全隊就有一次掉蛋機會。卡片另外判定。撿起蛋後，所有尚未擁有她的隊員都會在結算時孵化。",
      "If anyone still needs Alice, the party gets one egg roll on defeat, separate from the card roll. Pick up the egg and everyone missing Alice hatches her at the results screen.")) +
    p(t("親密度達 910（忠誠）後，到噴泉廣場或南門找寵物管理員進化。愛麗絲和她的親密度都會保留，愛麗莎的初始親密度為 250。",
      "At 910 intimacy (Loyal), visit the Pet Keeper in the plaza or South Gate. You keep Alice and her intimacy. Aliza starts at 250.")) +
    p(t("愛麗莎忠誠時，護甲 +2、受到傷害 −2%、技能與肉類治療量 +6%。組隊治療看施法者的加成，自己與隊友都受益。自然回血與吸血不受影響。",
      "Loyal Aliza grants +2 armor, −2% damage taken and +6% healing from skills and meat. The caster’s bonus applies to self and allies. Regeneration and life steal are unchanged.")) +
    `<div class="wk-links">${wikiLink("pets",mob(alice.id).name,alice.id)}${wikiLink("pets",t("愛麗莎","Aliza"),"aliza")}</div>`) + "</div>");

  add("festival",t("季節活動","Festivals"),t("燈籠節與薑餅城雪夜祭","Lantern & Snow Festivals"),data.santa,"xmas",()=>
    p(t("噴泉廣場和南門都有節慶 NPC。組隊從隊伍選關出發，必定出現稀有頭目，不耗香或許願襪。單人可用同一種碎片製作保證出現的道具，出發前記得啟用。",
      "Both festivals have NPCs at the plaza and South Gate. Choose the map in a party to guarantee the rare boss without spending incense or stockings. Solo players can craft and activate an item using one type of fragment.")) +
    stages.filter(s=>s.season).map(s=>{
      const snow = s.id==="xmas";
      const balls = s.balls.map(data.ball);
      const rareBoss = mob(s.rare.id).name;
      return box(s.name, p(snow ?
        t("找聖誕老人開禮物或掛上許願襪。遇到卡崙先處理會自爆的幼犬。冰面會延長滑行距離，提早轉向。","Open gifts and hang a wish stocking with Santa. Kill Garm’s exploding pups first. Turn early on ice.") :
        t("找節慶主持人開扭蛋或點香。擊敗蛇王還能解鎖 Shadow 染色。","Open capsules or light incense with the Festival Host. Defeat Evil Snake Lord for the Shadow dye.")) +
        p(t(`單人擊敗${mob(s.mvp.id).name}後，${rareBoss}的基礎出現率為 ${percent(s.rare.chance)}。共有 ${balls.reduce((n,b)=>n+b.looks,0)} 件收藏造型。重複造型換成對應碎片。`,
          `After defeating ${mob(s.mvp.id).name} solo, the base chance to face ${rareBoss} is ${percent(s.rare.chance)}. Collect ${balls.reduce((n,b)=>n+b.looks,0)} cosmetics. Duplicates become fragments.`)) +
        balls.map(b=>`<div class="wk-reward" data-wk-entry><b>${image(b.icon)}${b.name}</b>
          <small>${t("開出卡片","Card chance")} ${percent(b.rate)} · ${b.cost} ${t("碎片可製作 1 個","fragments per craft")}</small>
          <div class="wk-links">${b.cards.map(id=>wikiLink("cards",card(id),String(id))).join("")}</div></div>`).join("") +
        wikiLink("stages",s.name,s.id));
    }).join(""));

  add("special",t("特殊副本、世界王與副本王","Dungeons & event bosses"),t("螞蟻地獄、蟻后與 Ms008","Ant Hell, Maya & Ms008"),"maya","ant_hell",()=>
    article(t("螞蟻地獄｜世界王與副本王","Ant Hell · World boss & dungeon boss"),
      t(`到南門城牆旁的「特殊副本」查場次。世界王是大家進入同一張地圖打同一隻，每張最多 ${ARENA_CAP} 人，可單人或整隊進場，隊友一定在同一張地圖，補血與增益會互相生效，也能用隊伍聊天，討伐點各自計算；先倒下的人可從組隊視窗回到隊友身邊。選卡片時戰鬥不會暫停。副本王則是單人或組隊，在自己的地圖各打各的。兩者的時段、全服血量、排名和獎勵各自獨立，現在都是蟻后。進場就會遇到她，固定標準難度、${WORLD_BOSS_PACE} 倍速，個人倒數 ${WORLD_BOSS_RUN_SECS/60} 分鐘（遊戲時間）。全服活動另有倒數。`,
      `Check both events at Special Dungeons by the South Gate wall. The world boss puts everyone on one map against the same queen, up to ${ARENA_CAP} players each. Join alone or as a party, which always lands on the same map with separate points. The fight goes on while you pick cards. For the dungeon boss, each player or party fights on a map of their own. The two have separate schedules, shared HP, rankings and rewards. Both are Maya for now, and she is there from the start. Normal difficulty, ${WORLD_BOSS_PACE}× speed, ${WORLD_BOSS_RUN_SECS/60} in-game minutes. The shared event has a separate timer.`),
      t(`兩種活動都是全服一起扣血，每人各自計點。打掉相當於一條個人血量計 ${WORLD_BOSS_POINTS_PER_BAR} 點，鑽地另加 ${WORLD_BOSS_BURROW_BONUS} 點，有 ${percent(WORLD_BOSS_BURROW_LOOT_CHANCE)} 機會掉裝。全服剩 ${percent(MAYA_PHASES.eggs)} 開始產卵，在 ${MAYA_EGGS.hatchSecs} 秒內清掉蟻卵。剩 ${percent(MAYA_PHASES.enraged)} 時進入狂暴。`,
      `Individual contributions reduce a shared bar. Each full personal bar earns ${WORLD_BOSS_POINTS_PER_BAR} points, plus ${WORLD_BOSS_BURROW_BONUS} per burrow with a ${percent(WORLD_BOSS_BURROW_LOOT_CHANCE)} gear chance. Destroy eggs within ${MAYA_EGGS.hatchSecs}s from ${percent(MAYA_PHASES.eggs)}. Maya enrages at ${percent(MAYA_PHASES.enraged)}.`)) +
    box(t("勝利獎勵","Victory rewards"),
      p(t(`擊敗時仍在討伐者獲得蟻后寵物蛋，已持有則改得 T4 裝備。當次活動累積討伐點前 ${WORLD_BOSS_RANK_LIMIT} 名且仍在場者，額外取得一件 T4 聖物。參與、貢獻與最後一擊可同時領取。`,
        `Players still in the hunt on victory earn a Maya egg or T4 gear if already owned. Active players in the top ${WORLD_BOSS_RANK_LIMIT} by event points receive another T4 Relic. These stack with the last hit.`)) +
      p(data.lastHit()) + '<div class="wk-links">' + wikiLink("cards",card(MAYA_CARD),String(MAYA_CARD)) +
      MAYA_WORLD_LOOT.map(({id})=>wikiLink("equip",item(id),String(id))).join("") + "</div>") +
    article(data.arena.name,t(`到「特殊副本」選 Ms008。前 45 秒先打波利，菁英寶箱只要 ${data.arena.cost} Zeny。第 1 分鐘同時出現 ${data.arena.count} 位頭目。沒有時間限制、一般掉落或角色經驗。全部擊敗可領巴風特卡片［獎品］，每份存檔限一次。`,
      `Choose Ms008 at Special Dungeons. Fight Porings for 45 seconds and open elite chests for ${data.arena.cost} Zeny. All ${data.arena.count} bosses arrive at 1:00. No timer, regular loot or character EXP. Win a Baphomet Card [Prize] once per save.`)) +
    wikiLink("cards",card(data.arena.prize),String(data.arena.prize)));

  add("tower",t("無盡之塔","Endless Tower"),t("解鎖樓層、計分與逐層模式","Floors, score and progress"),"npc_tower","geffen",()=>
    box(t("進場與解鎖","Entry and unlocks"),p(t("在普隆德拉城完成二轉後，找噴泉廣場的塔之守護者。跆拳可轉為拳聖或悟靈士，忍者與神槍手則在覺醒後進塔。依序擊敗下列遠征 MVP 即可開放對應樓層。進度與最佳成績隨角色儲存，訪客也能挑戰。",
      "Visit the Tower Keeper in the fountain plaza after advancing at Prontera Castle. Taekwons can become Star Gladiators or Soul Linkers. Ninjas and Gunslingers enter after awakening. Beat these expedition MVPs in order to unlock floors. Progress and personal best are saved per character, including guests.")) +
      data.tower.map(({id,first,last,points})=>`<div class="wk-spawn"><b>${first}–${last}F</b>${wikiLink("stages",mob(stage(id).mvp.id).name,id)}<small>${points} pt</small></div>`).join("")) +
    article(t("通關條件與塔點數","Clears and tower points"),
      t("一般層限時一分鐘，達到最低分數並清掉頭目才能上樓。每十層限時兩分鐘，MVP 會召喚援軍。上表列出整段全通的塔點數，可向守護者購買技能與強化。",
        "Reach the required score and kill all bosses in one minute. Every tenth floor gives two minutes to defeat an MVP with reinforcements. The table totals points per block. Spend them on skills and upgrades."),
      t("入場選神祇，每十層升一級。每層選一張強化卡，第五層與第十層過後可選史詩卡。已通過的樓層可按 V 切換 2× 或 4×。",
        "Pick a deity on entry. It ranks up every ten floors. Choose a card each floor, with epics after floors five and ten of a block. Press V for 2× or 4× on cleared floors.")) +
    article(t("計分與逐層","Score and floor modes"),
      t(`計分模式從一樓開始，存下進度後 ${STANDALONE_TOWER_RESUME_WINDOW/86400000} 天內可續玩一次。逐層模式會記住下一層與已選卡片，入場前可重選。從頭開始不會清除最佳樓層與塔點數。`,
        `Score mode starts on floor one. Resume once within ${STANDALONE_TOWER_RESUME_WINDOW/86400000} days of saving. Floor mode remembers your next floor and cards and allows reselecting them. Restarting preserves best floor and points.`),
      t("通過 50 層解鎖 Blood Savage 染色，55、60 層分別解鎖頭盔與眼罩。","Clear floors 50, 55 and 60 for the Blood Savage dye, helm and eyepatch.")) + links("deity","stages"));

  const routes = jobs.map(job=>{
    const character = {job:job.id,look:{gender:job.key==="dancer"?"f":"m"}};
    const next = glastAdvancement(character);
    const advanced = next ? advancedSkillsFor({...character,advancedJob:next.id}) : [];
    return {...job,next:next && t(next.zh,next.en),advanced};
  });
  function jobPanes(pageId, body, lazy=false) {
    const page = pages.get(pageId), render = page.render;
    let active = jobs[0].key;
    if (lazy) page.prepare = key=>{
      const selected = key?.split(":")[0];
      if (routes.some(route=>route.key===selected)) active = selected;
    };
    page.render = indexing => render(indexing) +
      `<div class="wk-picker">${routes.map(job=>`<button class="wk-jobbtn${job.key===active?" sel":""}" type="button" aria-pressed="${job.key===active}" data-pane-tab="${job.key}" data-${pageId==="jobs"?"job":"sjob"}="${job.key}">${image(job.icon)}<small>${job.name}</small></button>`).join("")}</div>` +
      routes.map(job=>`<div class="wk-pane${job.key===active?" on":""}" data-pane="${job.key}">${lazy && (indexing || job.key!==active) ? "" : body(job)}</div>`).join("");
    page.bind = root=>{
      for (const button of root.querySelectorAll("[data-pane-tab]")) button.onclick=()=>{
        active = button.dataset.paneTab;
        root.querySelectorAll("[data-pane-tab]").forEach(b=>{
          b.classList.toggle("sel",b===button);
          b.setAttribute("aria-pressed",String(b===button));
        });
        root.querySelectorAll("[data-pane]").forEach(pane=>{
          pane.classList.toggle("on",pane.dataset.pane===active);
          if (lazy && pane.dataset.pane===active && !pane.hasChildNodes()) {
            pane.innerHTML = body(routes.find(job=>job.key===active));
          }
        });
      };
    };
  }
  const routeName = job => [job.base,job.name,job.next].filter(Boolean).join(" → ");
  add("jobs",t("職業與轉職","Jobs & promotion"),t("二轉、覺醒與進階路線","Promotion, awakening and advanced jobs"),"npc_knight","prt_castle",()=>
    article(t("普隆德拉城","Prontera Castle"),
      t(`創角可直接選跆拳少年、忍者或神槍手。通過斐揚洞穴並達 GS ${stage("prt_castle").gsMin}、Job Lv ${stage("prt_castle").jobLvMin} 後挑戰城堡。二轉保留一轉技能與天賦，新增職業技能與一格技能欄。弓箭手轉職時，男性為吟遊詩人，女性為舞孃。`,
        `Taekwon, Ninja and Gunslinger are available at creation. Clear Payon Cave and reach GS ${stage("prt_castle").gsMin} and Job Lv ${stage("prt_castle").jobLvMin} for the castle. Second jobs keep first-job skills and talents and gain an extra slot. Male performers become Bards and female performers become Dancers.`),
      t(`忍者與神槍手通關後自動覺醒，基礎 HP ×${AWAKENING.hpMult}，套用二轉威力成長，多一格技能欄，Job Lv 上限 ${AWAKENING.jobCap}。`,
        `Ninja and Gunslinger automatically awaken on clear, gaining ×${AWAKENING.hpMult} base HP, second-job power scaling, one skill slot and a Job Lv cap of ${AWAKENING.jobCap}.`)) +
    article(t("古城救援與進階二轉","Glast Heim and advanced jobs"),
      t(`用同一角色擊敗巴風特並達 Job Lv ${data.glastJob} 後進行古城救援。可進階的職業完成轉職後能選兩條專精，Job Lv 上限 ${data.jobCap}。計入 VIT 後基礎 HP +25%，素質換算的 ATK、MATK +15%。`,
        `Defeat Baphomet and reach Job Lv ${data.glastJob} for the solo rescue. Advanced jobs can choose two specializations and reach Job Lv ${data.jobCap}. Gain 25% base HP after VIT and 15% more attribute-derived ATK and MATK.`)) + links("stages","progress"));
  jobPanes("jobs",job=>{
    const next = routes.filter(r=>r.baseId===job.id).map(r=>r.name);
    const name = routeName(job);
    const skills = [...job.inherited,...job.skills,...job.advanced.map(skill=>skill.id)];
    return `<div data-wk-entry="${name}" data-wk-key="${job.key}" id="wk-job-${job.key}">` + box(name,
      p(job.desc) + data.chips([[t("成長","Scaling"),job.scaling],["HP",job.hp],[t("速度","Speed"),job.speed],[t("護甲","Armor"),job.armor],[t("起始技能","Starting skill"),data.skill(job.start)?.name ?? "—"]]) +
      (next.length ? p(t("可轉職為","Promotion") + " · " + next.join(" / ")) : "") +
      (AWAKENING_JOBS.includes(job.id)?p(t("通過普隆德拉城自動覺醒。","Awakens at Prontera Castle.")):"") +
      `<div class="wk-links">${skills.map(id=>wikiLink("skills",data.skill(id).name,(job.inherited.includes(id)?job.baseId:job.key)+"-"+id)).join("")}</div>`, "wk-job-box") + "</div>";
  });
  const upgradeTitle = t("升級卡與技能傷害","Skill upgrades and damage");
  appendGuide("damage",()=>`<div data-wk-key="skill-upgrades">` + box(upgradeTitle,
    p(t("每招分開計算，只算取得技能後為該招選的升級卡，最多計入 10 張。二轉技能每張增加 2 個百分點，進階技能每張增加 4 個百分點。一轉技能與治療量不受影響。",
      "Count only upgrades picked for that skill after learning it, up to 10. Each adds 2 percentage points for second-job skills or 4 for advanced skills. First-job skills and healing are unaffected.")) +
    `<div class="wk-table-wrap"><table class="wk-table"><thead><tr><th>${t("升級卡","Cards")}</th><th>${t("二轉技能","Second job")}</th><th>${t("進階技能","Advanced")}</th></tr></thead>
    <tbody><tr><td>0</td><td>+5%</td><td>+10%</td></tr><tr><td>5</td><td>+15%</td><td>+30%</td></tr><tr><td>10</td><td>+25%</td><td>+50%</td></tr></tbody></table></div>` +
    p(t(`例如選了 5 張${wikiLink("skills","暴風雪","wizard-storm_gust")}升級卡，暴風雪的額外傷害由 +5% 變成 +15%，其他技能不變。`,
      `For example, five ${wikiLink("skills","Storm Gust","wizard-storm_gust")} upgrades raise its bonus from +5% to +15%. Your other skills keep their own bonuses.`))) + "</div>");

  function skillCard(id,job,mastery) {
    const skill = data.skill(id,job.id);
    let description = skill.desc;
    if (extensions.groundHitRadius(id,1,0) === 1) {
      if (id === "meteor_storm") description = t("召喚隕石連續轟擊，有機會使敵人暈眩。","Call down repeated meteor strikes that may stun enemies.");
      description += " " + t("遠征中每一擊都會命中當下在施放範圍內的所有敵人。","In expeditions, each hit strikes all enemies currently inside the cast area.");
    }
    const talent = mastery ?? skill.talent;
    const source = mastery ? job.next : job.name;
    const info = [source,skill.type,skill.scaling].filter(Boolean);
    const recipe = skill.recipe;
    const gems = recipe ? [recipe.dmg && t("紅寶石","Ruby"),...recipe.utils.map(data.utility)].filter(Boolean) : [];
    return `<div class="wk-skill${mastery?" wk-advanced":""}" data-sk="${id}" data-wk-key="${job.key}-${id}" data-wk-entry="${skill.name}">
      <div class="wk-skill-head">${image(icon(skill.icon))}<div><b>${skill.name}</b><small>${info.join(" · ")}</small></div></div>
      <div class="wk-tags">${skill.tags.map(tag=>`<span class="wk-tag">${tag}</span>`).join("")}</div>
      <div class="wk-skill-desc">${description}</div>${skill.targets}
      ${talent ? `<div class="wk-skill-tgt">${wikiLink("talents",data.branch(job.id,talent.branch) + " · " +
        t(`第 ${talent.row+1} 層天賦`,`Talent row ${talent.row+1}`),job.key+":"+(mastery?id+".mastery":talent.id))}${mastery ? " · "+data.mastery(id) : ""}</div>` : ""}
      ${gems.length ? `<small>${t("技能寶石","Jewels")} · ${gems.join(" / ")}</small>`:""}</div>`;
  }
  add("skills",t("技能圖鑑","Skill library"),t("技能效果、天賦與寶石配方","Effects, talents and jewel recipes"),"npc_jeweler","geffen_dungeon",()=>
    p(t("點選職業查看技能。二轉後仍能使用一轉技能。進階技能需先選專精，在紫色節點投入至少 1 點才會進入遠征升級卡池。退回最後 1 點後，新遠征不再抽到該招，續玩仍保留當局已取得的技能與強化。",
      "Select a job to browse its skills. Second jobs keep first-job skills. Invest at least one point in a purple specialization node to add its advanced skill to the expedition pool. Refunding the last point removes it from new runs. Resuming preserves acquired skills and upgrades.")) +
    `<div class="wk-links">${wikiLink("damage",upgradeTitle,"skill-upgrades")}${links("jobs","talents","jewels","deity")}</div>`);
  jobPanes("skills",job=>{
    const list = cards=>`<div class="wk-skill-list">${cards.join("")}</div>`;
    const advanced = job.advanced.length ? box(job.next,list(job.advanced.map(s=>skillCard(s.id,job,s)))) : "";
    const inherited = job.baseId ? wikiLink("skills",job.base,job.baseId+"-"+job.inherited[0]) : "";
    return advanced + box(job.name,list(job.skills.map(id=>skillCard(id,job))) + inherited);
  });
  const renderSkills = pages.get("skills").render;
  pages.get("skills").render = indexing=>renderSkills(indexing) + data.skillRules();

  // Keep plain text in the index. Only build a tree's icons and rows when
  // its tab opens. The two performer routes share a job ID, but not every node.
  const talentRows = job => job.nodes ??= data.talents(job.id,job.advanced).map(node=>{
    const label = [node.advanced ? job.next : job.name, node.tree,
      t(`第 ${node.row} 層`,`Row ${node.row}`),node.path].filter(Boolean).join(" · ");
    const conditions = [
      node.advanced && t("進階二轉","Advanced job"),
      node.required && t(`前幾層累計 ${node.required} 點`,`${node.required} points in earlier rows`),
      node.parents.length && t("先點滿 ","Max first ") + node.parents.join(" / "),
      node.weapons?.join(" / "),node.shield && t("需盾牌","Requires shield"),
    ].filter(Boolean).join(" · ");
    const first = "Lv 1 · "+node.first;
    const last = node.last && `Lv ${node.rank} · ${node.last}`;
    return {...node,key:job.key+":"+node.id,label,conditions,first,last};
  });
  add("talents",t("天賦圖鑑","Talent library"),t("分支、前置與滿級效果","Paths, requirements and max ranks"),"npc_minister","payon",()=>
    p(t("選擇職業查看各分支。先點滿列出的前置天賦，同分支較早層的點數達標後即可向下學習。同一技能的分歧路線只能擇一。武器或盾牌限定的效果，需裝備對應部位才會生效。",
      "Choose a job to see each branch. Max the prerequisites and invest enough points in earlier rows. Paths for the same skill are mutually exclusive. Weapon and shield effects require the matching equipment.")) +
    links("progress","skills","jobs"));
  jobPanes("talents",job=>{
    const nodes = talentRows(job);
    return [...new Set(nodes.map(node=>node.branch))].map(branch=>{
      const rows = nodes.filter(node=>node.branch===branch);
      return box(rows[0].tree, rows.map(node=>
        `<div class="wk-talent${node.advanced ? " wk-advanced" : ""}" data-wk-key="${node.key}" data-wk-entry>
          <span>${image(icon(node.icon))}</span><div><b>${node.name}</b><small>${node.label}</small>
          ${node.conditions ? `<small class="wk-requires">${node.conditions}</small>` : ""}
          <div>${node.first}</div>${node.last ? `<div>${node.last}</div>` : ""}</div></div>`).join(""));
    }).join("");
  },true);
  pages.get("talents").searchEntries = ()=>routes.flatMap(job=>talentRows(job).map(node=>({
    title:node.name, body:[node.label,node.conditions,node.first,node.last].filter(Boolean).join(" "), target:node.key,
  })));

  add("online",t("組隊遠征","Party expeditions"),t("邀請、快速組隊與分配","Invites, matchmaking and loot"),"npc_knight","byalan",()=>
    article(t("從南門出發","Depart from the South Gate"),
      t(`點玩家名字選「邀請組隊」，對方需在 60 秒內接受。也能向遠征隊長開房，分享邀請連結或房號。最多 ${PARTY_LIMIT} 人。隊長選關卡、難度、選卡時間與 1／2／3 倍速。每位隊員都要符合門檻並按準備，更換設定後要重新準備。`,
        `Select a player and invite them within the South Gate. Invitations last 60 seconds. Or create a room at the Captain and share its link or code. Up to ${PARTY_LIMIT} players. The leader sets map, difficulty, pick timer and speed. Everyone must qualify and ready up again after changes.`),
      t(`「快速組隊」選地圖即可，一般難度、固定 ${QUICK_PARTY_PACE} 倍速。滿員立即出發，兩人一起等待 ${QUICK_PARTY_WAIT/1000} 秒也會出發。可在關卡圖鑑篩選支援的地圖。`,
        `Quick party matches a map at Normal difficulty and ${QUICK_PARTY_PACE}×. Depart when full or after two players wait ${QUICK_PARTY_WAIT/1000} seconds together. Filter the atlas for eligible maps.`)) +
    article(t("掉落與選卡","Loot and choices"),
      t("裝備、卡片與 T3 以上頭目掉落的寶石每人各得一份。只要有人還沒有對應寵物，全隊就有一次掉蛋判定。撿起蛋後，尚未擁有的隊員都能在結算時孵化。",
        "Each member gets a copy of all gear and cards, plus any jewels dropped by T3+ bosses. If anyone needs the pet, the party rolls once for its egg. Pick it up and everyone missing that pet hatches it at the end."),
      t("肉類回復全隊共享。每人選自己的升級卡與寶箱。開啟累積升級時，由隊長按「升級」一起選，先處理寶箱。",
        "Meat heals the party. Choose your own upgrades and chests. With banked upgrades, the leader opens the choices for everyone, chests first."),
      t("治癒術本體共享，光耀之堂要站在範圍內。藥水投擲會找附近生命比例最低且不超過 80% 的存活角色，包含施放者。","Heal is shared. Stand in Sanctuary to recover. Potion Pitcher targets the lowest nearby living ally at or below 80% HP, including the caster.")) +
    links("stages","run","friends","pvp"));

  add("friends",t("好友與聊天","Friends & chat"),t("玩家 ID、密語與私人廣場","Player IDs, whispers and P2P"),"npc_kafra","payon",()=>
    article(t("建立好友名單","Add a friend"),
      t("登入後從選角、廣場或南門打開「好友」，設定玩家 ID。用對方完整 ID 邀請，也能點南門玩家加入好友或查看裝備、狀態與天賦。同帳號共用好友與玩家名稱，名稱可以重複。",
        "Sign in and open Friends at character selection, in the plaza or at the gate. Set your player ID and invite by exact ID. Select players at the gate to inspect gear, stats and talents. Names may repeat. Characters share your friends and display name.")) +
    article(t("聊天頻道與紀錄","Channels and history"),
      t("南門有公開聊天與聊天室，可建立公開房或密碼房。遠征中切換南門和隊伍頻道，傳送前先確認收件人。",
        "Use public chat or create an open or password-protected room at the gate. During expeditions check whether you are sending to the gate or the party."),
      t("好友與公會成員共用密語視窗。在有開放聊天紀錄的站台，公會聊天與每段密語各保留最近 100 則，伺服器管理員可讀取。公會只顯示入會後訊息。南門點人或 /w 的臨時密語不存入這些紀錄。",
        "Friends and guildmates share a whisper panel. Sites with history keep up to 100 messages per conversation or guild, readable by the server administrator. Members see guild messages since joining. Temporary gate whispers and /w stay out of this history.")) +
    article(t("P2P 私人廣場","Private P2P plaza"),
      t("從首頁開啟私人廣場，房主與每位朋友私下交換邀請碼和回應碼，兩分鐘內完成連線。最多八人含房主，房主要保持分頁開啟。","From the title screen, privately exchange invite and response codes with each guest within two minutes. The host must keep the tab open. Up to eight players including the host.")) + links("guild","online","saves"));

  add("pvp",t("PvP 送怪戰","PvP survival"),t("1v1、2v2 角色裝備戰","1v1 & 2v2 with character gear"),"orc_hero","orc_village",()=>
    article(t("快速對戰與指定邀戰","Quick match and challenges"),
      t("南門按「快速對戰」。1v1 單人排隊，2v2 可單排或由隊長帶雙人隊排隊。也可開私人對戰房，或點南門玩家「邀請對戰」。指定 2v2 需要雙方各有兩人，由隊長發起。",
        "Use Quick Match at the gate. Queue alone for 1v1, alone or as a pair for 2v2. Create a private room or challenge a player directly. For a direct 2v2 challenge both sides need a two-player party and a leader invites."),
      t("帶入開戰時的角色等級、天賦、裝備、卡片、寶石與寵物。開戰後改裝留待下一場生效。","Your character level, talents, gear, cards, jewels and pet are fixed at launch. Later changes apply next match.")) +
    article(t("送怪與勝負","Sending monsters and winning"),
      t(`${stage(PVP_TRIP.stage).name} · ${PVP_TRIP.diff.pace}× · ${PVP_SECONDS/60} 分鐘。每次擊殺後 ${PVP_DELAY_MS/1000} 秒，同種怪物會送至對方場地。每次轉送 HP ×${PVP_FORWARD_HP}、攻擊 ×${PVP_FORWARD_DAMAGE}，來回累乘。轉送怪提供正常經驗的一半。`,
        `${stage(PVP_TRIP.stage).name} · ${PVP_TRIP.diff.pace}× · ${PVP_SECONDS/60} minutes. A kill sends that monster to the other side after ${PVP_DELAY_MS/1000}s. Each trip compounds HP ×${PVP_FORWARD_HP} and attack ×${PVP_FORWARD_DAMAGE}. Sent monsters give half EXP.`),
      t(`每 ${PVP_CHEST_SECONDS} 秒每隊多一個局內寶箱。陣亡不能復活，全滅提早結束。時間到先比生還人數，再比擊殺數，仍相同則平手。經驗和寶箱只在當場有效，沒有永久掉落。`,
        `Each team gets an extra chest every ${PVP_CHEST_SECONDS}s. No revives. A wipe ends the match. At time compare survivors, then kills, otherwise draw. EXP and chests apply only in this match. No permanent loot.`)) + links("online","war"));

  add("guild",t("公會","Guilds"),t("創會、申請入會、等級與研發","Joining, levels and research"),"npc_minister","prt_castle",()=>
    article(t("加入或建立公會","Join or create"),
      t("登入並設定玩家 ID，從選角、廣場或南門開啟「公會」（Alt+G）。手機版廣場可從好友進入。同帳號共用一席。「加入公會」可依等級或最新成立排序，查看名額後直接申請，也能輸入完整公會名。",
        "Sign in, set your ID and open Guild (Alt+G) at character selection, plaza or gate. On mobile use Friends in the plaza. All characters share one seat. Sort by level or newest and apply from the list or by exact name."),
      t("在南門完成「創會教學」領取華麗金屬。選會徽、輸入 2–16 字的公會名並確認，消耗一枚。具招募權限的會員可從好友、南門或成員分頁用玩家 ID 邀請。",
        "Complete the gate tutorial for an Emperium. Choose an emblem and a 2–16 character name and spend one Emperium. Recruiters can invite from Friends, the gate or by player ID in Members.")) +
    article(t("成員名單與招募","Members and recruitment"),
      t("離線會員會顯示最後上線時間（台灣時間）。點選成員列可查看玩家 ID、最後遊玩的角色與管理選項。有招募權限的會員可在審核入會申請時查看裝備，並密語線上的申請人。",
        "Offline members show their last online time in Taiwan time when available. Expand a row for the player ID, last character and management options. Recruiters can inspect applicants’ gear and whisper to online applicants.")) +
    article(t("公會改名","Renaming a guild"),
      t("只有會長能從「公會 → 情報 → 公會改名」免費改名。新名稱限 2～16 字。首次可立即改名，之後每次須間隔 5 天，移交會長不會重置。",
        "Only the leader can rename a guild, free of charge, under Guild → Info → Rename. Use 2–16 characters. The first change is immediate. Later changes require a five-day wait, even if leadership changes."),
      t("成員、等級、研發、戰功、會徽與聊天紀錄都會保留。舊名稱會釋出，已結算的公會戰仍顯示當時的名稱。",
        "Members, level, research, merit, emblem and chat history carry over. The former name becomes available again. Completed sieges keep the name used at the time.")) +
    article(t("公會經驗與會徽","Guild EXP and emblems"),
      t("情報分頁每日簽到 +5，台灣時間午夜重置。通關遠征並同步雲端後每場 +1，每帳號每天最多五場。公會戰每次攻佔 +10，擊殺敵方玩家 +1。等級旁的「！」可查今日額度。",
        "Check in for +5 daily, resetting at midnight in Taiwan. Cloud-synced clears award +1 up to five per account per day. Siege captures give +10 and enemy kills +1. Check the ! by guild level for your quota."),
      t("升到 Lv.2 至 Lv.6 依序需要 50、100、200、400、800 EXP。Lv.2 起會長能上傳 5 MB 以內的 PNG、JPG、WebP 或 BMP，裁切為 64 × 64 後送審，通過前保留原圖。",
        "Levels 2–6 cost 50, 100, 200, 400 and 800 EXP. From level 2 the leader can crop a PNG, JPG, WebP or BMP of up to 5 MB to 64 × 64 for review. The old emblem remains until approval.")) +
    article(t("研發與權限","Research and permissions"),
      t("Lv.3 起每級 1 點，滿級共 4 點。只限會長研發，每次用 1 點且無法退點。擴編每級加一席，從 12 人增至最多 16 人。水晶生命讓華麗金屬 HP +10%，水晶回復將預設每次回血由 1% 提到 2%。",
        "One point per level from Lv.3, four in total. Only the leader can spend points. Research costs one point per rank and is permanent. Expansion adds one seat from 12 to 16. Crystal HP adds 10% and Recovery raises default healing from 1% to 2%."),
      t("研發「緊急呼叫」後，會長或在「職位」獲授權施放公會技能的會員，可從戰況立即復活場內陣亡會員。每場全會共用一次。","After researching Emergency Call, the leader or an authorized rank can revive fallen members in battle from Status once per siege for the whole guild.")) + links("war","friends"));
  add("war",t("普隆德拉公會戰","Prontera siege"),t("攻城配置、華麗金屬與戰功","Loadouts, Emperium and merit"),"orc_hero","prt_castle",()=>
    article(t("戰前準備","Preparation"),
      t("按「公會 → 情報 → 公會戰」。預設每個整點開新場，每場 60 分鐘。先看「戰況」確認時段、場次與規則。下列為預設值，開戰時間、血量、傷害及計分依站台設定。",
        "Open Guild → Info → Siege. By default a 60-minute round begins every hour. Check Status for the schedule and current rules. Timing, HP, damage and scoring can differ from the defaults below."),
      t("依序設定職業天賦、出戰技能、制式裝備與卡片。可重新帶入角色天賦，攻城配點獨立保存。同公會可組 2–3 人隊伍，每人都要按「組隊進場」。",
        "Set talents, skills, issued gear and cards. Import your character talents or adjust the separate siege build. Each member must confirm party entry. Form a party of 2–3 guildmates.")) +
    article(t("天賦與制式裝備","Talents and issued gear"),
      t("一轉有 50 點天賦和 4 個技能欄。二轉開放第 5 欄，另有一條專精與 50 點。進階二轉的兩條專精共用 100 點。天賦指定的開局技能優先占格，進場後只能強化已攜帶的技能。",
        "First jobs get 50 talent points and four skill slots. Second jobs add a fifth slot and a 50-point specialization. Advanced jobs share 100 points across two specializations. Talent-granted starters take priority. Only equipped skills can be upgraded in battle."),
      t("制式武器各有 4 孔，其他部位各 2 孔。同一張卡全身只能插一次，無須持有，也不消耗庫存。背包裝備的數值、詞綴與精煉不會帶入。",
        "Each issued weapon has four sockets. Other pieces have two each. Equip each card only once. Cards need no inventory copy and consume none. Your inventory gear stats, affixes and refines stay outside.")) +
    article(t("技能判定與冷卻","Skill hits and cooldowns"),
      t("公會戰由伺服器判定傷害和冷卻。多段攻擊與持續傷害會在施放時合併結算。斷線、離場換裝或復活後，仍要等剩餘冷卻時間結束才能再次施放。",
        "The server resolves siege damage and cooldowns. Multi-hit attacks and damage over time resolve together on cast. Disconnecting, leaving to change equipment or reviving keeps the remaining cooldown.")) +
    article(t("戰場等級與補箱","Battle level and catch-up chests"),
      t("撿取經驗寶石會提高戰場共用等級。中途進場可補選，個人額外經驗最多再升 5 級。選卡、開箱和選神祇時戰鬥會繼續。",
        "Gather EXP gems to raise the shared battle level. Late arrivals catch up. Personal bonuses grant up to five more levels. Battle continues during card, chest and deity choices."),
      t("共用等級每 5 級保底 1 箱，未達保底會免費補足，還可付費多開 2 箱。例如戰場 Lv 20 時保底 4 箱，最多 6 箱。",
        "Every five shared levels guarantee one chest. Missing chests are free. Pay to open up to two more. At battle level 20, four chests are guaranteed and six are possible.")) +
    article(t("攻守交替","Capturing the Emperium"),
      t("守方優先進場 5 秒。攻方擊破華麗金屬後，最後一擊的公會接手防守。5 秒後回到準備畫面，金屬滿血重生並有 30 秒保護。基礎生命 182,000，連續 10 秒未受傷後每 3 秒回復 1%。",
        "Defenders enter five seconds early. The guild landing the final hit defends next. After five seconds players return to preparation. The Emperium respawns with full HP and 30 seconds of protection. Base HP is 182,000. After ten seconds without damage, it heals 1% every three seconds."),
      t("同公會免傷。陣亡首次等 7 秒，每次增加 3 秒，最多 30 秒。整隊入場前須等全員復活。","Guildmates cannot hurt each other. Respawn takes seven seconds, then three more per death up to 30. A party must wait for everyone to revive.")) +
    article(t("排名與戰功分開計算","Ranking and merit"),
      t("每次攻佔得 1 分，原城主開場加 1 分，結束時守方加 5 分。總分最高者成為城主。同分依序看原城主、擊殺數、先達成者。最後守方與結算城主可能不同。",
        "Each capture scores one point. By default the opening owner gains one point and the final defender gains five. Highest score wins. Break ties by opening owner, then kills, then earliest achievement. The final defender may differ from the winner."),
      t("正常結算後，每次攻佔 +5 戰功、每次擊殺 +1，結算城主另得 100。開場與守城加分只影響排名。戰功跨場累積，全公會共用，取消的場次不計。「戰況」顯示本場戰功，公會情報頁可查餘額。",
        "On settlement each capture earns five merit, each kill one and the winning guild another 100. Opening and defense bonuses affect ranking only. Guild merit carries over. Cancelled matches earn none. Check Status for this round and Guild Info for your balance.")) + links("guild","pvp"));

  return {sections:[...pages.values()],groups,translate:tr};
}
