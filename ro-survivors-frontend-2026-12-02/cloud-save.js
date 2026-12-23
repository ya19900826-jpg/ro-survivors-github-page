import {accountMode, accountQuery, officialSite} from "./official-account.js";
import {createWhispers} from "./standalone-whisper-panel.js";
import {createCheckpointBudget, progressDigest, reconcileProgress, recoverUpload, sameProgress, uploadReceipt} from "./cloud-save-sync.js";
import {installGuilds} from "./standalone-guilds.js";
import {installGameFriends} from "./standalone-friends.js";
import {createCloudPlay} from "./cloud-play.js";
import {saveKey, selectSaveSlot} from "./save-slots.js";
import {progressStorage} from "./save-storage.js";

const minPasswordLength = 8;
// Suggestions are local and optional. Never silently change the recipient.
const domainHints = new Map([
  ["gmail.com", ["gmail.ccom", "gmail.con", "gmail.co", "gmail.cm", "gmail.om", "gmail.com.tw",
    "gmial.com", "gamil.com", "gmai.com", "gmal.com", "gnail.com", "gmaill.com", "gmail.comm"]],
  ["hotmail.com", ["hotmial.com", "hotmai.com", "hotmal.com", "hotmail.con"]],
  ["outlook.com", ["outlok.com", "outllook.com", "outlook.con"]],
  ["yahoo.com", ["yaho.com", "yhaoo.com", "yahoo.con"]],
  ["yahoo.com.tw", ["yaho.com.tw", "yhaoo.com.tw", "yahoo.con.tw"]],
  ["icloud.com", ["icoud.com", "iclod.com", "icloud.con"]],
].flatMap(([correct, errors]) => errors.map(error => [error, correct])));
const copy = {
  officialCodeLogin: ["Entrar con código por email", "Sign in with an email code", "使用 Email 驗證碼登入", "Entrar com código por email", "メール認証コードでログイン"],
  officialLogin: ["Entrar con RO Survivors", "Sign in with RO Survivors", "使用 RO Survivors 官方帳號登入", "Entrar com RO Survivors", "RO Survivors 公式アカウントでログイン"],
  officialNotice: ["Introduce tu contraseña solo en ro.philforge.com. Autoriza este sitio solo si confías en él.", "Enter your password only at ro.philforge.com. Only authorize sites you trust.", "請只在 ro.philforge.com 輸入密碼。確認分站網址及權限後，再決定是否授權。", "Digite a senha apenas em ro.philforge.com. Autorize somente sites confiáveis.", "パスワードは ro.philforge.com でのみ入力し、信頼できるサイトだけを許可してください。"],
  officialRegister: ["Crear cuenta en la web oficial", "Register on the official site", "前往官方網站註冊", "Criar conta no site oficial", "公式サイトで登録"],
  officialReturn: ["Vuelve aquí después de registrarte.", "After registering, return here to sign in.", "完成註冊後，請回到這裡選擇「登入」。", "Volte aqui após o cadastro.", "登録後、ここに戻ってログインしてください。"],
  officialBlocked: ["Permite las ventanas emergentes e inténtalo de nuevo.", "Allow pop-ups and try again.", "請允許開啟彈出式視窗後再試。", "Permita pop-ups e tente de novo.", "ポップアップを許可して再試行してください。"],
  officialExpired: ["Acceso finalizado. Vuelve a entrar.", "Access ended. Sign in again.", "授權已結束，請重新登入。", "Acesso encerrado. Entre novamente.", "認証が終了しました。再度ログインしてください。"],
  officialFailed: ["No se pudo conectar al sitio oficial.", "Could not connect to the official site. Please try again.", "無法連線至官方登入頁，請稍後再試。", "Falha na conexão com o site oficial.", "公式サイトに接続できません。もう一度お試しください。"],
  transferGuest: ["Transferir partida de invitado", "Transfer guest progress", "轉移訪客進度", "Transferir progresso de visitante", "ゲストの進行状況を移す"],
  guestSource: ["Invitado en este navegador", "Guest on this browser", "此瀏覽器的訪客進度", "Visitante neste navegador", "このブラウザーのゲスト"],
  transferTarget: ["Cuenta de destino · {email}", "Destination account · {email}", "目標帳號 · {email}", "Conta de destino · {email}", "転送先 · {email}"],
  transferWarning: ["Se conservará el invitado. La copia sustituirá toda la partida local y en la nube de esta cuenta tras guardar una copia de seguridad.", "The guest save will stay here. After a backup, the copy will replace this account’s entire local and cloud progress.", "訪客原檔會保留。系統會先備份此帳號的進度，再以訪客存檔取代帳號的本機與雲端進度。角色與物品不會合併。", "A partida de visitante será mantida. Após o backup, a cópia substituirá todo o progresso local e na nuvem da conta.", "ゲストのセーブは残ります。バックアップ後、このアカウントの端末とクラウドのデータをすべて置き換えます。"],
  confirmTransfer: ["Copiar y reemplazar", "Copy and replace", "確認複製並取代", "Copiar e substituir", "コピーして置き換える"],
  transferred: ["Progreso copiado. Se conservó el invitado.", "Progress copied. The guest save was kept.", "已複製到帳號，訪客原檔已保留。", "Progresso copiado. A partida de visitante foi mantida.", "コピーしました。ゲストのセーブはそのままです。"],
  noGuest: ["No hay partida de invitado.", "No guest progress in this browser.", "此瀏覽器沒有可轉移的訪客進度。", "Sem progresso de visitante neste navegador.", "移せるゲストのセーブがありません。"],
  useDomain: ["Cambiar a @{domain}", "Change to @{domain}", "改用 @{domain}", "Usar @{domain}", "@{domain} に修正"],
  keepAddress: ["Mantener dirección", "Keep original", "保留原信箱", "Manter endereço", "元のまま使う"],
  checkDomain: ["Revisa el dominio de tu correo.", "Check the email domain.", "請確認信箱網域是否拼錯。", "Confira o domínio do e-mail.", "メールのドメインをご確認ください。"],
  invalidDomain: ["El dominio no recibe correo. Revisa la dirección.", "This domain cannot receive mail. Check the address.", "這個網域無法收信，請檢查信箱拼字。", "Este domínio não recebe e-mails. Confira o endereço.", "このドメインでは受信できません。アドレスをご確認ください。"],
  domainBusy: ["No se pudo verificar el dominio. Inténtalo más tarde.", "Cannot check the domain right now. Try again shortly.", "暫時無法查詢信箱網域，請稍後再試。", "Não foi possível verificar o domínio. Tente novamente em breve.", "ドメインを確認できません。少し待ってから再試行してください。"],
  mailHourly: ["Máximo 3 códigos por hora para este correo.", "This address can receive 3 codes per hour.", "此信箱每小時最多可收 3 封驗證信。", "Limite de 3 códigos por hora para este endereço.", "このアドレスへの送信は1時間に3通までです。"],
  mailDaily: ["Máximo 10 códigos en 24 horas para este correo.", "This address can receive 10 codes in 24 hours.", "此信箱每 24 小時最多可收 10 封驗證信。", "Limite de 10 códigos em 24 horas para este endereço.", "このアドレスへの送信は24時間に10通までです。"],
  mailRetry: ["Reintentar a las {time}", "Retry at {time}", "{time} 後可再試", "Tente às {time}", "{time} 以降に再試行"],
  mailExtra: ["Completa una verificación adicional para esta red.", "Complete one more check for this network.", "此網路的寄信次數較多，請再完成一次驗證。", "Conclua mais uma verificação para esta rede.", "このネットワークでは追加の認証が必要です。"],
  handoffOffer: ["Otra sesión está activa. Al continuar aquí, se pausará el otro dispositivo para guardar el progreso.", "Another device is playing. Taking over will pause it and request one last save.", "帳號正在其他裝置或分頁遊玩。接管時會先暫停原裝置，請它儲存最新進度。", "Há outra sessão ativa. Ao continuar aqui, o outro aparelho pausará para salvar o progresso.", "他の端末でプレイ中です。引き継ぐと、その端末を一時停止して最新の進行状況を保存します。"],
  takeOver: ["Continuar aquí", "Take over here", "在此裝置接管", "Continuar aqui", "この端末に引き継ぐ"],
  handoffWait: ["Esperando el último guardado…", "Waiting for the other device to save…", "正在等原裝置儲存進度…", "Aguardando o outro dispositivo salvar…", "他の端末の保存を待っています…"],
  handoffSaving: ["Guardando antes de cambiar de dispositivo…", "Saving before switching devices…", "正在儲存進度，準備切換裝置…", "Salvando antes de trocar de dispositivo…", "端末の切り替え前に保存しています…"],
  handoffFallback: ["No se confirmó el último guardado. Si continúas desde la nube, podría faltar el progreso reciente.", "The last save was not confirmed. Continuing from the cloud may miss recent progress.", "尚未收到原裝置的存檔確認。從雲端接管可能會少掉最後一段尚未同步的進度。", "O último salvamento não foi confirmado. O progresso recente pode faltar ao continuar da nuvem.", "元の端末での保存を確認できません。クラウドから続けると直近の進行状況が反映されない場合があります。"],
  takeCloud: ["Usar la nube", "Continue from cloud", "從雲端接管", "Usar a nuvem", "クラウドから続ける"],
  handoffBusy: ["Otro cambio está en curso. Inténtalo de nuevo en unos segundos.", "Another transfer is in progress. Retry in a few seconds.", "另一台裝置正在接管，請稍後重試。", "Outra transferência está em andamento. Tente novamente em instantes.", "別の引き継ぎが進行中です。しばらくしてから再試行してください。"],
  deviceMoved: ["El juego se pausó porque otro dispositivo tomó el control.", "Play paused. Another device took over this account.", "帳號已由另一台裝置接管，這裡的遊戲已暫停。", "Jogo pausado. Outro dispositivo assumiu esta conta.", "別の端末で引き継いだため、プレイを一時停止しました。"],
  deviceTitle: ["Sesión de juego", "Play session", "遊玩裝置", "Sessão de jogo", "プレイ端末"],
  deviceLocked: ["Esta cuenta está en uso. Cierra sesión en el otro dispositivo o espera hasta 60 s después de cerrarlo.", "This account is in use. Sign out on the other device or wait up to 60 seconds after closing the game there.", "此帳號正在其他裝置或分頁遊玩。請先在那邊登出，或關閉遊戲後等候最多 60 秒。", "Conta em uso. Saia no outro dispositivo ou aguarde até 60 s após fechar o jogo.", "別の端末またはタブでプレイ中です。ログアウトするか、ゲームを閉じて最大60秒お待ちください。"],
  deviceOffline: ["Juego en pausa. Vuelve a conectarte para confirmar el dispositivo.", "Play paused. Reconnect to confirm this device.", "遊戲已暫停，請重新連線以確認遊玩裝置。", "Jogo pausado. Reconecte para confirmar o dispositivo.", "一時停止中です。再接続して端末を確認してください。"],
  deviceReload: ["Vuelve al título para cargar la partida de la nube.", "Return to the title to load the cloud save.", "回到首頁後會自動載入雲端存檔。", "Volte à tela inicial para carregar o save da nuvem.", "タイトルに戻るとクラウドセーブを自動で読み込みます。"],
  returnTitle: ["Volver al título", "Return to title", "回到首頁", "Voltar ao início", "タイトルへ"],
  retry: ["Reintentar", "Retry", "重試", "Tentar novamente", "再試行"],
  cloudHistory: ["Historial en la nube", "Cloud history", "雲端歷史備份", "Histórico na nuvem", "クラウド履歴"],
  noHistory: ["Aún no hay copias anteriores.", "No earlier backups yet.", "目前還沒有較早的雲端備份。", "Ainda não há backups anteriores.", "以前のバックアップはありません。"],
  previewVersion: ["Ver", "Preview", "預覽", "Visualizar", "プレビュー"],
  historyWarning: ["Se guardarán ambas partidas antes de reemplazarlas por esta versión.", "The current local and cloud saves will be backed up before this version replaces both.", "系統會先備份目前的本機和雲端存檔，再將兩者還原到這個版本。", "Os saves local e na nuvem serão salvos antes de restaurar esta versão em ambos.", "端末とクラウドのセーブをバックアップ後、両方をこのバージョンに戻します。"],
  restoreVersion: ["Restaurar versión", "Restore version", "還原此版本", "Restaurar versão", "この版に戻す"],
  restoredVersion: ["Versión restaurada en este dispositivo y en la nube.", "Version restored on this device and in the cloud.", "已還原本機與雲端存檔。", "Versão restaurada no dispositivo e na nuvem.", "端末とクラウドに復元しました。"],
  title: ["Partida en la nube", "Cloud save", "雲端存檔", "Save na nuvem", "クラウドセーブ"],
  accountTabs: ["Opciones de entrada", "Play and account", "遊玩與帳號", "Jogo e conta", "プレイとアカウント"],
  guestTab: ["Invitado", "Guest", "訪客", "Convidado", "ゲスト"],
  registerTab: ["Registro", "Register", "註冊", "Cadastro", "新規登録"],
  signedInAs: ["Sesión iniciada con {email}", "Signed in as {email}", "已登入 {email}", "Sessão iniciada como {email}", "{email} でログイン中"],
  signedIn: ["Sesión iniciada", "Signed in", "已登入", "Conectado", "ログイン中"],
  register: ["Crear cuenta", "Create account", "註冊帳號", "Criar conta", "新規登録"],
  registerCode: ["Confirmar registro", "Confirm registration", "驗證並註冊", "Confirmar cadastro", "登録を確認"],
  registerSent: ["Busca el código de registro en {email}.", "Check {email} for your registration code.", "請至 {email} 收取註冊驗證碼。", "Confira o código de cadastro em {email}.", "{email} に届いた登録用確認コードを入力してください。"],
  alreadyRegistered: ["Este correo ya está registrado. Inicia sesión o elige «Olvidé mi contraseña».", "This email is already registered. Sign in or select “Forgot password”.", "此信箱已註冊，請登入或使用「忘記密碼」。", "Este e-mail já está cadastrado. Entre ou selecione “Esqueci minha senha”.", "登録済みのメールアドレスです。ログインするか「パスワードを忘れた場合」を選んでください。"],
  resend: ["Reenviar código", "Resend code", "重新寄送", "Reenviar código", "コードを再送"],
  resendWait: ["Reenviar en {seconds} s", "Resend in {seconds}s", "重新寄送（{seconds} 秒）", "Reenviar em {seconds} s", "再送まであと{seconds}秒"],
  enterCode: ["Ingresar código", "Enter code", "輸入驗證碼", "Inserir código", "コードを入力"],
  registerError: ["No se pudo iniciar el registro. Comprueba tus datos o inicia sesión si ya tienes cuenta.", "Couldn't start registration. Check your details or sign in if you already have an account.", "無法開始註冊。請檢查輸入資料，已有帳號則可直接登入。", "Não foi possível iniciar o cadastro. Confira seus dados ou entre se já tiver conta.", "登録を開始できませんでした。入力内容を確認するか、既存のアカウントでログインしてください。"],
  loginEntry: ["Entrar / Partida en la nube", "Sign in / Cloud save", "登入／雲端存檔", "Entrar / Save na nuvem", "ログイン／クラウドセーブ"],
  close: ["Cerrar", "Close", "關閉", "Fechar", "閉じる"],
  friends: ["Amigos", "Friends", "好友", "Amigos", "フレンド"],
  cancel: ["Cancelar", "Cancel", "取消", "Cancelar", "キャンセル"],
  email: ["Correo electrónico", "Email", "電子郵件", "E-mail", "メールアドレス"],
  code: ["Código de verificación", "Verification code", "驗證碼", "Código de verificação", "確認コード"],
  send: ["Enviar código", "Send code", "寄送驗證碼", "Enviar código", "コードを送信"],
  signIn: ["Entrar", "Sign in", "登入", "Entrar", "ログイン"],
  verify: ["Verificar código", "Verify code", "確認驗證碼", "Verificar código", "コードを確認"],
  password: ["Contraseña", "Password", "密碼", "Senha", "パスワード"],
  confirmPassword: ["Repite la contraseña", "Confirm password", "再次輸入密碼", "Confirme a senha", "パスワードを再入力"],
  backToLogin: ["Volver al inicio de sesión", "Back to sign in", "返回登入", "Voltar para o login", "ログインに戻る"],
  playGame: ["Jugar", "Start playing", "開始遊玩", "Jogar", "ゲーム開始"],
  enterTown: ["Grupo y chat en la Puerta Sur", "South Gate party chat", "南門組隊聊天", "Grupo e chat no Portão Sul", "南門でパーティーチャット"],
  rememberAccount: ["Recordar cuenta", "Remember account", "記住帳號", "Lembrar conta", "アカウントを記憶"],
  forgotPassword: ["Olvidé mi contraseña", "Forgot password", "忘記密碼", "Esqueci minha senha", "パスワードを忘れた場合"],
  passwordSettings: ["Configurar contraseña", "Set or change password", "設定／更改密碼", "Definir ou alterar senha", "パスワードの設定・変更"],
  savePassword: ["Guardar contraseña", "Save password", "儲存密碼", "Salvar senha", "パスワードを保存"],
  checkEmail: ["Verifica {email} para cambiar la contraseña.", "Verify {email} to set or change your password.", "請驗證 {email}，再設定或更改密碼。", "Verifique {email} para definir ou alterar a senha.", "パスワードの設定・変更には {email} の確認が必要です。"],
  sharedPassword: ["La nueva contraseña también se aplicará a los demás servicios que usan esta cuenta.", "The new password will also apply to other services that use this account.", "其他共用此帳號的服務也會改用新密碼。", "A nova senha também valerá para os outros serviços que usam esta conta.", "このアカウントを共有する他のサービスにも新しいパスワードが適用されます。"],
  passwordRule: [
    `Usa al menos ${minPasswordLength} caracteres.`,
    `Use at least ${minPasswordLength} characters.`,
    `密碼請至少輸入 ${minPasswordLength} 個字元。`,
    `Use pelo menos ${minPasswordLength} caracteres.`,
    `パスワードは${minPasswordLength}文字以上にしてください。`,
  ],
  passwordTooLong: ["La contraseña no puede superar 72 bytes.", "Use a password of at most 72 bytes.", "密碼最多 72 位元組。", "A senha pode ter no máximo 72 bytes.", "パスワードは72バイト以下にしてください。"],
  passwordMismatch: ["Las contraseñas no coinciden.", "The passwords do not match.", "兩次輸入的密碼不同。", "As senhas não coincidem.", "パスワードが一致しません。"],
  passwordExpired: ["Verifica tu correo de nuevo.", "Verify your email again.", "請重新驗證信箱。", "Verifique seu e-mail novamente.", "メールアドレスをもう一度確認してください。"],
  passwordSaved: ["Contraseña guardada.", "Password saved.", "密碼已儲存。", "Senha salva.", "パスワードを保存しました。"],
  passwordSaveError: ["No se pudo guardar la contraseña.", "Could not save the password.", "無法儲存密碼。", "Falha ao salvar a senha.", "パスワードを保存できませんでした。"],
  passwordLoginError: ["Revisa tu correo y contraseña.", "Check your email and password.", "請檢查電子郵件和密碼。", "Confira o e-mail e a senha.", "メールアドレスとパスワードを確認してください。"],
  passwordReset: ["Contraseña actualizada. Inicia sesión con tu nueva contraseña.", "Password updated. Sign in with your new password.", "密碼已更新，請使用新密碼登入。", "Senha atualizada. Entre com a nova senha.", "パスワードを更新しました。新しいパスワードでログインしてください。"],
  playerId: ["ID de jugador", "Player ID", "玩家 ID", "ID de jogador", "プレイヤーID"],
  playerIdentity: ["ID de jugador · {handle}", "Player ID · {handle}", "玩家 ID · {handle}", "ID de jogador · {handle}", "プレイヤーID · {handle}"],
  choosePlayerId: ["Elegir ID de jugador", "Choose player ID", "設定玩家 ID", "Escolher ID de jogador", "プレイヤーIDを設定"],
  playerIdRule: ["Elige de 3 a 20 letras de la a a la z, números o guiones bajos. El ID es fijo.", "Use 3–20 letters a–z, digits or underscores. Your ID is permanent.", "可用 3–20 個英文字母、數字或底線，儲存後固定。", "Use de 3 a 20 letras a–z, dígitos ou sublinhados. O ID é permanente.", "英小文字、数字、アンダースコアを3〜20文字で入力してください。IDは固定です。"],
  playerIdTaken: ["Ese ID ya está en uso.", "That player ID is already taken.", "這個玩家 ID 已有人使用。", "Esse ID já está em uso.", "このプレイヤーIDは使用されています。"],
  savePlayerId: ["Guardar ID de jugador", "Save player ID", "儲存玩家 ID", "Salvar ID de jogador", "プレイヤーIDを保存"],
  playerIdSaved: ["ID de jugador guardado.", "Player ID saved.", "玩家 ID 已儲存。", "ID de jogador salvo.", "プレイヤーIDを保存しました。"],
  playerIdError: ["No se pudo guardar el ID de jugador.", "Could not save the player ID.", "無法儲存玩家 ID。", "Falha ao salvar o ID de jogador.", "プレイヤーIDを保存できませんでした。"],
  reloadPlayerId: ["Volver a cargar el ID de jugador", "Reload player ID", "重新讀取玩家 ID", "Recarregar ID de jogador", "プレイヤーIDを再読み込み"],
  changeEmail: ["Cambiar correo", "Change email", "重新輸入信箱", "Alterar e-mail", "メールアドレスを変更"],
  signOut: ["Cerrar sesión", "Sign out", "登出", "Sair", "ログアウト"],
  sender: ["El correo llegará de {sender}.", "The verification email comes from {sender}.", "驗證信的寄件者會顯示為 {sender}。", "O e-mail chegará de {sender}.", "確認メールの差出人は {sender} です。"],
  emailSubject: ["Busca el mensaje con el asunto «{subject}».", "Look for the email titled “{subject}”.", "請找主旨為「{subject}」的信件。", "Procure o e-mail com o assunto “{subject}”.", "件名「{subject}」のメールを確認してください。"],
  sent: ["Código enviado a {email}.", "Code sent to {email}.", "驗證碼已寄到 {email}。", "Código enviado para {email}.", "{email} に確認コードを送信しました。"],
  refresh: ["Actualizar", "Refresh", "重新整理", "Atualizar", "更新"],
  noBackup: ["Aún no hay un respaldo en la nube.", "No cloud backup yet.", "目前沒有雲端備份。", "Ainda não há backup na nuvem.", "クラウドにバックアップはまだありません。"],
  latest: ["Respaldo en la nube · {date}", "Cloud backup · {date}", "雲端備份時間 · {date}", "Backup na nuvem · {date}", "クラウドバックアップ · {date}"],
  automatic: ["Sincronización automática activa.", "Automatic sync is on.", "已開啟自動同步。", "Sincronização automática ativa.", "自動同期が有効です。"],
  syncBusy: ["Sincronizando…", "Syncing…", "同步中…", "Sincronizando…", "同期中…"],
  synced: ["Partida sincronizada.", "Progress synced.", "進度已同步。", "Progresso sincronizado.", "進捗を同期しました。"],
  syncPending: ["Se restaurará al volver al menú.", "The cloud save will load when you return to the menu.", "回到首頁或角色選擇後會載入雲端進度。", "O save da nuvem será carregado ao voltar ao menu.", "メニューに戻るとクラウドセーブを読み込みます。"],
  syncTab: ["Cierra las otras pestañas del juego para restaurar.", "Close other game tabs to load cloud progress.", "關閉其他遊戲分頁後，會載入雲端進度。", "Feche as outras abas do jogo para carregar o progresso na nuvem.", "他のゲームタブを閉じるとクラウドの進捗を読み込みます。"],
  syncMissing: ["No se encontró la última partida sincronizada en la nube. Se conservó el progreso local. Vuelve a actualizar.", "The last synced cloud save could not be found. Local progress was kept. Please refresh.", "找不到上次同步的雲端存檔。本機進度已保留，請重新整理。", "O último save sincronizado não foi encontrado na nuvem. O progresso local foi mantido. Atualize a página.", "前回同期したクラウドセーブが見つかりません。端末の進捗は保持されています。再読み込みしてください。"],
  importPending: ["Importado localmente. Confirma en la nube.", "Imported locally. Confirm in Cloud save.", "已匯入本機，請到雲端存檔確認。", "Importado neste dispositivo. Confirme na nuvem.", "端末に読み込みました。クラウドセーブで確認してください。"],
  importHelp: ["Elige «Subir progreso» para revisar y subir la partida importada.", "Choose “Back up this device” to review and upload the imported save.", "要上傳匯入的存檔，請選「備份這台裝置」並確認內容。", "Escolha “Fazer backup deste dispositivo” para revisar e enviar o save importado.", "読み込んだセーブを送るには「この端末をバックアップ」で内容を確認してください。"],
  replaceWarning: ["Se guardará la versión anterior en el historial y se reemplazará toda la partida en la nube.", "The current cloud save will be kept in history. This device’s save will replace it in full.", "確認後會先將原本的雲端存檔保留在「雲端歷史備份」，再用這台裝置的整份存檔取代。", "O save atual ficará no histórico da nuvem e será substituído por todo o save deste dispositivo.", "現在のクラウドセーブを履歴に保存し、この端末のセーブで全体を上書きします。"],
  syncOffline: ["Sin conexión. La partida se sincronizará al reconectar.", "Offline. Progress will sync when you reconnect.", "目前離線，重新連線後會再同步。", "Offline. O progresso será sincronizado ao reconectar.", "オフラインです。再接続時に同期します。"],
  upload: ["Subir progreso", "Back up this device", "備份這台裝置", "Fazer backup deste dispositivo", "この端末をバックアップ"],
  restore: ["Restaurar respaldo", "Restore backup", "還原雲端備份", "Restaurar backup", "バックアップを復元"],
  replaceCloud: ["Reemplazar respaldo", "Replace cloud backup", "覆蓋雲端備份", "Substituir backup", "クラウドのバックアップを上書き"],
  restoreConfirm: ["Respaldar y restaurar", "Back up and restore", "備份並還原", "Fazer backup e restaurar", "バックアップして復元"],
  localPreview: ["Partida de este navegador", "Save on this device", "這台裝置的存檔", "Save deste dispositivo", "この端末のセーブ"],
  restoreWarning: ["Se guardará una copia en el historial antes de reemplazar la partida de este navegador.", "Your current save will be backed up in history before it is replaced.", "確認後會先將目前進度存入「存檔紀錄」，再套用雲端備份。", "O save atual será salvo no histórico antes de ser substituído.", "現在のセーブを履歴に保存してから置き換えます。"],
  download: ["Descargar copia anterior", "Download previous save", "下載還原前的存檔", "Baixar save anterior", "復元前のセーブをダウンロード"],
  busy: ["Conectando…", "Working…", "處理中…", "Processando…", "処理中…"],
  completeUpload: ["Respaldo en la nube guardado.", "Cloud backup saved.", "已儲存雲端備份。", "Backup salvo na nuvem.", "クラウドにバックアップしました。"],
  completeRestore: ["Partida restaurada en este navegador.", "Save restored in this browser.", "已在這個瀏覽器還原存檔。", "Save restaurado neste navegador.", "このブラウザーにセーブを復元しました。"],
  connection: ["No se pudo acceder a la nube. Inténtalo de nuevo.", "Could not access cloud saves. Try again.", "無法連線至雲端存檔。請再試一次。", "Falha ao acessar a nuvem. Tente novamente.", "クラウドに接続できませんでした。もう一度お試しください。"],
  emailError: ["No se pudo enviar el código. Revisa el correo o inténtalo más tarde.", "Could not send the code. Check the address or try again later.", "無法寄送驗證碼。請確認信箱或稍後再試。", "Falha ao enviar o código. Confira o e-mail ou tente mais tarde.", "コードを送信できませんでした。アドレスを確認するか、しばらくしてからお試しください。"],
  rateLimit: ["Demasiadas solicitudes. Inténtalo más tarde.", "Too many requests. Try again later.", "操作過於頻繁，請稍後再試。", "Muitas solicitações. Tente mais tarde.", "操作が多すぎます。しばらくしてからお試しください。"],
  challengeFailed: ["No se completó la verificación. Inténtalo de nuevo.", "Verification failed. Please try again.", "未完成人機驗證，請再試一次。", "A verificação falhou. Tente novamente.", "認証できませんでした。もう一度お試しください。"],
  assetsRejected: ["Progreso no válido. Se conservaron ambas partidas.", "Progress failed validation. Both saves were kept.", "進度未通過檢查，本機和雲端存檔均已保留。", "Progresso inválido. Ambos os saves foram mantidos.", "進行状況を確認できません。両方のセーブを保持しました。"],
  continueLocal: ["Ver personajes locales", "View local characters", "查看本機角色", "Ver personagens locais", "端末のキャラクターを見る"],
  notUploaded: ["La partida local no se subió. Exporta una copia antes de cambiar de dispositivo.", "Local progress was not uploaded. Export a copy before switching devices.", "本機進度尚未上傳。換裝置前，請先在選角畫面匯出存檔。", "O progresso local não foi enviado. Exporte uma cópia antes de trocar de dispositivo.", "端末の進行状況は未送信です。端末を変える前にセーブを書き出してください。"],
  rejectedCharacter: ["Datos de personaje", "Character data", "角色資料", "Dados do personagem", "キャラクター情報"],
  rejectedRun: ["Recompensas de partida", "Run rewards", "未結算的關卡獎勵", "Recompensas da partida", "ステージ報酬"],
  rejectedGear: ["Datos de equipo", "Equipment data", "裝備資料", "Dados do equipamento", "装備情報"],
  rejectedStash: ["Inventario", "Inventory", "背包或物品數量", "Inventário", "所持品"],
  rejectedGain: ["Cambio de progreso", "Progress change", "兩次存檔間的進度變化", "Alteração de progresso", "進行状況の変化"],
  rejectedValue: ["Valor fuera de rango", "Invalid value", "進度數值或格式異常", "Valor inválido", "数値または形式の不一致"],
  invalidCode: ["El código no es válido o ha caducado. Revísalo o pide otro.", "The code is invalid or expired. Check it or request another.", "驗證碼錯誤或已過期。請確認或重新索取。", "Código inválido ou expirado. Confira ou solicite outro.", "コードが無効か期限切れです。確認するか、再送信してください。"],
  uploadConflict: ["El respaldo cambió en otro dispositivo. Revisa la fecha antes de volver a subir.", "Another device updated the backup. Review the new date before backing up again.", "另一台裝置已更新備份。請確認最新時間，再重新上傳。", "Outro dispositivo atualizou o backup. Confira a data antes de enviar de novo.", "別の端末でバックアップが更新されました。日時を確認してからやり直してください。"],
  invalidSave: ["La partida no es compatible con esta versión.", "This save is incompatible with this version.", "這份存檔與目前版本不相容。", "O save é incompatível com esta versão.", "現在のバージョンではこのセーブを使用できません。"],
  emptyLocal: ["No hay progreso en este navegador para subir.", "There is no progress in this browser to back up.", "這個瀏覽器目前沒有可備份的進度。", "Não há progresso neste navegador para salvar.", "このブラウザーにはバックアップできる進捗がありません。"],
  localChanged: ["La partida local cambió. Revisa de nuevo el respaldo.", "The local save changed. Preview the backup again.", "本機進度已變更，請重新預覽備份。", "O save local mudou. Revise o backup novamente.", "ローカルセーブが変更されました。もう一度バックアップを確認してください。"],
  localWrite: ["No se pudo restaurar la partida en este navegador.", "Could not restore the save in this browser.", "無法在這個瀏覽器還原存檔。", "Falha ao restaurar o save neste navegador.", "このブラウザーにセーブを復元できませんでした。"],
};

const table = "ro_cloud_saves";
const passwordProofMs = 10 * 60 * 1000;

// The local HUD needs no email, internal account UUID or network subscription.
let localProfile = {signedIn: false, playerId: null};
const profileListeners = new Set();

export function watchLocalProfile(listener) {
  profileListeners.add(listener);
  listener(localProfile);
  return () => profileListeners.delete(listener);
}

const metadata = "revision,updated_at";
const configUrl = new URL("./cloud-save-config.json", import.meta.url);

async function loadConfig() {
  try {
    const response = await fetch(configUrl, {signal: AbortSignal.timeout(8000)});
    if (!response.ok) return null;
    const settings = await response.json();
    const {supabaseUrl, publishableKey, emailSender, emailRedirectTo, emailSubject, allowedOrigins, friendsEnabled} = settings;
    const sharedPassword = settings.sharedPassword ?? Boolean(settings.sharedAccountService);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    const url = new URL(supabaseUrl);
    const mode = accountMode(url, location.origin, allowedOrigins, local);
    if (!mode) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    if (url.protocol !== "https:" && !(url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) return null;
    if (typeof publishableKey !== "string") return null;
    const key = publishableKey.startsWith("sb_publishable_")
      || /^[\w-]+\.[\w-]+\.[\w-]+$/.test(publishableKey)
      && JSON.parse(atob(publishableKey.split(".")[1].replaceAll("-", "+").replaceAll("_", "/"))).role === "anon";
    if (!key) return null;
    if (mode === "delegated") {
      // Shared accounts always use the official lease and save protocol,
      // even if a fork started from an older or minimal config.
      return {
        url:url.origin, publishableKey, delegated:true, preferLogin:true, friendsEnabled:true,
        guildsEnabled:true, townFriendsEnabled:true, saveProtection:true, confirmedImports:true, liveHandoff:true,
      };
    }
    return {
      url: url.href.replace(/\/$/, ""), publishableKey, emailSender, sharedPassword,
      // The offline launcher can serve a copy configured for a different site.
      // Its origin cannot authenticate against that site's game gateway.
      preferLogin: !allowedOrigins || allowedOrigins.includes(location.origin),
      emailRedirectTo, emailSubject, friendsEnabled: friendsEnabled === true,
      guildsEnabled: settings.guildsEnabled === true && settings.townFriendsEnabled === true &&
        friendsEnabled === true && settings.saveProtection === true,
      townFriendsEnabled: settings.townFriendsEnabled === true && settings.saveProtection === true,
      saveProtection: settings.saveProtection === true,
      confirmedImports: settings.saveProtection === true && settings.confirmedImports === true,
      liveHandoff: settings.liveHandoff === true,
      turnstileSiteKey: settings.turnstileSiteKey,
      signupEmailSubject: settings.signupEmailSubject || emailSubject,
      resetEmailRedirectTo: settings.resetEmailRedirectTo || emailRedirectTo,
      resetEmailSubject: settings.resetEmailSubject || emailSubject,
    };
  } catch {
    return null;
  }
}

function check({data, error}) {
  if (error) throw error;
  return data;
}

async function writeBackup(client, owner, revision, save) {
  const rows = client.from(table);
  if (!revision) {
    const result = await rows.insert({owner_id: owner, save}).select(metadata).single();
    return result.error?.code === "23505" ? null : check(result);
  }
  return check(await rows.update({save}).eq("owner_id", owner).eq("revision", revision)
    .select(metadata).maybeSingle());
}

// Automated actions must recheck the current lease before spending more items.
// Guest saves remain available offline, including on sites without cloud saves.
export let canContinueCloudPlay = () => true;
export let playerMailbox = () => null;

export async function installCloudSave({translate, canManage, canRestore, readLocal, readGuest, refresh, snapshot, hasLocal, validate, summarize, restore, setPlayBlocked, checkpointRun, pauseProgressSync = () => false, friendGame}) {
  const dialog = document.getElementById("cloud-save");
  if (!dialog) return;
  const config = await loadConfig();
  if (!config) return;

  document.body.classList.add("cloud-save-enabled");
  const splash = document.getElementById("splash");
  splash.querySelector('[data-sp-tab="guest"]').click();
  const splashTabs = document.getElementById("sp-account-tabs");
  const tabs = [...splashTabs.querySelectorAll('[role="tab"]')];
  const [guestTab, loginTab, registerTab] = tabs;
  const splashPanels = Object.fromEntries(tabs.map(tab => [tab.dataset.cloudTab,
    document.getElementById(tab.getAttribute("aria-controls"))]));
  const playButton = document.getElementById("sp-play");
  const townButton = document.getElementById("sp-town");
  const startButtons = [playButton, townButton];
  const splashAccount = document.getElementById("sp-cloud");
  const splashIdentity = document.getElementById("sp-cloud-identity");
  const profileName = document.getElementById("pb-name");
  const selectAccount = document.getElementById("save-cloud");
  const openers = [splashAccount, selectAccount];
  const syncLabels = [...document.querySelectorAll(".cloud-sync-status")];
  const storageKey = `ro-survivors.cloud-auth.v1:${config.url}:${new URL(".", document.baseURI).pathname}`;
  const rememberedEmailKey = `${storageKey}:remembered-email`;
  const cooldownKey = `${storageKey}:mail-cooldowns`;
  let cooldowns = {};
  let stopCountdown;
  const guestModeKey = storageKey + ":guest";
  let guestMode = false;
  try { guestMode = sessionStorage.getItem(guestModeKey) === "1"; } catch {}
  let baseKey, receiptKey, pendingReceipt, importKey, legacyBase, registerSlotTab;
  // The synced version while this device has not stored that progress yet.
  let unstoredBase;
  function activateSlot(owner) {
    const slot = selectSaveSlot(storageKey, owner);
    legacyBase = slot.previous;
    baseKey = slot.id + "progress";
    receiptKey = baseKey + ":upload";
    importKey = baseKey + ":import";
    pendingReceipt = null;
    unstoredBase = undefined;
    try { pendingReceipt = sessionStorage.getItem(receiptKey); } catch {}
    registerSlotTab?.();
  }
  activateSlot();
  const unsavedImports = new Map();
  const pendingImport = () => config.confirmedImports && (unsavedImports.get(importKey) ?? localStorage.getItem(importKey));
  const syncInterval = 4000;
  const remoteInterval = 20000;
  let syncPromise, syncState, lastLocal;
  let lastSync = 0;
  let urgentTimer, urgentPending = false;
  let checkpointBudget = createCheckpointBudget();
  let historyRows;
  let authGeneration = 0;
  const title = dialog.querySelector("h2");
  const close = document.getElementById("cloud-save-close");
  const content = document.getElementById("cloud-save-content");
  const formBody = content.parentElement;
  const actions = document.getElementById("cloud-save-actions");
  const footer = actions.parentElement;
  const status = document.getElementById("cloud-save-status");
  const download = document.getElementById("cloud-save-download");
  let client, user, remote, preview, pendingEmail, backupLink, notice;
  let address = "";
  let rememberAccount = false;
  let accountView = "password";
  let playerId, playerName;
  let passwordProof;
  let recovery, verification;
  let retryUploadAt = 0;
  let busy = false;
  let accountGeneration = 0;
  let splashTab = "guest";
  // One form is shared by the two account tabs and the in-game dialog.
  // Keep inactive title flows only in this page, never in the game save.
  const tabDrafts = new Map();
  let activeFlow = {};
  let pendingEntry;
  let guildReturn;
  const gameReady = new MutationObserver(enterCharacters);
  const play = config.saveProtection ? createCloudPlay({
    getClient: () => client, storageKey, label, setPlayBlocked, confirmedImports: config.confirmedImports,
    onLeaseChange: () => { if (!play.friendLease()) whispers.clear(); friends?.refreshTown(); guilds?.leaseChanged(); },
    onGuild: config.guildsEnabled ? kind => guilds?.receive(kind) : null,
    onFriend: config.townFriendsEnabled && config.friendsEnabled ? event => friends?.receiveTown(event) : null,
    flush: config.liveHandoff ? flushForHandoff : null,
    retry: () => run(() => synchronize(true)),
    exit: () => run(signOut),
  }) : null;
  canContinueCloudPlay = () => !user || (navigator.onLine &&
    (!play || (play.valid() && !play.blocked() && !play.transferring())) &&
    (!syncState || syncState.key === "synced" || syncState.key === "syncBusy"));
  playerMailbox = () => {
    if (!user || guestMode || !play) return null;
    // A fork cannot read or send private messages through the login bridge.
    if (config.delegated) return {officialSite};
    const owner = user.id, generation = authGeneration;
    const current = () => user?.id === owner && generation === authGeneration;
    async function request(method, args) {
      if (!current()) throw Error("Account changed");
      const data = check(await client.rpc(method, args));
      if (!current()) throw Error("Account changed");
      return data;
    }
    return {
      list: page => request("ro_mail_list", {p_page:page}),
      read: id => request("ro_mail_read", {p_id:id}),
      send: (id, subject, body) => request("ro_mail_send", {p_request:id, p_subject:subject, p_body:body}),
      claim: id => claimMail(id, owner, current),
    };
  };
  const whispers = createWhispers({
    translate,getLease:()=>play?.friendLease(),getClient:()=>client,delegated:config.delegated,
    place:key=>friends?.place(key),
  });
  const friends = config.friendsEnabled ? installGameFriends({
    whispers,
    translate,
    game: config.townFriendsEnabled ? friendGame : null,
    getLease: () => play?.friendLease(),
    getClient: () => client,
    getOwner: () => user?.id,
    getPlayerId: config.townFriendsEnabled ? () => play.valid() && playerId : null,
    canOpenAccount: canManage,
    accountLabel: label,
    savePlayerId,
    savePlayerName,
    openAccount: () => openers.find(button => button.getClientRects().length)?.click(),
  }) : null;

  let guestEmblems;
  const guilds = config.guildsEnabled ? installGuilds({
    getPublicClient: () => (config.delegated && !user ? null : client) ?? (guestEmblems ??= createAccountClient({
      storageKey:storageKey+"-emblems",persistSession:false,autoRefreshToken:false,
    })),
    getClient: () => client,
    getOwner: () => user?.id,
    ready: () => play.valid() && !play.transferring(),
    whispers,
    sendWhisper: (self, member, text, messageId) => friends?.whisperGuild(self, member, text, messageId),
    inspectApplicant: contact => friends?.inspectApplicant(contact),
    openAccount: openGuildAccount,
    game: friendGame,
  }) : null;

  function label(key, values = {}) {
    return translate(...copy[key]).replace(/\{(\w+)\}/g, (_, name) => values[name]);
  }

  function paragraph(key, values, parent = content) {
    const p = document.createElement("p");
    p.textContent = label(key, values);
    parent.append(p);
  }

  function action(key, onClick, {primary = false, parent = actions, form, disabled = false} = {}) {
    const button = document.createElement("button");
    button.type = form ? "submit" : "button";
    if (form) button.setAttribute("form", form.id);
    button.className = primary ? "ro-btn primary" : "ro-btn";
    button.textContent = label(key);
    button.disabled = busy || disabled;
    if (onClick) button.onclick = onClick;
    parent.append(button);
    return button;
  }

  function accountName() {
    return config.delegated ? playerId || "RO · " + user.id.slice(0, 8) : user.email;
  }

  function renderProfileName() {
    const name = user ? playerName || playerId || label("signedIn") : label("guestTab");
    if (profileName.textContent !== name) profileName.textContent = name;
    const id = user ? playerId ?? null : null;
    if (localProfile.signedIn === Boolean(user) && localProfile.playerId === id) return;
    localProfile = {signedIn: Boolean(user), playerId: id};
    for (const listener of profileListeners) listener(localProfile);
  }

  function render() {
    stopCountdown?.();
    renderProfileName();
    const resetting = accountView === "resetPassword" || (!user && accountView === "setPassword");
    const signInTitle = accountView === "register" ? "register" : "signIn";
    title.textContent = label(resetting ? "forgotPassword" : user ? "title" : signInTitle);
    close.textContent = label("close");
    splashTabs.setAttribute("aria-label", label("accountTabs"));
    guestTab.textContent = label("guestTab");
    loginTab.textContent = label("signIn");
    registerTab.textContent = label("registerTab");
    splashAccount.textContent = label("title");
    splashAccount.hidden = !user;
    splashIdentity.textContent = user ? label("signedInAs", {email: accountName()}) : "";
    splashIdentity.hidden = !user;
    selectAccount.textContent = label(user ? "title" : "loginEntry");
    splashAccount.disabled = selectAccount.disabled = busy;
    const syncText = user && syncState ? label(syncState.key) : "";
    for (const indicator of syncLabels) {
      indicator.hidden = !syncText;
      if (indicator.textContent !== syncText) indicator.textContent = syncText;
      indicator.toggleAttribute("data-error", Boolean(syncState?.error));
    }
    const panel = accountPanel();
    if (!panel) return;
    const focus = panel.contains(document.activeElement) && ![title, close].includes(document.activeElement);
    content.replaceChildren();
    actions.replaceChildren();
    actions.classList.remove("cloud-signed-in-actions", "cloud-official-actions");
    download.replaceChildren();
    const message = notice ?? (preview?.mode === "guest" ? null : syncState);
    status.textContent = busy ? label("busy") : message ? label(message.key) : "";
    if (!busy && message?.detail) status.textContent += "（" + label(message.detail) + "）";
    status.toggleAttribute("data-error", !busy && Boolean(message?.error));

    status.classList.toggle("cloud-registered", !busy && message?.key === "alreadyRegistered");
    if (!client) {
      action("refresh", () => run(connect));
    } else if (config.delegated && !user) {
      if (accountView === "register") {
        paragraph("officialReturn");
        action("officialRegister", () => window.open(officialSite, "_blank", "noopener,noreferrer"), {primary:true});
      } else {
        // Home Screen apps can open external links without a usable opener.
        const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
        paragraph("officialNotice");
        action("officialLogin", () => run(() => loginOfficial(standalone ? "pair" : "password"), "officialFailed"), {primary:true});
        if (standalone || ["officialBlocked","officialFailed"].includes(message?.key)) {
          actions.classList.add("cloud-official-actions");
          action("officialCodeLogin", () => run(() => loginOfficial("email"), "officialFailed"));
        }
      }
    } else if (accountView === "setPassword" && (user || recovery)) {
      renderPasswordSettings();
    } else if (accountView === "playerId" && user) {
      renderPlayerIdSettings();
    } else if (!user || accountView === "verifyPassword") {
      renderLogin();
    } else if (splashTab !== "guest") {
      paragraph("signedInAs", {email: accountName()});
      if (syncState?.key === "assetsRejected") {
        paragraph("notUploaded");
        action("continueLocal", () => {
          if (syncState?.key !== "assetsRejected" || syncPromise ||
              (play && (!play.valid() || play.blocked() || play.transferring()))) return;
          // Same local Play path as the guest tab. Preserve the account, error
          // and cloud revision. Do not turn a rejected upload into a sync.
          selectSplashTab("guest");
          if (playButton.classList.contains("ready") && !playButton.disabled) playButton.click();
        });
      } else {
        actions.classList.add("cloud-signed-in-actions");
        const disabled = !canStartGame() || !playButton.classList.contains("ready");
        action("playGame", () => startFromAccount(playButton), {primary: true, disabled: disabled || playButton.disabled});
        action("enterTown", () => startFromAccount(townButton), {disabled: disabled || townButton.disabled});
      }
      action("title", openAccount);
      action("signOut", () => run(signOut));
    } else if (preview) {
      renderPreview();
    } else if (historyRows) {
      renderHistory();
    } else {
      renderAccount();
    }
    if (activeFlow.fields && !user && !dialog.open) {
      for (const input of content.querySelectorAll("input")) {
        if (activeFlow.fields.has(input.name)) input.value = activeFlow.fields.get(input.name);
      }
      if (!busy) delete activeFlow.fields;
    }
    if (backupLink) {
      backupLink.textContent = label("download");
      download.append(backupLink);
    }
    if (focus || dialog.open && !dialog.contains(document.activeElement)) {
      const fallback = dialog.open ? title : tabs.find(tab => tab.dataset.cloudTab === splashTab);
      (content.querySelector("input:enabled") ?? fallback).focus({preventScroll: true});
    }
  }

  function accountPanel() {
    if (dialog.open) return dialog;
    if (splashTab !== "guest") return splashPanels[splashTab];
  }

  function resetAddress() {
    address = "";
    if (accountView === "password") {
      try { address = localStorage.getItem(rememberedEmailKey) ?? ""; }
      catch { /* The login form also works without persistent storage. */ }
    }
    rememberAccount = Boolean(address);
  }

  function rememberEmail(email) {
    try {
      if (email) localStorage.setItem(rememberedEmailKey, email);
      else localStorage.removeItem(rememberedEmailKey);
    } catch {
      // A storage restriction must not interrupt an authenticated session.
      rememberAccount = false;
    }
  }

  function clearTabDrafts() {
    for (const draft of tabDrafts.values()) disposeRecovery(draft.recovery);
    tabDrafts.clear();
  }

  function setGuestMode(enabled) {
    guestMode = enabled;
    try {
      if (enabled) sessionStorage.setItem(guestModeKey, "1");
      else sessionStorage.removeItem(guestModeKey);
    } catch { /* Keep the current tab usable without persistence. */ }
  }

  // The native Play buttons live inside the guest pane, so only an explicit
  // tab choice switches identities. Preserve the login for a quick return.
  async function switchToGuest() {
    const generation = authGeneration;
    if (play?.valid() && !play.blocked()) {
      await synchronize(true);
      if (generation !== authGeneration) return;
      await play.release();
    }
    if (generation !== authGeneration) return;
    if (config.delegated) client.pause();
    setGuestMode(true);
    setUser(undefined);
    selectSplashTab("guest");
  }

  function switchTab(value) {
    if (dialog.open) return;
    if (value === "guest" && user) return void run(switchToGuest);
    if (value === splashTab) return;
    const resume = guestMode && value !== "guest" && client && (config.delegated || localStorage.getItem(storageKey));
    setGuestMode(value === "guest");
    if (!user && splashTab !== "guest") {
      const fields = new Map();
      for (const input of content.querySelectorAll('input[type="password"], input[name="code"]')) {
        fields.set(input.name, input.value);
      }
      const email = content.querySelector('input[type="email"]:not([hidden])');
      tabDrafts.set(splashTab, {flow: activeFlow, accountView, pendingEmail,
        address: email?.value ?? address, rememberAccount, notice, recovery, fields});
      // Transfer ownership of the isolated recovery client to the paused tab.
      recovery = undefined;
    }
    selectSplashTab(value);
    if (resume) void run(connect);
  }

  function resetAccountView() {
    activeFlow = {};
    guildReturn = undefined;
    stopCountdown?.();
    accountGeneration++;
    verification?.abort();
    historyRows = undefined;
    clearRecovery();
    preview = pendingEmail = backupLink = notice = undefined;
    accountView = user ? "account" : splashTab === "register" ? "register" : "password";
    resetAddress();
    content.replaceChildren();
    actions.replaceChildren();
    download.replaceChildren();
  }

  function selectSplashTab(value, connectNow = true) {
    if (value === splashTab) return;
    pendingEntry = undefined;
    gameReady.disconnect();
    splashTab = value;
    resetAccountView();
    const draft = tabDrafts.get(value);
    if (draft && !user) {
      tabDrafts.delete(value);
      ({accountView, pendingEmail, address, rememberAccount, notice, recovery} = draft);
      activeFlow = draft.flow;
      activeFlow.fields = draft.fields;
      if (recovery?.expiresAt && Date.now() >= recovery.expiresAt) {
        clearRecovery();
        activeFlow = {};
        accountView = "resetPassword";
        result("passwordExpired", true);
      }
    }
    for (const tab of tabs) {
      const key = tab.dataset.cloudTab;
      const selected = key === value;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      splashPanels[key].hidden = !selected;
    }
    // The title tabs and the in-game dialog use the same account form.
    if (value === "guest") {
      dialog.insertBefore(formBody, footer);
      footer.append(actions);
    } else {
      splashPanels[value].append(formBody, actions);
    }
    render();
    if (connectNow && value !== "guest" && !client) void run(connect);
  }

  function finishSplashSignIn(generation) {
    if (!user || splashTab === "guest" || accountGeneration !== generation || dialog.open) return;
    pendingEntry = user.id;
    enterCharacters();
  }

  function canStartGame() {
    return user && !busy && !dialog.open && splashTab !== "guest" &&
      !splash.matches(".hidden, .menu, .leaving") &&
      (!play || (play.valid() && !play.blocked() && !play.transferring())) &&
      (!syncState || syncState.key === "synced");
  }

  // Use the existing title actions so character selection keeps the intended destination.
  function startFromAccount(button) {
    if (!canStartGame() || button.disabled || !playButton.classList.contains("ready")) return;
    selectSplashTab("guest");
    button.click();
  }

  function enterCharacters() {
    if (!pendingEntry || pendingEntry !== user?.id || syncPromise || !canStartGame()) return;
    if (!playButton.classList.contains("ready") || playButton.disabled) {
      gameReady.observe(playButton, {attributes: true, attributeFilter: ["class", "disabled"]});
      return;
    }
    startFromAccount(playButton);
  }

  function showAccountView(view) {
    clearRecovery();
    const switchingRegistration = (accountView === "register") !== (view === "register");
    accountView = view;
    if (switchingRegistration) resetAddress();
    pendingEmail = undefined;
    notice = undefined;
    render();
  }

  function formFor(id, submit) {
    const form = document.createElement("form");
    form.id = id;
    form.onsubmit = event => {
      event.preventDefault();
      if (!busy) submit(new FormData(form));
    };
    content.append(form);
    return form;
  }

  function field(form, key, attributes = {}) {
    const labelElement = document.createElement("label");
    const input = document.createElement("input");
    labelElement.textContent = label(key);
    input.name = key;
    input.required = true;
    input.disabled = busy;
    input.spellcheck = false;
    for (const [name, value] of Object.entries(attributes)) input.setAttribute(name, value);
    labelElement.append(input);
    form.append(labelElement);
    return input;
  }

  function emailField(form) {
    const input = field(form, "email", {type: "email", autocomplete: "username"});
    input.value = address;
    if (accountView === "register" || accountView === "resetPassword") {
      const hint = document.createElement("div");
      hint.className = "cloud-domain-hint";
      hint.setAttribute("aria-live", "polite");
      form.append(hint);
      let accepted;
      function suggest() {
        const value = input.value.trim();
        const domain = domainHints.get(value.split("@")[1]?.toLowerCase());
        hint.replaceChildren();
        hint.hidden = busy || !domain || value === accepted || !input.validity.valid;
        if (hint.hidden) return;
        paragraph("checkDomain", {}, hint);
        const change = action("useDomain", () => {
          input.value = value.slice(0, value.indexOf("@") + 1) + domain;
          input.dispatchEvent(new Event("input", {bubbles: true}));
          input.focus();
        }, {parent: hint});
        change.textContent = label("useDomain", {domain});
        action("keepAddress", () => {
          accepted = value;
          suggest();
          input.focus();
        }, {parent: hint});
      }
      input.addEventListener("input", () => { accepted = undefined; suggest(); });
      form.addEventListener("submit", event => {
        suggest();
        if (hint.hidden) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        hint.querySelector("button").focus();
      }, true);
      suggest();
    }
    input.oninput = () => {
      address = input.value;
      if (["alreadyRegistered", "invalidDomain", "domainBusy", "mailHourly", "mailDaily", "rateLimit"].includes(notice?.key)) {
        notice = undefined;
        status.textContent = "";
        status.classList.remove("cloud-registered");
        status.removeAttribute("data-error");
      }
    };
  }

  function loginOptions(form) {
    const options = document.createElement("div");
    options.className = "cloud-login-options";
    const remember = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "rememberAccount";
    checkbox.disabled = busy;
    checkbox.checked = rememberAccount;
    checkbox.onchange = () => {
      rememberAccount = checkbox.checked;
      if (!rememberAccount) rememberEmail("");
    };
    remember.append(checkbox, label("rememberAccount"));

    const forgot = document.createElement("button");
    forgot.type = "button";
    forgot.disabled = busy;
    forgot.textContent = label("forgotPassword");
    forgot.onclick = () => showAccountView("resetPassword");
    options.append(remember, forgot);
    form.append(options);
  }

  // Persist only a digest and an absolute expiry. Both password workflows use
  // the same OTP endpoint. Signup and its resends have their own cooldown.
  function mailKey(email, registering) {
    return progressDigest([registering ? "signup" : "otp", email.trim().toLowerCase()]);
  }

  let persistentCooldowns = true;
  function readCooldowns() {
    try {
      if (persistentCooldowns) cooldowns = JSON.parse(localStorage.getItem(cooldownKey) || "{}");
    } catch { persistentCooldowns = false; }
    if (!cooldowns || typeof cooldowns !== "object" || Array.isArray(cooldowns)) cooldowns = {};
    for (const [key, until] of Object.entries(cooldowns)) {
      if (!Number.isFinite(until) || until <= Date.now() || until > Date.now() + 60000) delete cooldowns[key];
    }
    return cooldowns;
  }

  function setCooldown(key, seconds) {
    readCooldowns();
    if (seconds > 0) cooldowns[key] = Date.now() + seconds * 1000;
    else delete cooldowns[key];
    try {
      if (Object.keys(cooldowns).length) localStorage.setItem(cooldownKey, JSON.stringify(cooldowns));
      else localStorage.removeItem(cooldownKey);
    } catch { persistentCooldowns = false; }
  }

  function mailAction(key, form) {
    const button = action(key, form ? null : () => run(sendCode, "emailError"), {primary: !!form, form});
    button.classList.add("cloud-mail-action");
    if (!form) button.classList.add("cloud-resend");
    if (busy) return;
    const registering = accountView === "register";
    const input = form?.elements.namedItem("email");
    const email = () => (pendingEmail ?? input?.value ?? user?.email ?? "").trim();
    const resume = form && action("enterCode", () => run(() => sendCode(true), "emailError"), {primary: true});
    if (resume) resume.hidden = true;
    let timer, generation = 0;
    function tick(until) {
      // Updating just the button keeps the OTP input, caret and focus intact.
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      button.disabled = seconds > 0;
      button.classList.toggle("primary", !!form && !seconds);
      button.textContent = seconds ? label("resendWait", {seconds}) : label(key);
      if (resume) resume.hidden = !seconds;
      if (seconds) timer = setTimeout(() => tick(until), Math.max(1, until - Date.now() - (seconds - 1) * 1000));
    }
    async function refresh() {
      const current = ++generation;
      clearTimeout(timer);
      const value = email();
      const delay = activeFlow.mailDelay;
      if (delay && delay.email === value.toLowerCase() && delay.until > Date.now()) {
        button.disabled = true;
        button.classList.remove("primary");
        const time = new Date(delay.until).toLocaleTimeString([], {hour12:false});
        button.textContent = label("mailRetry", {time});
        if (resume) resume.hidden = true;
        timer = setTimeout(refresh, delay.until - Date.now());
        return;
      }
      const id = value && Object.keys(readCooldowns()).length ? await mailKey(value, registering) : null;
      if (current === generation) tick(id ? cooldowns[id] ?? 0 : 0);
    }
    function onStorage(event) {
      if (event.key === cooldownKey || !event.key) void refresh();
    }
    input?.addEventListener("input", refresh);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", refresh);
    stopCountdown = () => {
      ++generation;
      clearTimeout(timer);
      input?.removeEventListener("input", refresh);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", refresh);
      stopCountdown = undefined;
    };
    void refresh();
  }

  function renderLogin() {
    if (accountView === "password") {
      const form = formFor("cloud-save-login", data => run(() =>
        loginWithPassword(data.get("email").trim(), data.get("password"), data.has("rememberAccount")), "passwordLoginError"));
      emailField(form);
      field(form, "password", {type: "password", autocomplete: "current-password"});
      loginOptions(form);
      if (dialog.open) action("register", () => showAccountView("register"));
      action("signIn", null, {primary: true, form});
      return;
    }

    const verifying = Boolean(pendingEmail);
    const registering = accountView === "register";
    if (registering && !verifying) {
      renderRegistration();
      return;
    }
    const verifyPassword = accountView === "verifyPassword";
    const resetPassword = accountView === "resetPassword";
    if (verifying) paragraph(registering ? "registerSent" : "sent", {email: pendingEmail});
    else if (verifyPassword || resetPassword && address) paragraph("checkEmail", {email: verifyPassword ? user.email : address});
    if (typeof config.emailSender === "string" && config.emailSender) paragraph("sender", {sender: config.emailSender});
    if (verifying) {
      let subject = config.emailSubject;
      if (registering) subject = config.signupEmailSubject;
      else if (resetPassword) subject = config.resetEmailSubject;
      if (subject) paragraph("emailSubject", {subject});
    }

    const form = formFor("cloud-save-login", data => verifying
      ? run(() => verify(data.get("code")), "invalidCode")
      : run(sendCode, "emailError"));
    if (verifying) {
      field(form, "code", {inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6,10}", maxlength: "10"});
    } else if (!verifyPassword) {
      emailField(form);
    }

    if (verifyPassword) action("cancel", () => showAccountView("account"));
    else if (!registering || dialog.open) action("backToLogin", () => showAccountView("password"));
    if (verifying) {
      if (!verifyPassword) action("changeEmail", () => showAccountView(accountView));
      mailAction("resend");
      action(registering ? "registerCode" : "verify", null, {primary: true, form});
    } else {
      mailAction("send", form);
    }
  }

  function newPassword(data) {
    const password = data.get("password");
    if (password !== data.get("confirmPassword")) result("passwordMismatch", true);
    else if (Array.from(password).length < minPasswordLength) result("passwordRule", true);
    else if (new TextEncoder().encode(password).length > 72) result("passwordTooLong", true);
    else return password;
    status.textContent = label(notice.key);
    status.setAttribute("data-error", "");
  }

  function newPasswordFields(form) {
    field(form, "password", {type: "password", autocomplete: "new-password"});
    field(form, "confirmPassword", {type: "password", autocomplete: "new-password"});
  }

  function renderRegistration() {
    paragraph("passwordRule");
    const form = formFor("cloud-save-registration", data => {
      const password = newPassword(data);
      if (password) void run(() => sendCode(false, password), "registerError");
    });
    emailField(form);
    newPasswordFields(form);
    if (dialog.open) action("backToLogin", () => showAccountView("password"));
    mailAction("register", form);
  }

  function hasPasswordProof() {
    return Boolean(user && passwordProof?.owner === user.id && Date.now() < passwordProof.expiresAt);
  }

  function renderPasswordSettings() {
    if (config.sharedPassword) paragraph("sharedPassword");
    paragraph("passwordRule");
    const form = formFor("cloud-save-password", data => {
      const password = newPassword(data);
      if (password) void run(() => savePassword(password), "passwordSaveError");
    });
    const username = document.createElement("input");
    username.type = "email";
    username.autocomplete = "username";
    username.name = "email";
    username.value = recovery?.email ?? user.email;
    username.hidden = true;
    form.append(username);
    newPasswordFields(form);
    action("cancel", () => showAccountView(user ? "account" : "password"));
    action("savePassword", null, {primary: true, form});
  }

  function renderPlayerIdSettings() {
    title.textContent = label("choosePlayerId");
    paragraph("playerIdRule");
    const form = formFor("cloud-save-player-id", data => run(() => choosePlayerId(data.get("playerId")), "playerIdError"));
    field(form, "playerId", {pattern: "[A-Za-z0-9_]{3,20}", maxlength: "20", autocomplete: "off", autocapitalize: "none"});
    action("cancel", () => guildReturn ? returnToGuild() : showAccountView("account"));
    action("savePlayerId", null, {primary: true, form});
  }

  function cloudDate(row) {
    return new Date(row.updated_at).toLocaleString(document.documentElement.lang);
  }

  function renderAccount() {
    const identity = document.createElement("p");
    identity.textContent = accountName();
    content.append(identity);
    if (playerId) paragraph("playerIdentity", {handle: playerId});
    const accountActions = document.createElement("div");
    accountActions.className = "cloud-account-actions";
    if (!config.delegated) action("passwordSettings", () => showAccountView(hasPasswordProof() ? "setPassword" : "verifyPassword"), {parent: accountActions});
    if (playerId === null) action("choosePlayerId", () => showAccountView("playerId"), {parent: accountActions});
    if (playerId === undefined) action("reloadPlayerId", () => run(loadPlayerId, "playerIdError"), {parent: accountActions});
    if (friends) action("friends", () => { dialog.close(); friends.open(); }, {parent: accountActions});
    if (play && remote) action("cloudHistory", () => run(loadHistory), {parent: accountActions});
    action("transferGuest", () => run(previewGuest, "invalidSave"), {
      parent: accountActions, disabled: !canTransferGuest(),
    });
    content.append(accountActions);
    if (remote) paragraph("latest", {date: cloudDate(remote)});
    if (remote === null) paragraph("noBackup");
    paragraph(syncState?.key === "importPending" ? "importHelp" : "automatic");
    action("signOut", () => run(signOut));
    action("refresh", () => run(() => synchronize(true)));
    if (remote) action("restore", () => run(previewRestore));
    if (remote !== undefined) action("upload", () => run(previewUpload, "invalidSave"), {primary: true});
  }

  async function loadHistory() {
    const owner = user.id;
    const generation = accountGeneration;
    const rows = check(await accountQuery(client, owner, "history"));
    if (dialog.open && accountGeneration === generation && user?.id === owner) historyRows = rows;
  }

  function renderHistory() {
    title.textContent = label("cloudHistory");
    if (!historyRows.length) paragraph("noHistory");
    const list = document.createElement("ul");
    list.className = "cloud-history-list";
    for (const row of historyRows) {
      const item = document.createElement("li");
      const time = document.createElement("time");
      time.dateTime = row.updated_at;
      time.textContent = cloudDate(row);
      item.append(time);
      action("previewVersion", () => run(() => previewRestore(row.revision)), {parent: item});
      list.append(item);
    }
    content.append(list);
    action("cancel", () => { historyRows = undefined; render(); });
  }

  function renderPreview() {
    if (preview.mode === "guest") {
      title.textContent = label("transferGuest");
      for (const [heading, save] of [[label("guestSource"), preview.save],
        [label("transferTarget", {email: accountName()}), preview.target]]) {
        const section = document.createElement("section");
        section.className = "cloud-transfer-save";
        const name = document.createElement("h3");
        name.textContent = heading;
        section.append(name, summarize(save));
        content.append(section);
      }
      const warning = document.createElement("p");
      warning.className = "cloud-transfer-warning";
      warning.textContent = label("transferWarning");
      content.append(warning);
      action("cancel", () => { preview = undefined; render(); });
      action("confirmTransfer", () => run(transferGuest), {primary: true});
      return;
    }
    if (preview.mode === "history") {
      title.textContent = label("cloudHistory");
      paragraph("latest", {date: cloudDate(preview.row)});
      content.append(summarize(preview.save));
      paragraph("historyWarning");
      action("cancel", () => { preview = undefined; render(); });
      action("restoreVersion", () => run(confirmPreview, "localWrite"), {primary: true});
      return;
    }
    if (preview.mode === "restore" || remote) paragraph("latest", {date: cloudDate(preview.row)});
    if (preview.mode === "upload") paragraph("localPreview");
    content.append(summarize(preview.save));
    if (preview.mode === "restore") paragraph("restoreWarning");
    if (preview.mode === "upload" && preview.row && config.confirmedImports) paragraph("replaceWarning");
    action("cancel", () => { preview = undefined; render(); });
    action(preview.mode === "restore" ? "restoreConfirm" : remote ? "replaceCloud" : "upload",
      () => run(confirmPreview, preview.mode === "restore" ? "localWrite" : "connection"), {primary: true});
  }

  function result(key, error = false) {
    notice = {key, error};
  }

  function rejectedDetail(reason) {
    if (reason === "Unexpected asset gain") return "rejectedGain";
    if (["Invalid asset amount", "Invalid asset format", "Invalid save format"].includes(reason)) return "rejectedValue";
    if (reason === "Invalid run rewards") return "rejectedRun";
    if (["Invalid character", "Invalid character count"].includes(reason)) return "rejectedCharacter";
    if (["Gear identity changed", "Invalid or duplicated gear"].includes(reason)) return "rejectedGear";
    if (["Invalid inventory", "Invalid stash", "Invalid item", "Invalid jewel", "Unknown card",
      "Too many stash entries", "Invalid full save assets"].includes(reason)) return "rejectedStash";
  }

  function guardError(error) {
    if (error?.code === "mail_domain_invalid") return "invalidDomain";
    // Supabase preserves the message but omits the error code for HTTP 503.
    if (error?.code === "mail_dns_busy" || error?.message === "mail_dns_busy") return "domainBusy";
    if (error?.code === "mail_hourly") return "mailHourly";
    if (error?.code === "mail_daily") return "mailDaily";
    if (error?.status === 429 || error?.code === "PT429") return "rateLimit";
    if (error?.code === "PT422") return "assetsRejected";
    if (error?.code === "weak_password") return "passwordRule";
    if (error?.code?.startsWith?.("captcha_")) return "challengeFailed";
  }

  async function captchaToken(action) {
    if (!config.turnstileSiteKey) return;
    const controller = verification = new AbortController();
    try {
      const {challenge} = await import("./cloud-challenge.js");
      return await challenge(config.turnstileSiteKey, action, status, controller.signal);
    } catch {
      controller.signal.throwIfAborted();
      throw Object.assign(new Error("Verification failed"), {code: "captcha_failed"});
    } finally {
      verification = undefined;
    }
  }

  async function run(work, fallback = "connection") {
    if (busy) return;
    const tab = splashTab;
    const flow = activeFlow;
    const generation = authGeneration;
    busy = true;
    notice = undefined;
    render();
    try {
      if (syncPromise) await syncPromise;
      if (generation !== authGeneration) return;
      await work();
    } catch (error) {
      if (error?.name !== "AbortError") {
        const key = guardError(error) ?? fallback;
        const draft = tabDrafts.get(tab);
        if (draft?.flow === flow) draft.notice = {key, error: true};
        else if (flow === activeFlow || user) result(key, true);
      }
    } finally {
      busy = false;
      finishGuildAccount();
      enterCharacters();
      render();
      if (urgentPending) flushImportant();
    }
  }

  function setUser(next) {
    if (next && guestMode) return;
    const changed = user?.id !== next?.id;
    if (changed) {
      if (guildReturn?.login && !canManage()) friendGame?.returnToSelect?.();
      if (!canRestore()) {
        // Don't rebind an active run or open import dialog to another player
        // when Auth broadcasts a session change from a different tab.
        if (user) checkpointRun();
        user = undefined;
        authGeneration++;
        setPlayBlocked(true);
        location.reload();
        return;
      }
      if (user) guildReturn = undefined;
      clearTabDrafts();
      activeFlow = {};
      pendingEntry = undefined;
      gameReady.disconnect();
      play?.reset(next?.id);
      clearTimeout(urgentTimer);
      urgentTimer = undefined;
      urgentPending = false;
      checkpointBudget = createCheckpointBudget();
      retryUploadAt = 0;
      historyRows = undefined;
      whispers.clear();
      friends?.reset();
      guilds?.reset();
      clearRecovery();
      authGeneration++;
      activateSlot(next?.id);
      lastSync = 0;
      lastLocal = undefined;
      syncState = undefined;
      remote = undefined;
      preview = undefined;
      pendingEmail = undefined;
      accountView = next ? "account" : splashTab === "register" ? "register" : "password";
      if (!next) resetAddress();
      playerId = playerName = undefined;
      passwordProof = undefined;
      notice = undefined;
      backupLink = undefined;
    }
    user = next;
    if (changed) {
      friends?.refreshTown();
      if (!document.getElementById("charselect").classList.contains("hidden")) refresh();
    }
    document.body.classList.toggle("cloud-player", Boolean(user));
    renderProfileName();
  }

  async function accountFetch(url, init) {
    const send = (options, ms) => {
      const timeout = AbortSignal.timeout(ms);
      const signal = options?.signal && AbortSignal.any ? AbortSignal.any([options.signal, timeout]) : timeout;
      return fetch(url, {...options, signal});
    };
    const path = new URL(url).pathname;
    // Keep an already dispatched save alive if the tab closes. Fetch rejects
    // keepalive bodies over 64 KiB, so large inventories use normal requests.
    if ((path.endsWith("/rpc/ro_cloud_commit") || path.endsWith("/ro_cloud_saves")) &&
        ["POST", "PATCH"].includes(init?.method) && typeof init.body === "string" &&
        init.body.length <= 65536 && new Blob([init.body]).size <= 65536) {
      return send({...init, keepalive: true}, 10000);
    }
    const mail = path.match(/\/auth\/v1\/(signup|resend|otp)$/)?.[1];
    if (!mail || init?.method !== "POST") return send(init, path.includes("/auth/v1/") ? 16000 : 10000);
    const flow = activeFlow;
    let response = await send(init, 16000);
    if (response.status !== 429) return response;
    const body = JSON.parse(init.body);
    if (response.headers.get("x-sb-error-code") === "mail_challenge_required" &&
        flow === activeFlow && config.turnstileSiteKey && body.gotrue_meta_security?.captcha_token) {
      // The guard has not redeemed the first proof. Retry once, only after the
      // additional challenge, never on an ambiguous network failure.
      status.textContent = label("mailExtra");
      const extra = await captchaToken("confirm_" + mail);
      if (flow !== activeFlow) return response;
      body.gotrue_meta_security.extra_captcha_token = extra;
      response = await send({...init, body: JSON.stringify(body)}, 21000);
    }
    const seconds = Number(response.headers.get("retry-after"));
    if (response.status === 429 && /^mail_(cooldown|hourly|daily)$/.test(response.headers.get("x-sb-error-code")) &&
        seconds > 0 && seconds <= 86400) {
      // This is a refusal, not a sent code. Keep the player on the form.
      flow.mailDelay = {email: body.email.trim().toLowerCase(), until: Date.now() + seconds * 1000};
    }
    return response;
  }

  async function createAccountClient(auth) {
    const {createClient} = await import("./vendor/supabase-client.js");
    return createClient(config.url, config.publishableKey, {
      auth: {detectSessionInUrl: false, flowType: "pkce", ...auth},
      global: {fetch: accountFetch},
    });
  }

  async function loginOfficial(method) {
    const generation = accountGeneration;
    try {
      const player = await client.login(method);
      if (generation !== accountGeneration || guestMode || !accountPanel()) return client.logout();
      setUser(player);
      await onSignedIn();
      finishSplashSignIn(generation);
    } catch (error) {
      if (error.code === "official_cancelled") return;
      if (error.code === "official_blocked") return result("officialBlocked", true);
      throw error;
    }
  }

  async function connect() {
    const generation = accountGeneration;
    if (config.delegated) {
      const {createOfficialLogin} = await import("./official-login.js");
      client ??= createOfficialLogin(() => {
        setUser(undefined);
        result("officialExpired", true);
        render();
      }, whispers.setUnread);
      if (user || guestMode) return;
      const player = await client.resume();
      if (!player) return;
      if (guestMode || generation !== accountGeneration || !accountPanel()) return client.pause();
      setUser(player);
      await onSignedIn();
      finishSplashSignIn(generation);
      return;
    }
    if (!client) {
      client = await createAccountClient({storageKey});
      client.auth.onAuthStateChange((_, session) => {
        if (guestMode) return;
        const changed = user?.id !== session?.user?.id;
        setUser(session?.user);
        if (changed && !busy) {
          render();
          // Supabase Auth callbacks must return before starting another SDK request.
          setTimeout(() => {
            if (user) void onSignedIn();
          }, 0);
        }
      });
    }
    const {session} = check(await client.auth.getSession());
    if (guestMode) return;
    setUser(session?.user);
    if (user) {
      await onSignedIn();
      finishSplashSignIn(generation);
    }
  }

  async function onSignedIn() {
    const generation = authGeneration;
    if (syncPromise) await syncPromise;
    if (!user || guestMode || authGeneration !== generation) return;
    const profile = loadPlayerId().catch(() => {});
    await synchronize(true);
    if (dialog.open) await profile;
  }

  async function loginWithPassword(email, password, remember) {
    setGuestMode(false);
    const generation = accountGeneration;
    const {session} = check(await client.auth.signInWithPassword({email, password}));
    if (!session?.user) throw new Error("Missing session");
    if (guestMode) return;
    if (remember) rememberEmail(session.user.email ?? email);
    setUser(session.user);
    address = "";
    await onSignedIn();
    finishSplashSignIn(generation);
  }

  function showRegistered(email) {
    clearTabDrafts();
    if (dialog.open) showAccountView("password");
    else selectSplashTab("login");
    if (address.toLowerCase() !== email.toLowerCase()) rememberAccount = false;
    address = email;
    pendingEmail = undefined;
    result("alreadyRegistered", true);
  }

  async function sendCode(resumeOnly = false, password = null) {
    const registering = accountView === "register";
    const verifyPassword = accountView === "verifyPassword";
    const resetting = accountView === "resetPassword";
    if (!registering && !verifyPassword && !resetting) return;
    const email = (pendingEmail ?? (verifyPassword ? user.email : address)).trim();
    const generation = accountGeneration;
    const owner = user?.id;
    const flow = activeFlow;
    const tab = splashTab;
    const current = () => accountPanel() && activeFlow === flow && user?.id === owner;
    const key = await mailKey(email, registering);
    if (!current()) return;
    if (resetting && !recovery) {
      // Verifying recovery must not sign the player into the game.
      const {auth} = await createAccountClient({
        storageKey: storageKey + ":recovery", persistSession: false, autoRefreshToken: false,
      });
      if (!current()) return auth.dispose();
      recovery = {auth};
    }
    if (readCooldowns()[key]) {
      pendingEmail = email;
      return;
    }
    if (resumeOnly) return;

    const action = registering ? (password ? "signup" : "resend") : "otp";
    const captcha = await captchaToken(action);
    if (!current()) return;
    if (readCooldowns()[key]) {
      pendingEmail = email;
      return;
    }
    const options = {emailRedirectTo: resetting ? config.resetEmailRedirectTo : config.emailRedirectTo, captchaToken: captcha};
    let response;
    if (action === "signup") response = await client.auth.signUp({email, password, options});
    else if (action === "resend") response = await client.auth.resend({type: "signup", email, options});
    else {
      const auth = verifyPassword ? client.auth : recovery.auth;
      response = await auth.signInWithOtp({email, options: {...options, shouldCreateUser: false}});
    }
    const {data, error} = response;
    // With confirmation enabled GoTrue can return a sanitized user and HTTP
    // 200 for a duplicate signup. A blank resend response is inconclusive.
    const duplicate = error?.code === "user_already_exists" || error?.code === "email_exists" ||
      (!error && !data?.session && Array.isArray(data?.user?.identities) && data.user.identities.length === 0);
    if (registering && duplicate) {
      setCooldown(key, 0);
      if (current()) showRegistered(email);
      return;
    }
    if (error) {
      const seconds = error.status === 429 && /after (\d+) seconds?\b/i.exec(error.message)?.[1];
      if (!Number(seconds) || Number(seconds) > 60) throw error;
      setCooldown(key, Number(seconds));
    } else if (registering && data.session?.user) {
      if (guestMode) return;
      setUser(data.session.user);
      address = "";
      await onSignedIn();
      finishSplashSignIn(generation);
      return;
    } else {
      setCooldown(key, 60);
    }
    // A send may finish while the other tab is visible. Only advance the
    // originating flow, never a new form opened after cancellation or login.
    if (current()) pendingEmail = email;
    else {
      const draft = tabDrafts.get(tab);
      if (draft?.flow === flow) {
        draft.pendingEmail = email;
        draft.fields.clear();
      }
    }
  }

  function disposeRecovery(pending) {
    if (!pending) return;
    const {auth} = pending;
    void auth.signOut({scope: "local"}).finally(() => auth.dispose());
  }

  function clearRecovery() {
    disposeRecovery(recovery);
    recovery = undefined;
  }

  async function verify(token) {
    const verifiedView = accountView;
    const generation = accountGeneration;
    const owner = user?.id;
    const credentials = {email: pendingEmail, token: token.trim()};
    if (verifiedView === "resetPassword") {
      const pending = recovery;
      const {session} = check(await pending.auth.verifyOtp({...credentials, type: "email"}));
      if (!session?.user) throw new Error("Missing password recovery session");
      pending.email = session.user.email;
      pending.expiresAt = Date.now() + passwordProofMs;
      const draft = tabDrafts.get("login");
      if (draft?.recovery === pending) {
        draft.pendingEmail = undefined;
        draft.accountView = "setPassword";
        draft.fields.clear();
      } else if (accountPanel() && recovery === pending) {
        pendingEmail = undefined;
        accountView = "setPassword";
      }
      return;
    }
    if (verifiedView !== "register" && !(verifiedView === "verifyPassword" && owner)) return;
    const type = verifiedView === "register" ? "signup" : "email";
    const signedIn = check(await client.auth.verifyOtp({...credentials, type}));
    const next = signedIn.session?.user;
    if (!next || owner && next.id !== owner) throw new Error("Unexpected session");
    if (type === "signup") setCooldown(await mailKey(credentials.email, true), 0);
    if (guestMode) return;
    setUser(next);
    pendingEmail = undefined;
    address = "";
    passwordProof = {owner: next.id, expiresAt: Date.now() + passwordProofMs};
    accountView = accountPanel() && accountGeneration === generation
      && verifiedView === "verifyPassword" ? "setPassword" : "account";
    await onSignedIn();
    if (accountView === "account") finishSplashSignIn(generation);
  }

  async function savePassword(password) {
    if (recovery) {
      const pending = recovery;
      if (!pending.expiresAt || Date.now() >= pending.expiresAt) {
        showAccountView("resetPassword");
        result("passwordExpired", true);
        return;
      }
      check(await pending.auth.updateUser({password}));
      const draft = tabDrafts.get("login");
      if (draft?.recovery === pending) {
        disposeRecovery(pending);
        draft.recovery = undefined;
        draft.accountView = "password";
        draft.address = pending.email;
        draft.fields.clear();
        draft.notice = {key: "passwordReset"};
        return;
      }
      if (pending !== recovery) return;
      address = pending.email;
      showAccountView("password");
      result("passwordReset");
      return;
    }
    if (!hasPasswordProof()) {
      accountView = "verifyPassword";
      result("passwordExpired", true);
      return;
    }
    check(await client.auth.updateUser({password}));
    passwordProof = undefined;
    accountView = "account";
    result("passwordSaved");
  }

  async function loadPlayerId() {
    const owner = user.id;
    const generation = authGeneration;
    const row = check(await accountQuery(client, owner, "profile"));
    if (user?.id !== owner || authGeneration !== generation) return;
    playerName = row?.display_name;
    const next = row?.handle ?? null;
    if (playerId !== next) {
      playerId = next;
      friends?.refreshTown();
    }
    renderProfileName();
  }

  async function savePlayerName(value) {
    const owner = user.id;
    const generation = authGeneration;
    const response = await accountQuery(client, owner, "rename", value);
    if (user?.id !== owner || authGeneration !== generation) return;
    playerName = check(response).display_name;
    renderProfileName();
    return playerName;
  }

  async function savePlayerId(value) {
    const owner = user.id;
    const generation = authGeneration;
    const handle = value.toLowerCase();
    const response = await accountQuery(client, owner, "handle", handle);
    if (user?.id !== owner || generation !== authGeneration) return;
    if (response.error?.code === "23505") {
      // Another device may have set this account's permanent ID first.
      await loadPlayerId();
      if (user?.id !== owner || generation !== authGeneration) return;
    } else {
      playerId = check(response).handle;
      friends?.refreshTown();
      renderProfileName();
    }
    return playerId;
  }

  async function choosePlayerId(value) {
    const handle = await savePlayerId(value);
    if (handle === undefined) return;
    if (!handle) return result("playerIdTaken", true);
    accountView = "account";
    result("playerIdSaved");
  }

  async function signOut() {
    if (play?.valid() && !play.blocked()) {
      await synchronize(true);
      if (!config.delegated && syncState?.error && !["syncMissing", "importPending", "localWrite"].includes(syncState.key)) return;
      await play.release();
    }
    if (config.delegated) await client.logout();
    else check(await client.auth.signOut({scope: "local"}));
    setUser(undefined);
  }

  function readRemote(owner) {
    return accountQuery(client, owner, "head");
  }

  async function loadRemote(owner) {
    const row = check(await readRemote(owner));
    if (user?.id === owner) remote = row;
  }

  function readBase() {
    if (unstoredBase) return unstoredBase;
    try {
      const saved = JSON.parse(localStorage.getItem(baseKey) ?? "null");
      return typeof saved?.owner === "string" && typeof saved.revision === "string"
        && /^[a-f0-9]{64}$/.test(saved.digest) ? saved : null;
    } catch {
      return null;
    }
  }

  function setReceipt(receipt) {
    if (pendingReceipt === receipt) return;
    pendingReceipt = receipt;
    try {
      if (receipt) sessionStorage.setItem(receiptKey, receipt);
      else sessionStorage.removeItem(receiptKey);
    } catch {
      // Keep in-page recovery working even when the tab's quota is exhausted.
    }
  }

  // After a reload, a stored base marks any other local progress as newer than
  // the cloud. If the disk missed the uploaded progress, that would replace the
  // good cloud copy with the old save. Record the base only once it is stored.
  function saveBase(base) {
    const receipt = pendingReceipt;
    const store = () => {
      unstoredBase = undefined;
      const record = JSON.stringify(base);
      if (localStorage.getItem(baseKey) !== record) localStorage.setItem(baseKey, record);
    };
    // The next upload may already have its own receipt when the write ends.
    const settle = () => { if (pendingReceipt === receipt) setReceipt(null); };
    if (!progressStorage.unsaved) {
      store();
      setReceipt(null);
      return;
    }
    unstoredBase = base;
    progressStorage.flush().then(() => {
      if (unstoredBase !== base) return;
      store();
      settle();
    }, () => {
      // The receipt would identify the upload as ours and have the same effect.
      if (unstoredBase === base) settle();
    }).catch(error => console.error("Store sync version", error));
  }

  function remember(owner, row, digest, imported) {
    // A slower response must not clear the confirmation for a later import.
    if (imported && pendingImport() === imported) {
      localStorage.removeItem(importKey);
      unsavedImports.delete(importKey);
    }
    retryUploadAt = 0;
    saveBase({owner, revision: row.revision, digest});
    remote = row;
    syncState = {key: "synced"};
  }

  async function flushForHandoff() {
    if (busy || preview || historyRows || !user || !navigator.onLine) return false;
    const generation = authGeneration;
    if (syncPromise) await syncPromise;
    if (busy || generation !== authGeneration || !play.valid()) return false;
    if (pauseProgressSync()) return !!lastLocal && sameProgress(lastLocal, readLocal()) && syncState?.key === "synced";
    checkpointRun();
    clearTimeout(urgentTimer);
    urgentTimer = undefined;
    urgentPending = false;
    // Flush pending data immediately, reusing the lease and revision when fresh.
    await synchronize(false, true);
    return generation === authGeneration && play.valid() && lastLocal &&
      sameProgress(lastLocal, readLocal()) && (!syncState || syncState.key === "synced");
  }

  async function claimMail(id, owner, current) {
    if (!current() || !await flushForHandoff() || !current() || syncPromise || pendingImport() ||
        !remote?.revision || !lastLocal || !sameProgress(lastLocal, readLocal())) throw Error("Sync required");
    const lease = play.friendLease(), revision = remote.revision, before = lastLocal;
    if (!lease || pauseProgressSync()) throw Error("Active play required");
    const key = "ro-survivors.account.v1";
    const localKey = saveKey(key);
    const active = () => current() && play.friendLease() === lease && saveKey(key) === localKey;
    const unchanged = () => active() && sameProgress(before, readLocal());
    // Reserve the sync slot through the durable local write. The server adds
    // the reward to the named cloud revision, never to a client-supplied save.
    const claim = async () => {
      const data = check(await client.rpc("ro_mail_claim", {p_id:id, p_lease:lease, p_revision:revision}));
      if (!data?.revision || !data.stash || !unchanged()) throw Error("Recheck cloud save");
      const next = new Map(before).set(key, JSON.stringify(data.stash));
      const save = validate(snapshot(next));
      const digest = await progressDigest(save.data);
      if (!unchanged()) throw Error("Local progress changed");
      if (progressStorage.replace) await progressStorage.replace(new Map([[localKey,next.get(key)]]), unchanged);
      else progressStorage.setItem(localKey, next.get(key));
      if (!active() || !sameProgress(next, readLocal())) throw Error("Local progress changed");
      remember(owner, {revision:data.revision, updated_at:data.updated_at}, digest);
      lastLocal = next;
      render();
    };
    const result = claim();
    // Background sync and handoff waiters must not inherit UI errors.
    syncPromise = result.catch(() => {});
    let failed = false;
    try { await result; }
    catch (error) { failed = true; throw error; }
    finally {
      syncPromise = undefined;
      if (current() && failed) {
        // A lost response may already have committed. Recheck the head
        // before allowing the next upload, using normal conflict recovery.
        lastLocal = remote = undefined;
        await synchronize(true);
      }
      if (urgentPending && !busy) flushImportant();
    }
  }

  function synchronize(force = false, important = false) {
    if (syncPromise) return syncPromise;
    if (pauseProgressSync()) return;
    if (!user) return;
    if (!navigator.onLine) {
      play?.offline();
      if (syncState?.key !== "syncOffline") {
        syncState = {key: "syncOffline"};
        render();
      }
      return;
    }

    const owner = user.id;
    const auth = authGeneration;
    const current = () => user?.id === owner && authGeneration === auth;
    let checked = false;
    const work = async (afterRace = false) => {
      if (!current()) return;
      const imported = pendingImport();
      const entries = readLocal();
      const unchanged = lastLocal && sameProgress(entries, lastLocal);
      // A valid lease and conditional write suffice when the page is leaving.
      const reuseLease = play && !force && (!play.due() || (important && document.hidden && play.valid()));
      if (reuseLease) {
        if (!play.valid() || unchanged || (!important && Date.now() - lastSync < 12000)) return;
      } else if (!play && !force && unchanged && Date.now() - lastSync < remoteInterval) return;
      checked = true;
      const previousState = syncState;
      syncState = {key: "syncBusy"};
      render();

      let row;
      if (play) {
        row = reuseLease && remote !== undefined ? remote : await play.claim();
        if (!current()) return;
        if (row === undefined) {
          syncState = {key: "deviceLocked", error: true};
          return;
        }
        if (!force && unchanged && row?.revision === remote?.revision &&
            ["synced", "importPending"].includes(previousState?.key)) {
          syncState = previousState;
          return;
        }
      } else {
        row = check(await readRemote(owner));
      }
      if (!current()) return;
      const lease = play?.saveLease();
      lastLocal = entries;
      lastSync = Date.now();
      const local = snapshot(entries);
      const digest = await progressDigest(local.data);
      const base = readBase() ?? legacyBase;
      if (!current()) return;

      let cloudSave, cloudDigest;
      if (row && base?.owner === owner && row.revision === base.revision) {
        cloudDigest = base.digest;
      } else if (row) {
        const full = check(await accountQuery(client, owner, "save"));
        if (!current()) return;
        if (!full) {
          remote = undefined;
          syncState = {key: "syncMissing", error: true};
          return;
        }
        const {save, ...info} = full;
        row = info;
        cloudSave = validateForSync(save);
        if (!cloudSave) return;
        cloudDigest = await progressDigest(cloudSave.data);
      }

      const cloud = row && {...row, digest: cloudDigest, uploadId: cloudSave?.uploadId};
      const recovered = pendingReceipt && !imported ? await recoverUpload({
        owner, lease, base, receipt: pendingReceipt, cloud,
      }) : null;
      const common = recovered ?? base;
      const decision = reconcileProgress({owner, base: common, local: digest, cloud,
        legacy: Boolean(legacyBase && common === legacyBase),
        // An explicit deletion of the last character on an already synced device
        // is progress too. A fresh browser can have only default-valued save keys.
        hasLocal: hasLocal(local) || Boolean(common?.owner === owner && entries.size)});
      const uploadId = decision === "upload" && !afterRace ? crypto.randomUUID() : null;
      const receipt = uploadId && await uploadReceipt({owner, lease, revision: row?.revision, uploadId, digest});
      if (!current() || lease !== play?.saveLease() || imported !== pendingImport() ||
          (recovered && readBase()?.revision !== base?.revision) ||
          !sameProgress(entries, readLocal())) {
        lastLocal = undefined;
        lastSync = 0;
        if (current()) queueImportant();
        return;
      }
      remote = row;
      // Persist the acknowledged checkpoint before attempting the next write,
      // which may itself time out. Never mark newer local data as synced here.
      if (recovered) saveBase(recovered);
      if (imported && row && decision !== "adopt") {
        syncState = {key: "importPending", error: true};
        return;
      }
      if (decision === "missing") {
        setReceipt(null);
        syncState = {key: "syncMissing", error: true};
      } else if (decision === "adopt") {
        remember(owner, row, digest, imported);
      } else if (decision === "upload") {
        if (pauseProgressSync() || afterRace || (!force && Date.now() < retryUploadAt)) {
          lastLocal = undefined;
          syncState = previousState;
          return;
        }
        const valid = validateForSync({...local, uploadId});
        if (!valid) return;
        setReceipt(receipt);
        checkpointBudget.sent(Date.now());
        const written = play ? await play.commit(row?.revision, valid) : await writeBackup(client, owner, row?.revision, valid);
        if (!current()) return;
        if (written) remember(owner, written, digest, imported);
        else {
          // A newer revision won the conditional write. Re-read once under
          // the same sync lock, without retrying the rejected upload.
          setReceipt(null);
          lastSync = 0;
          lastLocal = remote = undefined;
          syncState = {key: "syncPending"};
          return work(true);
        }
      } else if (decision === "restore") {
        if (!canRestore() || document.visibilityState !== "visible") {
          syncState = {key: "syncPending"};
          if (play && !canManage()) play.reload();
          return;
        }
        const mayApply = () => current() && canRestore() && document.visibilityState === "visible" &&
          imported === pendingImport() && (!play || (play.valid() && lease === play.saveLease()));
        const peers = navigator.locks ? (await navigator.locks.query()).held.filter(lock => lock.name === `${baseKey}:tab`) : [];
        if (!current()) return;
        if (!mayApply() || peers.length > 1) {
          syncState = {key: peers.length > 1 ? "syncTab" : "syncPending"};
          return;
        }
        if (!cloudSave) {
          const full = check(await accountQuery(client, owner, "save"));
          if (!current()) return;
          if (full?.revision !== row.revision || !mayApply()) {
            lastSync = 0;
            lastLocal = remote = undefined;
            syncState = {key: "syncPending"};
            return;
          }
          cloudSave = validateForSync(full.save);
          if (!cloudSave) return;
        }
        try {
          await restore(cloudSave, entries, mayApply, {automatic: true});
        } catch {
          if (current()) {
            lastLocal = undefined;
            syncState = {key: "localWrite", error: true};
          }
          return;
        }
        if (current()) remember(owner, row, cloudDigest, imported);
      } else {
        syncState = undefined;
      }
    };

    syncPromise = Promise.resolve().then(() => navigator.locks && !play
      ? navigator.locks.request(`${baseKey}:sync`, {ifAvailable: true}, lock => lock && work())
      : work()
    ).catch(error => {
      if (current()) {
        lastLocal = undefined;
        const key = guardError(error);
        if (key === "assetsRejected") setReceipt(null);
        if (key) retryUploadAt = Date.now() + 60000;
        else remote = undefined;
        syncState = {key: key ?? (navigator.onLine ? "connection" : "syncOffline"), error: true,
          detail:key === "assetsRejected" ? rejectedDetail(error.message) : undefined};
      }
    }).finally(() => {
      syncPromise = undefined;
      if (current() && checked) play?.ready(syncState?.key === "connection");
      if (current() && checked) { finishGuildAccount(); enterCharacters(); }
      if (checked) render();
      if (urgentPending && !busy) flushImportant();
    });
    return syncPromise;
  }

  function validateForSync(save) {
    try {
      return validate(save);
    } catch {
      syncState = {key: "invalidSave", error: true};
      return null;
    }
  }

  function queueImportant() {
    if (urgentPending || !user || !navigator.onLine || (play && (!play.valid() || play.transferring()))) return;
    urgentPending = true;
    // Finish the whole action (e.g. spend ore AND update the gear) before
    // reading the save, without waiting for another timer or animation frame.
    queueMicrotask(flushImportant);
  }

  function flushImportant(leaving = false) {
    if (!urgentPending || busy || syncPromise || urgentTimer !== undefined) return;
    urgentPending = false;
    if (!user || !navigator.onLine || preview || historyRows ||
        (play && (!play.valid() || play.transferring()))) return;
    const delay = leaving || document.hidden ? 0 : checkpointBudget.delay(Date.now());
    if (!delay) return void synchronize(false, true);
    urgentPending = true;
    urgentTimer = setTimeout(() => {
      urgentTimer = undefined;
      flushImportant();
    }, delay);
  }

  function scheduleSync(event) {
    if (!user || play?.transferring()) return;
    // Keep the signed-in device lease alive without reading or committing a save.
    if (pauseProgressSync()) {
      if (play?.due() && !busy && !document.hidden && navigator.onLine) {
        void play.claim().then(() => play.ready()).catch(() => {});
      }
      return;
    }
    if (event?.type === "pagehide" || (event?.type === "visibilitychange" && document.hidden)) {
      // Flush the latest local snapshot even if rapid drops exhausted the
      // burst budget. Never start a second write while one is in flight.
      clearTimeout(urgentTimer);
      urgentTimer = undefined;
      urgentPending = true;
      flushImportant(true);
      return;
    }
    if (busy) return;
    if (play && document.hidden && !play.valid()) return;
    if (play && (preview || historyRows || (accountPanel() && accountView !== "account"))) {
      if (play.due() && !document.hidden && navigator.onLine) {
        void play.claim().then(() => play.ready()).catch(() => {});
      }
      return;
    }
    if (!preview && (!accountPanel() || accountView === "account")
        && (document.visibilityState === "visible" || event?.type === "visibilitychange")) {
      const returnedToMenu = syncState?.key === "syncPending" && canRestore();
      void synchronize(returnedToMenu || event?.type === "online" || event?.type === "visibilitychange");
    }
  }

  function canTransferGuest() {
    return canRestore() && remote !== undefined && (!syncState || syncState.key === "synced") &&
      !pendingImport() && (!play || (play.valid() && !play.blocked() && !play.transferring()));
  }

  function previewGuest() {
    if (!canTransferGuest()) return;
    const guest = readGuest();
    const save = snapshot(guest);
    if (!hasLocal(save)) return result("noGuest", true);
    const previous = readLocal();
    preview = {mode: "guest", owner: user.id, generation: authGeneration, guest, previous,
      target: snapshot(previous), save: validate(save), revision: remote?.revision};
    title.focus();
    content.parentElement.scrollTop = 0;
  }

  async function transferGuest() {
    const selected = preview;
    const current = () => dialog.open && selected.owner === user?.id &&
      selected.generation === authGeneration && canTransferGuest();
    const unchanged = () => current() && sameProgress(selected.guest, readGuest()) &&
      sameProgress(selected.previous, readLocal());
    if (!unchanged()) {
      preview = undefined;
      return result("localChanged", true);
    }
    const {owner, revision, save} = selected;
    let head, writingCloud = false;
    // Save local history first. Commit the reviewed copy with the original
    // revision and play lease before touching any active account keys.
    try {
      const digest = await progressDigest(save.data);
      if (!unchanged()) return result("localChanged", true);
      close.disabled = true;
      dialog.oncancel = event => event.preventDefault();
      await restore(save, selected.previous, current, {
        offerBackup: link => { backupLink = link; },
        beforeApply: async () => {
          if (!unchanged()) throw new Error("Save changed");
          writingCloud = true;
          head = play ? await play.commit(revision, save, true)
            : await writeBackup(client, owner, revision, save);
          if (!head) throw new Error("Cloud revision changed");
        },
      });
      if (!current()) return;
      remember(owner, head, digest);
      result("transferred");
    } catch (error) {
      if (selected.generation !== authGeneration) return;
      if (!writingCloud) return result(unchanged() ? "localWrite" : "localChanged", true);
      remote = undefined;
      lastLocal = undefined;
      const key = head ? "localWrite" : head === null ? "uploadConflict" : "connection";
      syncState = {key: guardError(error) ?? key, error: true};
    } finally {
      close.disabled = false;
      dialog.oncancel = null;
      if (preview === selected) preview = undefined;
    }
  }

  function previewUpload() {
    const previous = readLocal();
    const save = snapshot(previous);
    if (!hasLocal(save)) {
      result("emptyLocal", true);
      return;
    }
    preview = {mode: "upload", save: validate(save), owner: user.id, row: remote, previous};
  }

  async function previewRestore(revision) {
    const owner = user.id;
    const generation = accountGeneration;
    const previous = readLocal();
    const row = check(await accountQuery(client, owner, revision ? "revision" : "save", revision));
    if (!dialog.open || accountGeneration !== generation || user?.id !== owner) return;
    if (!row) {
      if (revision) await loadHistory();
      else remote = null;
      return;
    }
    const {save, ...latest} = row;
    if (!revision) remote = latest;
    try {
      preview = {mode: revision ? "history" : "restore", owner, row: latest, save: validate(save), previous, head: remote?.revision};
    } catch {
      result("invalidSave", true);
    }
  }

  async function confirmPreview() {
    const selected = preview;
    if (user?.id !== selected.owner || !canManage()) return;
    preview = undefined;
    const imported = pendingImport();
    if (selected.mode !== "upload") {
      const current = readLocal();
      if (!sameProgress(current, selected.previous)) {
        result("localChanged", true);
        return;
      }
      const generation = accountGeneration;
      const isCurrent = () => dialog.open && accountGeneration === generation && user?.id === selected.owner
        && canManage() && (!play || play.valid());
      const digest = await progressDigest(selected.save.data);
      let head = selected.row;
      const restoreHistory = async () => {
        head = await play.commit(selected.head, null, true, selected.row.revision);
        if (!head) throw new Error("Cloud history changed");
      };
      try {
        await restore(selected.save, current, isCurrent, {
          offerBackup: link => { backupLink = link; },
          beforeApply: selected.mode === "history" ? restoreHistory : undefined,
        });
      } catch (error) {
        if (head) throw error;
        historyRows = undefined;
        await loadRemote(selected.owner);
        result("uploadConflict", true);
        return;
      }
      historyRows = undefined;
      if (user?.id === selected.owner) remember(selected.owner, head, digest, imported);
      if (isCurrent()) result(selected.mode === "history" ? "restoredVersion" : "completeRestore");
      return;
    }
    const digest = await progressDigest(selected.save.data);
    if (user?.id !== selected.owner || imported !== pendingImport() || !sameProgress(selected.previous, readLocal())) {
      result("localChanged", true);
      return;
    }
    const row = play ? await play.commit(selected.row?.revision, selected.save, true)
      : await writeBackup(client, selected.owner, selected.row?.revision, selected.save);
    if (user?.id !== selected.owner) return;
    if (row) {
      remember(selected.owner, row, digest, imported);
      result("completeUpload");
    } else {
      remote = undefined;
      try {
        await loadRemote(selected.owner);
      } finally {
        if (user?.id === selected.owner) result("uploadConflict", true);
      }
    }
  }

  close.onclick = () => dialog.close();
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.addEventListener("close", () => {
    if (splashTab === "guest" && !dialog.open) resetAccountView();
    if (user && !splash.matches(".hidden, .menu, .leaving")) selectSplashTab("login", false);
  });
  function returnToGuild() {
    const resume = guildReturn.resume;
    guildReturn = undefined;
    dialog.close();
    resume();
  }

  function finishGuildAccount() {
    // Only the account dialog opened from Guild can consume this return.
    // Wait for sync, import confirmation and device handoff to finish.
    if (!guildReturn || !dialog.open || !user || accountView !== "account" ||
        busy || syncPromise || preview || historyRows || notice?.error ||
        !play.valid() || play.blocked() || play.transferring()) return;
    if (guildReturn.login && syncState && syncState.key !== "synced") return;
    returnToGuild();
  }

  function openGuildAccount(resume) {
    if (dialog.open || busy || (!canManage() && !["plaza", "town"].includes(friendGame?.scene().place))) return false;
    showAccountDialog({resume, login: !user});
    return true;
  }

  function openAccount() {
    if (!canManage() || dialog.open || busy) return;
    showAccountDialog();
  }

  function showAccountDialog(fromGuild) {
    setGuestMode(false);
    selectSplashTab("guest");
    resetAccountView();
    guildReturn = fromGuild;
    if (fromGuild && !fromGuild.login) accountView = "playerId";
    dialog.showModal();
    title.focus();
    render();
    if (accountView === "playerId") content.querySelector("input")?.focus();
    else void run(connect);
  }
  splashPanels.guest.setAttribute("role", "tabpanel");
  splashPanels.guest.setAttribute("aria-labelledby", guestTab.id);
  splashTabs.hidden = false;
  selectAccount.hidden = false;
  for (const button of openers) {
    button.onkeydown = event => event.stopPropagation();
    button.onclick = openAccount;
  }
  for (const tab of tabs) tab.onclick = () => switchTab(tab.dataset.cloudTab);
  // Native Play uses the guest pane internally. Wait until the title is
  // visible again before evaluating whether account Play is enabled.
  new MutationObserver(() => {
    if (user && !dialog.open && splashTab === "guest" && !splash.matches(".hidden, .menu, .leaving")) {
      selectSplashTab("login", false);
    }
  }).observe(splash, {attributes: true, attributeFilter: ["class"]});
  splashTabs.addEventListener("keydown", event => {
    event.stopPropagation();
    const current = tabs.indexOf(document.activeElement);
    let next;
    switch (event.key) {
      case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
      case "ArrowRight": next = (current + 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    tabs[next].focus();
    switchTab(tabs[next].dataset.cloudTab);
  });
  for (const key of ["login", "register"]) {
    splashPanels[key].addEventListener("keydown", event => event.stopPropagation());
  }
  // The legacy title screen also clicks Play for Enter or Space.
  for (const button of startButtons) {
    button.addEventListener("click", event => {
      if (splashTab !== "guest" || (user && play && !play.valid())) event.stopImmediatePropagation();
      else clearTabDrafts();
    }, true);
  }
  window.addEventListener("ro-lang", render);
  window.addEventListener("online", scheduleSync);
  window.addEventListener("ro-save-important", queueImportant);
  if (config.confirmedImports) window.addEventListener("ro-local-save-replaced", () => {
    if (!user) return;
    setReceipt(null);
    const marker = crypto.randomUUID();
    unsavedImports.delete(importKey);
    try {
      localStorage.setItem(importKey, marker);
    } catch {
      // A missing base now triggers a restore. Reuse its space for the
      // confirmation marker and keep it in memory if storage is still full.
      localStorage.removeItem(baseKey);
      unstoredBase = undefined;
      try { localStorage.setItem(importKey, marker); }
      catch { unsavedImports.set(importKey, marker); }
    }
    lastLocal = undefined;
    lastSync = 0;
    if (user && remote) {
      syncState = {key: "importPending", error: true};
      render();
    }
  });
  window.addEventListener("ro-local-save-imported", scheduleSync);
  document.addEventListener("visibilitychange", scheduleSync);
  window.addEventListener("pagehide", scheduleSync);
  window.setInterval(scheduleSync, syncInterval);
  if (navigator.locks) {
    let tabLock;
    registerSlotTab = () => {
      tabLock?.abort();
      tabLock = new AbortController();
      const {signal} = tabLock;
      const hold = () => new Promise(resolve => signal.addEventListener("abort", resolve, {once: true}));
      void navigator.locks.request(`${baseKey}:tab`, {mode: "shared", signal}, hold).catch(() => {});
    };
    registerSlotTab();
    window.addEventListener("pageshow", event => { if (event.persisted) registerSlotTab(); });
    window.addEventListener("pagehide", () => tabLock.abort());
  }
  if (config.preferLogin && !guestMode) selectSplashTab("login", false);
  else render();

  // Let the guest tab remain usable while the saved session is checked.
  if (!guestMode && (config.preferLogin || localStorage.getItem(storageKey))) {
    let queued;
    const deferPlay = event => {
      event.stopImmediatePropagation();
      queued = event.currentTarget;
    };
    for (const button of startButtons) button.addEventListener("click", deferPlay, true);
    void run(connect).finally(() => {
      for (const button of startButtons) button.removeEventListener("click", deferPlay, true);
      if (!dialog.open && splashTab === "guest") queued?.click();
    });
  }
}
