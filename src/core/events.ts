// 全遊戲的事件表（集中在這一個檔案）。之後每份計畫把自己的事件加在對應段落，
// 事件名稱用「領域:動作」，payload 一律是普通物件（或 void），由 EventBus 同步派送。
// 熱迴圈內每步都會發的事件，payload 應重複使用同一個物件，避免配置記憶體。
import type { DamageInfo, DefenseLayer, ElementId } from '@/combat/Damage';
import type { StatusType } from '@/combat/StatusEffects';
import type { Settings, SettingsKey } from '@/core/Settings';
import type { TimeTrialResult } from '@/tools/TimeTrial';

/** 遊戲模式：boot → title → playing ⇄ paused（paused／playing 可回 title）。 */
export type GameMode = 'boot' | 'title' | 'playing' | 'paused';

/** 進入暫停的原因；UI 依此決定顯示內容（例如「點擊繼續」）。 */
/** 暫停原因。inventory（M2-05）、vendor／stash／terminal（M4-02 錨點站的介面）、debrief（M4-05 任務結算）與 skills（M5-01 技能樹）以自己的根畫面顯示。 */
export type PauseReason = 'user' | 'hidden' | 'blur' | 'pointerlock' | 'debug' | 'inventory' | 'vendor' | 'stash' | 'terminal' | 'workshop' | 'debrief' | 'skills';

/** 地面掉落物的種類（M2-03）。 */
export type LootKind = 'weapon' | 'module' | 'ammo' | 'credits' | 'orb';

export interface GameEvents {
  // ── core：Game ──────────────────────────────────────────
  /** 模式切換後發出。 */
  'game:mode': { from: GameMode; to: GameMode; reason?: PauseReason | undefined };
  /** 暫停中改變暫停原因（M2-05：關閉背包後等待重新鎖定滑鼠 → 一般暫停選單）。 */
  'game:pauseReason': { reason: PauseReason };

  // ── core：Settings ─────────────────────────────────────
  /** 設定變更（已驗證、已存檔）後發出；changed 為實際改變的欄位。 */
  'settings:changed': { settings: Readonly<Settings>; changed: readonly SettingsKey[] };

  // ── core：Storage ──────────────────────────────────────
  /** 儲存狀態改變（例如寫入失敗而退回記憶體）；UI 顯示「目前無法存檔」。 */
  'storage:status': { persistent: boolean; reason?: string | undefined };

  // ── core：Viewport ─────────────────────────────────────
  /** 遊戲容器（iframe 內）尺寸或像素比改變後發出；寬高為 CSS 像素。 */
  'viewport:resize': { width: number; height: number; pixelRatio: number; aspect: number };

  // ── core：Lifecycle ────────────────────────────────────
  /** 頁面可見性改變（切分頁、縮小視窗）。 */
  'lifecycle:visibility': { hidden: boolean };
  /** iframe 取得／失去焦點。 */
  'lifecycle:focus': { focused: boolean };

  // ── input（M1-03）────────────────────────────────────
  /** 滑鼠鎖定狀態改變或鎖定失敗（error 有值）。raw：是否為原始輸入（unadjustedMovement）。 */
  'input:pointerlock': { locked: boolean; raw: boolean; error?: string | undefined };
  /** 按鍵綁定變更（已存檔）。 */
  'input:bindings': Record<string, never>;

  // ── physics（M1-04）──────────────────────────────────
  /** 物理世界重建（換關卡）；舊的 Collider 與 handle 全部失效。 */
  'physics:reset': Record<string, never>;

  // ── world：Level（M1-04）─────────────────────────────
  /** 關卡載入完成（碰撞體與網格都已建立）。 */
  'level:loaded': { id: string; name: string };
  /** 關卡卸載（物理世界重建前）。 */
  'level:unloaded': { id: string };
  /** 追蹤對象（玩家或自由相機）進入／離開區域；event 為區域資料指定的觸發事件名稱。 */
  'level:zone': { levelId: string; zoneId: string; entered: boolean; event?: string | undefined };
  /** 追蹤對象落入 killVolume，回到檢查點。 */
  'level:respawn': { levelId: string; checkpointId: string };

  // ── player：移動（M1-05）──────────────────────────────
  // payload 物件由 PlayerController 重複使用：要保存請自行複製。
  /** 移動狀態切換（ground／air／slide／wallRun／mantle／dash／grapple）。 */
  'player:state': { from: string; to: string };
  /** 起跳（地面、土狼時間或滑鏟中）。 */
  'player:jump': { fromState: string; coyote: boolean };
  /** 落地；impactSpeed 為落地前的下落速度（m/s，正值）。 */
  'player:land': { impactSpeed: number; surface: string };
  /** 開始滑鏟；boosted 表示這次有推進（不在冷卻中）。 */
  'player:slideStart': { speed: number; boosted: boolean };
  /** 結束滑鏟。 */
  'player:slideEnd': { speed: number };
  /** 姿勢改變（蹲下或起身）。 */
  'player:crouch': { crouched: boolean };
  /** 腳步（地面移動每走 footstepStride 公尺一次）；surface 為腳下表面材質。 */
  'player:footstep': { surface: string; speed: number };
  /** 落入 killVolume 後回到檢查點（速度歸零）；pos 為重生的腳底位置。 */
  'player:respawn': { pos: { x: number; y: number; z: number } };

  // ── player：跑牆、蹬牆跳、攀爬（M1-06）─────────────────
  /** 開始跑牆；side 為牆在玩家（行進方向）的哪一側，normal 為牆面法線（水平、朝牆外）。 */
  'player:wallRunStart': { side: 'left' | 'right'; normal: { x: number; y: number; z: number } };
  /**
   * 結束跑牆；reason：jump（蹬牆跳）、released（放開前進）、wallEnded（偵測不到牆）、slow（速度太低）、
   * crouch（按蹲）、timeout（超過最長時間）、landed（著地）、mantle（轉為攀爬）、other（其他狀態打斷）。
   */
  'player:wallRunEnd': { reason: string; duration: number };
  /** 蹬牆跳；normal 為蹬離的牆面法線，grace 表示是在離牆後的寬限時間內起跳。 */
  'player:wallJump': { normal: { x: number; y: number; z: number }; speed: number; grace: boolean };
  /** 開始攀爬；height 為邊緣高度（腳底以上，m），duration 為動作時間（武器短暫放低用）。 */
  'player:mantle': { height: number; duration: number; fromState: string };
  /** 空中能力重置（M1-07 的二段跳次數；重生時另外補滿燃料、Dash 充能並清除抓鉤冷卻）：著地、開始跑牆、抓鉤附著、重生。 */
  'player:airReset': { reason: 'land' | 'wallRun' | 'grapple' | 'respawn' | 'launch' };

  // ── player：二段跳、噴射、Dash、抓鉤（M1-07）───────────
  // HUD（M1-14）、音效（M1-13）、鏡頭（M1-08）使用；唯讀狀態見 player.abilities.state。
  /** 二段跳；remaining 為剩餘空中跳躍次數。 */
  'player:doubleJump': { speed: number; remaining: number };
  /** 噴射開始；fuel 為剩餘燃料（s）。 */
  'player:jetStart': { fuel: number };
  /** 噴射停止；reason：released（放開跳）、empty（燃料耗盡）、landed（著地）、state（離開空中狀態）、disabled。 */
  'player:jetStop': { fuel: number; reason: string };
  /** Dash；dir 為水平單位方向，charges 為使用後剩餘的充能。 */
  'player:dash': { dir: { x: number; y: number; z: number }; fromState: string; charges: number };
  /** 發射鉤爪；origin 為相機位置，dir 為視線方向（單位向量）。 */
  'player:grappleFire': { origin: { x: number; y: number; z: number }; dir: { x: number; y: number; z: number } };
  /** 鉤爪附著；distance 為發射點到錨點的距離（m）。 */
  'player:grappleAttach': {
    point: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
    distance: number;
  };
  /** 脫鉤；reason：close（距離夠近）、passed（越過錨點）、input（放開／再按）、jump、timeout、disabled、other。 */
  'player:grappleRelease': { reason: string; duration: number };
  /** 鉤爪落空：range（超出射程）、surface（打到不可勾的表面）、cancel（飛行中放開）；point 為鉤爪停下的位置。 */
  'player:grappleMiss': { reason: string; point: { x: number; y: number; z: number } };
  /** 準星輔助：視線上射程內是否有可勾的表面（改變時發出）；distance 為命中距離（沒有時為 0）。 */
  'player:grappleAim': { available: boolean; distance: number };
  /** 能力恢復可用：Dash 回充一格、抓鉤冷卻結束、噴射燃料回滿。 */
  'player:abilityReady': { ability: 'dash' | 'grapple' | 'jet'; charges: number };

  // ── weapons：武器（M1-10）──────────────────────────────
  // viewmodel／特效／準星（M1-11）、靶標（M1-12）、音效（M1-13）、HUD（M1-14）使用；唯讀狀態見 weapons.state。
  // payload 物件重複使用（同一步可能發好幾次，例如全自動補發、霰彈每顆彈丸）：要保存請自行複製。
  /**
   * 開火（每發一次，霰彈的所有彈丸算一發）。origin 為射擊起點（眼睛），dir 為中心方向（含後座偏移與整體散布）；
   * spread 為這一發的散布半角（度）；recoil 為這一發加上的後座（度，視角慣例：pitch 往上、yaw 往左為正）。
   */
  'weapon:fire': {
    weaponId: string;
    slot: number;
    shotId: number;
    time: number;
    origin: { x: number; y: number; z: number };
    dir: { x: number; y: number; z: number };
    pellets: number;
    ammo: number;
    mag: number;
    spread: number;
    ads: number;
    mode: string;
    firstShot: boolean;
    recoilPitch: number;
    recoilYaw: number;
  };
  /** hitscan 每顆彈丸一次（曳光、彈孔）：end 為終點；hitWorld 時 normal／surface 為命中的牆面；targets 為命中的目標數。 */
  'weapon:hitscan': {
    shotId: number;
    weaponId: string;
    pellet: number;
    origin: { x: number; y: number; z: number };
    end: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
    hitWorld: boolean;
    surface: string | null;
    /** 命中的關卡材質 ID（只給命中外觀用；沒有時為 null 或省略）。 */
    material?: string | null;
    targets: number;
  };
  /** 沒打到任何東西的子彈打在牆外的背景上（M7-15：Boss 的神軀；只有外觀，不造成傷害）。 */
  'weapon:backdrop': { weaponId: string; point: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number } };
  /** 扣扳機但彈匣是空的（沒有自動換彈時；音效「喀」）。 */
  'weapon:dryFire': { weaponId: string; slot: number };
  /** 開始換彈；kind：tactical（還有彈）、empty（空倉）、shell（逐發裝填）；duration 為預計時間（s）。 */
  'weapon:reloadStart': { weaponId: string; slot: number; kind: string; duration: number; ammo: number; time: number };
  /** 逐發裝填：一發入膛。 */
  'weapon:reloadShell': { weaponId: string; slot: number; ammo: number; time: number };
  /**
   * 換彈結束：completed（動作做完）或被取消（reason：swap、sprint、fire、melee、other）；refilled 表示彈匣已補（或已入膛至少一發）。
   */
  'weapon:reloadEnd': {
    weaponId: string;
    slot: number;
    completed: boolean;
    refilled: boolean;
    reason: string;
    ammo: number;
    /** 結束的模擬時間（s；M1-11 viewmodel 的換彈姿勢淡出從這裡起算）。reloadStart／reloadShell 的 time 同為模擬時間。 */
    time: number;
  };
  /**
   * 切換武器：phase 'out'（開始收槍，duration = 收槍 + 掏槍總時間）、'in'（換成新槍、開始掏槍）、'done'（可以射擊）。
   * slot 為 0..4。
   */
  'weapon:swap': {
    phase: 'out' | 'in' | 'done';
    fromId: string;
    toId: string;
    fromSlot: number;
    toSlot: number;
    duration: number;
  };
  /** 開鏡目標改變（active：開始開鏡／開始退出）；forced 表示被 Dash、攀爬、切槍、近戰強制退出。 */
  'weapon:ads': { weaponId: string; active: boolean; forced: boolean };
  /** 近戰：start（出手；lunge 表示有目標並突進）、hit（命中，damage 為傷害）、miss（沒打到）。 */
  'weapon:melee': { phase: 'start' | 'hit' | 'miss'; lunge: boolean; damage: number };
  /** 投射物生成、命中、逾時（音效與特效；外觀讀 ballistics.projectiles）。 */
  'weapon:projectile': {
    phase: 'spawn' | 'impact' | 'expire';
    id: number;
    shotId: number;
    weaponId: string;
    position: { x: number; y: number; z: number };
    velocity: { x: number; y: number; z: number };
  };
  /** 跳彈（M2-02 詞綴）：從 from 跳到 to 的目標（特效）。 */
  'weapon:ricochet': { weaponId: string; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } };
  /** 爆炸（投射物命中）：targets 為受到範圍傷害的目標數，selfKnockback 為玩家受到的擊退速度（m/s；0 = 不在範圍內）。 */
  'weapon:explosion': {
    shotId: number;
    weaponId: string;
    point: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
    radius: number;
    targets: number;
    selfKnockback: number;
  };

  // ── combat：傷害（M1-10 發出，M1-12 受擊回饋）───────────
  /**
   * 每一筆傷害（每顆彈丸、每次範圍傷害、每次近戰；M1-12 起也包含打在玩家身上的傷害，target 為 PlayerHealth、
   * source 為攻擊者 id）；欄位見 combat/Damage.ts 的 DamageInfo。
   */
  'combat:damage': DamageInfo;
  /**
   * 命中確認（M1-12）：玩家這一步造成的傷害彙總（每個固定步最多一次；霰彈 10 顆彈丸只發一次）。
   * kind 為最高優先的結果（kill > crit > hit）；命中標記（ui/HitMarker）與 M1-13 命中音效使用。
   */
  'combat:hit': { kind: 'hit' | 'crit' | 'kill'; hits: number; crits: number; kills: number; amount: number; weaponId: string };

  // ── player：生命與護盾（M1-12）──────────────────────────
  // HUD（M1-14）、音效（M1-13）、鏡頭與受擊回饋使用；唯讀狀態見 PlayerHealth.state。payload 物件重複使用。
  /**
   * 玩家受到傷害。amount 為這一筆的傷害量（blocked 時為原始傷害、實際未扣血），shieldDamage／healthDamage 為實際扣掉的量；
   * dir 為傷害行進方向（攻擊者 → 玩家），sourcePos 為攻擊者位置（受擊方向指示用）；shieldBroken 表示這一筆把護盾打到 0。
   */
  'player:damaged': {
    amount: number;
    shieldDamage: number;
    healthDamage: number;
    shield: number;
    health: number;
    shieldBroken: boolean;
    blocked: boolean;
    dir: { x: number; y: number; z: number };
    sourcePos: { x: number; y: number; z: number };
    source: string;
    weaponId: string;
  };
  /** 玩家死亡（開始淡出；deathFadeTime 後重生）。 */
  'player:died': { source: string; weaponId: string; deaths: number };
  /** 死亡後重生完成（已傳送到出生點、護盾與生命回滿）。 */
  'player:revived': { deaths: number };
  /** 護盾開始回充（受傷後 shieldRegenDelay 秒）或回滿。 */
  'player:shield': { phase: 'recharge' | 'full'; shield: number };

  // ── combat：靶標與敵方投射物（M1-12；M3 的敵人沿用）──────
  /** 靶標或敵人被擊殺；kind：dummy（靜態假人）、mover（移動靶）、drone（訓練無人機）。point 為目標中心。 */
  'target:killed': { id: string; kind: string; point: { x: number; y: number; z: number }; weaponId: string; isCrit: boolean };
  /** 靶標重置（假人站起、無人機重生）。 */
  'target:reset': { id: string; kind: string };
  /** 敵方開火（無人機能量球；M3 的敵人沿用）：position 為發射點，dir 為單位方向。 */
  'enemy:fire': {
    source: string;
    /** 武器 id（M3-02：`${敵人 id}:${攻擊 id}`）與開火音效 id（空字串 = enemy.fire）。 */
    weaponId: string;
    sound: string;
    position: { x: number; y: number; z: number };
    dir: { x: number; y: number; z: number };
    speed: number;
  };
  /** 敵方投射物結束：impact（打到世界）、hitPlayer（打到玩家）、expire（逾時）。 */
  'enemy:projectile': {
    phase: 'impact' | 'hitPlayer' | 'expire';
    id: number;
    source: string;
    position: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
  };

  /** 目標的防禦層被打穿（M2-02：護盾或裝甲歸零）；point 為目標中心。 */
  'target:layerBroken': { id: string; layer: DefenseLayer; point: { x: number; y: number; z: number } };

  // ── ai：敵人（M3-01；M3-02 的敵人、M3-03 的導演沿用）。payload 物件重複使用。──
  /** 敵人生成：defId 為 EnemyDef.id。 */
  'enemy:spawned': { id: string; defId: string; position: { x: number; y: number; z: number } };
  /**
   * 敵人被擊毀（另外也會發 `target:killed`，kind 為 'enemy'，讓擊殺音效、模組詞綴與統計沿用）；point 為中心。
   * loot 為 EnemyDef.loot（掉落來源；null = 不掉落）。
   */
  'enemy:killed': {
    id: string;
    defId: string;
    point: { x: number; y: number; z: number };
    weaponId: string;
    isCrit: boolean;
    loot: string | null;
    /** M3-02：被玩家擊毀（false = 自爆、砲台到期或主人被擊毀而停機；不發 `target:killed`、不掉落）。 */
    byPlayer: boolean;
  };
  /** 敵人移除（屍體消失、清除、超出上限）。 */
  'enemy:removed': { id: string; defId: string };
  /** 決策狀態改變（除錯與 M3-03 導演）：from／to 為 Brain 的狀態 id（calm.patrol、combat.engage…）。 */
  'enemy:state': { id: string; defId: string; from: string; to: string };
  /** 敵人確認玩家（警報）；shared = 由同伴警報分享而來。 */
  'enemy:alert': { id: string; defId: string; position: { x: number; y: number; z: number }; shared: boolean };
  /**
   * 攻擊預警：start（開始預警，duration 為預警時間）、lock（雷射停止追蹤）、release（出手）、cancel（死亡、凍結、失去目標而中止）。
   * kind：charge（蓄力光）、ground（地面範圍標記，radius 為半徑）、laser（雷射瞄準線）。position 為預警中心（槍口或地面中心）。
   */
  'enemy:telegraph': {
    id: string;
    attackId: string;
    kind: 'charge' | 'ground' | 'laser';
    phase: 'start' | 'lock' | 'release' | 'cancel';
    position: { x: number; y: number; z: number };
    duration: number;
    radius: number;
    /** 預警開始的音效 id（M3-02；空字串 = 依種類的預設）。 */
    sound: string;
  };
  /** 範圍重擊落地（特效、鏡頭震動）：radius 為半徑，hitPlayer 表示打到玩家。 */
  'enemy:slam': { id: string; attackId: string; position: { x: number; y: number; z: number }; radius: number; hitPlayer: boolean };
  /**
   * 拋射物（M3-02，手雷與火箭）：launch（發射，position 為發射點）、detonate（爆炸，position 為落點）。
   * landing 為落點（發射時就決定，地面標記的位置）；radius 為爆炸半徑；hitPlayer 表示爆炸打到玩家。
   */
  'enemy:ordnance': {
    id: number;
    source: string;
    weaponId: string;
    phase: 'launch' | 'detonate';
    position: { x: number; y: number; z: number };
    landing: { x: number; y: number; z: number };
    radius: number;
    hitPlayer: boolean;
  };
  /** 跳撲（M3-02）：jump（起跳，position 為起點、target 為落點）。落地的範圍傷害另發 `enemy:slam`。 */
  'enemy:leap': { id: string; defId: string; position: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } };
  /** 俯衝（M3-02）：start（開始衝刺）、hit（撞到玩家，含閃避）。 */
  'enemy:dive': { id: string; defId: string; phase: 'start' | 'hit'; position: { x: number; y: number; z: number } };
  /** 支援能力（M3-02，織網者）：ward（替 count 個同伴加護盾）、deploy（部署砲台）。position 為施放者位置。 */
  'enemy:ability': { id: string; defId: string; kind: 'ward' | 'deploy'; position: { x: number; y: number; z: number }; count: number };
  /** 正面能量盾擋下一次傷害（M3-02，堡壘）：point 為命中點、normal 朝向攻擊者。 */
  'enemy:blocked': { id: string; point: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number } };
  /** 玩家以 Dash 無敵躲過一次敵方攻擊（M3-01）。 */
  'player:dodged': { source: string; weaponId: string };

  // ── 精英與遭遇戰（M3-03）。payload 物件重複使用。──────────
  /** 精英生成：affixes 為詞綴 id（elites/EliteAffixes.ts）。 */
  'elite:spawned': { id: string; defId: string; affixes: readonly string[]; position: { x: number; y: number; z: number } };
  /**
   * 精英的詞綴效果：reflect（warn 展開前預警、start 展開、end 收起）、berserk（start 狂暴）、blink（warn 選好落點、start 傳送完成，
   * position 為落點）、volatile（warn 死亡爆炸的標記出現，position 為落點）、split（start 分裂）、emp（start 玩家被電磁脈衝命中）。
   */
  'elite:affix': {
    id: string;
    defId: string;
    kind: 'reflect' | 'berserk' | 'blink' | 'volatile' | 'split' | 'emp';
    phase: 'warn' | 'start' | 'end';
    position: { x: number; y: number; z: number };
  };
  /** 玩家被精英的電磁脈衝命中：duration 秒內 Dash 停止回充（重複命中會延長）。 */
  'player:emp': { duration: number; source: string };
  /** 遭遇戰開始（encounters/）：difficulty 為難度階級，waves 為波數，enemies 為預算分配後的敵人總數。 */
  'encounter:start': { id: string; name: string; difficulty: number; waves: number; enemies: number; seed: number };
  /** 一波開始（index 從 0 起算）：count 為這波的敵人數。 */
  'encounter:wave': { id: string; index: number; total: number; count: number };
  /**
   * 生成預警：warp（傳送閃光）／pod（空投艙），duration 秒後在 position 生成 defId（elite 表示是精英）。
   * 生成時發 encounter:spawn。
   */
  'encounter:spawnWarn': { method: 'warp' | 'pod'; defId: string; elite: boolean; duration: number; position: { x: number; y: number; z: number } };
  'encounter:spawn': { method: 'warp' | 'pod'; enemyId: string; defId: string; elite: boolean; position: { x: number; y: number; z: number } };
  /** 導演的節奏階段：build（增壓）、peak（高峰）、relax（喘息）。 */
  'encounter:phase': { id: string; phase: 'build' | 'peak' | 'relax' };
  /**
   * 戰鬥強度（M5-06 的音樂使用；遭遇戰進行中每 0.25 s 一次，結束時發一次 0）：intensity 0..1，
   * pressure 為場上敵人的威脅值總和，cap 為壓力上限，phase 為導演的節奏階段（沒有遭遇戰時 'idle'）。
   */
  'encounter:intensity': { intensity: number; pressure: number; cap: number; phase: 'idle' | 'build' | 'peak' | 'relax' };
  /** 遭遇戰結束：cleared（全部擊毀，發放獎勵）或 stopped（手動停止、離開關卡、重新開始）。time 為經過秒數。 */
  'encounter:end': { id: string; result: 'cleared' | 'stopped'; time: number; kills: number; elites: number };

  // ── boss：Boss 戰（M3-04；BossSystem 發出，HUD、特效、音效使用）。payload 物件重複使用。──
  /** 開始（開場演出）：difficulty 為難度階級，attempt 為第幾次挑戰（存檔累計）。 */
  'boss:start': { id: string; name: string; difficulty: number; attempt: number };
  /**
   * 階段：stage = 'transition'（門檻打光，進入轉換演出，Boss 無敵）或 'start'（階段開始）。
   * phase 為階段索引（0 起算），position 為機體中心。
   */
  'boss:phase': { id: string; phase: number; name: string; stage: 'transition' | 'start'; position: { x: number; y: number; z: number } };
  /** 攻擊：warn（預警開始）、fire（出手：雷射牆開始旋轉、電弧通電、飛彈／能量彈發射、護衛生成）、end（結束）。 */
  'boss:attack': { id: string; attack: string; kind: string; stage: 'warn' | 'fire' | 'end'; position: { x: number; y: number; z: number } };
  /** 晶核循環（第三階段）：opening（開啟預警）、open（暴露）、closing、closed。 */
  'boss:core': { id: string; state: 'closed' | 'opening' | 'open' | 'closing'; position: { x: number; y: number; z: number } };
  /** 狂暴。 */
  'boss:enrage': { id: string; position: { x: number; y: number; z: number } };
  /** 追蹤飛彈發射與爆炸（hitPlayer = 玩家在爆炸範圍內）。 */
  'boss:missile': { id: string; stage: 'launch' | 'blast'; position: { x: number; y: number; z: number }; radius: number; hitPlayer: boolean };
  /** 擊毀（開始死亡演出）。time 為戰鬥經過秒數。 */
  'boss:defeated': { id: string; time: number; position: { x: number; y: number; z: number } };
  /**
   * 結束：victory（死亡演出結束、掉落）、failed（玩家死亡）、stopped（放棄、離開、重新開始）。
   * phase 為結束時的階段索引；best 為這次是否刷新最佳時間（只有 victory）。
   */
  'boss:end': { id: string; result: 'victory' | 'failed' | 'stopped'; time: number; difficulty: number; phase: number; best: boolean };
  /** 入口能量屏障關閉（戰鬥中）或打開。 */
  'boss:barrier': { closed: boolean };

  // ── progression：等級與技能（M5-01；payload 物件重複使用）──
  /** 獲得經驗：amount 為這次獲得量，source 為來源（擊殺、階段目標、任務結算、其他）。 */
  'progress:xp': { amount: number; source: 'kill' | 'objective' | 'mission' | 'other' };
  /** 升級（一次升多級只發一次）：from → to，points 為目前可用的技能點。 */
  'progress:levelUp': { from: number; to: number; points: number };
  /** 技能配置改變：buy（配點）、respec（重置）、load（讀檔）；id 為節點（重置、讀檔為空字串）。 */
  'progress:skills': { reason: 'buy' | 'respec' | 'load'; id: string; points: number };

  // ── combat：狀態效果（M2-02；StatusEffects 發出，特效與音效使用）。payload 物件重複使用。──
  /**
   * 套用狀態：burn／corrode（stacks 為層數）、chill（stacks 為寒氣百分比）、freeze（凍結）、shock（電擊）、mark（弱點標記）。
   * element 為觸發的元素（標記為 null）；point 為目標中心。
   */
  'status:applied': { targetId: string; type: StatusType; stacks: number; element: ElementId | null; point: { x: number; y: number; z: number } };
  /** 狀態結束：burn／corrode 燒完、chill 消退、freeze 解凍、mark 到期（目標死亡時一併結束）。 */
  'status:ended': { targetId: string; type: StatusType; point: { x: number; y: number; z: number } };
  /** 電弧連鎖跳到一個目標：from 為上一個目標（或命中點），to 為這個目標中心。 */
  'status:arc': { targetId: string; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number } };

  // ── loot：掉落、拾取與互動（M2-03）────────────────────────
  /** 掉落物出現：kind 為 weapon／ammo／credits／orb；rarity 只有武器有；source 為掉落來源（enemy／elite／boss／chest／drop…）。 */
  'loot:drop': { kind: LootKind; rarity: string | null; source: string; position: { x: number; y: number; z: number } };
  /** 掉落物落地靜止（respawned = 掉出地圖或卡進牆內後移回安全位置）。 */
  'loot:settle': { kind: LootKind; rarity: string | null; respawned: boolean; position: { x: number; y: number; z: number } };
  /** 拾取：武器（equipped = 長按直接裝備）、彈藥（pool）、晶幣與修復球（amount 為實際加入的量）。 */
  'loot:pickup': { kind: LootKind; rarity: string | null; name: string; amount: number; equipped: boolean; pool: string | null };
  /** 無法拾取（背包已滿）。 */
  'loot:denied': { reason: 'backpackFull' };
  /** 互動（InteractionSystem）：hold = 長按完成。 */
  'interact:use': { kind: string; hold: boolean };
  /** 寶箱打開（訓練場的測試寶箱；M4 的寶箱沿用）。 */
  'chest:open': { id: string; position: { x: number; y: number; z: number } };
  // ── gear：裝備模組（M2-06）─────────────────────────────────
  /** 模組詞綴的事件效果觸發（破盾震波、破盾加速、脫鉤震波、鉤擊…；id 為 perk id）。 */
  'gear:perk': { id: string };
  /** 模組欄的模組改變（裝備、卸下、讀檔）：uid 為 null 表示空欄。 */
  'gear:equip': { slot: string; uid: string | null; name: string };
  // ── combat：手雷與超載（M5-02）。payload 物件重複使用。──
  /**
   * 手雷：throw（投出；extra = 詞綴多投出的一枚）、bounce（反彈）、stick（黏住）、field（奇點展開）、detonate（引爆）。
   */
  'player:grenade': {
    phase: 'throw' | 'bounce' | 'stick' | 'field' | 'detonate';
    type: string;
    extra: boolean;
    position: { x: number; y: number; z: number };
    radius: number;
  };
  /** 手雷充能回滿一枚。 */
  'player:grenadeReady': { charges: number; max: number };
  /**
   * 超載：ready（充能滿）、start、shell（軌道打擊的一發，position 為落點）、end（natural：時間到）、denied（按了但不能用）。
   */
  'player:overdrive': {
    phase: 'ready' | 'start' | 'shell' | 'end' | 'denied';
    type: string;
    natural: boolean;
    reason: 'charge' | 'target' | '';
    position: { x: number; y: number; z: number };
  };
  // ── tools：計時賽（M1-15；M5-05 排行榜接 course:finish）────
  /** 進入起點門、開始計時。 */
  'course:start': { courseId: string };
  /** 通過中間檢查點：index 為第幾個（1 起算），time 為累計時間，delta 為與最佳的差（沒有最佳時為 null）。 */
  'course:split': { courseId: string; index: number; gateId: string; time: number; delta: number | null };
  /** 完成：成績格式見 tools/TimeTrial.ts 的 TimeTrialResult（replay、standard 供排行榜判斷是否收錄）。 */
  'course:finish': TimeTrialResult;
  /** 重來（restartCourse，預設 T）：玩家回到路線起點、計時歸零。 */
  'course:reset': { courseId: string };

  // ── debug ──────────────────────────────────────────────
  /** 調參面板開啟或關閉。 */
  'debug:panel': { open: boolean };
}

export type GameEventName = keyof GameEvents;
