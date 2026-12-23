import { advancedSkillsFor } from "./standalone-advanced-skills.js";
import { extensions } from "./extensions/index.js";
import { ALICE_PET, KNIGHTS_ID, KNIGHTS_STAGE, PRISON_ID } from "./standalone-glast-heim.js";
import { ABYSS_ID } from "./standalone-abyss-lake.js";
import { glastAdvancement } from "./standalone-glast-heim-story.js";
import { AWAKENING, AWAKENING_JOBS } from "./standalone-awakening.js";
import { isRaidStage, PARTY_LIMIT, PARTY_STAGES } from "./standalone-party-protocol.js";
import { QUICK_PARTY_STAGES, QUICK_PARTY_PACE, QUICK_PARTY_WAIT } from "./standalone-town-quick-party.js";
import { TIME_STOP } from "./standalone-time-stop.js";
import { MAYA_CARD, MAYA_WORLD_LOOT, WORLD_BOSS_RANK_LIMIT, WORLD_BOSS_BURROW_BONUS,
  WORLD_BOSS_POINTS_PER_BAR, WORLD_BOSS_RUN_SECS, WORLD_BOSS_PACE } from "./standalone-world-boss-protocol.js";
import { FURY_SECONDS, BOSS_FURY_MULTIPLIER } from "./standalone-boss-fury.js";
import { ARENA_CAP } from "./standalone-world-boss-arena-protocol.js";
import { ANT_NEST_WORLD_WAVES, MAYA_EGGS, MAYA_PHASES, WORLD_BOSS_BURROW_LOOT_CHANCE } from "./standalone-ant-hell.js";
import { PVP_SECONDS, PVP_DELAY_MS, PVP_FORWARD_HP, PVP_FORWARD_DAMAGE, PVP_CHEST_SECONDS, PVP_TRIP } from "./standalone-pvp-protocol.js";
import { STANDALONE_TOWER_RESUME_WINDOW } from "./standalone-tower.js";
import { ADVANCED_DAMAGE_NEWS } from "./standalone-wiki-news.js";

const percent = value => Math.round(value * 100) + "%";
const clock = seconds => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
// Keep the original slot, stat and combat references alongside the standalone
// guides. All names, portraits and tables are resolved in the current language.
export function createWikiLibrary(data) {
  const { tr, wikiLink, box, banner, paragraph: p, image, sprite, art, icon, item, card, mob, stages, jobs } = data;
  const t = (zh, en, pt = en) => tr(en, en, zh, pt, en);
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
    [group.basics,["news","start","plaza","saves","more"]],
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
  const advancedNews = {...ADVANCED_DAMAGE_NEWS, title:t("進階二轉技能傷害提高","Advanced skills hit harder","Habilidades avançadas mais fortes")};
  const home = t("冒險百科","Adventurer’s guide", "Guia do aventureiro");
  pages.set("home", {id:"home",name:()=>home,sub:()=>t("圖書館總覽","Library index", "Índice da biblioteca"),face:()=>face("npc_librarian"),
    render() {
      const featured = [
        ["stages","payon","mastering",stages.length,t("張地圖","maps", "mapas")],
        ["skills","glast_heim","npc_knight",jobs.length,t("種職業","jobs", "classes")],
        ["cards","xmas","marin",data.cardCount(),t("張卡片","cards", "cartas")],
      ];
      return banner(home, t("從第一場遠征到普隆德拉公會戰","From your first expedition to the siege of Prontera", "Da primeira expedição ao cerco de Prontera"),
        "RO Survivors", {art:art("prontera"), face:image(sprite("npc_librarian",2))}) +
        `<div class="wk-featured">${featured.map(([id,map,portrait,count,unit])=>`
          <button type="button" data-wk-go="${id}" style="--art:url('${art(map)}')">${image(sprite(portrait,1.5))}
          <span><b>${pages.get(id).name()}</b><small>${count} ${unit} ›</small></span></button>`).join("")}</div>
        ${box(t("最新調整","Latest changes","Ajustes recentes"),p(`${advancedNews.date}｜${advancedNews.title}`) + links("news"))}
        <div class="wk-directory">${groups.slice(1).map(([title,ids])=>`<section><h3>${title}</h3>
        ${ids.map(id=>`<button type="button" data-wk-go="${id}"><span>${pages.get(id).face()}</span>${pages.get(id).name()}<i>›</i></button>`).join("")}</section>`).join("")}</div>`;
    }});

  add("plaza",t("廣場與南門","Plaza & South Gate", "Praça e Portão Sul"),t("NPC 位置與服務","NPCs and services", "NPCs e serviços"),"npc_knight","prontera",()=>
    p(t("噴泉廣場可單人整備。南門能看到其他玩家，從出生點往上走，沿城門兩側就能找到同一批服務。靠近後按交談鍵，或直接點選 NPC。",
      "Prepare in the fountain plaza or meet other players at the South Gate. Walk toward the gate and interact with the NPCs on either side.",
        "Prepare-se na Praça da Fonte ou encontre outros jogadores no Portão Sul. Caminhe em direção ao portão e fale com os NPCs dos dois lados.")) +
    box(t("南門右側｜遠征與裝備","East side · Expeditions & gear", "Leste · Expedições e equipamentos"),`<div class="wk-npcs">` +
      npc("npc_knight",t("遠征隊長","Expedition Captain", "Capitão da Expedição"),t("單人選關、續玩、組隊與快速組隊。","Solo, resume, party and quick party.", "Partida solo, continuar, grupo ou grupo rápido."),"stages") +
      npc("npc_vendor",t("礦石商人","Ore Merchant", "Mercador de Minérios"),t("賣裝備與卡片換卡普拉點數，購買精煉礦石。選角畫面也能賣裝。","Sell gear and cards for Kafra Points and buy refine ores. Also available at character selection.",
        "Venda equipamentos e cartas por pontos Kafra e compre minérios de refino. Também disponível na seleção de personagens."),"gear") +
      npc("npc_weapons",t("武器商人","Weapon Merchant", "Vendedor de Armas"),t("補買初始武器，或在收藏商店查找其他職業的裝備。","Buy starter weapons or browse the Collection shop.", "Compre armas iniciais ou visite a loja de coleção."),"collection") +
      npc("npc_postman",t("郵差","Mail Carrier", "Carteiro"),t("只在南門，位於武器商人右下方。訪客與登入玩家都能收到公告和活動信。登入後可在「管理員信箱」寫信、查看回覆及領取獎勵。驚嘆號表示有未讀信件或未領附件。","Only at the South Gate, southeast of the Weapon Merchant. Guests and signed-in players receive announcements and event letters. Sign in to contact the admin, read replies and claim rewards. An exclamation mark means unread mail or unclaimed attachments.",
        "Só no Portão Sul, a sudeste do Vendedor de Armas. Todos recebem avisos e cartas de eventos. Entre na conta para escrever à administração, ler respostas e resgatar recompensas. Uma exclamação indica cartas não lidas ou recompensas pendentes.")) +
      npc("npc_smith",t("鐵匠忽克連","Hollgrehenn", "Hollgrehenn"),t("精煉到 +4 安全。從 +5 起失敗會損毀裝備。","Refining is safe up to +4. Failure from +5 destroys the item.", "Refino seguro até +4. A partir do +5, uma falha destrói o item."),"gear") +
      npc("npc_jeweler",t("珠寶商","Jeweler", "Joalheiro"),t("粉碎、製作與鑲嵌 T3 以上裝備的寶石。","Break, craft and socket jewels for T3+ gear.", "Triture, crie e encaixe gemas em equipamentos T3 ou superiores."),"jewels") +
      npc("npc_lantern_girl",t("節慶主持人","Festival Host", "Anfitriã do Festival"),t("燈籠節與扭蛋。後方城牆旁是「特殊副本」。","Lantern Festival and capsules. Special Dungeons is by the wall behind her.", "Festival das Lanternas e cápsulas. A Masmorra especial fica junto ao muro atrás dela."),"special") +
      npc(data.santa,t("聖誕老人","Santa Claus", "Papai Noel"),t("在節慶主持人右側。開禮物、製作許願襪或前往薑餅城。","To the right of the host. Open gifts, craft stockings or visit Lutie.", "À direita da anfitriã. Abra presentes, crie meias ou visite Lutie."),"festival") + "</div>") +
    box(t("南門左側｜角色服務","West side · Character services", "Oeste · Serviços para personagens"),'<div class="wk-npcs">' +
      npc("npc_minister",t("事蹟記錄者","Chronicler", "Cronista de Feitos"),t("查成就，花事蹟點數解鎖重抽、放逐、專注與復活。","View achievements and spend points on rerolls, banish, focus and revival.", "Veja as conquistas e use os pontos para sortear de novo, banir, focar ou reviver."),"more") +
      npc("npc_petkeeper",t("寵物管理員","Pet Keeper", "Cuidadora de Mascotes"),t("購買寵物配件、進化忠誠的寵物。","Buy accessories or evolve loyal pets.", "Compre acessórios ou evolua mascotes leais."),"pets") +
      npc("npc_stylist",t("造型師","Stylist", "Estilista"),t("免費更換髮型、髮色與服裝染色。","Change hairstyle, hair color and dye for free.", "Mude o penteado, a cor do cabelo e a tintura de graça.")) +
      npc("npc_kafra",t("預設組合卡普拉","Preset Kafra", "Kafra de Presets"),data.presetHelp()) +
      npc("npc_librarian",t("圖書館員","Librarian", "Bibliotecário"),t("首頁的 Wiki 按鈕也能開啟這本百科。","You can also open this guide from the title screen.", "Este guia também fica disponível na tela inicial."),"home") + "</div>") +
    article(t("技能測試場","Skill testing ground", "Teste de habilidades"),
      t("在噴泉廣場找遠征隊長右側的圖書館員。選一招技能、單隻或一群波利及寶箱道具，再選 15 張普通升級卡。測試沿用角色的裝備和天賦。",
        "Visit the librarian to the right of the Expedition Captain in the fountain plaza. Choose one skill, a single Poring or a group, chest items and 15 common upgrades. Your gear and talents carry over.",
          "Procure o bibliotecário à direita do Capitão da Expedição na Praça da Fonte. Escolha uma habilidade, um Poring ou um grupo, itens de baú e 15 melhorias comuns. Seus equipamentos e talentos continuam valendo."),
      t("測試持續 5 分鐘。可複製總傷害、每秒傷害與每 30 秒的統計。測試沒有經驗或掉寶，也不會覆蓋未完成的遠征。",
        "After five minutes, copy your total damage, DPS and 30-second breakdown. Practice gives no EXP or loot and keeps your saved expedition intact.",
          "Após 5 minutos, copie o dano total, o DPS e o dano a cada 30 segundos. O teste não dá EXP nem saque e preserva a expedição salva.")) +
    article(t("噴泉廣場限定","Fountain plaza", "Praça da Fonte"),t("找塔之守護者挑戰無盡之塔。","Talk to the Tower Keeper to enter the Endless Tower.", "Fale com o guardião para entrar na Torre sem Fim.")) + links("skills","tower","online","friends"));

  add("saves",t("帳號與存檔","Accounts & saves", "Contas e progresso"),t("訪客、雲端、備份與轉移","Guest, cloud, backup and transfer", "Visitante, nuvem, cópia e transferência"),"npc_kafra","byalan",()=>
    article(t("訪客與登入","Guest or sign in", "Jogar como visitante ou entrar"),
      t("訪客進度存在這台裝置的瀏覽器。換裝置或清除網站資料前，先匯出存檔。訪客與每個登入帳號各有自己的角色、倉庫與紀錄。",
        "Guest saves stay in this browser. Export before switching devices or clearing site data. Each guest profile and signed-in account has separate characters, storage and history.",
          "O progresso de visitante fica neste navegador. Exporte antes de trocar de dispositivo ou limpar os dados do site. Cada visitante e conta tem seus próprios personagens, armazém e histórico."),
      t("有開放雲端存檔的站台可用 Email 和驗證碼註冊。換機後登入同一帳號，等待同步完成再開始。共用裝置用完記得登出。",
        "On sites with cloud saves, register by email and verification code. On another device, sign in and wait for sync. Sign out on shared devices.",
          "Nos sites com salvamento na nuvem, cadastre-se com e-mail e código de verificação. Em outro dispositivo, entre e aguarde a sincronização. Saia da conta em dispositivos compartilhados.")) +
    article(t("南門郵差與管理員信箱","South Gate mail and admin replies", "Carteiro e respostas da administração"),
      t("從南門武器商人往右下走找郵差。訪客也能收公開信，已讀與刪除紀錄由同一存檔的角色共用。登入後選「管理員信箱」→「寫信給管理員」，按「重新整理」查看回覆。使用官方帳號的分站玩家請回官網收寄信。",
        "Find the Mail Carrier southeast of the South Gate Weapon Merchant. Guests can read public mail. Read and deleted status is shared across characters on one save. Sign in and choose Contact admin → Write. Refresh to see replies. If you use an official account on another site, visit the official site for private mail.",
          "O Carteiro fica a sudeste do Vendedor de Armas no Portão Sul. Visitantes podem ler avisos públicos. O estado de leitura e exclusão é compartilhado pelos personagens do mesmo arquivo. Entre e escolha “Contato → Escrever”. Atualize para ver respostas. Se usar a conta oficial em outro site, abra o site oficial para ler mensagens privadas."),
      t("按「領取獎勵」將附件存入共用倉庫。私信與領取紀錄跟著帳號，不會隨存檔匯出。還原領獎前的存檔會覆蓋倉庫，已領過的附件無法再領。",
        "Claim attachments to your shared storage. Private messages and claims stay on your account and are excluded from exports. Restoring an older save replaces storage and does not let you claim the same reward again.",
          "Os anexos resgatados vão para o armazém compartilhado. Mensagens privadas e resgates ficam na conta e não são exportados. Restaurar um arquivo antigo substitui o armazém e não permite resgatar o mesmo prêmio de novo.")) +
    article(t("從手機主畫面登入分站","Sign in from a home screen shortcut", "Entrar por um atalho da tela inicial"),
      t("只授權信任的分站。選「使用 RO Survivors 官方帳號登入」→「前往官方網站登入」。確認官方網址是 ro.philforge.com，分站網址與兩邊的六位配對號碼都相符，再於官網登入。號碼只需核對。",
        "Only authorize sites you trust. Choose the official RO Survivors account option and open the official site. Verify ro.philforge.com, the game site address and the matching six-digit numbers before signing in. You do not need to type the pairing number.",
          "Autorize apenas sites de confiança. Escolha a conta oficial do RO Survivors e abra o site oficial. Confira ro.philforge.com, o endereço do jogo e os códigos de 6 dígitos antes de entrar. Não é preciso digitar o código de pareamento."),
      t("看到「授權完成」後，關閉官方頁面並切回原本的遊戲。配對期間請勿重新整理。也可選「使用 Email 驗證碼登入」，回到遊戲輸入收到的驗證碼。",
        "Once authorized, close the official page and return to the game. Do not refresh during pairing. Alternatively, choose email verification and enter the code in the game.",
          "Após autorizar, feche a página oficial e volte ao jogo. Não recarregue durante o pareamento. Outra opção é escolher a verificação por e-mail e digitar o código no jogo.")) +
    article(t("本機存檔自動搬移","Local save migration", "Migração do progresso local"),
      t("用原裝置、瀏覽器和網址開啟遊戲，舊進度會自動移到瀏覽器的本機資料庫，無須匯入。若搬移失敗，先檢查網站儲存權限和剩餘空間，再按「重試」。請勿清除網站資料。",
        "Open the same game URL in the same browser on your original device. Existing saves move to IndexedDB automatically. If migration fails, check site storage permissions and free space, then retry without clearing site data.",
          "Abra o mesmo endereço no navegador e dispositivo originais. Os dados passam automaticamente para o IndexedDB. Se falhar, confira as permissões de armazenamento e o espaço livre. Tente de novo sem limpar os dados do site.")) +
    article(t("換機與同步","Sync and device changes", "Sincronização e troca de dispositivo"),
      t("同一帳號一次在一台裝置遊玩。換機時選「在此裝置接管」，等原裝置上傳進度。若選「從雲端接管」，只能取得最後一次上傳的存檔。",
        "Play on one device at a time. Take over and wait for the previous device to upload. Taking over from the cloud uses the last uploaded save.",
          "Jogue em um dispositivo por vez. Ao assumir a sessão, aguarde o envio pelo dispositivo anterior. Se assumir pela nuvem, será usado o último arquivo enviado."),
      t("換機前先在選角畫面確認「進度已同步」。只有本機有新進度時會自動補傳。兩邊都更新時，遊戲會先嘗試備份本機進度到「存檔紀錄」，再載入雲端存檔。若備份失敗，尚未上傳的進度可能遺失。",
        "Confirm sync at character selection before switching. Local-only changes upload automatically. If both saves changed, the game tries to back up your local progress in Save History, then loads the cloud save even if the backup failed. Unsynced progress may be lost.",
          "Confirme a sincronização na seleção de personagens antes de trocar de dispositivo. Mudanças apenas locais sobem automaticamente. Se ambos os arquivos mudarem, o jogo tenta criar uma cópia local no histórico e carrega a versão da nuvem mesmo que a cópia falhe. O progresso não sincronizado pode ser perdido.")) +
    article(t("把訪客進度帶到帳號","Transfer guest progress", "Transferir progresso de visitante"),
      t("登入目標帳號，開啟「雲端存檔 → 轉移訪客進度」。核對信箱與角色後再確認。帳號原進度會先備份，再由訪客整份存檔取代。訪客原檔保留，兩份物品不會合併。",
        "Sign in to the destination account and choose Cloud Save → Transfer guest progress. Check the email and characters. This backs up and replaces the entire account save. The guest copy stays intact and items are not merged.",
          "Entre na conta de destino e escolha “Save na nuvem → Transferir progresso de visitante”. Confira e-mail e personagens. O jogo cria uma cópia da conta antes de substituir todo o progresso. O original de visitante permanece e os itens não são combinados.")) +
    article(t("手動備份與還原","Back up and restore", "Cópia e restauração"),
      t("選角畫面可匯出 JSON 或複製存檔碼。到另一個瀏覽器匯入檔案或貼上存檔碼，預覽角色與裝備後再取代。存檔碼含完整進度，請勿貼在公開聊天。",
        "Export JSON or copy a save code at character selection. Import the file or paste the code in the other browser and preview the save before replacing it. Keep codes private.",
          "Na seleção de personagens, exporte o JSON ou copie um código. No outro navegador, importe o arquivo ou cole o código e confira a prévia antes de substituir o progresso. Guarde os códigos em segredo."),
      t("「存檔紀錄」保留最近三份不同的本機備份。還原前確認目前是訪客或哪個帳號，也先把現況匯出留底。公會會籍與戰功由伺服器保存。",
        "Save History retains the last three distinct local backups. Check the active account and export a copy before restoring. Guild membership and merit stay on the server.",
          "O histórico guarda as 3 últimas cópias locais distintas. Confira a conta ativa e exporte uma cópia antes de restaurar. O vínculo e os pontos de mérito do clã ficam no servidor.")) + links("friends","guild"));

  add("more",t("成就與劇情","Achievements & story", "Conquistas e história"),t("事蹟點數、劇情門檻與獎勵","Deeds, chapters and rewards", "Feitos, capítulos e recompensas"),"npc_minister","sunken",()=>
    article(t("四段劇情","Story chapters", "Capítulos da história"),
      t("失事輪（沉船）先完成劇情再刷一般遠征。普隆德拉城是一次性的轉職劇情。古城救援與研究所劇情由單人進行，通過後一般遠征才套用各自的 GS 門檻。",
        "Complete the Sunken Ship story before its normal expedition. Prontera Castle is a one-time promotion chapter. Glast Heim rescue and the Biolab story are solo. Their GS gates apply to subsequent expeditions.",
          "Conclua a história do Navio Fantasma antes da expedição normal. O Castelo de Prontera é um capítulo único de mudança de classe. O resgate de Glast Heim e a história do laboratório são individuais. O GS mínimo vale para as expedições seguintes."),
      t("若選關時出現「跳過劇情」，可以直接選取提供的獎勵，跳過不會取得戰鬥經驗。","If Skip Story is available, you can choose the offered reward without earning combat EXP.",
        "Se a opção de pular a história estiver disponível, você pode escolher a recompensa sem receber EXP de combate.")) + links("stages","jobs") +
    article(t("事蹟記錄者","Chronicler", "Cronista de Feitos"),
      t("同一存檔的角色共用成就。首次達成取得事蹟點數，用來強化抽卡特權。點開分類可查每項條件與點數。",
        "Achievements are shared across characters in the same save. Spend the points from each first completion on run perks. Expand a category for its objectives.",
          "Os personagens do mesmo arquivo compartilham conquistas. Use os pontos da primeira conclusão em melhorias para as partidas. Abra uma categoria para ver os objetivos.")) +
    data.achievements.map(({name,entries})=>`<details class="wk-fold"><summary>${name} · ${entries.length} <span>+${entries.reduce((n,a)=>n+a.points,0)}</span></summary>
      ${entries.map(entry=>`<div class="wk-ach" data-wk-entry><b>${entry.name}</b><small>${entry.desc}</small><strong>+${entry.points}</strong></div>`).join("")}</details>`).join("") + links("run"));

  const single = t("單人","Solo", "Solo"), party = t("組隊","Party", "Grupo"), quick = t("快速組隊","Quick party", "Grupo rápido");
  const story = t("劇情","Story", "História"), rare = t("稀有","Rare", "Raro");
  const bossList = s => [...s.minis,s.mvp,...(s.rare ? [{id:s.rare.id}] : [])];
  const locations = new Map();
  for (const s of stages) for (const id of new Set([...s.monsters, ...bossList(s).map(b => b.id)])) {
    if (!locations.has(id)) locations.set(id,[]);
    locations.get(id).push(s);
  }
  const world = {name:t("螞蟻地獄","Ant Hell", "Formigueiro Infernal")};
  for (const id of new Set(["maya","ant_egg", ...ANT_NEST_WORLD_WAVES.flatMap(wave=>wave.pool)])) {
    if (!locations.has(id)) locations.set(id,[]);
    locations.get(id).push(world);
  }
  const alice = KNIGHTS_STAGE.rareMob;
  const aliceNote = t(`${clock(alice.t)} 有 ${percent(alice.chance)} 機率出現一隻${mob(alice.id).name}。尚未擁有她時，各難度掉蛋機率皆為 ${percent(ALICE_PET.fixedEggChance)}。`,
    `At ${clock(alice.t)}, one ${mob(alice.id).name} has a ${percent(alice.chance)} chance to appear. If you don’t own her yet, the egg chance is ${percent(ALICE_PET.fixedEggChance)} on any difficulty.`,
      `Aos ${clock(alice.t)}, há ${percent(alice.chance)} de chance de aparecer ${mob(alice.id).name}. Se ainda não tiver a mascote, a chance de obter o ovo é de ${percent(ALICE_PET.fixedEggChance)} em qualquer dificuldade.`);
  const notes = {
    prt_castle:t("僅有劇情。通關時選擇二轉，忍者與神槍手則覺醒。","Story only. Choose a second job on clear. Ninja and Gunslinger awaken.",
      "Apenas história. Ao concluir, escolha uma segunda classe. Ninjas e Justiceiros despertam."),
    sunken:t("首次進入先進行沉船劇情。","Complete the ship story first.", "Conclua a história do navio primeiro."),
    glast_heim:t(`先擊敗巴風特並達 Job Lv ${data.glastJob}，單人救援免 GS。完成劇情後才可組隊。`,`Defeat Baphomet and reach Job Lv ${data.glastJob}. Solo rescue has no GS requirement. Finish the story to party up.`,
      `Derrote Bafomé e alcance o nível de classe ${data.glastJob}. O resgate solo não exige GS. Termine a história para jogar em grupo.`),
    geffen_dungeon:t("死靈開啟狂暴後攻擊更快。避開扇形攻擊，保留撤退路線。","Doppelganger attacks faster during Frenzy. Leave room to retreat from frontal attacks.",
      "Doppelganger ataca mais rápido em Frenesi. Deixe espaço para recuar dos ataques frontais."),
    clock_tower:t(`時間支配者的時鐘蓄力 ${TIME_STOP.warning} 秒，爆氣後更快。走出錶盤可避免被定住 ${TIME_STOP.duration} 秒。`,`Leave Timeholder’s dial before the ${TIME_STOP.warning}s warning ends or be stopped for ${TIME_STOP.duration}s. Fury shortens the warning.`,
      `Saia do mostrador do Guardião do Tempo antes do fim do aviso de ${TIME_STOP.warning} s ou ficará paralisado por ${TIME_STOP.duration} s. A fúria encurta o aviso.`),
    biolab_b1:t("擊敗時間支配者即可進入單人劇情，免 GS。一般遠征每次同時出兩位 MVP。闇●祭司會治療自己與闇●騎士，優先處理。","Defeat Timeholder for the solo story with no GS gate. Normal expeditions spawn MVP pairs. Prioritize the Dark Priest who heals both the Priest and Knight.",
      "Derrote o Guardião do Tempo para jogar a história solo sem GS mínimo. Expedições normais têm duplas de MVPs. Priorize o Sacerdote Sombrio, que cura a si mesmo e ao Cavaleiro."),
    [KNIGHTS_ID]:t("須在研究所的一般遠征擊敗闇●獵人，劇情不計。","Defeat the Dark Hunter on a normal Biolab expedition. The story clear does not count. ", "Derrote Dark Hunter numa expedição normal ao laboratório. A história não conta. ") +
      aliceNote + " " + wikiLink("pets",t("愛麗絲進化","Evolving Alice", "Evolução de Alice"),"alice-guide"),
    [PRISON_ID]:t("須在古城騎士團 1 樓擊敗迷幻之王。艾斯恩魔女揮鞭前先離開扇形警示區；施放鎖鏈之舞時，站到鎖鏈之間的空隙。","Defeat Dark Illusion in Glast Heim Chivalry 1F. Leave the wedge before Zealotus's whip crosses it, and stand between the chains of the Chain Dance.",
      "Derrote a Ilusão das Trevas na Cavalaria de Glast Heim 1F. Saia do cone antes da chicotada de Zealotus e fique entre as correntes da Dança das Correntes."),
    [ABYSS_ID]:t("從特殊副本出發，沒有入場門檻。每層先清 3 分鐘小怪再打頭目，10 秒內擊破護盾可讓牠暈眩。會掉寶，陣亡也能保留。龍蛋約 8 秒後孵化成諾博斯，先打破。迪塔勒泰晤勒斯噴火時離開扇形，暗黑吐息時往側邊走，龍之恐懼會把靠近的人震退。","Depart from the Special Dungeon. There is no entry requirement. Each floor is 3 minutes of monsters, then a boss. Break its shield within 10 seconds to stun it. Loot is kept even after a defeat. Dragon Eggs hatch into Novus after about 8 seconds, so break them first. Leave the fire wedge, sidestep the dark lane, and keep away from Dragon Fear, which throws you back.",
      "Parta da Masmorra Especial. Não há requisito de entrada. Cada andar tem 3 minutos de monstros e depois um chefe. Quebre o escudo em até 10 segundos para atordoá-lo. O saque é mantido mesmo após uma derrota. Ovos de Dragão viram Novus após cerca de 8 segundos, então quebre-os primeiro. Saia do cone de fogo, desvie de lado do sopro sombrio e afaste-se do Medo do Dragão, que empurra você para trás."),
    louyang:t("向節慶主持人出發。擊敗白素貞後有機會遇到稀有頭目。","Depart with the Festival Host. A rare boss can appear after White Lady.", "Parta com a Anfitriã do Festival. Um chefe raro pode aparecer após a Dama Branca."),
    xmas:t("向聖誕老人出發。冰面會滑行，雪盲時靠近亮著的聖誕樹或花圈。","Depart with Santa. Watch for slippery ice. Approach lit trees or wreaths to clear snow blindness.",
      "Parta com o Papai Noel. Cuidado com o gelo escorregadio. Aproxime-se das árvores ou guirlandas iluminadas para recuperar a visão."),
  };
  function mapCard(s,indexing) {
    const raid = isRaidStage(s.id), supportsParty = raid || PARTY_STAGES.includes(s.id), supportsQuick = QUICK_PARTY_STAGES.includes(s.id);
    const modes = raid ? [t("大型遠征 1～5 人","Large expedition, 1–5 players")] : [single, supportsParty && party, supportsQuick && quick].filter(Boolean);
    const requirements = [s.previous && mob(s.previous.mvp.id).name,s.gsMin && "GS "+s.gsMin,s.jobLvMin && "Job Lv "+s.jobLvMin].filter(Boolean);
    const label = s.storyOnly ? story : raid ? t("簡單／標準／困難 · 1～3 倍速","Easy, Standard or Hard · ×1–×3 speed","Fácil, Padrão ou Difícil · velocidade ×1–×3") : t("一般","Normal", "Normal");
    return `<article class="wk-map" data-wk-key="${s.id}" data-wk-entry="${s.name}" data-tier="${s.tier}" data-party="${supportsParty}" data-quick="${supportsQuick}" data-season="${!!s.season}">
      <div class="wk-map-cover" style="--art:url('${art(s.id)}')">
      ${indexing?"":image(sprite(s.mvp.id,1.25))}<span>T${s.tier} · ${s.levelsLabel}${!s.storyOnly && !raid ? " · "+clock(s.duration) : ""}</span><b>${s.name}</b><small>${modes.join(" · ")}</small></div>
      <div class="wk-map-body">
      <strong>${label} · ${requirements.join(" + ") || t("無門檻","Open", "Aberto")}</strong>
      ${s.challengeGS.length ? p(wikiLink("run", t("挑戰","Challenges", "Desafios"),"difficulty") + " · GS " + s.challengeGS.join(" / ")) : ""}
      ${notes[s.id]?p(notes[s.id]):""}
      ${bossList(s).map((b,i)=>`<div class="wk-spawn"><time>${raid ? t(`${i+1} 樓`,`${i+1}F`) : b.t == null ? rare : clock(b.t)}</time>${wikiLink("monsters",mob(b.id).name,b.id)}<small>${mob(b.id).boss === "mvp" ? "MVP" : t("小頭目","Mini", "Mini")}</small></div>`).join("")}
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
  const all = t("全部","All", "Todos");
  add("stages",t("關卡圖鑑","Stage atlas", "Atlas de fases"),t("解鎖條件、隊伍模式與頭目時間","Requirements, modes and boss times", "Requisitos, modos e horários dos chefes"),"mastering","payon_cave",indexing=>
    p(t("用同一角色擊敗列出的前置 MVP，並達到裝備分數（GS）和職業等級門檻。時間以局內時鐘為準。點選魔物可查弱點與掉落物。T4 一般關卡的頭目在半血時會爆氣，攻擊節奏加快。",
      "Defeat the listed prerequisite MVP on this character and meet the GS and Job requirements. Times use the in-game clock. Select a monster for weaknesses and drops. T4 bosses enter Fury at half HP.",
        "Derrote o MVP exigido com este personagem e cumpra os requisitos de GS e classe. Os horários seguem o relógio do jogo. Selecione um monstro para ver suas fraquezas e saques. Chefes T4 entram em fúria com metade do HP.")) +
    `<div class="wk-atlas">${stages.map(s=>mapCard(s,indexing)).join("")}</div>` + links("special","festival","online"));
  filterable("stages",[[all],...[...new Set(stages.map(s=>s.tier))].map(n=>["T"+n,row=>Number(row.tier)===n]),
    [party,row=>row.party==="true"],
    [quick,row=>row.quick==="true"],[t("節慶","Festivals", "Festivais"),row=>row.season==="true"]]);

  appendGuide("run",()=>
    `<div data-wk-key="difficulty">` +
    article(t("出發前的難度設定","Difficulty settings", "Configurações de dificuldade"),
      t(`一般遠征可選 ${data.speeds.join("／")} 倍速。一般難度的小怪與稀有怪基礎掉卡率為 0.1%，頭目為 1%。簡單模式下，小怪與稀有怪降至 0.05%，頭目不直接掉卡片，高品質裝備也較少。`,
        `Normal expeditions offer ${data.speeds.join("/")}× speed. On Normal, base card rates are 0.1% for regular and rare monsters and 1% for bosses. Easy lowers these to 0.05% and zero respectively, and reduces high-quality gear.`,
          `Nas expedições normais, escolha ${data.speeds.join("/")}×. No normal, as chances básicas de carta são de 0,1% para monstros comuns e raros e de 1% para chefes. No fácil, caem para 0,05% e zero, respectivamente, e há menos equipamentos de alta qualidade.`),
      t(`T${data.challengeTier} 起的一般遠征可額外勾選挑戰。關卡圖鑑依序列出勾選 1 到 ${data.challenges.length} 項所需的 GS。組隊看全隊最低 GS。每項讓傳說機率多 ${percent(data.legendaryBonus)}，全選才有機會掉聖物。`,
        `From T${data.challengeTier}, normal expeditions offer extra challenges. The atlas shows GS for 1 to ${data.challenges.length} choices. The lowest party GS counts. Each adds ${percent(data.legendaryBonus)} to the Legendary multiplier. Enable all for a chance at Relics.`,
          `A partir de T${data.challengeTier}, há desafios extras nas expedições normais. O atlas mostra o GS para 1 a ${data.challenges.length} desafios. Vale o menor GS do grupo. Cada desafio soma ${percent(data.legendaryBonus)} ao multiplicador de lendários. Ative todos para ter chance de obter relíquias.`),
      ...data.challenges.map(rule=>`<b>${rule.name}</b> · ${rule.desc}`)) +
    article(t("T4 頭目爆氣","T4 boss Fury", "Fúria dos chefes T4"),
      t(`一般遠征的小頭目與 MVP 降到半血時會中斷攻擊，接下來 ${FURY_SECONDS} 秒不會受傷。之後傷害、移動速度和攻擊頻率都變為 ${BOSS_FURY_MULTIPLIER} 倍。趁爆氣動畫拉開距離。`,
        `At half HP, minis and MVPs interrupt attacks and ignore damage for ${FURY_SECONDS}s. Damage, movement and attack rate become ${BOSS_FURY_MULTIPLIER}×. Move away during the burst.`,
          `Ao chegar à metade do HP, minichefes e MVPs interrompem os ataques e ficam imunes por ${FURY_SECONDS} s. Dano, movimento e frequência de ataque sobem para ${BOSS_FURY_MULTIPLIER}×. Afaste-se durante a explosão.`)) +
    "</div>" +
    article(t("戰鬥工具列","Battle toolbar", "Barra de batalha"),
      t("單人遠征可隨時切換速度。組隊、世界王、副本王和公會戰的速度已固定。開啟「略過掉落展示」會以短提示取代掉落展示，獎勵照常入袋。",
        "Change speed during solo expeditions. Parties, world hunts and sieges use fixed speeds. Skip drop display replaces the presentation with a short notice and keeps your rewards.",
          "Mude a velocidade nas expedições solo. Grupos, caçadas mundiais e cercos têm velocidade fixa. Ocultar o saque troca a animação por um aviso breve e mantém as recompensas."),
      t("自動技能、寶箱和神祇可分別開關。使用自動賣出前，先選好要賣的最高品質。想保留低階裝備時，再按一次關閉。",
        "Toggle automatic skills, chests and deity separately. Set the highest quality to sell automatically. Tap again to keep low-quality equipment.",
          "Ative habilidades, baús e divindades automáticas separadamente. Escolha a qualidade máxima para a venda automática. Toque de novo para manter os equipamentos inferiores.")) +
    p(t("手機上可以從底部道具欄、技能欄或按鈕開始拖曳來移動角色。","On mobile, start dragging on the bottom item bar, skill bar or buttons to move.",
      "No celular, arraste a partir da barra inferior de itens, habilidades ou botões para se mover.")) +
    links("stages","quality","gear"));

  appendGuide("gear",()=>
    article(t("連續精煉","Auto-refine", "Refino automático"),
      t("在鐵匠處選定目標等級，預設停在安全上限 +4。若選 +5 以上，確認前請先檢查裝備上的卡片與寶石。精煉失敗時會連同裝備一起損毀。",
        "Choose a target at the smith. The default stops at the safe limit of +4. Before confirming +5 or higher, check the socketed cards and jewels. A failed refine destroys them along with the gear.",
          "Escolha um alvo no ferreiro. O padrão é o limite seguro de +4. Antes de confirmar +5 ou mais, confira as cartas e gemas encaixadas. A falha destrói tudo junto com o equipamento.")) +
    article(t("背包與外觀","Inventory and appearance", "Mochila e aparência"),
      t("使用「僅限新物品」時，選取裝備後仍能直接穿戴。舞孃可裝備鞭子並解鎖外觀。若想隱藏盾牌，在「外觀」選擇盾牌，再點預覽右上角的眼睛。",
        "With New items only enabled, you can still equip the selected item after inspecting it. Dancers can equip whips and unlock their looks. To hide a shield, select it in Appearance and tap the eye at the top right of the preview.",
          "Com “Apenas itens novos” ativo, você ainda pode equipar o item após inspecioná-lo. Odaliscas podem usar chicotes e desbloquear seus visuais. Para ocultar um escudo, selecione-o em Aparência e toque no olho no canto superior direito da prévia.")));

  const combatTips = {
    whisper_boss:t("離開頭目身邊的警示圈。鬼火接連落下時，持續往空地移動。","Leave the circle around the boss. Keep moving into open space as the wisps land.",
      "Saia do círculo ao redor do chefe. Continue andando para uma área livre quando os fogos-fátuos caírem."),
    mighty_raydric:t("看到衝鋒路線就往側邊走，等扇形斬擊結束再靠近。","Step out of the charge lane and wait for the sweeping slash to end before closing in.", "Saia da trajetória da investida. Espere o corte terminar antes de se aproximar."),
    dark_illusion:t("幻影槍陣出現時，橫移到兩條警示線之間。開啟頭目強化後，遇到十字槍陣就斜走到空格。隕石術會連落 7 顆隕石，注意腳下，走出警示圈。",
      "Sidestep between the lance lines. With stronger bosses enabled, move diagonally into a gap when the lines cross. Watch your feet and leave the circles as seven meteors fall.",
        "Desvie entre as lanças. Com chefes fortalecidos, mova-se na diagonal quando as linhas se cruzarem. Fique de olho no chão e saia dos círculos durante a queda dos 7 meteoros."),
  };
  add("monsters",t("魔物圖鑑","Bestiary", "Bestiário"),t("屬性、弱點與出沒地點","Elements, weaknesses and locations", "Elementos, fraquezas e locais"),"poring","labyrinth",indexing=>
    p(t("點擊地圖看進場條件，點擊掉落物看裝備屬性或卡片效果。節慶頭目的卡片從對應扭蛋或禮物取得。","Select a map for its requirements or an item for its bonuses. Festival boss cards come from capsules or gifts.",
      "Selecione um mapa para ver os requisitos ou um item para ver os bônus. Cartas dos chefes de festival vêm de cápsulas ou presentes.")) +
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
        <small>${[m.boss==="mvp"?"MVP":m.boss?t("小頭目","Mini", "Mini"):null,...m.traits].filter(Boolean).join(" · ")}</small>
        ${m.weak ? `<small>${t("弱點","Weak to", "Fraqueza")} · ${m.weak}</small>` : ""}</div></div>
        ${combatTips[id] ? p(combatTips[id]) : ""}
        <div class="wk-links">${sources.join("")}</div>${drops.length?`<div class="wk-links wk-drops">${drops.join("")}</div>`:""}</div>`;
    }).join("")}</div>` + links("special","cards","equip"));
  filterable("monsters",[[all],[t("一般魔物","Regular", "Comum"),row=>row.kind==="normal"],[t("小頭目","Mini", "Mini"),row=>row.kind==="mini"],["MVP",row=>row.kind==="mvp"]]);

  appendGuide("pets",()=>`<div data-wk-key="alice-guide">` + box(t("愛麗絲女僕與愛麗莎","Alice and Aliza", "Alice e Aliza"),
    p(wikiLink("stages",stage(KNIGHTS_ID).name,KNIGHTS_ID) + " · " + aliceNote) +
    p(t("只要有人還沒有愛麗絲，擊敗她時全隊就有一次掉蛋機會。卡片另外判定。撿起蛋後，所有尚未擁有她的隊員都會在結算時孵化。",
      "If anyone still needs Alice, the party gets one egg roll on defeat, separate from the card roll. Pick up the egg and everyone missing Alice hatches her at the results screen.",
        "Se alguém ainda não tiver Alice, o grupo terá uma chance de obter o ovo ao derrotá-la, independente da carta. Recolha o ovo e todos que ainda não tiverem Alice receberão a mascote no fim da partida.")) +
    p(t("親密度達 910（忠誠）後，到噴泉廣場或南門找寵物管理員進化。愛麗絲和她的親密度都會保留，愛麗莎的初始親密度為 250。",
      "At 910 intimacy (Loyal), visit the Pet Keeper in the plaza or South Gate. You keep Alice and her intimacy. Aliza starts at 250.",
        "Com 910 de intimidade (Leal), procure a Cuidadora de Mascotes na praça ou no Portão Sul. Você mantém Alice com a mesma intimidade. Aliza começa com 250.")) +
    p(t("愛麗莎忠誠時，護甲 +2、受到傷害 −2%、技能與肉類治療量 +6%。組隊治療看施法者的加成，自己與隊友都受益。自然回血與吸血不受影響。",
      "Loyal Aliza grants +2 armor, −2% damage taken and +6% healing from skills and meat. The caster’s bonus applies to self and allies. Regeneration and life steal are unchanged.",
        "Quando leal, Aliza dá +2 de armadura, −2% de dano recebido e +6% de cura por habilidades e carne. O bônus de quem lança a cura vale para si e para os aliados. Regeneração e roubo de vida não mudam.")) +
    `<div class="wk-links">${wikiLink("pets",mob(alice.id).name,alice.id)}${wikiLink("pets",t("愛麗莎","Aliza", "Aliza"),"aliza")}</div>`) + "</div>");

  add("festival",t("季節活動","Festivals", "Festivais"),t("燈籠節與薑餅城雪夜祭","Lantern & Snow Festivals", "Festivais das Lanternas e da Neve"),data.santa,"xmas",()=>
    p(t("噴泉廣場和南門都有節慶 NPC。組隊從隊伍選關出發，必定出現稀有頭目，不耗香或許願襪。單人可用同一種碎片製作保證出現的道具，出發前記得啟用。",
      "Both festivals have NPCs at the plaza and South Gate. Choose the map in a party to guarantee the rare boss without spending incense or stockings. Solo players can craft and activate an item using one type of fragment.",
        "Os NPCs dos dois festivais ficam na praça e no Portão Sul. Selecione o mapa em grupo para garantir o chefe raro sem gastar incenso ou meias. A sós, crie e ative um item usando um tipo de fragmento.")) +
    stages.filter(s=>s.season).map(s=>{
      const snow = s.id==="xmas";
      const balls = s.balls.map(data.ball);
      const rareBoss = mob(s.rare.id).name;
      return box(s.name, p(snow ?
        t("找聖誕老人開禮物或掛上許願襪。遇到卡崙先處理會自爆的幼犬。冰面會延長滑行距離，提早轉向。","Open gifts and hang a wish stocking with Santa. Kill Garm’s exploding pups first. Turn early on ice.",
          "Abra presentes e pendure uma meia dos desejos com o Papai Noel. Derrote primeiro os filhotes explosivos de Garm. Antecipe as curvas no gelo.") :
        t("找節慶主持人開扭蛋或點香。擊敗蛇王還能解鎖 Shadow 染色。","Open capsules or light incense with the Festival Host. Defeat Evil Snake Lord for the Shadow dye.",
          "Abra cápsulas ou acenda incenso com a Anfitriã do Festival. Derrote o Rei Serpente para obter a tintura das sombras.")) +
        p(t(`單人擊敗${mob(s.mvp.id).name}後，${rareBoss}的基礎出現率為 ${percent(s.rare.chance)}。共有 ${balls.reduce((n,b)=>n+b.looks,0)} 件收藏造型。重複造型換成對應碎片。`,
          `After defeating ${mob(s.mvp.id).name} solo, the base chance to face ${rareBoss} is ${percent(s.rare.chance)}. Collect ${balls.reduce((n,b)=>n+b.looks,0)} cosmetics. Duplicates become fragments.`,
            `Após derrotar ${mob(s.mvp.id).name} a sós, a chance básica de enfrentar ${rareBoss} é de ${percent(s.rare.chance)}. Colecione ${balls.reduce((n,b)=>n+b.looks,0)} visuais. Os repetidos viram fragmentos.`)) +
        balls.map(b=>`<div class="wk-reward" data-wk-entry><b>${image(b.icon)}${b.name}</b>
          <small>${t("開出卡片","Card chance", "Chance de carta")} ${percent(b.rate)} · ${b.cost} ${t("碎片可製作 1 個","fragments per craft", "fragmentos por criação")}</small>
          <div class="wk-links">${b.cards.map(id=>wikiLink("cards",card(id),String(id))).join("")}</div></div>`).join("") +
        wikiLink("stages",s.name,s.id));
    }).join(""));

  add("special",t("特殊副本、世界王與副本王","Dungeons & event bosses", "Masmorras e chefes de eventos"),t("螞蟻地獄、蟻后與 Ms008","Ant Hell, Maya & Ms008", "Formigueiro Infernal, Maya e Ms008"),"maya","ant_hell",()=>
    article(t("螞蟻地獄｜世界王與副本王","Ant Hell · World boss & dungeon boss", "Formigueiro Infernal · Chefes mundial e de masmorra"),
      t(`到南門城牆旁的「特殊副本」查場次。世界王是大家進入同一張地圖打同一隻，每張最多 ${ARENA_CAP} 人，可單人或整隊進場，隊友一定在同一張地圖，補血與增益會互相生效，也能用隊伍聊天，討伐點各自計算；先倒下的人可從組隊視窗回到隊友身邊。選卡片時戰鬥不會暫停。副本王則是單人或組隊，在自己的地圖各打各的。兩者的時段、全服血量、排名和獎勵各自獨立，現在都是蟻后。進場就會遇到她，固定標準難度、${WORLD_BOSS_PACE} 倍速，個人倒數 ${WORLD_BOSS_RUN_SECS/60} 分鐘（遊戲時間）。全服活動另有倒數。`,
      `Check both events at Special Dungeons by the South Gate wall. The world boss puts everyone on one map against the same queen, up to ${ARENA_CAP} players each. Join alone or as a party, which always lands on the same map with separate points. The fight goes on while you pick cards. For the dungeon boss, each player or party fights on a map of their own. The two have separate schedules, shared HP, rankings and rewards. Both are Maya for now, and she is there from the start. Normal difficulty, ${WORLD_BOSS_PACE}× speed, ${WORLD_BOSS_RUN_SECS/60} in-game minutes. The shared event has a separate timer.`,
        `Veja os eventos em Masmorra especial, junto ao muro do Portão Sul. No chefe mundial, até ${ARENA_CAP} jogadores enfrentam a mesma rainha por mapa. Entre a sós ou em grupo. O grupo fica no mesmo mapa, com pontos individuais. A luta continua durante a escolha das cartas. No chefe de masmorra, cada jogador ou grupo tem seu próprio mapa. Os horários, o HP compartilhado, a classificação e os prêmios são separados. Por enquanto, a chefe dos dois eventos é Maya, presente desde o início. Dificuldade normal, velocidade ${WORLD_BOSS_PACE}× e duração de ${WORLD_BOSS_RUN_SECS/60} minutos de jogo. O evento compartilhado tem um cronômetro próprio.`),
      t(`兩種活動都是全服一起扣血，每人各自計點。打掉相當於一條個人血量計 ${WORLD_BOSS_POINTS_PER_BAR} 點，鑽地另加 ${WORLD_BOSS_BURROW_BONUS} 點，有 ${percent(WORLD_BOSS_BURROW_LOOT_CHANCE)} 機會掉裝。全服剩 ${percent(MAYA_PHASES.eggs)} 開始產卵，在 ${MAYA_EGGS.hatchSecs} 秒內清掉蟻卵。剩 ${percent(MAYA_PHASES.enraged)} 時進入狂暴。`,
      `Individual contributions reduce a shared bar. Each full personal bar earns ${WORLD_BOSS_POINTS_PER_BAR} points, plus ${WORLD_BOSS_BURROW_BONUS} per burrow with a ${percent(WORLD_BOSS_BURROW_LOOT_CHANCE)} gear chance. Destroy eggs within ${MAYA_EGGS.hatchSecs}s from ${percent(MAYA_PHASES.eggs)}. Maya enrages at ${percent(MAYA_PHASES.enraged)}.`,
        `Cada contribuição reduz a barra coletiva. Esgotar uma barra pessoal rende ${WORLD_BOSS_POINTS_PER_BAR} pontos. Cada mergulho de Maya dá mais ${WORLD_BOSS_BURROW_BONUS} pontos e ${percent(WORLD_BOSS_BURROW_LOOT_CHANCE)} de chance de equipamento. A partir de ${percent(MAYA_PHASES.eggs)} de HP, destrua os ovos em ${MAYA_EGGS.hatchSecs} s. Maya entra em fúria com ${percent(MAYA_PHASES.enraged)}.`)) +
    box(t("勝利獎勵","Victory rewards", "Prêmios de vitória"),
      p(t(`擊敗時仍在討伐者獲得蟻后寵物蛋，已持有則改得 T4 裝備。當次活動累積討伐點前 ${WORLD_BOSS_RANK_LIMIT} 名且仍在場者，額外取得一件 T4 聖物。參與、貢獻與最後一擊可同時領取。`,
        `Players still in the hunt on victory earn a Maya egg or T4 gear if already owned. Active players in the top ${WORLD_BOSS_RANK_LIMIT} by event points receive another T4 Relic. These stack with the last hit.`,
          `Quem ainda estiver lutando na vitória ganha um ovo de Maya ou equipamento T4 se já tiver a mascote. Jogadores ativos entre os ${WORLD_BOSS_RANK_LIMIT} primeiros em pontos do evento recebem mais uma relíquia T4. Os prêmios se acumulam com o do último golpe.`)) +
      p(data.lastHit()) + '<div class="wk-links">' + wikiLink("cards",card(MAYA_CARD),String(MAYA_CARD)) +
      MAYA_WORLD_LOOT.map(({id})=>wikiLink("equip",item(id),String(id))).join("") + "</div>") +
    article(data.arena.name,t(`到「特殊副本」選 Ms008。前 45 秒先打波利，菁英寶箱只要 ${data.arena.cost} Zeny。第 1 分鐘同時出現 ${data.arena.count} 位頭目。沒有時間限制、一般掉落或角色經驗。全部擊敗可領巴風特卡片［獎品］，每份存檔限一次。`,
      `Choose Ms008 at Special Dungeons. Fight Porings for 45 seconds and open elite chests for ${data.arena.cost} Zeny. All ${data.arena.count} bosses arrive at 1:00. No timer, regular loot or character EXP. Win a Baphomet Card [Prize] once per save.`,
        `Escolha Ms008 em Masmorra especial. Enfrente Porings por 45 segundos e abra baús de elite por ${data.arena.cost} Zeny. Os ${data.arena.count} chefes chegam juntos em 1:00. Sem limite de tempo, saque normal ou EXP de personagem. Ganhe uma Carta Bafomé [Prêmio] por arquivo de progresso.`)) +
    wikiLink("cards",card(data.arena.prize),String(data.arena.prize)));

  add("tower",t("無盡之塔","Endless Tower", "Torre sem Fim"),t("解鎖樓層、計分與逐層模式","Floors, score and progress", "Andares, pontuação e progresso"),"npc_tower","geffen",()=>
    box(t("進場與解鎖","Entry and unlocks", "Entrada e desbloqueios"),p(t("在普隆德拉城完成二轉後，找噴泉廣場的塔之守護者。跆拳可轉為拳聖或悟靈士，忍者與神槍手則在覺醒後進塔。依序擊敗下列遠征 MVP 即可開放對應樓層。進度與最佳成績隨角色儲存，訪客也能挑戰。",
      "Visit the Tower Keeper in the fountain plaza after advancing at Prontera Castle. Taekwons can become Star Gladiators or Soul Linkers. Ninjas and Gunslingers enter after awakening. Beat these expedition MVPs in order to unlock floors. Progress and personal best are saved per character, including guests.",
        "Fale com o guardião da torre na Praça da Fonte após avançar no Castelo de Prontera. Taekwons podem se tornar Mestres Taekwon ou Espiritualistas. Ninjas e Justiceiros entram após o despertar. Derrote os MVPs das expedições na ordem indicada para liberar andares. Progresso e recorde ficam salvos por personagem, inclusive para visitantes.")) +
      data.tower.map(({id,first,last,points})=>`<div class="wk-spawn"><b>${first}–${last}F</b>${wikiLink("stages",mob(stage(id).mvp.id).name,id)}<small>${points} pt</small></div>`).join("")) +
    article(t("通關條件與塔點數","Clears and tower points", "Vitórias e pontos da torre"),
      t("一般層限時一分鐘，達到最低分數並清掉頭目才能上樓。每十層限時兩分鐘，MVP 會召喚援軍。上表列出整段全通的塔點數，可向守護者購買技能與強化。",
        "Reach the required score and kill all bosses in one minute. Every tenth floor gives two minutes to defeat an MVP with reinforcements. The table totals points per block. Spend them on skills and upgrades.",
          "Alcance a pontuação exigida e derrote todos os chefes em 1 minuto. A cada 10 andares, você tem 2 minutos para derrotar um MVP com reforços. A tabela soma os pontos de cada bloco. Use-os em habilidades e melhorias."),
      t("入場選神祇，每十層升一級。每層選一張強化卡，第五層與第十層過後可選史詩卡。已通過的樓層可按 V 切換 2× 或 4×。",
        "Pick a deity on entry. It ranks up every ten floors. Choose a card each floor, with epics after floors five and ten of a block. Press V for 2× or 4× on cleared floors.",
          "Escolha uma divindade na entrada. Ela sobe de nível a cada 10 andares. Escolha uma carta por andar, com épicas após o 5º e o 10º de cada bloco. Aperte V para jogar em 2× ou 4× nos andares concluídos.")) +
    article(t("計分與逐層","Score and floor modes", "Modos de pontuação e andar"),
      t(`計分模式從一樓開始，存下進度後 ${STANDALONE_TOWER_RESUME_WINDOW/86400000} 天內可續玩一次。逐層模式會記住下一層與已選卡片，入場前可重選。從頭開始不會清除最佳樓層與塔點數。`,
        `Score mode starts on floor one. Resume once within ${STANDALONE_TOWER_RESUME_WINDOW/86400000} days of saving. Floor mode remembers your next floor and cards and allows reselecting them. Restarting preserves best floor and points.`,
          `O modo de pontuação começa no 1º andar. Continue uma vez em até ${STANDALONE_TOWER_RESUME_WINDOW/86400000} dias após salvar. O modo de andar lembra o próximo andar e as cartas e permite trocá-las. Reiniciar preserva o recorde e os pontos.`),
      t("通過 50 層解鎖 Blood Savage 染色，55、60 層分別解鎖頭盔與眼罩。","Clear floors 50, 55 and 60 for the Blood Savage dye, helm and eyepatch.",
        "Conclua os andares 50, 55 e 60 para obter a tintura, o elmo e o tapa-olho do Selvagem Sangrento.")) + links("deity","stages"));

  const routes = jobs.map(job=>{
    const character = {job:job.id,look:{gender:job.key==="dancer"?"f":"m"}};
    const next = glastAdvancement(character);
    const advanced = next ? advancedSkillsFor({...character,advancedJob:next.id}) : [];
    return {...job,next:next && t(next.zh,next.en,next.pt),advanced};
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
  add("jobs",t("職業與轉職","Jobs & promotion", "Classes e evolução"),t("二轉、覺醒與進階路線","Promotion, awakening and advanced jobs", "Mudança de classe, despertar e classes avançadas"),"npc_knight","prt_castle",()=>
    article(t("普隆德拉城","Prontera Castle", "Castelo de Prontera"),
      t(`創角可直接選跆拳少年、忍者或神槍手。通過斐揚洞穴並達 GS ${stage("prt_castle").gsMin}、Job Lv ${stage("prt_castle").jobLvMin} 後挑戰城堡。二轉保留一轉技能與天賦，新增職業技能與一格技能欄。弓箭手轉職時，男性為吟遊詩人，女性為舞孃。`,
        `Taekwon, Ninja and Gunslinger are available at creation. Clear Payon Cave and reach GS ${stage("prt_castle").gsMin} and Job Lv ${stage("prt_castle").jobLvMin} for the castle. Second jobs keep first-job skills and talents and gain an extra slot. Male performers become Bards and female performers become Dancers.`,
          `Taekwon, Ninja e Justiceiro estão disponíveis na criação. Conclua a Caverna de Payon e alcance ${stage("prt_castle").gsMin} de GS e nível de classe ${stage("prt_castle").jobLvMin} para entrar no castelo. A segunda classe mantém habilidades e talentos da primeira e ganha um espaço extra. Artistas homens tornam-se Bardos e mulheres, Odaliscas.`),
      t(`忍者與神槍手通關後自動覺醒，基礎 HP ×${AWAKENING.hpMult}，套用二轉威力成長，多一格技能欄，Job Lv 上限 ${AWAKENING.jobCap}。`,
        `Ninja and Gunslinger automatically awaken on clear, gaining ×${AWAKENING.hpMult} base HP, second-job power scaling, one skill slot and a Job Lv cap of ${AWAKENING.jobCap}.`,
          `Ninjas e Justiceiros despertam ao concluir o capítulo. Ganham HP base ×${AWAKENING.hpMult}, crescimento de poder da segunda classe, um espaço de habilidade e nível de classe máximo de ${AWAKENING.jobCap}.`)) +
    article(t("古城救援與進階二轉","Glast Heim and advanced jobs", "Glast Heim e classes avançadas"),
      t(`用同一角色擊敗巴風特並達 Job Lv ${data.glastJob} 後進行古城救援。可進階的職業完成轉職後能選兩條專精，Job Lv 上限 ${data.jobCap}。計入 VIT 後基礎 HP +25%，素質換算的 ATK、MATK +15%。`,
        `Defeat Baphomet and reach Job Lv ${data.glastJob} for the solo rescue. Advanced jobs can choose two specializations and reach Job Lv ${data.jobCap}. Gain 25% base HP after VIT and 15% more attribute-derived ATK and MATK.`,
          `Derrote Bafomé e alcance o nível de classe ${data.glastJob} para o resgate solo. Classes avançadas podem escolher duas especializações e chegar ao nível de classe ${data.jobCap}. Ganhe 25% de HP base após a VIT e 15% a mais de ATQ e ATQM dos atributos.`)) + links("stages","progress"));
  jobPanes("jobs",job=>{
    const next = routes.filter(r=>r.baseId===job.id).map(r=>r.name);
    const name = routeName(job);
    const skills = [...job.inherited,...job.skills,...job.advanced.map(skill=>skill.id)];
    return `<div data-wk-entry="${name}" data-wk-key="${job.key}" id="wk-job-${job.key}">` + box(name,
      p(job.desc) + data.chips([[t("成長","Scaling", "Crescimento"),job.scaling],["HP",job.hp],[t("速度","Speed", "Velocidade"),job.speed],[t("護甲","Armor", "Armadura"),job.armor],[t("起始技能","Starting skill", "Habilidade inicial"),data.skill(job.start)?.name ?? "—"]]) +
      (next.length ? p(t("可轉職為","Promotion", "Mudança de classe") + " · " + next.join(" / ")) : "") +
      (AWAKENING_JOBS.includes(job.id)?p(t("通過普隆德拉城自動覺醒。","Awakens at Prontera Castle.", "Desperta no Castelo de Prontera.")):"") +
      `<div class="wk-links">${skills.map(id=>wikiLink("skills",data.skill(id).name,(job.inherited.includes(id)?job.baseId:job.key)+"-"+id)).join("")}</div>`, "wk-job-box") + "</div>";
  });
  // Shared performer skills belong to both routes, but link to the first one.
  function advancedSkillLink(id) {
    const owners = routes.filter(route=>route.advanced.some(skill=>skill.id===id));
    return {job:owners.map(route=>route.next).join("／"),
      link:wikiLink("skills",data.skill(id,owners[0].id).name,owners[0].key+"-"+id)};
  }
  const newsTable = (heads,rows) => `<div class="wk-table-wrap"><table class="wk-table"><thead><tr>${heads.map(head=>`<th>${head}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(cells=>`<tr>${cells.map(cell=>`<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const figure = value => `<span class="wk-figure">${String(value).replace(".",t(".",".",","))}</span>`;
  const change = (before,after) => before == null ? "—" : before === after ? figure(before.toFixed(1)) : `${figure(before.toFixed(1))} → <b>${figure(after.toFixed(1))}</b>`;
  add("news",t("平衡調整","Balance changes","Ajustes de equilíbrio"),t("最新改動與詳細數據","Latest changes in detail","Mudanças recentes em detalhes"),"npc_postman","glast_heim",()=>{
    const {date,title,raised,unchanged,strength} = advancedNews;
    return `<div data-wk-key="advanced-damage">` + box(`${date}｜${title}`,
      p(t(`${raised.length} 招進階二轉攻擊技能的基礎傷害提高為原本的 1.5 倍以上，偏弱的技能提高更多，最高 3 倍。適用於遠征、組隊、決鬥與世界王等模式，公會戰不變。`,
        `${raised.length} advanced attack skills now have at least 1.5 times their base damage. Weaker skills gained more, up to 3 times. This applies to expeditions, parties, duels and world bosses, but not the guild siege.`,
          `${raised.length} habilidades de ataque avançadas agora têm pelo menos 1,5 vez o dano base. As mais fracas ganharam mais, até 3 vezes. Vale para expedições, grupos, duelos e chefes mundiais, mas não para a guerra de clãs.`)) +
      p(t("一轉與二轉技能的傷害都沒有調整。升級卡的張數加成維持不變，二轉最高 +25%，進階最高 +50%。進階天賦也不變。",
        "First- and second-job skills keep their damage. Bonuses from upgrade cards are unchanged, up to +25% for second-job skills and +50% for advanced skills. Advanced talents are also unchanged.",
          "O dano das habilidades da primeira e da segunda classe não mudou. Os bônus das cartas de melhoria também não: até +25% para a segunda classe e +50% para habilidades avançadas. Os talentos avançados continuam iguais.")) +
      `<div class="wk-links">${wikiLink("damage",upgradeTitle,"skill-upgrades")}${wikiLink("skills",pages.get("skills").name())}</div>`) + "</div>" +
      box(t("提高傷害的技能","Raised skills","Habilidades fortalecidas"),
        p(t("數字是每一擊的基礎傷害，還沒計入技能等級、角色攻擊力與各種加成。",
          "Figures are base damage per hit, before skill level, attack power and other bonuses.",
            "Os valores são o dano base por golpe, antes do nível da habilidade, do poder de ataque e de outros bônus.")) +
        newsTable([t("職業","Job","Classe"),t("技能","Skill","Habilidade"),t("調整前","Before","Antes"),t("調整後","After","Depois"),t("倍率","Change","Aumento")],
          raised.map(([id,before,after])=>{
            const {job,link} = advancedSkillLink(id);
            return [job,link,figure(before),`<b>${figure(after)}</b>`,figure("×"+(after/before).toFixed(2))];
          }))) +
      box(t("維持不變的技能","Unchanged skills","Habilidades sem alteração"),
        p(t("超魔導師的群體傷害原本就很高。其他幾招會隨混合攻擊力、最大 HP 或被複製的技能變強，因此這次不調整。",
          "High Wizards already deal high area damage. The others grow with hybrid attack power, max HP or the skill they copy, so they stay the same.",
            "Os Arquimagos já causam muito dano em área. As demais crescem com o poder de ataque híbrido, o HP máximo ou a habilidade copiada, por isso continuam iguais.")) +
        `<div class="wk-links">${unchanged.map(id=>advancedSkillLink(id).link).join("")}</div>`) +
      box(t("進階與二轉的強度比較","Advanced vs. second-job strength","Comparação entre avançadas e segunda classe"),
        p(t("同職業「最強的進階技能 ÷ 最強的二轉技能」，大於 1 表示進階較強。測試條件為技能滿級、各選 10 張升級卡，不計裝備、天賦與其他升級效果。",
          "Each job’s best advanced skill divided by its best second-job skill. Above 1 means the advanced skill is stronger. Tested at max level with 10 upgrades each, without gear, talents or other upgrade effects.",
            "A melhor habilidade avançada de cada classe dividida pela melhor da segunda classe. Acima de 1, a avançada é mais forte. Teste no nível máximo com 10 melhorias cada, sem equipamentos, talentos ou outros efeitos.")) +
        newsTable([t("職業","Job","Classe"),t("單體","Single target","Alvo único"),t("群體（40 隻）","Area (40 targets)","Área (40 alvos)")],
          strength.map(([job,...n])=>[jobs.find(row=>row.id===job).name,change(n[0],n[1]),change(n[2],n[3])])) +
        p(t("群體數值會因站位有一到兩成誤差。流氓的單體數值是「自由保護」複製施毒的結果。",
          "Area results vary by 10–20% with positioning. The Rogue single-target result has Preserve copying Envenom.",
            "Os resultados em área variam de 10% a 20% conforme a posição. No Arruaceiro, o resultado de alvo único usa Preservar copiando Envenenar.")));
  });
  const upgradeTitle = t("升級卡與技能傷害","Skill upgrades and damage", "Melhorias de habilidades e dano");
  appendGuide("damage",()=>`<div data-wk-key="skill-upgrades">` + box(upgradeTitle,
    p(t("每招分開計算，只算取得技能後為該招選的升級卡，最多計入 10 張。二轉技能每張增加 2 個百分點，進階技能每張增加 4 個百分點。一轉技能與治療量不受影響。",
      "Count only upgrades picked for that skill after learning it, up to 10. Each adds 2 percentage points for second-job skills or 4 for advanced skills. First-job skills and healing are unaffected.",
        "Conte só as melhorias escolhidas após aprender a habilidade, até 10. Cada uma soma 2 pontos percentuais para a segunda classe ou 4 para habilidades avançadas. Habilidades da primeira classe e curas não mudam.")) +
    `<div class="wk-table-wrap"><table class="wk-table"><thead><tr><th>${t("升級卡","Cards", "Cartas")}</th><th>${t("二轉技能","Second job", "Segunda classe")}</th><th>${t("進階技能","Advanced", "Avançada")}</th></tr></thead>
    <tbody><tr><td>0</td><td>+5%</td><td>+10%</td></tr><tr><td>5</td><td>+15%</td><td>+30%</td></tr><tr><td>10</td><td>+25%</td><td>+50%</td></tr></tbody></table></div>` +
    p(t(`例如選了 5 張${wikiLink("skills","暴風雪","wizard-storm_gust")}升級卡，暴風雪的額外傷害由 +5% 變成 +15%，其他技能不變。`,
      `For example, five ${wikiLink("skills","Storm Gust","wizard-storm_gust")} upgrades raise its bonus from +5% to +15%. Your other skills keep their own bonuses.`,
        `Por exemplo, com 5 melhorias de ${wikiLink("skills","Nevasca","wizard-storm_gust")}, o bônus passa de +5% para +15%. As outras habilidades mantêm seus próprios bônus.`))) + "</div>");

  function skillCard(id,job,mastery) {
    const skill = data.skill(id,job.id);
    let description = skill.desc;
    if (extensions.groundHitRadius(id,1,0) === 1) {
      if (id === "meteor_storm") description = t("召喚隕石連續轟擊，有機會使敵人暈眩。","Call down repeated meteor strikes that may stun enemies.", "Invoca meteoros em sequência que podem atordoar os inimigos.");
      description += " " + t("遠征中每一擊都會命中當下在施放範圍內的所有敵人。","In expeditions, each hit strikes all enemies currently inside the cast area.",
        "Nas expedições, cada golpe acerta todos os inimigos que estiverem na área naquele momento.");
    }
    const talent = mastery ?? skill.talent;
    const source = mastery ? job.next : job.name;
    const info = [source,skill.type,skill.scaling].filter(Boolean);
    const recipe = skill.recipe;
    const gems = recipe ? [recipe.dmg && t("紅寶石","Ruby", "Rubi"),...recipe.utils.map(data.utility)].filter(Boolean) : [];
    return `<div class="wk-skill${mastery?" wk-advanced":""}" data-sk="${id}" data-wk-key="${job.key}-${id}" data-wk-entry="${skill.name}">
      <div class="wk-skill-head">${image(icon(skill.icon))}<div><b>${skill.name}</b><small>${info.join(" · ")}</small></div></div>
      <div class="wk-tags">${skill.tags.map(tag=>`<span class="wk-tag">${tag}</span>`).join("")}</div>
      <div class="wk-skill-desc">${description}</div>${skill.targets}
      ${talent ? `<div class="wk-skill-tgt">${wikiLink("talents",data.branch(job.id,talent.branch) + " · " +
        t(`第 ${talent.row+1} 層天賦`,`Talent row ${talent.row+1}`, `Linha de talento ${talent.row+1}`),job.key+":"+(mastery?id+".mastery":talent.id))}${mastery ? " · "+data.mastery(id) : ""}</div>` : ""}
      ${gems.length ? `<small>${t("技能寶石","Jewels", "Gemas")} · ${gems.join(" / ")}</small>`:""}</div>`;
  }
  add("skills",t("技能圖鑑","Skill library", "Guia de habilidades"),t("技能效果、天賦與寶石配方","Effects, talents and jewel recipes", "Efeitos, talentos e receitas de gemas"),"npc_jeweler","geffen_dungeon",()=>
    p(t("點選職業查看技能。二轉後仍能使用一轉技能。進階技能需先選專精，在紫色節點投入至少 1 點才會進入遠征升級卡池。退回最後 1 點後，新遠征不再抽到該招，續玩仍保留當局已取得的技能與強化。",
      "Select a job to browse its skills. Second jobs keep first-job skills. Invest at least one point in a purple specialization node to add its advanced skill to the expedition pool. Refunding the last point removes it from new runs. Resuming preserves acquired skills and upgrades.",
        "Selecione uma classe para ver as habilidades. A segunda classe mantém as da primeira. Invista pelo menos 1 ponto em um talento roxo de especialização para liberar a habilidade avançada nas expedições. Retirar o último ponto remove a habilidade das novas partidas. Ao continuar uma partida, você mantém as habilidades e melhorias já obtidas.")) +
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
      t(`第 ${node.row} 層`,`Row ${node.row}`, `Linha ${node.row}`),node.path].filter(Boolean).join(" · ");
    const conditions = [
      node.advanced && t("進階二轉","Advanced job", "Classe avançada"),
      node.required && t(`前幾層累計 ${node.required} 點`,`${node.required} points in earlier rows`, `${node.required} pontos nas linhas anteriores`),
      node.parents.length && t("先點滿 ","Max first ", "Eleve ao máximo primeiro: ") + node.parents.join(" / "),
      node.weapons?.join(" / "),node.shield && t("需盾牌","Requires shield", "Exige escudo"),
    ].filter(Boolean).join(" · ");
    const first = "Lv 1 · "+node.first;
    const last = node.last && `Lv ${node.rank} · ${node.last}`;
    return {...node,key:job.key+":"+node.id,label,conditions,first,last};
  });
  add("talents",t("天賦圖鑑","Talent library", "Guia de talentos"),t("分支、前置與滿級效果","Paths, requirements and max ranks", "Caminhos, requisitos e níveis máximos"),"npc_minister","payon",()=>
    p(t("選擇職業查看各分支。先點滿列出的前置天賦，同分支較早層的點數達標後即可向下學習。同一技能的分歧路線只能擇一。武器或盾牌限定的效果，需裝備對應部位才會生效。",
      "Choose a job to see each branch. Max the prerequisites and invest enough points in earlier rows. Paths for the same skill are mutually exclusive. Weapon and shield effects require the matching equipment.",
        "Escolha uma classe para ver as ramificações. Maximize os pré-requisitos e invista os pontos necessários nas linhas anteriores. Caminhos da mesma habilidade são mutuamente exclusivos. Efeitos de arma e escudo exigem o equipamento correspondente.")) +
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

  add("online",t("組隊遠征","Party expeditions", "Expedições em grupo"),t("邀請、快速組隊與分配","Invites, matchmaking and loot", "Convites, busca de grupo e saque"),"npc_knight","byalan",()=>
    article(t("從南門出發","Depart from the South Gate", "Partida pelo Portão Sul"),
      t(`點玩家名字選「邀請組隊」，對方需在 60 秒內接受。也能向遠征隊長開房，分享邀請連結或房號。最多 ${PARTY_LIMIT} 人。隊長選關卡、難度、選卡時間與 1／2／3 倍速。每位隊員都要符合門檻並按準備，更換設定後要重新準備。`,
        `Select a player and invite them within the South Gate. Invitations last 60 seconds. Or create a room at the Captain and share its link or code. Up to ${PARTY_LIMIT} players. The leader sets map, difficulty, pick timer and speed. Everyone must qualify and ready up again after changes.`,
          `Selecione um jogador no Portão Sul para convidá-lo. O convite vale por 60 segundos. Outra opção é criar uma sala com o capitão e compartilhar o link ou código. Até ${PARTY_LIMIT} jogadores. O líder escolhe mapa, dificuldade, tempo de escolha e velocidade. Após mudanças, todos precisam cumprir os requisitos e confirmar de novo.`),
      t(`「快速組隊」選地圖即可，一般難度、固定 ${QUICK_PARTY_PACE} 倍速。滿員立即出發，兩人一起等待 ${QUICK_PARTY_WAIT/1000} 秒也會出發。可在關卡圖鑑篩選支援的地圖。`,
        `Quick party matches a map at Normal difficulty and ${QUICK_PARTY_PACE}×. Depart when full or after two players wait ${QUICK_PARTY_WAIT/1000} seconds together. Filter the atlas for eligible maps.`,
          `O grupo rápido reúne jogadores no mesmo mapa, em dificuldade normal e velocidade ${QUICK_PARTY_PACE}×. A partida começa com o grupo completo ou após 2 pessoas esperarem ${QUICK_PARTY_WAIT/1000} segundos juntas. Filtre o atlas para ver os mapas disponíveis.`)) +
    article(t("掉落與選卡","Loot and choices", "Saque e escolhas"),
      t("裝備、卡片與 T3 以上頭目掉落的寶石每人各得一份。只要有人還沒有對應寵物，全隊就有一次掉蛋判定。撿起蛋後，尚未擁有的隊員都能在結算時孵化。",
        "Each member gets a copy of all gear and cards, plus any jewels dropped by T3+ bosses. If anyone needs the pet, the party rolls once for its egg. Pick it up and everyone missing that pet hatches it at the end.",
          "Cada integrante recebe todos os equipamentos e cartas, além das gemas dos chefes T3 ou superiores. Se alguém precisar da mascote, o grupo tem uma chance de obter o ovo. Recolha-o para que todos que ainda não a tenham recebam a mascote no fim da partida."),
      t("肉類回復全隊共享。每人選自己的升級卡與寶箱。開啟累積升級時，由隊長按「升級」一起選，先處理寶箱。",
        "Meat heals the party. Choose your own upgrades and chests. With banked upgrades, the leader opens the choices for everyone, chests first.",
          "A carne cura o grupo. Escolha suas melhorias e baús. Com melhorias acumuladas, o líder abre as escolhas para todos, começando pelos baús."),
      t("治癒術本體共享，光耀之堂要站在範圍內。藥水投擲會找附近生命比例最低且不超過 80% 的存活角色，包含施放者。","Heal is shared. Stand in Sanctuary to recover. Potion Pitcher targets the lowest nearby living ally at or below 80% HP, including the caster.",
        "A Cura é compartilhada. Fique no Santuário para recuperar HP. Arremessar Poção prioriza o aliado vivo próximo com menos HP, até 80% do total, incluindo quem lançou a habilidade.")) +
    links("stages","run","friends","pvp"));

  add("friends",t("好友與聊天","Friends & chat", "Amigos e chat"),t("玩家 ID、密語與私人廣場","Player IDs, whispers and P2P", "IDs, mensagens privadas e P2P"),"npc_kafra","payon",()=>
    article(t("建立好友名單","Add a friend", "Adicionar amigo"),
      t("登入後從選角、廣場或南門打開「好友」，設定玩家 ID。用對方完整 ID 邀請，也能點南門玩家加入好友或查看裝備、狀態與天賦。同帳號共用好友與玩家名稱，名稱可以重複。",
        "Sign in and open Friends at character selection, in the plaza or at the gate. Set your player ID and invite by exact ID. Select players at the gate to inspect gear, stats and talents. Names may repeat. Characters share your friends and display name.",
          "Entre e abra Amigos na seleção de personagens, na praça ou no portão. Defina seu ID e convide pelo ID exato. Selecione jogadores no portão para ver equipamentos, atributos e talentos. Nomes podem se repetir. Seus personagens compartilham os amigos e o nome de exibição.")) +
    article(t("聊天頻道與紀錄","Channels and history", "Canais e histórico"),
      t("南門有公開聊天與聊天室，可建立公開房或密碼房。遠征中切換南門和隊伍頻道，傳送前先確認收件人。",
        "Use public chat or create an open or password-protected room at the gate. During expeditions check whether you are sending to the gate or the party.",
          "Use o chat público ou crie uma sala aberta ou com senha no portão. Nas expedições, confira se está escrevendo para o portão ou para o grupo."),
      t("好友與公會成員共用密語視窗。在有開放聊天紀錄的站台，公會聊天與每段密語各保留最近 100 則，伺服器管理員可讀取。公會只顯示入會後訊息。南門點人或 /w 的臨時密語不存入這些紀錄。",
        "Friends and guildmates share a whisper panel. Sites with history keep up to 100 messages per conversation or guild, readable by the server administrator. Members see guild messages since joining. Temporary gate whispers and /w stay out of this history.",
          "Amigos e membros do clã usam o mesmo painel de mensagens privadas. Sites com histórico guardam até 100 mensagens por conversa ou clã, acessíveis à administração do servidor. Membros veem mensagens do clã desde a entrada. Mensagens privadas temporárias do portão e o comando /w não entram nesse histórico.")) +
    article(t("P2P 私人廣場","Private P2P plaza", "Praça privada P2P"),
      t("從首頁開啟私人廣場，房主與每位朋友私下交換邀請碼和回應碼，兩分鐘內完成連線。最多八人含房主，房主要保持分頁開啟。","From the title screen, privately exchange invite and response codes with each guest within two minutes. The host must keep the tab open. Up to eight players including the host.",
        "Na tela inicial, troque os códigos de convite e resposta em particular com cada visitante em até 2 minutos. O anfitrião precisa manter a aba aberta. Até 8 jogadores, incluindo o anfitrião.")) + links("guild","online","saves"));

  add("pvp",t("PvP 送怪戰","PvP survival", "Sobrevivência PvP"),t("1v1、2v2 角色裝備戰","1v1 & 2v2 with character gear", "1×1 e 2×2 com equipamento próprio"),"orc_hero","orc_village",()=>
    article(t("快速對戰與指定邀戰","Quick match and challenges", "Partidas rápidas e desafios"),
      t("南門按「快速對戰」。1v1 單人排隊，2v2 可單排或由隊長帶雙人隊排隊。也可開私人對戰房，或點南門玩家「邀請對戰」。指定 2v2 需要雙方各有兩人，由隊長發起。",
        "Use Quick Match at the gate. Queue alone for 1v1, alone or as a pair for 2v2. Create a private room or challenge a player directly. For a direct 2v2 challenge both sides need a two-player party and a leader invites.",
          "Use Partida rápida no portão. Entre sem grupo no 1×1 ou a sós ou em dupla no 2×2. Crie uma sala privada ou desafie um jogador. No desafio direto 2×2, os dois lados precisam de uma dupla e um líder envia o convite."),
      t("帶入開戰時的角色等級、天賦、裝備、卡片、寶石與寵物。開戰後改裝留待下一場生效。","Your character level, talents, gear, cards, jewels and pet are fixed at launch. Later changes apply next match.",
        "Nível, talentos, equipamentos, cartas, gemas e mascote ficam fixos ao iniciar. Mudanças posteriores valem na próxima partida.")) +
    article(t("送怪與勝負","Sending monsters and winning", "Envio de monstros e vitória"),
      t(`${stage(PVP_TRIP.stage).name} · ${PVP_TRIP.diff.pace}× · ${PVP_SECONDS/60} 分鐘。每次擊殺後 ${PVP_DELAY_MS/1000} 秒，同種怪物會送至對方場地。每次轉送 HP ×${PVP_FORWARD_HP}、攻擊 ×${PVP_FORWARD_DAMAGE}，來回累乘。轉送怪提供正常經驗的一半。`,
        `${stage(PVP_TRIP.stage).name} · ${PVP_TRIP.diff.pace}× · ${PVP_SECONDS/60} minutes. A kill sends that monster to the other side after ${PVP_DELAY_MS/1000}s. Each trip compounds HP ×${PVP_FORWARD_HP} and attack ×${PVP_FORWARD_DAMAGE}. Sent monsters give half EXP.`,
          `${stage(PVP_TRIP.stage).name} · ${PVP_TRIP.diff.pace}× · ${PVP_SECONDS/60} minutos. Cada monstro abatido vai para o outro lado após ${PVP_DELAY_MS/1000} s. A cada envio, o HP é multiplicado por ${PVP_FORWARD_HP} e o ataque por ${PVP_FORWARD_DAMAGE}. Monstros enviados dão metade da EXP.`),
      t(`每 ${PVP_CHEST_SECONDS} 秒每隊多一個局內寶箱。陣亡不能復活，全滅提早結束。時間到先比生還人數，再比擊殺數，仍相同則平手。經驗和寶箱只在當場有效，沒有永久掉落。`,
        `Each team gets an extra chest every ${PVP_CHEST_SECONDS}s. No revives. A wipe ends the match. At time compare survivors, then kills, otherwise draw. EXP and chests apply only in this match. No permanent loot.`,
          `Cada equipe recebe um baú extra a cada ${PVP_CHEST_SECONDS} s. Não há ressurreição. A partida acaba se uma equipe for eliminada. Ao fim do tempo, comparam-se sobreviventes e depois abates. Se forem iguais, há empate. EXP e baús só valem nesta partida. Não há saque permanente.`)) + links("online","war"));

  add("guild",t("公會","Guilds", "Clãs"),t("創會、申請入會、等級與研發","Joining, levels and research", "Entrada, níveis e pesquisa"),"npc_minister","prt_castle",()=>
    article(t("加入或建立公會","Join or create", "Entrar ou criar"),
      t("登入並設定玩家 ID，從選角、廣場或南門開啟「公會」（Alt+G）。手機版廣場可從好友進入。同帳號共用一席。「加入公會」可依等級或最新成立排序，查看名額後直接申請，也能輸入完整公會名。",
        "Sign in, set your ID and open Guild (Alt+G) at character selection, plaza or gate. On mobile use Friends in the plaza. All characters share one seat. Sort by level or newest and apply from the list or by exact name.",
          "Entre na conta, defina seu ID e abra Clã (Alt+G) na seleção de personagens, na praça ou no portão. No celular, abra Amigos na praça. Seus personagens ocupam uma vaga. Ordene por nível ou criação e solicite entrada pela lista ou pelo nome exato."),
      t("在南門完成「創會教學」領取華麗金屬。選會徽、輸入 2–16 字的公會名並確認，消耗一枚。具招募權限的會員可從好友、南門或成員分頁用玩家 ID 邀請。",
        "Complete the gate tutorial for an Emperium. Choose an emblem and a 2–16 character name and spend one Emperium. Recruiters can invite from Friends, the gate or by player ID in Members.",
          "Conclua o tutorial do portão para ganhar um Emperium. Escolha um emblema e um nome de 2 a 16 caracteres e gaste um Emperium. Recrutadores podem convidar pela lista de amigos, pelo portão ou por ID em Membros.")) +
    article(t("成員名單與招募","Members and recruitment", "Membros e recrutamento"),
      t("離線會員會顯示最後上線時間（台灣時間）。點選成員列可查看玩家 ID、最後遊玩的角色與管理選項。有招募權限的會員可在審核入會申請時查看裝備，並密語線上的申請人。",
        "Offline members show their last online time in Taiwan time when available. Expand a row for the player ID, last character and management options. Recruiters can inspect applicants’ gear and whisper to online applicants.",
          "Quando disponível, o último acesso de quem está offline aparece no horário de Taiwan. Expanda a linha para ver o ID, o último personagem e as opções de gestão. Recrutadores podem inspecionar candidatos e enviar mensagens privadas aos que estão online.")) +
    article(t("公會改名","Renaming a guild", "Renomear o clã"),
      t("只有會長能從「公會 → 情報 → 公會改名」免費改名。新名稱限 2～16 字。首次可立即改名，之後每次須間隔 5 天，移交會長不會重置。",
        "Only the leader can rename a guild, free of charge, under Guild → Info → Rename. Use 2–16 characters. The first change is immediate. Later changes require a five-day wait, even if leadership changes.",
          "Só o líder pode mudar o nome, de graça, em Clã → Informações → Renomear. Use de 2 a 16 caracteres. A primeira troca é imediata. Depois, aguarde 5 dias entre trocas, mesmo se o líder mudar."),
      t("成員、等級、研發、戰功、會徽與聊天紀錄都會保留。舊名稱會釋出，已結算的公會戰仍顯示當時的名稱。",
        "Members, level, research, merit, emblem and chat history carry over. The former name becomes available again. Completed sieges keep the name used at the time.",
          "Membros, nível, pesquisa, mérito, emblema e histórico do chat são preservados. O nome antigo volta a ficar disponível. Cercos concluídos mantêm o nome usado na época.")) +
    article(t("公會經驗與會徽","Guild EXP and emblems", "EXP e emblemas do clã"),
      t("情報分頁每日簽到 +5，台灣時間午夜重置。通關遠征並同步雲端後每場 +1，每帳號每天最多五場。公會戰每次攻佔 +10，擊殺敵方玩家 +1。等級旁的「！」可查今日額度。",
        "Check in for +5 daily, resetting at midnight in Taiwan. Cloud-synced clears award +1 up to five per account per day. Siege captures give +10 and enemy kills +1. Check the ! by guild level for your quota.",
          "Registre presença para ganhar +5 por dia. A contagem reinicia à meia-noite em Taiwan. Vitórias sincronizadas com a nuvem dão +1, até 5 por conta ao dia. Conquistas em cercos dão +10 e abates de inimigos, +1. Confira sua cota no ! ao lado do nível do clã."),
      t("升到 Lv.2 至 Lv.6 依序需要 50、100、200、400、800 EXP。Lv.2 起會長能上傳 5 MB 以內的 PNG、JPG、WebP 或 BMP，裁切為 64 × 64 後送審，通過前保留原圖。",
        "Levels 2–6 cost 50, 100, 200, 400 and 800 EXP. From level 2 the leader can crop a PNG, JPG, WebP or BMP of up to 5 MB to 64 × 64 for review. The old emblem remains until approval.",
          "Os níveis 2 a 6 custam 50, 100, 200, 400 e 800 de EXP. A partir do nível 2, o líder pode recortar um PNG, JPG, WebP ou BMP de até 5 MB para 64 × 64 e enviar para análise. O emblema antigo fica até a aprovação.")) +
    article(t("研發與權限","Research and permissions", "Pesquisa e permissões"),
      t("Lv.3 起每級 1 點，滿級共 4 點。只限會長研發，每次用 1 點且無法退點。擴編每級加一席，從 12 人增至最多 16 人。水晶生命讓華麗金屬 HP +10%，水晶回復將預設每次回血由 1% 提到 2%。",
        "One point per level from Lv.3, four in total. Only the leader can spend points. Research costs one point per rank and is permanent. Expansion adds one seat from 12 to 16. Crystal HP adds 10% and Recovery raises default healing from 1% to 2%.",
          "A partir do nível 3, o clã recebe 1 ponto por nível, até 4. Só o líder gasta os pontos. Cada nível de pesquisa custa 1 ponto e é permanente. A expansão acrescenta 1 vaga por nível, de 12 a 16. Vida do cristal adiciona 10% e Recuperação eleva a cura padrão de 1% para 2%."),
      t("研發「緊急呼叫」後，會長或在「職位」獲授權施放公會技能的會員，可從戰況立即復活場內陣亡會員。每場全會共用一次。","After researching Emergency Call, the leader or an authorized rank can revive fallen members in battle from Status once per siege for the whole guild.",
        "Após pesquisar Chamado de Emergência, o líder ou alguém com permissão pode reviver membros caídos pelo painel de estado. O clã inteiro pode usar esse recurso uma vez por cerco.")) + links("war","friends"));
  add("war",t("普隆德拉公會戰","Prontera siege", "Cerco de Prontera"),t("攻城配置、華麗金屬與戰功","Loadouts, Emperium and merit", "Configurações, Emperium e mérito"),"orc_hero","prt_castle",()=>
    article(t("戰前準備","Preparation", "Preparação"),
      t("按「公會 → 情報 → 公會戰」。預設每個整點開新場，每場 60 分鐘。先看「戰況」確認時段、場次與規則。下列為預設值，開戰時間、血量、傷害及計分依站台設定。",
        "Open Guild → Info → Siege. By default a 60-minute round begins every hour. Check Status for the schedule and current rules. Timing, HP, damage and scoring can differ from the defaults below.",
          "Abra Clã → Informações → Cerco. Por padrão, uma rodada de 60 minutos começa a cada hora. Confira horários e regras no painel de estado. Tempo, HP, dano e pontuação podem diferir dos padrões abaixo."),
      t("依序設定職業天賦、出戰技能、制式裝備與卡片。可重新帶入角色天賦，攻城配點獨立保存。同公會可組 2–3 人隊伍，每人都要按「組隊進場」。",
        "Set talents, skills, issued gear and cards. Import your character talents or adjust the separate siege build. Each member must confirm party entry. Form a party of 2–3 guildmates.",
          "Escolha talentos, habilidades, equipamentos fornecidos e cartas. Importe talentos do personagem ou ajuste a configuração separada do cerco. Forme um grupo com 2 ou 3 membros do clã. Todos precisam confirmar a entrada.")) +
    article(t("天賦與制式裝備","Talents and issued gear", "Talentos e equipamentos fornecidos"),
      t("一轉有 50 點天賦和 4 個技能欄。二轉開放第 5 欄，另有一條專精與 50 點。進階二轉的兩條專精共用 100 點。天賦指定的開局技能優先占格，進場後只能強化已攜帶的技能。",
        "First jobs get 50 talent points and four skill slots. Second jobs add a fifth slot and a 50-point specialization. Advanced jobs share 100 points across two specializations. Talent-granted starters take priority. Only equipped skills can be upgraded in battle.",
          "A primeira classe tem 50 pontos de talento e 4 espaços de habilidade. A segunda acrescenta um 5º espaço e uma especialização de 50 pontos. Classes avançadas dividem 100 pontos entre duas especializações. Habilidades iniciais dos talentos têm prioridade. Só habilidades equipadas podem melhorar em batalha."),
      t("制式武器各有 4 孔，其他部位各 2 孔。同一張卡全身只能插一次，無須持有，也不消耗庫存。背包裝備的數值、詞綴與精煉不會帶入。",
        "Each issued weapon has four sockets. Other pieces have two each. Equip each card only once. Cards need no inventory copy and consume none. Your inventory gear stats, affixes and refines stay outside.",
          "Cada arma fornecida tem 4 encaixes. Outras peças têm 2. Use cada carta uma única vez. Não é preciso ter a carta no inventário e nenhuma é consumida. Atributos, bônus e refinos do equipamento do inventário não entram no cerco.")) +
    article(t("技能判定與冷卻","Skill hits and cooldowns", "Golpes e recargas"),
      t("公會戰由伺服器判定傷害和冷卻。多段攻擊與持續傷害會在施放時合併結算。斷線、離場換裝或復活後，仍要等剩餘冷卻時間結束才能再次施放。",
        "The server resolves siege damage and cooldowns. Multi-hit attacks and damage over time resolve together on cast. Disconnecting, leaving to change equipment or reviving keeps the remaining cooldown.",
          "O servidor calcula o dano e a recarga do cerco. Ataques múltiplos e dano contínuo são calculados de uma vez ao lançar a habilidade. Desconectar, sair para trocar de equipamento ou reviver preserva a recarga restante.")) +
    article(t("戰場等級與補箱","Battle level and catch-up chests", "Nível de batalha e baús de recuperação"),
      t("撿取經驗寶石會提高戰場共用等級。中途進場可補選，個人額外經驗最多再升 5 級。選卡、開箱和選神祇時戰鬥會繼續。",
        "Gather EXP gems to raise the shared battle level. Late arrivals catch up. Personal bonuses grant up to five more levels. Battle continues during card, chest and deity choices.",
          "Colete gemas de EXP para aumentar o nível compartilhado. Quem chega depois acompanha o nível do grupo. Bônus pessoais dão até 5 níveis extras. A batalha continua enquanto você escolhe cartas, baús e divindades."),
      t("共用等級每 5 級保底 1 箱，未達保底會免費補足，還可付費多開 2 箱。例如戰場 Lv 20 時保底 4 箱，最多 6 箱。",
        "Every five shared levels guarantee one chest. Missing chests are free. Pay to open up to two more. At battle level 20, four chests are guaranteed and six are possible.",
          "A cada 5 níveis compartilhados, você garante um baú. Os baús que faltarem são grátis. Pague para abrir até 2 extras. No nível 20, são 4 garantidos e até 6 no total.")) +
    article(t("攻守交替","Capturing the Emperium", "Conquista do Emperium"),
      t("守方優先進場 5 秒。攻方擊破華麗金屬後，最後一擊的公會接手防守。5 秒後回到準備畫面，金屬滿血重生並有 30 秒保護。基礎生命 182,000，連續 10 秒未受傷後每 3 秒回復 1%。",
        "Defenders enter five seconds early. The guild landing the final hit defends next. After five seconds players return to preparation. The Emperium respawns with full HP and 30 seconds of protection. Base HP is 182,000. After ten seconds without damage, it heals 1% every three seconds.",
          "Defensores entram 5 segundos antes. O clã que der o último golpe passa a defender. Após 5 segundos, os jogadores voltam à preparação. O Emperium reaparece com HP cheio e 30 segundos de proteção. O HP base é 182.000. Após 10 segundos sem sofrer dano, recupera 1% a cada 3 segundos."),
      t("同公會免傷。陣亡首次等 7 秒，每次增加 3 秒，最多 30 秒。整隊入場前須等全員復活。","Guildmates cannot hurt each other. Respawn takes seven seconds, then three more per death up to 30. A party must wait for everyone to revive.",
        "Membros do mesmo clã não podem se ferir. O tempo para reviver começa em 7 segundos e aumenta 3 por morte, até 30. O grupo precisa esperar todos reviverem.")) +
    article(t("排名與戰功分開計算","Ranking and merit", "Classificação e mérito"),
      t("每次攻佔得 1 分，原城主開場加 1 分，結束時守方加 5 分。總分最高者成為城主。同分依序看原城主、擊殺數、先達成者。最後守方與結算城主可能不同。",
        "Each capture scores one point. By default the opening owner gains one point and the final defender gains five. Highest score wins. Break ties by opening owner, then kills, then earliest achievement. The final defender may differ from the winner.",
          "Cada conquista vale 1 ponto. Por padrão, o dono inicial ganha 1 ponto e o defensor final, 5. Vence a maior pontuação. O desempate prioriza o dono inicial, depois os abates e por fim quem atingiu o resultado primeiro. O defensor final pode ser diferente do vencedor."),
      t("正常結算後，每次攻佔 +5 戰功、每次擊殺 +1，結算城主另得 100。開場與守城加分只影響排名。戰功跨場累積，全公會共用，取消的場次不計。「戰況」顯示本場戰功，公會情報頁可查餘額。",
        "On settlement each capture earns five merit, each kill one and the winning guild another 100. Opening and defense bonuses affect ranking only. Guild merit carries over. Cancelled matches earn none. Check Status for this round and Guild Info for your balance.",
          "Ao final, cada conquista dá 5 de mérito, cada abate dá 1 e o clã vencedor ganha mais 100. Os bônus de posse inicial e defesa só afetam a classificação. O mérito fica no clã. Partidas canceladas não dão mérito. Consulte o painel de estado para a rodada e as informações do clã para o saldo.")) + links("guild","pvp"));

  return {sections:[...pages.values()],groups,translate:tr};
}
