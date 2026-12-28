// 敵人外觀（M3-01；M3-02 擴充；M7-14 改成守陵者）：程序生成。
//
// 每種敵人三級細節（warden/WardenMesh.ts），一級一個 InstancedMesh、全部共用一個受光材質（warden/WardenShader.ts）：
// 骨頭與狀態寫在一張浮點貼圖，每隻敵人一列，頂點著色器自己取。所以一種敵人最多 3 個 draw call（加盾 4 個），
// 眼縫、縫隙、弱點是同一個材質裡的發光，不再是分開的網格。
//
// 程序動畫：腿（legL／legR 雙足；legFL／legFR／legBL／legBR 四足對角步態）依移動距離擺動、上半身（bob）起伏、旋轉環（spin）、
// 履帶輪（wheel）、翅膀拍動（flapL／flapR）、冠與背鰭（crown，發現玩家時展開）、手臂（armL／armR，蓄力時抬起）；
// 飛行敵人浮動並依速度前傾；預警跳撲與重擊時身體下蹲；受擊時抖動。超過 AI_CONFIG.animLodDistance 的敵人只畫靜態姿勢。
// 細節切換用 0.2 s 的抖動淡入。布在頂點著色器依速度擺動，低、中畫質不畫（drawRange 截掉）。
//
// 狀態外觀（都不影響判定與時間）：發現玩家時眼縫張開、蓄力時縫隙往武器集中、受擊時掉外甲片（每隻最多 3 片）、低血量時眼縫閃爍與布燒焦、
// 死亡時面具裂成兩半、機體散成骨頭各自落地，2.5 s 內抖動消失。外觀用自己的亂數，不碰遊戲的亂數。
// M7-17：護盾層是包住敵人的六角格外殼（和織網者的護盾同一個網格與材質）：平常幾乎看不見，被打時從命中點盪開，快破時大片熄滅。
// 裝甲快破時甲片鬆開翹起，破的時候全部爆落。燃燒、腐蝕、霜、凍結與跳電畫在機體表面（warden/WardenShader.ts 的狀態段）。
// 死亡依死因（deathCause.ts）分七種：骨頭的動作在 startCorpse／stepCorpses，表面的變化在著色器，火與碎片由 onShatter 交給 fx/CombatFx.ts。
// M3-02：正面能量盾（shield 材質，半透明；盾放下時收進門縫、擋下傷害時閃亮）、織網者護盾泡泡（fresnel，一個 draw call）。
// 著色器預熱：warmupPose() 在載入時每個網格放一個實例（main 在 runWarmup 前呼叫，之後 endWarmup()），
// 第一次生成敵人時不會再編譯著色器（含陰影深度）。
import * as THREE from 'three';
import type { AffixSlots, EnemyDef, Vec3T } from '@/ai/EnemyDef';
import type { Enemy } from '@/ai/Enemy';
import { type DeathCause, type DeathStyle } from '@/ai/deathCause';
import { FlyingLocomotion } from '@/ai/locomotion';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import { TelegraphVisuals } from '@/ai/Telegraphs';
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { Vec3Like } from '@/physics/Physics';
import { STATUS_CONFIG, type TargetStatus } from '@/combat/StatusEffects';
import type { DefenseLayer, ElementId } from '@/combat/Damage';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import { DESCEND_HEIGHT } from '@/fx/recipes/wardens';
import { Rng } from '@/core/Rng';
import { BONE_COUNT, WARDEN_BONES, WARDEN_MAT, buildWarden, pivotOf, wardenBufferGeometry, type WardenGeometry, type WardenLevel } from '@/ai/warden/WardenMesh';
import { DEATH_LOOK, WardenRows, updateWardenUniforms, wardenDepthMaterial } from '@/ai/warden/WardenShader';

/** 材質庫提供的全域發光倍率（亮度校正時設為 0）。 */
export interface GlowProvider {
  readonly glowScale?: number;
}

export interface EnemyVisualStyle {
  roughness: number;
  metalness: number;
  /** 發光與弱點的最低強度（實際強度 = max(這個值, 定標強度)，亮度至少 GLOW_TARGET）。 */
  glowIntensity: number;
  weakIntensity: number;
  flashColor: number;
  /** 走路步幅（m／週期，乘上身高 / 1.85）與腿擺角度（度）。 */
  strideLength: number;
  legSwingDeg: number;
  bobHeight: number;
  spinSpeed: number;
  /** 飛行前傾（度，滿速時）。 */
  flyLeanDeg: number;
  /** 翅膀拍動頻率（Hz）與角度（度）。 */
  flapHz: number;
  flapDeg: number;
  /** 預警跳撲與重擊時的下蹲（× 身高）。 */
  windupCrouch: number;
  /** 預警時發光部位的亮度增加（倍率 1 + 這個值 × 進度）。 */
  windupGlow: number;
  /** 受擊抖動幅度（m，乘上命中閃光）。 */
  hitShake: number;
  /** 正面能量盾：不透明度、擋下時的閃亮倍率。 */
  shieldOpacity: number;
  shieldFlash: number;
  /** 護盾泡泡與護盾層外殼：不透明度、大小倍率。 */
  bubbleOpacity: number;
  bubbleScale: number;
  /** 護盾層外殼（M7-17）：平常的邊緣、受擊漣漪的亮度，低於多少比例開始熄滅。 */
  shellIdle: number;
  shellHit: number;
  shellLow: number;
  /** 裝甲低於多少比例時甲片鬆動；破裂時甲片飛出的速度（m/s）與壽命（s）。 */
  looseArmor: number;
  burstSpeed: number;
  burstLife: number;
  /** 元素狀態在表面出現的速度與各元素褪去的速度（/s；焦黑留 2 s、蝕孔 4 s、霜 3 s）。 */
  statusIn: number;
  burnOut: number;
  corrodeOut: number;
  chillOut: number;
  zapOut: number;
  /** 發現玩家時眼縫張開的時間（s）、冠與背鰭展開的時間（s）。 */
  eyeOpenTime: number;
  crownTime: number;
  /** 巡邏時低頭（度）、手臂垂下（度）。 */
  headBowDeg: number;
  armDroopDeg: number;
  /** 受擊掉甲片：每掉一片需要的機體傷害（× 最大機體）、每隻最多幾片、外甲震動幅度（m）。 */
  shedDamage: number;
  shedMax: number;
  plateShake: number;
  /** 低於多少機體比例算低血量。 */
  lowHealth: number;
  /** 細節切換的淡入時間（s）。 */
  lodFade: number;
  /** 死亡：散開速度（m/s）、開始消失與完全消失的時間（s）；corpseRest = 開始消失後剩下的不透明度（擋不住準星）。 */
  collapseSpeed: number;
  corpseRest: number;
  /** 死亡時散開的力道倍率（減少動態時調低）。 */
  deathForce: number;
  corpseFadeAt: number;
  corpseLife: number;
  /** 碎石：數量（基礎 + 每公尺身高）、發光碎塊數、壽命（s）、爆開速度（m/s）、重力、彈性。 */
  debrisBase: number;
  debrisPerMeter: number;
  debrisGlow: number;
  debrisLife: number;
  debrisSpeed: number;
  debrisGravity: number;
  debrisBounce: number;
}

export const ENEMY_VISUAL_STYLE: EnemyVisualStyle = {
  roughness: 1,
  metalness: 1,
  glowIntensity: 2.4,
  weakIntensity: 2.6,
  flashColor: 0xfff0a0,
  strideLength: 1.7,
  legSwingDeg: 28,
  bobHeight: 0.05,
  spinSpeed: 4,
  flyLeanDeg: 14,
  flapHz: 16,
  flapDeg: 28,
  windupCrouch: 0.07,
  windupGlow: 0.9,
  hitShake: 0.05,
  shieldOpacity: 0.5,
  shieldFlash: 2.5,
  bubbleOpacity: 0.55,
  bubbleScale: 1,
  shellIdle: 0.3,
  shellHit: 1.5,
  shellLow: 0.25,
  looseArmor: 0.25,
  burstSpeed: 4.6,
  burstLife: 2,
  statusIn: 5,
  burnOut: 0.5,
  corrodeOut: 0.25,
  chillOut: 0.33,
  zapOut: 1.2,
  eyeOpenTime: 0.2,
  crownTime: 0.35,
  headBowDeg: 12,
  armDroopDeg: 9,
  shedDamage: 0.16,
  shedMax: 3,
  plateShake: 0.018,
  lowHealth: 0.3,
  lodFade: 0.2,
  collapseSpeed: 2.2,
  corpseRest: 0.33,
  deathForce: 1,
  corpseFadeAt: 0.28,
  corpseLife: 0.88,
  debrisBase: 5,
  debrisPerMeter: 4,
  debrisGlow: 2,
  debrisLife: 0.7,
  debrisSpeed: 4.2,
  debrisGravity: 16,
  debrisBounce: 0.35,
};

export const ENEMY_VISUAL_PANEL: ConfigSchema<EnemyVisualStyle> = {
  legSwingDeg: { label: '腿擺角度°', min: 0, max: 60, step: 1 },
  strideLength: { label: '步幅 m', min: 0.3, max: 4, step: 0.05 },
  flapHz: { label: '翅膀拍動 Hz', min: 0, max: 40, step: 0.5 },
  flapDeg: { label: '翅膀角度°', min: 0, max: 60, step: 1 },
  windupCrouch: { label: '預警下蹲（× 身高）', min: 0, max: 0.3, step: 0.005 },
  windupGlow: { label: '預警發光增加', min: 0, max: 3, step: 0.05 },
  hitShake: { label: '受擊抖動 m', min: 0, max: 0.3, step: 0.005 },
  shieldOpacity: { label: '能量盾不透明度', min: 0, max: 1, step: 0.01 },
  shieldFlash: { label: '能量盾擋下閃亮', min: 0, max: 6, step: 0.1 },
  bubbleOpacity: { label: '護盾泡泡不透明度', min: 0, max: 1, step: 0.01 },
  bubbleScale: { label: '護盾泡泡大小', min: 0.5, max: 2, step: 0.05 },
  shellIdle: { label: '護盾殼・平常', min: 0, max: 2, step: 0.05 },
  shellHit: { label: '護盾殼・受擊', min: 0, max: 4, step: 0.05 },
  shellLow: { label: '護盾殼・開始熄滅的比例', min: 0, max: 1, step: 0.05 },
  looseArmor: { label: '甲片鬆動的比例', min: 0, max: 1, step: 0.05 },
  burstSpeed: { label: '裝甲爆落 m/s', min: 0, max: 15, step: 0.1 },
  burstLife: { label: '裝甲碎片壽命 s', min: 0.2, max: 5, step: 0.1 },
  headBowDeg: { label: '巡邏低頭°', min: 0, max: 40, step: 1 },
  armDroopDeg: { label: '巡邏垂手°', min: 0, max: 60, step: 1 },
  shedDamage: { label: '掉甲片的傷害（× 機體）', min: 0.02, max: 1, step: 0.01 },
  shedMax: { label: '最多掉幾片', min: 0, max: 8, step: 1 },
  plateShake: { label: '外甲震動 m', min: 0, max: 0.1, step: 0.001 },
  lowHealth: { label: '低血量比例', min: 0, max: 1, step: 0.05 },
  collapseSpeed: { label: '倒塌散開 m/s', min: 0, max: 8, step: 0.1 },
  corpseFadeAt: { label: '殘骸開始消失 s', min: 0.2, max: 5, step: 0.1 },
  corpseRest: { label: '殘骸不透明度', min: 0, max: 1, step: 0.01 },
  deathForce: { label: '散開的力道', min: 0, max: 3, step: 0.05 },
  corpseLife: { label: '殘骸壽命 s', min: 0.5, max: 6, step: 0.1 },
  debrisBase: { label: '碎片基礎數', min: 0, max: 30, step: 1 },
  debrisPerMeter: { label: '碎片／公尺身高', min: 0, max: 20, step: 0.5 },
  debrisGlow: { label: '發光碎片數', min: 0, max: 10, step: 1 },
  debrisLife: { label: '碎片壽命 s', min: 0.2, max: 5, step: 0.1 },
  debrisSpeed: { label: '碎片速度 m/s', min: 0, max: 20, step: 0.1 },
  debrisGravity: { label: '碎片重力', min: 0, max: 40, step: 0.5 },
  debrisBounce: { label: '碎片彈性', min: 0, max: 0.9, step: 0.01 },
};

/** 各畫質的細節與布（main 在切換畫質時呼叫 setDetail）。 */
export interface EnemyDetail {
  /** 近級用哪一級（0 極致、1 近、2 中）。 */
  readonly near: WardenLevel;
  /** 換成中級、遠級的距離（m）。 */
  readonly mid: number;
  readonly far: number;
  readonly cloth: boolean;
  /** 發光倍率：低畫質沒有 Bloom，太亮的紅與琥珀會被色調映射洗成白色，所以壓低到看得出顏色。 */
  readonly glow: number;
}
export const ENEMY_DETAIL: Readonly<Record<'low' | 'medium' | 'high' | 'ultra', EnemyDetail>> = {
  low: { near: 2, mid: 6, far: 13, cloth: false, glow: 0.2 },
  medium: { near: 1, mid: 9, far: 22, cloth: false, glow: 1 },
  high: { near: 1, mid: 14, far: 30, cloth: true, glow: 1 },
  ultra: { near: 0, mid: 14, far: 30, cloth: true, glow: 1 },
};

/** 一級細節的網格。 */
interface LevelMesh {
  readonly mesh: THREE.InstancedMesh;
  /** 狀態貼圖的列、淡入比例。 */
  readonly rows: THREE.InstancedBufferAttribute;
  count: number;
}

interface Kind {
  readonly def: EnemyDef;
  /** 近、中、遠。 */
  readonly levels: LevelMesh[];
  readonly near: WardenGeometry;
  /** 骨頭的樞紐點（xyz × 17）與有沒有部件。 */
  readonly pivots: Float32Array;
  readonly used: boolean[];
  readonly wheelRadius: number;
  readonly crownOnHead: boolean;
  readonly shield: THREE.InstancedMesh | null;
  readonly shieldAt: THREE.Vector3;
  shields: number;
  count: number;
  /** 極致的近級（第一次切到極致時才做）。 */
  ultra: THREE.BufferGeometry | null;
  readonly high: THREE.BufferGeometry;
}

/** 每隻敵人的外觀狀態（固定的池，敵人消失後回收）。 */
interface Slot {
  row: number;
  seen: number;
  eye: number;
  crown: number;
  level: number;
  prev: number;
  fade: number;
  shed: number;
  shedCount: number;
  hurt: number;
  shield: number;
  /** 剛從石像變成敵人：還沒轉到的角度與還沒褪掉的石化（很快歸零）。 */
  turn: number;
  stone: number;
  still: boolean;
  /** 元素狀態在表面的程度（平滑後）、冰殼厚度、最後一次元素命中的位置（本地座標）。 */
  burn: number;
  corrode: number;
  chill: number;
  /** 電弧命中累積的跳電（越打越密）。 */
  zap: number;
  ice: number;
  hx: number;
  hy: number;
  hz: number;
  /** 護盾殼：出現的程度、上次受擊到現在（s）與方向（本地座標）。 */
  shell: number;
  shellAge: number;
  sx: number;
  sy: number;
  sz: number;
}

/** 倒塌中的殘骸：接手死亡那一刻的列，每根骨頭各自落地。 */
interface Corpse {
  row: number;
  kind: Kind;
  age: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  floor: number;
  level: number;
  /** 死法與身高（本地座標）；hold = 骨頭在原位停幾秒才散開。 */
  style: DeathStyle;
  height: number;
  hold: number;
  seed: number;
  readonly root: THREE.Quaternion;
  /** 每根骨頭：位置 3、速度 3、四元數 4、角速度 3。 */
  readonly bones: Float32Array;
}

/** 生成中（還不能打）的石像。 */
interface Rising {
  def: EnemyDef;
  x: number;
  y: number;
  z: number;
  progress: number;
  tier: number;
  yaw: number;
}

/** 死亡碎片。 */
interface Chunk {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  ax: number;
  ay: number;
  az: number;
  wx: number;
  wy: number;
  wz: number;
  size: number;
  age: number;
  life: number;
  floor: number;
  /** 薄片（外甲）或石塊。 */
  shard: boolean;
  /** 底色（開根號後 0–255）、粗糙度、材質。 */
  r: number;
  g: number;
  b: number;
  rough: number;
  mat: number;
}

const _m = new THREE.Matrix4();
const ease = (st: Readonly<EnemyVisualStyle>, dt: number, out: number, v: number, to: number): number => approach(v, to, dt * (to > v ? st.statusIn : out));
const _spin = new THREE.Matrix4();
const _feet = { x: 0, y: 0, z: 0 };
const PLAIN_DEATH: DeathCause = { style: 'plain', over: false, dx: 0, dy: 0, dz: 0 };
const _q2 = new THREE.Quaternion();
const _tint = new THREE.Color();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const DEG = Math.PI / 180;

/** 骨頭編號。 */
const B = Object.fromEntries(WARDEN_BONES.map((n, i) => [n, i])) as Record<(typeof WARDEN_BONES)[number], number>;
/** 正腿相位（legL、legFL、legBR）與反相（legR、legFR、legBL）。 */
const LEG_SIGN: readonly number[] = WARDEN_BONES.map((n) => (n === 'legFL' || n === 'legBR' ? 1 : n === 'legFR' || n === 'legBL' ? -1 : 0));
/** 目前這隻的骨頭姿勢：四元數 4 + 位移 3（相對敵人原點）。 */
const pose = new Float64Array(BONE_COUNT * 7);
const NO_PARENT = -1;

// 護盾：圓角的外殼，六角格沿著殼面排列（繞一圈剛好整數格，沒有接縫）。
// aHit = 上次受擊的方向（本地座標）與經過的秒數；aLook = 剩餘比例、織網者的護盾（1）、出現程度、亂數。
const bubbleVertex = /* glsl */ `
attribute vec4 aHit;
attribute vec4 aLook;
varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec3 vDir;
flat varying vec4 vHit;
flat varying vec4 vLook;
void main() {
  vDir = position;
  vHit = aHit;
  vLook = aLook;
  // 由球往圓柱靠：貼著直立的身體，不是一顆大泡泡。
  vec3 p = sign( position ) * pow( max( abs( position ), vec3( 1e-4 ) ), vec3( mix( 0.72, 1.0, aLook.y ) ) );
  vec4 mv = modelViewMatrix * instanceMatrix * vec4( p, 1.0 );
  vNormalV = normalMatrix * mat3( instanceMatrix ) * normal;
  vViewDir = - mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;
const bubbleFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform vec3 uShell;  // 平常、受擊的亮度，開始熄滅的比例
varying vec3 vNormalV;
varying vec3 vViewDir;
varying vec3 vDir;
flat varying vec4 vHit;
flat varying vec4 vLook;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) + vLook.w ) * 43758.5453 ); }
vec3 hexCell( vec2 p ) {
  const vec2 s = vec2( 1.0, 1.7320508 );
  vec4 c = floor( vec4( p, p - vec2( 0.5, 1.0 ) ) / s.xyxy ) + 0.5;
  vec4 d = vec4( p - c.xy * s, p - ( c.zw + 0.5 ) * s );
  vec4 r = dot( d.xy, d.xy ) < dot( d.zw, d.zw ) ? vec4( d.xy, c.xy ) : vec4( d.zw, c.zw + 0.5 );
  vec2 q = abs( r.xy );
  return vec3( 0.5 - max( dot( q, s * 0.5 ), q.x ), r.zw );
}
void main() {
  vec3 dir = normalize( vDir + vec3( 1e-5, 0.0, 2e-5 ) );
  float f = 1.0 - min( 1.0, abs( dot( normalize( vNormalV ), normalize( vViewDir ) ) ) );
  float rim = f * f;
  vec3 h = hexCell( vec2( atan( dir.x, dir.z ) * 2.2281692, vDir.y * 4.2 ) );  // 一圈 14 格
  float px = fwidth( h.x ) + 1e-4;
  float line = 1.0 - smoothstep( 0.05, 0.08 + px * 1.5, h.x );
  // 織網者的護盾是給隊友的：一直看得到，格線緩慢流動。
  float idle = mix( uShell.x * rim, 0.25 + 0.75 * rim, vLook.y );
  float body = line * idle + vLook.y * ( rim * 0.6 + 0.1 * step( 0.75, fract( hash( h.yz ) + uTime * 0.3 ) ) );
  // 快破：一片片熄滅，剩下的忽明忽暗。
  float low = 1.0 - smoothstep( 0.0, max( uShell.z, 1e-3 ), vLook.x );
  float dead = step( hash( h.yz + 3.0 ), low * 0.75 ) * ( 1.0 - vLook.y );
  // 漣漪：從命中的地方往外一圈；快破時整圈變亂。
  float d = length( dir - vHit.xyz ) + low * 0.35 * ( hash( h.yz + 7.0 ) - 0.5 );
  float wave = exp( - pow( abs( d - vHit.w * 4.2 ) * 5.0, 2.0 ) ) * exp( - vHit.w * 4.5 );
  float spot = exp( - d * d * 14.0 ) * exp( - vHit.w * 9.0 );
  float hit = uShell.y * ( wave * ( 0.35 + 1.6 * line ) + spot * ( 0.5 + line ) );
  body = ( body + low * line * 0.35 * ( 1.0 - vLook.y ) ) * ( 1.0 - dead ) + hit * ( 1.0 - 0.7 * dead );
  float a = clamp( body, 0.0, 1.0 ) * uOpacity * vLook.z;
  if ( a < 0.004 ) discard;
  // 深色內緣（亮背景上看得出邊界），外緣飽和亮色。
  vec3 col = mix( uColor * 0.45, uColor * 2.4, clamp( body * 0.8 + hit, 0.0, 1.0 ) );
  gl_FragColor = vec4( col, a );
}
`;

// 正面能量盾（堡壘）：深色半透明的面板 + 飽和色的外框與緩慢上移的格線（白牆前看得出邊界、暗處也不刺眼）。
// instanceColor.r = 1 + 擋下閃亮（被打到時整片亮起來）。
const shieldVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vLocal;
varying float vFlash;
void main() {
  vUv = uv;
  vLocal = position;
  vFlash = 0.0;
#ifdef USE_INSTANCING_COLOR
  vFlash = instanceColor.r - 1.0;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}
`;
const shieldFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
varying vec3 vLocal;
varying float vFlash;
void main() {
  vec2 c = abs(vUv - 0.5) * 2.0;
  float edge = max(c.x, c.y);
  float frame = smoothstep(0.86, 0.97, edge);
  // 菱形格線（緩慢上移）。
  vec2 g = vec2(vLocal.x * 3.2 + vLocal.y * 1.85, -vLocal.x * 3.2 + vLocal.y * 1.85) + uTime * 0.35;
  vec2 f = abs(fract(g) - 0.5);
  float line = smoothstep(0.43, 0.49, max(f.x, f.y));
  float flash = clamp(vFlash, 0.0, 4.0);
  float a = clamp((0.22 + line * 0.35 + frame * 1.6) * uOpacity + flash * 0.12, 0.0, 0.9);
  vec3 col = mix(uColor * 0.18, uColor * 2.2, clamp(frame + line * 0.35, 0.0, 1.0)) * (1.0 + flash * 0.6);
  gl_FragColor = vec4(col, a);
}
`;

export class EnemyVisuals {
  readonly root = new THREE.Group();
  readonly bolts: PlasmaBolts;
  readonly telegraphs: TelegraphVisuals;
  readonly lit: THREE.MeshStandardMaterial;
  readonly depth: THREE.MeshDepthMaterial;
  /** 護盾泡泡、碎石與外甲碎片。 */
  readonly bubbles: THREE.InstancedMesh;
  readonly bubbleMaterial: THREE.ShaderMaterial;
  private readonly shellHits: THREE.InstancedBufferAttribute;
  private readonly shellLooks: THREE.InstancedBufferAttribute;
  /** 擊毀的特效（main 交給 CombatFx）：feet = 腳底（飛行敵人是身體下緣）、height = 身高。 */
  onShatter: ((e: Enemy, cause: Readonly<DeathCause>, feet: Readonly<Vec3Like>, height: number) => void) | null = null;
  private paletteSeen = -1;
  readonly debrisRock: THREE.InstancedMesh;
  readonly debrisShard: THREE.InstancedMesh;
  readonly rows: WardenRows;
  private readonly kinds = new Map<string, Kind>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly shieldMaterials = new Map<number, THREE.ShaderMaterial>();
  private readonly chunks: Chunk[] = [];
  private chunkCount = 0;
  private readonly slots = new Map<Enemy, Slot>();
  private readonly spareSlots: Slot[] = [];
  private readonly corpses: Corpse[] = [];
  private corpseCount = 0;
  private rising: Rising[] = [];
  private risingCount = 0;
  private frame = 0;
  private detail: EnemyDetail = ENEMY_DETAIL.high;
  /** 外觀專用的亂數（不影響遊戲）。 */
  private readonly rng = new Rng('warden-visuals');
  private lastTime = NaN;
  private warmup = false;
  /** 累計（監看、測試）。 */
  readonly stats = { shattered: 0, debris: 0, shed: 0 };

  constructor(
    private readonly glow: GlowProvider,
    readonly style: EnemyVisualStyle = ENEMY_VISUAL_STYLE,
    readonly capacityPerKind = 48,
    boltCapacity = 128,
    readonly debrisCapacity = 240,
    readonly bubbleCapacity = 64,
    readonly corpseCapacity = 24,
  ) {
    this.root.name = 'enemies';
    this.rows = new WardenRows();
    this.lit = new THREE.MeshStandardMaterial({ name: 'enemy:lit', color: 0xffffff, roughness: style.roughness, metalness: style.metalness });
    this.depth = wardenDepthMaterial();
    this.bolts = new PlasmaBolts(boltCapacity);
    this.bolts.mesh.name = 'enemy:bolts';
    this.root.add(this.bolts.mesh);
    this.telegraphs = new TelegraphVisuals();
    this.root.add(this.telegraphs.mesh);
    // 護盾泡泡。
    const sphere = new THREE.SphereGeometry(1, 24, 16);
    this.geometries.push(sphere);
    this.bubbleMaterial = new THREE.ShaderMaterial({
      name: 'enemy:bubble',
      vertexShader: bubbleVertex,
      fragmentShader: bubbleFragment,
      uniforms: { uColor: { value: new THREE.Color(roleHex('shield')) }, uOpacity: { value: style.bubbleOpacity }, uTime: { value: 0 }, uShell: { value: new THREE.Vector3() } },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.shellHits = new THREE.InstancedBufferAttribute(new Float32Array(bubbleCapacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.shellLooks = new THREE.InstancedBufferAttribute(new Float32Array(bubbleCapacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    sphere.setAttribute('aHit', this.shellHits);
    sphere.setAttribute('aLook', this.shellLooks);
    this.bubbles = new THREE.InstancedMesh(sphere, this.bubbleMaterial, bubbleCapacity);
    this.bubbles.name = 'enemy:bubbles';
    this.bubbles.count = 0;
    this.bubbles.visible = false;
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 5;
    this.bubbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.bubbles);
    // 碎石與外甲碎片：和敵人同一個材質（第 0 列 = 不動），底色與材質每個實例各自一份。
    this.debrisRock = this.debrisMesh('enemy:debris', rockGeometry(), debrisCapacity);
    this.debrisShard = this.debrisMesh('enemy:shards', shardGeometry(), Math.max(8, debrisCapacity >> 1));
    for (let i = 0; i < debrisCapacity; i++) {
      this.chunks.push({ px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, wx: 0, wy: 0, wz: 0, size: 0.1, age: 0, life: 1, floor: 0, shard: false, r: 0, g: 0, b: 0, rough: 200, mat: 0 });
    }
    for (let i = 0; i < corpseCapacity; i++) {
      this.corpses.push({ row: 0, kind: null as unknown as Kind, age: 0, x: 0, y: 0, z: 0, scale: 1, floor: 0, level: 0, style: 'plain', height: 1, hold: 0, seed: 0, root: new THREE.Quaternion(), bones: new Float32Array(BONE_COUNT * 13) });
    }
  }

  private debrisMesh(name: string, geo: THREE.BufferGeometry, capacity: number): THREE.InstancedMesh {
    const tint = new THREE.InstancedBufferAttribute(new Uint8Array(capacity * 4), 4, true);
    const part = new THREE.InstancedBufferAttribute(new Uint8Array(capacity * 4), 4, false);
    const rows = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    for (let i = 0; i < capacity; i++) rows.setXY(i, 0, 1);
    for (const a of [tint, part]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTint', tint);
    geo.setAttribute('aPart', part);
    geo.setAttribute('aRow', rows);
    this.geometries.push(geo);
    const m = new THREE.InstancedMesh(geo, this.lit, capacity);
    m.name = name;
    m.count = 0;
    m.visible = false;
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    m.customDepthMaterial = this.depth;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(m);
    return m;
  }

  /** 已登記的種類。 */
  has(defId: string): boolean {
    return this.kinds.has(defId);
  }

  /** 精英詞綴外觀的掛點（M7-20；敵人本地座標，m）。沒有指定時依受擊高度推算。 */
  affixSlots(def: EnemyDef): AffixSlots {
    if (def.visual.slots) return def.visual.slots;
    const m = def.movement;
    const [lo, hi] = def.locomotion === 'flying' ? [-m.radius, m.radius] : [0, m.height];
    const at = (x: number, k: number, z: number): Vec3T => [x * m.radius, lo + (hi - lo) * k, z * m.radius];
    return { crown: at(0, 1.05, 0.4), shoulderL: at(-0.9, 0.78, 0), shoulderR: at(0.9, 0.78, 0), feet: at(0, 0, 0) };
  }

  /** 登記一種敵人（建立三級細節；部署的敵人一併登記）。 */
  register(def: EnemyDef): void {
    if (this.kinds.has(def.id)) return;
    const v = def.visual;
    const levels: LevelMesh[] = [];
    let near: WardenGeometry | null = null;
    let high: THREE.BufferGeometry | null = null;
    for (const level of [1, 2, 3] as const) {
      const data = buildWarden(v, level);
      const geo = wardenBufferGeometry(data);
      near ??= data;
      high ??= geo;
      this.geometries.push(geo);
      const rows = new THREE.InstancedBufferAttribute(new Float32Array(this.capacityPerKind * 2), 2).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aRow', rows);
      geo.userData.solid = data.solidIndices;
      const mesh = new THREE.InstancedMesh(geo, this.lit, this.capacityPerKind);
      mesh.name = `enemy:${def.id}:${level}`;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.depth;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
      levels.push({ mesh, rows, count: 0 });
    }
    const pivots = new Float32Array(BONE_COUNT * 3);
    for (let b = 0; b < BONE_COUNT; b++) pivots.set(pivotOf(v, b), b * 3);
    const wheel = v.parts.find((p) => p.anim === 'wheel');
    // 正面能量盾。
    let shield: THREE.InstancedMesh | null = null;
    const pane = v.parts.find((p) => p.material === 'shield');
    if (pane) {
      const geo = new THREE.BoxGeometry(...pane.size);
      this.geometries.push(geo);
      shield = new THREE.InstancedMesh(geo, this.shieldMaterial(v.shieldColor ?? roleHex('shield')), this.capacityPerKind);
      shield.name = `enemy:${def.id}:shield`;
      shield.count = 0;
      shield.visible = false;
      shield.frustumCulled = false;
      shield.renderOrder = 4;
      shield.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < this.capacityPerKind; i++) shield.setColorAt(i, _tint.setRGB(1, 1, 1));
      shield.instanceColor!.setUsage(THREE.DynamicDrawUsage);
      this.root.add(shield);
    }
    const kind: Kind = {
      def,
      levels,
      near: near!,
      pivots,
      used: near!.bones.map((b) => b.radius > 0),
      wheelRadius: wheel ? Math.max(0.05, Math.max(wheel.size[0], wheel.size[2]) / 2) : 0.3,
      crownOnHead: v.crownOn !== 'bob',
      shield,
      shieldAt: pane ? new THREE.Vector3(...pane.offset) : new THREE.Vector3(),
      shields: 0,
      count: 0,
      ultra: null,
      high: high!,
    };
    this.kinds.set(def.id, kind);
    this.applyDetail(kind);
    for (const a of def.attacks) if (a.deployDef) this.register(a.deployDef);
  }

  /** 畫質：近級用哪一級、切換距離、要不要布。 */
  setDetail(d: EnemyDetail): void {
    if (this.detail === d) return;
    this.detail = d;
    for (const k of this.kinds.values()) this.applyDetail(k);
  }

  private applyDetail(k: Kind): void {
    const near = k.levels[0]!;
    let geo = k.high;
    if (this.detail.near === 0) {
      if (!k.ultra) {
        const data = buildWarden(k.def.visual, 0);
        k.ultra = wardenBufferGeometry(data);
        k.ultra.userData.solid = data.solidIndices;
        k.ultra.setAttribute('aRow', near.rows);
        this.geometries.push(k.ultra);
      }
      geo = k.ultra;
    }
    near.mesh.geometry = geo;
    for (const l of k.levels) l.mesh.geometry.setDrawRange(0, this.detail.cloth ? Infinity : (l.mesh.geometry.userData.solid as number));
  }

  private shieldMaterial(color: number): THREE.ShaderMaterial {
    let m = this.shieldMaterials.get(color);
    if (!m) {
      m = new THREE.ShaderMaterial({
        name: `enemy:shield:${color.toString(16)}`,
        vertexShader: shieldVertex,
        fragmentShader: shieldFragment,
        uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: this.style.shieldOpacity }, uTime: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.NormalBlending,
      });
      this.shieldMaterials.set(color, m);
    }
    return m;
  }

  /** 預熱：每個網格放一個實例在 at 附近（載入時；之後 endWarmup）。 */
  warmupPose(at: Readonly<Vec3Like>): void {
    this.warmup = true;
    updateWardenUniforms(0, (this.glow.glowScale ?? 1) * this.detail.glow, this.style.glowIntensity, this.style.weakIntensity, this.detail.near !== 2);
    this.rows.upload();
    let k = 0;
    const show = (m: THREE.InstancedMesh): void => {
      m.setMatrixAt(0, _m);
      m.count = 1;
      m.visible = true;
      m.instanceMatrix.needsUpdate = true;
    };
    for (const kind of this.kinds.values()) {
      _m.makeTranslation(at.x + (k++ - 1) * 2.5, at.y + (kind.def.locomotion === 'flying' ? 2 : 0), at.z);
      for (const l of kind.levels) {
        l.rows.setXY(0, 0, 1);
        l.rows.needsUpdate = true;
        show(l.mesh);
      }
      if (kind.shield) show(kind.shield);
    }
    _m.makeTranslation(at.x, at.y + 1, at.z);
    for (const m of [this.bubbles, this.debrisRock, this.debrisShard]) show(m);
  }

  endWarmup(): void {
    this.warmup = false;
    const hide = (m: THREE.InstancedMesh): void => {
      m.count = 0;
      m.visible = false;
    };
    for (const kind of this.kinds.values()) {
      for (const l of kind.levels) hide(l.mesh);
      if (kind.shield) hide(kind.shield);
    }
    for (const m of [this.bubbles, this.debrisRock, this.debrisShard]) hide(m);
  }

  // ── 每隻敵人的狀態 ───────────────────────────────────

  private slotOf(e: Enemy): Slot | null {
    let s = this.slots.get(e);
    if (s) return s;
    if (this.rows.available === 0) return null;
    s = this.spareSlots.pop() ?? { row: 0, seen: 0, eye: 0, crown: 0, level: -1, prev: -1, fade: 1, shed: 0, shedCount: 0, hurt: 0, shield: 0, turn: 0, stone: 0, still: false, burn: 0, corrode: 0, chill: 0, zap: 0, ice: 0, hx: 0, hy: 0, hz: 0, shell: 0, shellAge: 9, sx: 0, sy: 0, sz: 1 };
    s.row = this.rows.alloc();
    this.rows.neutral(s.row);
    s.eye = 0;
    s.crown = 0;
    s.level = -1;
    s.prev = -1;
    s.fade = 1;
    s.shed = 0;
    s.shedCount = 0;
    s.hurt = 0;
    s.shield = 0;
    s.turn = 0;
    s.stone = 0;
    s.still = false;
    s.burn = s.corrode = s.chill = s.zap = s.ice = s.hx = s.hz = s.shell = 0;
    s.hy = 1;
    s.shellAge = 9;
    // 站在剛才那座石像的位置：從石像的方向接著轉過去，石化慢慢褪掉。
    const p = e.loco.position;
    for (let i = 0; i < this.risenCount; i++) {
      const g = this.risen[i]!;
      if (g.def !== e.def || (g.x - p.x) ** 2 + (g.z - p.z) ** 2 > 1) continue;
      s.turn = lerpAngle(0, g.yaw - e.yaw, 1);
      s.stone = 0.4;
      break;
    }
    s.seen = this.frame;
    this.slots.set(e, s);
    return s;
  }

  private dropSlot(e: Enemy, s: Slot, keepRow: boolean): void {
    if (!keepRow) this.rows.release(s.row);
    this.slots.delete(e);
    this.spareSlots.push(s);
  }

  /** 任何一筆傷害（CombatFx 呼叫；純視覺）：護盾的漣漪從命中點盪開，元素從命中點蔓延。 */
  struck(e: Enemy, point: Readonly<Vec3Like>, layer: DefenseLayer | null, element: ElementId | null): void {
    const s = this.slots.get(e);
    if (!s) return;
    const p = e.loco.position;
    const c = Math.cos(e.yaw);
    const n = Math.sin(e.yaw);
    const k = 1 / Math.max(0.1, e.sizeScale);
    const dx = (point.x - p.x) * k;
    const dz = (point.z - p.z) * k;
    const lx = dx * c - dz * n;
    const lz = dx * n + dz * c;
    const ly = (point.y - p.y) * k;
    if (element === 'arc') s.zap = Math.min(0.85, s.zap + 0.22);
    if (element) {
      s.hx = lx;
      s.hy = ly;
      s.hz = lz;
    }
    if (layer !== 'shield') return;
    const m = e.def.movement;
    const y = (ly - (e.loco instanceof FlyingLocomotion ? 0 : m.centerY)) / Math.max(0.2, m.height * 0.5);
    const x = lx / Math.max(0.2, m.radius);
    const z = lz / Math.max(0.2, m.radius);
    const l = Math.hypot(x, y, z);
    // 狀態傷害打在中心：沒有方向，從正面盪開。
    s.sx = l > 0.05 ? x / l : 0;
    s.sy = l > 0.05 ? y / l : 0;
    s.sz = l > 0.05 ? z / l : -1;
    s.shellAge = 0;
  }

  /** 打穿一層（純視覺）：裝甲全部爆落，在地上滾一會。護盾的碎片由 CombatFx 播放。 */
  breakLayer(e: Enemy, layer: DefenseLayer): void {
    const s = this.slots.get(e);
    const kind = this.kinds.get(e.def.id);
    if (layer === 'shield' && s) s.shell = 0;
    if (layer !== 'armor' || !s || !kind) return;
    const p = e.loco.position;
    const c = Math.cos(e.yaw);
    const n = Math.sin(e.yaw);
    // 低畫質只飛一半（其他直接消失）。
    const every = this.detail.near === 2 ? 2 : 1;
    const floor = this.floorOf(e);
    for (let i = 0; i < kind.near.plates.length; i++) {
      const bit = 1 << (kind.near.plates[i]!.key - 1);
      if (s.shed & bit) continue;
      if (i % every === 0) {
        const h = this.dropPlate(kind, i, e.sizeScale, p.x, p.y, p.z, c, n, floor);
        h.vx *= this.style.burstSpeed / 2.4;
        h.vz *= this.style.burstSpeed / 2.4;
        h.life = this.style.burstLife * this.rng.range(0.85, 1);
      }
      s.shed |= bit;
    }
  }

  /** 受擊：機體累積受傷到一定程度就掉一片離命中點最近的外甲（純視覺）。 */
  hurt(e: Enemy, point: Readonly<Vec3Like>, hullDamage: number): void {
    const s = this.slots.get(e);
    const kind = this.kinds.get(e.def.id);
    if (!s || !kind || !(hullDamage > 0)) return;
    s.hurt += hullDamage;
    const st = this.style;
    if (s.shedCount >= st.shedMax || s.hurt < st.shedDamage * e.def.defense.hull) return;
    s.hurt = 0;
    const p = e.loco.position;
    const c = Math.cos(e.yaw);
    const n = Math.sin(e.yaw);
    const k = 1 / Math.max(0.1, e.sizeScale);
    const dx = (point.x - p.x) * k;
    const dy = (point.y - p.y) * k;
    const dz = (point.z - p.z) * k;
    // 世界 → 本地（只有水平轉向）。
    const lx = dx * c - dz * n;
    const lz = dx * n + dz * c;
    let best = -1;
    let bestD = Infinity;
    const plates = kind.near.plates;
    for (let i = 0; i < plates.length; i++) {
      const q = plates[i]!;
      if (s.shed & (1 << (q.key - 1))) continue;
      const d = (q.center[0] - lx) ** 2 + (q.center[1] - dy) ** 2 + (q.center[2] - lz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return;
    s.shedCount++;
    this.stats.shed++;
    this.dropPlate(kind, best, e.sizeScale, p.x, p.y, p.z, c, n, this.floorOf(e));
    s.shed |= 1 << (plates[best]!.key - 1);
  }

  private floorOf(e: Enemy): number {
    return e.loco instanceof FlyingLocomotion ? e.loco.floorY : e.loco.position.y;
  }

  /** 一片外甲從身上飛出來。 */
  private dropPlate(kind: Kind, i: number, scale: number, x: number, y: number, z: number, c: number, n: number, floor: number): Chunk {
    const q = kind.near.plates[i]!;
    const h = this.allocChunk();
    const r = this.rng;
    const [lx, lz] = [q.center[0] * scale, q.center[2] * scale];
    const ox = lx * c + lz * n;
    const oz = -lx * n + lz * c;
    const l = Math.hypot(ox, oz) || 1;
    h.px = x + ox;
    h.py = y + q.center[1] * scale;
    h.pz = z + oz;
    const v = r.range(1.6, 3.2);
    h.vx = (ox / l) * v + r.range(-0.6, 0.6);
    h.vz = (oz / l) * v + r.range(-0.6, 0.6);
    h.vy = r.range(1.2, 3);
    this.spin(h, 9);
    h.size = Math.min(0.5, 0.1 + q.size * 0.55) * scale;
    h.life = r.range(1.6, 2.4);
    h.floor = floor;
    h.shard = true;
    h.mat = WARDEN_MAT.plate;
    h.rough = 175;
    this.colorOf(h, q.color);
    return h;
  }

  private spin(h: Chunk, k: number): void {
    const r = this.rng;
    h.ax = r.range(0, 6);
    h.ay = r.range(0, 6);
    h.az = r.range(0, 6);
    h.wx = r.range(-k, k);
    h.wy = r.range(-k, k);
    h.wz = r.range(-k, k);
    h.age = 0;
  }

  private colorOf(h: Chunk, hex: number): void {
    _tint.setHex(hex);
    h.r = Math.sqrt(Math.min(1, _tint.r)) * 255;
    h.g = Math.sqrt(Math.min(1, _tint.g)) * 255;
    h.b = Math.sqrt(Math.min(1, _tint.b)) * 255;
  }

  /** 死亡：依死因換骨頭的動作與表面的變化；一般是面具裂成兩半、骨頭各自落地、外甲脫落、加上碎石。 */
  shatter(e: Enemy, cause: Readonly<DeathCause> = PLAIN_DEATH): void {
    const kind = this.kinds.get(e.def.id);
    if (!kind) return;
    const st = this.style;
    const r = this.rng;
    const def = e.def;
    const m = def.movement;
    const p = e.loco.position;
    const flying = e.loco instanceof FlyingLocomotion;
    const floor = this.floorOf(e);
    const scale = e.sizeScale;
    const c = Math.cos(e.yaw);
    const n = Math.sin(e.yaw);
    this.stats.shattered++;
    const s = this.slotOf(e);
    // 融化、燒成灰、變成冰：外甲留在身上一起變化，不另外飛碎石。
    const solid = cause.style === 'plain' || cause.style === 'weak' || cause.style === 'melee';
    const h = flying ? Math.max(0.4, m.radius * 2) : m.height;
    const baseY = flying ? p.y - m.radius : p.y;
    const force = (cause.over ? 2 : 1) * st.deathForce;
    if (s) {
      // 殘骸滿了：最舊的提早收掉。
      if (this.corpseCount >= this.corpses.length) this.endCorpse(0);
      const k = this.corpses[this.corpseCount++]!;
      k.kind = kind;
      k.row = s.row;
      k.age = 0;
      k.x = p.x;
      k.y = p.y;
      k.z = p.z;
      k.scale = scale;
      k.floor = (floor - p.y) / Math.max(0.1, scale);
      k.level = Math.max(0, s.level);
      k.style = cause.style;
      k.height = h;
      k.seed = r.float();
      k.hold = cause.over ? 0 : cause.style === 'thermal' ? 0.32 : cause.style === 'arc' ? 0.1 : cause.style === 'cryo' ? 0.05 : 0;
      k.root.setFromEuler(_e.set(0, e.yaw, 0, 'YXZ'));
      const plates = kind.near.plates;
      let shed = 0;
      for (let i = 0; i < plates.length; i++) {
        const bit = 1 << (plates[i]!.key - 1);
        if (s.shed & bit) continue;
        // 一半脫落成碎片，其他跟著機體倒下。
        if (solid && shed < 7 && r.float() < 0.55) {
          const q = this.dropPlate(kind, i, scale, p.x, p.y, p.z, c, n, floor);
          q.life = st.debrisLife * r.range(0.8, 1.15);
          q.vx = q.vx * force + cause.dx * 2.2 * force;
          q.vz = q.vz * force + cause.dz * 2.2 * force;
          s.shed |= bit;
          shed++;
        }
      }
      this.rows.wear(k.row, s.shed, 1, Math.min(3, e.elite?.affixes.length ?? 0), 0);
      this.rows.state(k.row, 0, 0, 0, 0);
      this.rows.cloth(k.row, 0, 0, 0, 0.5);
      this.rows.status(k.row, 0, 0, cause.style === 'cryo' ? 1.5 : 0, 0);
      this.startCorpse(k, e.loco.velocity, c, n, cause);
      this.dropSlot(e, s, true);
    }
    _feet.x = p.x;
    _feet.y = baseY;
    _feet.z = p.z;
    this.onShatter?.(e, cause, _feet, h * scale);
    if (!solid) return;
    const rocks = Math.max(0, Math.round(st.debrisBase + st.debrisPerMeter * h));
    const glows = Math.max(0, Math.round(st.debrisGlow));
    for (let i = 0; i < rocks + glows; i++) {
      const q = this.allocChunk();
      const glow = i >= rocks;
      const ang = r.range(0, Math.PI * 2);
      const rr = m.radius * Math.sqrt(r.float());
      q.px = p.x + Math.cos(ang) * rr;
      q.pz = p.z + Math.sin(ang) * rr;
      q.py = baseY + r.range(0.15, 0.95) * h;
      const sp = st.debrisSpeed * r.range(0.4, 1.1) * force;
      const push = cause.style === 'melee' ? 5 : 1.8;
      q.vx = Math.cos(ang) * sp + e.loco.velocity.x * 0.5 + cause.dx * push;
      q.vz = Math.sin(ang) * sp + e.loco.velocity.z * 0.5 + cause.dz * push;
      q.vy = r.range(0.4, 1.1) * sp;
      this.spin(q, 12);
      q.size = Math.max(0.05, h * r.range(0.05, 0.12) * (glow ? 0.5 : 1));
      q.life = st.debrisLife * r.range(0.75, 1.25) * (glow ? 0.3 : 1);
      q.floor = floor;
      q.shard = false;
      // 發光的碎片只用弱點的琥珀色：訊號紅留給會傷到玩家的東西（M7-17）。
      q.mat = glow ? WARDEN_MAT.weak : r.float() < 0.5 ? WARDEN_MAT.plate : WARDEN_MAT.lit;
      q.rough = 200;
      this.colorOf(q, q.mat === WARDEN_MAT.plate ? (def.visual.plateColor ?? def.visual.trimColor) : def.visual.bodyColor);
    }
  }

  private startCorpse(k: Corpse, vel: Readonly<Vec3Like>, c: number, n: number, cause: Readonly<DeathCause>): void {
    const r = this.rng;
    const st = this.style;
    const d = this.rows.data;
    const b = k.bones;
    // 世界速度 → 本地。
    const vx = (vel.x * c - vel.z * n) * 0.5;
    const vz = (vel.x * n + vel.z * c) * 0.5;
    const hx = cause.dx * c - cause.dz * n;
    const hz = cause.dx * n + cause.dz * c;
    const force = (cause.over ? 2 : 1) * st.deathForce;
    const style = cause.style;
    for (let i = 0; i < BONE_COUNT; i++) {
      if (!k.kind.used[i]) continue;
      const o = (k.row * 40 + i * 2) * 4;
      const g = k.kind.near.bones[i]!.center;
      _q.set(d[o]!, d[o + 1]!, d[o + 2]!, d[o + 3]!);
      _v.set(g[0], g[1], g[2]).applyQuaternion(_q);
      const j = i * 13;
      b[j] = _v.x + d[o + 4]!;
      b[j + 1] = _v.y + d[o + 5]!;
      b[j + 2] = _v.z + d[o + 6]!;
      const l = Math.hypot(b[j]!, b[j + 2]!) || 1;
      const big = i <= B.bob;
      const mask = i === B.maskL || i === B.maskR;
      const sp = st.collapseSpeed * (big ? 0.15 : mask ? 1.3 : r.range(0.6, 1.3));
      const side = i === B.maskL ? -1 : i === B.maskR ? 1 : 0;
      b[j + 3] = vx + (b[j]! / l) * sp + side * 1.1;
      b[j + 4] = big ? 0.3 : mask ? 2.2 : r.range(0.4, 1.6);
      b[j + 5] = vz + (b[j + 2]! / l) * sp - (mask ? 1.4 : 0);
      b[j + 6] = _q.x;
      b[j + 7] = _q.y;
      b[j + 8] = _q.z;
      b[j + 9] = _q.w;
      const w = big ? 1.5 : mask ? 5 : 3.2;
      b[j + 10] = r.range(-w, w);
      b[j + 11] = r.range(-w, w) * 0.4;
      b[j + 12] = mask ? side * 4 : r.range(-w, w);
      if (style === 'weak' && mask) {
        // 面具往後飛起、旋轉。
        b[j + 3] = hx * 5 + side * 0.7;
        b[j + 4] = 5.2;
        b[j + 5] = hz * 5;
        b[j + 10] = 13;
        b[j + 12] = side * 5;
      } else if (style === 'melee') {
        // 沿打擊方向橫向碎開：越高的部位飛得越遠。
        const t = Math.min(1, Math.max(0, (b[j + 1]! - k.floor) / Math.max(0.3, k.height)));
        b[j + 3] = b[j + 3]! * 0.6 + hx * (1.5 + 5.5 * t);
        b[j + 4] = 0.6 + 2 * t;
        b[j + 5] = b[j + 5]! * 0.6 + hz * (1.5 + 5.5 * t);
        b[j + 10] = hz * 9 * t;
        b[j + 12] = -hx * 9 * t;
      } else if (style === 'cryo') {
        // 冰塊貼著地面滑開。
        b[j + 3] = (b[j]! / l) * r.range(1.6, 3.4) + hx * 1.6;
        b[j + 4] = r.range(0, 0.9);
        b[j + 5] = (b[j + 2]! / l) * r.range(1.6, 3.4) + hz * 1.6;
      } else if (style === 'thermal') {
        b[j + 3] = b[j + 5] = b[j + 4] = 0;
        for (let q = 10; q < 13; q++) b[j + q] = b[j + q]! * 0.3;
      } else if (style === 'corrosive' && mask) {
        // 面具跟著融化的身體往下掉，留在蝕斑上。
        b[j + 3] = side * 0.3;
        b[j + 4] = 0;
        b[j + 5] = -0.2;
      }
      for (let q = 3; q < 6; q++) b[j + q] = b[j + q]! * force;
    }
  }

  private endCorpse(i: number): void {
    const k = this.corpses[i]!;
    this.rows.release(k.row);
    const last = --this.corpseCount;
    this.corpses[i] = this.corpses[last]!;
    this.corpses[last] = k;
  }

  /** 倒塌：每根骨頭一塊剛體（重力、落地反彈、摩擦），最後抖動消失。 */
  private stepCorpses(dt: number): void {
    const st = this.style;
    for (let i = this.corpseCount - 1; i >= 0; i--) {
      const k = this.corpses[i]!;
      k.age += dt;
      if (k.age >= st.corpseLife) {
        this.endCorpse(i);
        continue;
      }
      const b = k.bones;
      const moving = k.age >= k.hold;
      const melt = k.style === 'corrosive';
      const grip = k.style === 'cryo' ? 2.2 : 9;
      for (let a = 0; a < BONE_COUNT; a++) {
        if (!k.kind.used[a] || !moving || (melt && a !== B.maskL && a !== B.maskR)) continue;
        const j = a * 13;
        const g = k.kind.near.bones[a]!;
        b[j + 4] = b[j + 4]! - 13 * dt;
        b[j] = b[j]! + b[j + 3]! * dt;
        b[j + 1] = b[j + 1]! + b[j + 4]! * dt;
        b[j + 2] = b[j + 2]! + b[j + 5]! * dt;
        const rest = k.floor + g.radius * 0.55;
        if (b[j + 1]! < rest) {
          b[j + 1] = rest;
          if (b[j + 4]! < 0) b[j + 4] = b[j + 4]! < -1.2 ? -b[j + 4]! * 0.22 : 0;
          const f = Math.exp(-dt * grip);
          b[j + 3] = b[j + 3]! * f;
          b[j + 5] = b[j + 5]! * f;
          b[j + 10] = b[j + 10]! * f;
          b[j + 11] = b[j + 11]! * f;
          b[j + 12] = b[j + 12]! * f;
        }
        const wx = b[j + 10]!;
        const wy = b[j + 11]!;
        const wz = b[j + 12]!;
        const w = Math.hypot(wx, wy, wz);
        _q.set(b[j + 6]!, b[j + 7]!, b[j + 8]!, b[j + 9]!);
        if (w > 1e-3) {
          _v.set(wx / w, wy / w, wz / w);
          _q.premultiply(_q2.setFromAxisAngle(_v, w * dt)).normalize();
          b[j + 6] = _q.x;
          b[j + 7] = _q.y;
          b[j + 8] = _q.z;
          b[j + 9] = _q.w;
        }
        _v.set(g.center[0], g.center[1], g.center[2]).applyQuaternion(_q);
        this.rows.bone(k.row, a, _q.x, _q.y, _q.z, _q.w, b[j]! - _v.x, b[j + 1]! - _v.y, b[j + 2]! - _v.z, 1);
      }
      // 死亡的一瞬間閃白，很快退掉。
      _tint.setHex(st.flashColor);
      this.rows.tint(k.row, _tint.r, _tint.g, _tint.b, k.style === 'arc' ? 0 : Math.max(0, 0.55 - k.age * 8) * FX_LOOK_UNIFORMS.uFlicker.value);
      const look = k.style === 'thermal' || k.style === 'arc' || k.style === 'corrosive' || k.style === 'cryo' ? DEATH_LOOK[k.style] : DEATH_LOOK.none;
      this.rows.mark(k.row, k.floor, k.height, k.seed, look + Math.min(0.99, k.age / st.corpseLife));
      // 開始消失後很快降到 corpseRest（不擋準星），再慢慢褪完。
      const t = k.age - st.corpseFadeAt;
      const fade = t <= 0 ? 1 : Math.max(st.corpseRest * (1 - t / Math.max(0.05, st.corpseLife - st.corpseFadeAt)), 1 - t / 0.07);
      _m.compose(_v.set(k.x, k.y, k.z), k.root, _s.set(k.scale, k.scale, k.scale));
      this.put(k.kind, k.level, k.row, Math.min(0.998, fade));
    }
  }

  private allocChunk(): Chunk {
    this.stats.debris++;
    if (this.chunkCount < this.chunks.length) return this.chunks[this.chunkCount++]!;
    // 滿了：重複使用最接近消失的。
    let old = this.chunks[0]!;
    for (const c of this.chunks) if (c.life - c.age < old.life - old.age) old = c;
    return old;
  }

  /** 存活中的碎片數（碎石、外甲碎片與倒塌中的殘骸）。 */
  get debrisCount(): number {
    return this.chunkCount + this.corpseCount;
  }

  /** 立刻清掉所有碎片與殘骸（特效展示台重播時、離開關卡時）。 */
  clearDebris(): void {
    this.chunkCount = 0;
    while (this.corpseCount > 0) this.endCorpse(this.corpseCount - 1);
  }

  /** 生成中的石像（EncounterSystem 的預警每個畫面呼叫）：progress 0–1；只有外觀，生成前打不到。 */
  rise(def: EnemyDef, pos: Readonly<Vec3Like>, progress: number, tier: number): void {
    let r = this.rising[this.risingCount];
    if (!r) this.rising.push((r = { def, x: 0, y: 0, z: 0, progress: 0, tier: 0, yaw: 0 }));
    this.risingCount++;
    r.def = def;
    r.x = pos.x;
    r.y = pos.y;
    r.z = pos.z;
    r.progress = progress;
    r.tier = tier;
  }

  // ── 畫面 ─────────────────────────────────────────────

  /** 目前的矩陣 _m 放進一級細節。 */
  private put(kind: Kind, level: number, row: number, fade: number): void {
    const l = kind.levels[level]!;
    if (l.count >= this.capacityPerKind) return;
    const i = l.count++;
    _m.toArray(l.mesh.instanceMatrix.array, i * 16);
    const a = l.rows.array as Float32Array;
    a[i * 2] = row;
    a[i * 2 + 1] = fade;
  }

  /** 依距離選細節，切換時兩級同時畫、以互補的抖動交接。 */
  private place(kind: Kind, s: Slot, dist: number, dt: number): void {
    const d = this.detail;
    let level = s.level;
    // 遲滯：離開目前這一級要多走 1 m。
    const mid = d.mid + (level === 0 ? 1 : 0);
    const far = d.far + (level >= 0 && level <= 1 ? 1.5 : 0);
    const want = dist < mid ? 0 : dist < far ? 1 : 2;
    if (level < 0) {
      s.level = level = want;
      s.fade = 1;
    } else if (want !== level && s.fade >= 1) {
      s.prev = level;
      s.level = level = want;
      s.fade = 0;
    }
    if (s.fade < 1) {
      s.fade = Math.min(1, s.fade + dt / Math.max(0.01, this.style.lodFade));
      if (s.fade < 1) {
        this.put(kind, s.prev, s.row, -Math.max(0.001, s.fade));
        this.put(kind, level, s.row, s.fade);
        return;
      }
    }
    this.put(kind, level, s.row, 1);
  }

  /** 寫一根骨頭：父骨頭 ∘（繞樞紐點旋轉 + 位移）。 */
  private bone(kind: Kind, row: number, b: number, parent: number, rx: number, ry: number, rz: number, dx: number, dy: number, dz: number, scale = 1): void {
    if (!kind.used[b] && b !== B.bob && b !== B.head) return;
    const px = kind.pivots[b * 3]!;
    const py = kind.pivots[b * 3 + 1]!;
    const pz = kind.pivots[b * 3 + 2]!;
    if (rx === 0 && ry === 0 && rz === 0) _q.identity();
    else _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
    _v.set(-px * scale, -py * scale, -pz * scale).applyQuaternion(_q);
    let x = _v.x + px + dx;
    let y = _v.y + py + dy;
    let z = _v.z + pz + dz;
    if (parent !== NO_PARENT) {
      const o = parent * 7;
      _q2.set(pose[o]!, pose[o + 1]!, pose[o + 2]!, pose[o + 3]!);
      _v.set(x, y, z).applyQuaternion(_q2);
      x = _v.x + pose[o + 4]!;
      y = _v.y + pose[o + 5]!;
      z = _v.z + pose[o + 6]!;
      _q.premultiply(_q2);
    }
    const o = b * 7;
    pose[o] = _q.x;
    pose[o + 1] = _q.y;
    pose[o + 2] = _q.z;
    pose[o + 3] = _q.w;
    pose[o + 4] = x;
    pose[o + 5] = y;
    pose[o + 6] = z;
    if (kind.used[b]) this.rows.bone(row, b, _q.x, _q.y, _q.z, _q.w, x, y, z, scale);
  }

  /** 畫面更新：依敵人的插值位置與動畫寫入實例。 */
  render(enemies: readonly Enemy[], alpha: number, time: number, camera: Readonly<Vec3Like>, animLodDistance: number, _corpseTime?: number): void {
    if (this.warmup) return;
    const dt = Number.isFinite(this.lastTime) ? Math.min(0.1, Math.max(0, time - this.lastTime)) : 0;
    this.lastTime = time;
    this.frame++;
    const st = this.style;
    updateWardenUniforms(time, (this.glow.glowScale ?? 1) * this.detail.glow, st.glowIntensity, st.weakIntensity, this.detail.near !== 2);
    for (const kind of this.kinds.values()) {
      kind.count = 0;
      kind.shields = 0;
      for (const l of kind.levels) l.count = 0;
    }
    let bubbles = 0;
    for (const e of enemies) {
      if (e.life !== 'alive') continue;
      const kind = this.kinds.get(e.def.id);
      if (!kind || kind.count >= this.capacityPerKind) continue;
      const s = this.slotOf(e);
      if (!s) continue;
      s.seen = this.frame;
      kind.count++;
      const lp = e.loco.previous;
      const p = e.loco.position;
      let x = lp.x + (p.x - lp.x) * alpha;
      let y = lp.y + (p.y - lp.y) * alpha;
      let z = lp.z + (p.z - lp.z) * alpha;
      if (s.turn !== 0) s.turn = Math.abs(s.turn) < 0.01 ? 0 : s.turn * Math.exp(-dt * 12);
      const yaw = lerpAngle(e.prevYaw, e.yaw, alpha) + s.turn;
      const dist = Math.hypot(camera.x - x, camera.y - y, camera.z - z);
      const flying = e.loco instanceof FlyingLocomotion;
      const pitch = this.animate(e, kind, s, time, dt, dist > animLodDistance, flying);
      if (e.flash > 0 && dist <= animLodDistance) {
        // 受擊抖動。
        const k = st.hitShake * e.flash;
        x += Math.sin(time * 83 + e.animPhase) * k;
        z += Math.cos(time * 71 + e.animPhase * 2) * k;
        y += Math.sin(time * 97) * k * 0.5;
      }
      // 本體矩陣：T(pos) · Ry(yaw) · Rx(pitch) · S(scale)；精英與分裂子體的體型倍率（M3-03，Enemy.sizeScale）。
      const ks = e.sizeScale;
      _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
      _m.compose(_v.set(x, y, z), _q, _s.set(ks, ks, ks));
      this.place(kind, s, dist, dt);
      // 正面能量盾：放下時收進門縫，舉起時往兩側展開。
      if (kind.shield) {
        s.shield = approach(s.shield, e.shieldUp ? 1 : 0, dt / 0.22);
        if (s.shield > 0.01) {
          const i = kind.shields++;
          _v.copy(kind.shieldAt).applyMatrix4(_m);
          _s.set(ks * s.shield, ks, ks);
          _m.compose(_v, _q, _s);
          kind.shield.setMatrixAt(i, _m);
          kind.shield.setColorAt(i, _tint.setScalar(1 + e.shieldFlash * st.shieldFlash));
        }
      }
      // 護盾：織網者給的（一直看得到）與自己的護盾層（平常幾乎看不見；低畫質只在受擊與快破時畫）。
      s.shellAge += dt;
      const pool = e.defense;
      const left = pool.maxShield > 0 ? pool.shield / pool.maxShield : 0;
      s.shell = approach(s.shell, pool.shield > 0.5 ? 1 : 0, dt / 0.35);
      const active = s.shellAge < 0.7 || left < st.shellLow;
      if (s.shell > 0.01 && bubbles < this.bubbleCapacity && (e.warded || active || (dist < 45 && this.detail.near !== 2))) {
        const m = e.def.movement;
        const tall = flying ? m.radius * 1.35 : m.height * 0.56;
        const wide = Math.min(tall, m.radius * (flying ? 1.35 : 1.45));
        const rad = st.bubbleScale * ks;
        if (e.warded) _m.makeScale(Math.max(wide, tall * 0.85) * rad, tall * 1.08 * rad, Math.max(wide, tall * 0.85) * rad);
        else _m.makeScale(wide * rad, tall * rad, wide * rad);
        _m.premultiply(_spin.makeRotationY(yaw)).setPosition(x, flying ? y : y + m.centerY * ks, z);
        this.shellHits.setXYZW(bubbles, s.sx, s.sy, s.sz, s.shellAge);
        this.shellLooks.setXYZW(bubbles, left, e.warded ? 1 : 0, s.shell, (s.row * 0.618) % 1);
        this.bubbles.setMatrixAt(bubbles++, _m);
      }
    }
    // 離開的敵人（清除、離開關卡）歸還。
    if (this.slots.size > 0) for (const [e, s] of this.slots) if (s.seen !== this.frame) this.dropSlot(e, s, false);
    this.stepCorpses(dt);
    const ghosts = this.renderRising(camera);
    this.renderDebris(dt);
    let any = this.corpseCount + ghosts > 0;
    for (const kind of this.kinds.values()) {
      any ||= kind.count > 0;
      for (const l of kind.levels) {
        l.mesh.count = l.count;
        l.mesh.visible = l.count > 0;
        if (l.count > 0) {
          flush(l.mesh.instanceMatrix, l.count);
          flush(l.rows, l.count);
        }
      }
      if (kind.shield) {
        kind.shield.count = kind.shields;
        kind.shield.visible = kind.shields > 0;
        if (kind.shields > 0) {
          flush(kind.shield.instanceMatrix, kind.shields);
          flush(kind.shield.instanceColor!, kind.shields);
        }
      }
    }
    if (any) this.rows.upload();
    // 生成預警借用的列用完就還。
    for (const r of this.risingRows) this.rows.release(r);
    this.risingRows.length = 0;
    this.bubbles.count = bubbles;
    this.bubbles.visible = bubbles > 0;
    this.bubbleMaterial.uniforms.uTime!.value = time;
    this.bubbleMaterial.uniforms.uOpacity!.value = st.bubbleOpacity;
    (this.bubbleMaterial.uniforms.uShell!.value as THREE.Vector3).set(st.shellIdle, st.shellHit, st.shellLow);
    if (this.paletteSeen !== ROLE_PALETTE.version) {
      this.paletteSeen = ROLE_PALETTE.version;
      (this.bubbleMaterial.uniforms.uColor!.value as THREE.Color).setHex(roleHex('shield'));
    }
    if (bubbles > 0) {
      flush(this.bubbles.instanceMatrix, bubbles);
      flush(this.shellHits, bubbles);
      flush(this.shellLooks, bubbles);
    }
    for (const m of this.shieldMaterials.values()) {
      m.uniforms.uOpacity!.value = st.shieldOpacity;
      m.uniforms.uTime!.value = time;
    }
  }

  /** 一隻敵人的骨頭與狀態；回傳前傾角度（飛行）。 */
  private animate(e: Enemy, kind: Kind, s: Slot, time: number, dt: number, far: boolean, flying: boolean): number {
    const st = this.style;
    const row = s.row;
    const def = e.def;
    const r = e.attacks;
    const windup = r.phase === 'windup' ? r.windupProgress : 0;
    const alert = e.perception.detected || windup > 0;
    const calm = 1 - s.crown;
    s.eye = approach(s.eye, alert ? 1 : 0, dt / (alert ? st.eyeOpenTime : 0.6));
    s.crown = approach(s.crown, alert ? 1 : 0, dt / (alert ? st.crownTime : 0.9));
    // ── 骨頭（遠處只寫一次靜態姿勢）
    let pitch = 0;
    if (!far || !s.still) {
      const speed = e.loco.horizontalSpeed;
      const moving = far ? 0 : Math.min(1, speed / Math.max(0.5, def.movement.speed));
      const strideLen = st.strideLength * (def.movement.height / 1.85);
      const phase = (e.stride / Math.max(0.1, strideLen)) * Math.PI * 2 + e.animPhase;
      let bob = 0;
      let lean = 0;
      if (!far) {
        if (flying) {
          bob = (e.loco as FlyingLocomotion).dashing ? 0 : Math.sin(time * Math.PI * 2 * 0.7 + e.animPhase) * 0.18;
          pitch = -moving * st.flyLeanDeg * DEG;
        } else {
          bob = Math.abs(Math.sin(phase)) * st.bobHeight * moving;
          // 站著時緩慢的呼吸。
          lean = Math.sin(time * 1.3 + e.animPhase) * 0.012 * (1 - moving);
        }
        const kind2 = r.phase === 'windup' ? r.current?.kind : undefined;
        if (kind2 === 'leap' || kind2 === 'slam') {
          bob -= windup * st.windupCrouch * def.movement.height;
          lean -= windup * 0.1;
        }
      }
      const open = s.crown * s.crown * (3 - 2 * s.crown);
      const bow = -calm * st.headBowDeg * DEG;
      const rest = def.visual.crownRest ?? 0.82;
      const swing = Math.sin(phase) * st.legSwingDeg * DEG * moving;
      this.bone(kind, row, B.none, NO_PARENT, 0, 0, 0, 0, 0, 0);
      for (let b = B.legFL; b <= B.legBR; b++) this.bone(kind, row, b, NO_PARENT, LEG_SIGN[b]! * swing, 0, 0, 0, 0, 0);
      this.bone(kind, row, B.wheel, NO_PARENT, -e.stride / kind.wheelRadius, 0, 0, 0, 0, 0);
      this.bone(kind, row, B.bob, NO_PARENT, lean, 0, 0, 0, bob, 0);
      this.bone(kind, row, B.head, B.bob, bow, 0, 0, 0, 0, 0);
      this.bone(kind, row, B.maskL, B.head, 0, 0, 0, 0, 0, 0);
      this.bone(kind, row, B.maskR, B.head, 0, 0, 0, 0, 0, 0);
      this.bone(kind, row, B.crown, kind.crownOnHead ? B.head : B.bob, (1 - open) * -(def.visual.crownFold ?? 26) * DEG, 0, 0, 0, 0, 0, rest + (1 - rest) * open);
      const flap = far ? 0 : Math.sin(time * Math.PI * 2 * st.flapHz + e.animPhase) * st.flapDeg * DEG;
      this.bone(kind, row, B.flapL, B.bob, 0, 0, flap, 0, 0, 0);
      this.bone(kind, row, B.flapR, B.bob, 0, 0, -flap, 0, 0, 0);
      this.bone(kind, row, B.spin, B.bob, 0, far ? 0 : time * st.spinSpeed, 0, 0, 0, 0);
      const arm = (windup * (def.visual.armRaise ?? 0) - calm * st.armDroopDeg) * DEG;
      const sway = flying && !far ? Math.sin(time * 1.7 + e.animPhase) * 0.06 : 0;
      const spread = def.visual.armRaise ? windup * 0.5 : 0;
      this.bone(kind, row, B.armL, B.bob, arm + sway, 0, -spread, 0, 0, 0);
      this.bone(kind, row, B.armR, B.bob, arm - sway, 0, spread, 0, 0, 0);
      this.bone(kind, row, B.tail, B.bob, far ? 0 : Math.sin(time * 2.1 + e.animPhase) * 0.08 + windup * 0.3, 0, 0, 0, 0, 0);
      s.still = far;
    }
    // ── 狀態
    const flash = e.flash;
    // 發光亮度：預警時變亮；自爆（蟎雷）的預警閃爍越來越快；受擊時閃一下。
    let glowK = 1 + windup * st.windupGlow + flash * 0.6;
    if (r.phase === 'windup' && r.current?.selfDestruct) {
      const hz = 4 + 14 * windup;
      // 減少閃光：不閃，改成越接近引爆越亮。
      glowK = FX_LOOK_UNIFORMS.uFlicker.value < 1 || Math.sin(time * Math.PI * 2 * hz) > 0 ? 1.8 + windup : 0.35;
    }
    this.rows.state(row, glowK, s.eye, windup, flash * st.plateShake);
    this.writeStatus(e, s, row, dt);
    // 受擊閃白：護盾還在時由外殼的漣漪表示，機體只微微一亮；中了元素時也調淡，持續受擊時才看得到燒黑、蝕孔與跳電。
    const marked = s.ice > 0 || s.chill > 0 || s.burn > 0 || s.corrode > 0 || s.zap > 0;
    _tint.setHex(st.flashColor);
    this.rows.tint(row, _tint.r, _tint.g, _tint.b, Math.min(1, flash) * (e.defense.shield > 0 ? 0.15 : marked ? 0.2 : 0.4));
    const hp = e.hull / Math.max(1, e.maxHull);
    this.rows.wear(row, s.shed, hp < st.lowHealth ? Math.min(1, 0.45 + (1 - hp / st.lowHealth) * 0.55) : 0, Math.min(3, e.elite?.affixes.length ?? 0), s.stone);
    if (s.stone > 0) s.stone = Math.max(0, s.stone - dt * 1.6);
    // 布往移動的反方向飄（本地座標）。
    const vel = e.loco.velocity;
    const c = Math.cos(e.yaw);
    const n = Math.sin(e.yaw);
    this.rows.cloth(row, vel.x * c - vel.z * n, flying ? vel.y : 0, vel.x * n + vel.z * c, e.frozen ? 1 : 0);
    return pitch;
  }

  /** 元素狀態 → 表面（沒有狀態時全部是 0，著色器跳過整段）。 */
  private writeStatus(e: Enemy, s: Slot, row: number, dt: number): void {
    const st = this.style;
    const x = e.status as TargetStatus | null;
    const C = STATUS_CONFIG;
    s.burn = ease(st, dt, st.burnOut, s.burn, x ? Math.min(1, 0.25 + (0.75 * x.burnCount) / C.burn.maxStacks) * (x.burnCount > 0 ? 1 : 0) : 0);
    s.corrode = ease(st, dt, st.corrodeOut, s.corrode, x ? Math.min(1, 0.25 + (0.75 * x.corrodeCount) / C.corrode.maxStacks) * (x.corrodeCount > 0 ? 1 : 0) : 0);
    const frozen = x !== null && x.frozenTime > 0;
    // 解凍後表面還蓋著霜，慢慢褪掉。
    s.chill = frozen ? 1 : ease(st, dt, st.chillOut, s.chill, x ? x.chill : 0);
    s.zap = Math.max(0, s.zap - st.zapOut * dt);
    // 0.08 秒內整個包住；解凍時冰殼立刻碎掉（碎冰由特效接手）。
    s.ice = frozen ? Math.min(0.98, s.ice + dt / 0.08) : 0;
    const armor = e.defense.maxArmor > 0 && e.defense.armor > 0 && e.defense.armor < e.defense.maxArmor * st.looseArmor;
    const shock = Math.max(s.zap, x ? Math.min(1, x.shockTime / Math.max(0.05, C.arc.shockTime)) : 0);
    this.rows.status(row, s.burn, s.corrode, frozen ? 1.001 + Math.min(1, Math.max(0, 1 - x.frozenTime / Math.max(0.1, C.cryo.freezeTime))) * 0.99 : s.chill, shock + (armor ? 2 : 0));
    this.rows.mark(row, s.hx, s.hy, s.hz, s.ice);
  }

  private readonly risingRows: number[] = [];
  /** 上一個畫面的石像（和 rising 交換使用）。 */
  private risen: Rising[] = [];
  private risenCount = 0;

  /** 生成中：地面敵人從石板升起，飛行敵人從傳送環落下；還是石頭的顏色，眼縫沒亮。 */
  private renderRising(camera: Readonly<Vec3Like>): number {
    const n = this.risingCount;
    const now = this.rising;
    this.rising = this.risen;
    this.risen = now;
    this.risingCount = 0;
    this.risenCount = n;
    let drawn = 0;
    for (let i = 0; i < n; i++) {
      const r = now[i]!;
      // 面向玩家站起來。
      r.yaw = Math.atan2(r.x - camera.x, r.z - camera.z);
      const kind = this.kinds.get(r.def.id);
      // 前 35% 只有地面的字形，之後才升起。
      const t = Math.min(1, Math.max(0, (r.progress - 0.35) / 0.65));
      if (!kind || t <= 0 || this.rows.available === 0) continue;
      const k = 1 - (1 - t) ** 3;
      const row = this.rows.alloc();
      this.risingRows.push(row);
      this.rows.neutral(row);
      this.rows.state(row, 0, 0, 0, 0);
      this.rows.wear(row, 0, 0, r.tier, 1 - Math.max(0, (t - 0.8) / 0.2) * 0.6);
      const flying = r.def.locomotion === 'flying';
      const h = r.def.movement.height;
      const y = flying ? r.y + (1 - k) * DESCEND_HEIGHT : r.y - (1 - k) * (h + 0.1);
      _q.setFromEuler(_e.set(0, r.yaw, 0, 'YXZ'));
      _m.compose(_v.set(r.x, y, r.z), _q, _s.set(1, 1, 1));
      const d = Math.hypot(camera.x - r.x, camera.y - r.y, camera.z - r.z);
      this.put(kind, d < this.detail.mid ? 0 : d < this.detail.far ? 1 : 2, row, flying ? Math.min(0.998, t * 2) : 1);
      drawn++;
    }
    return drawn;
  }

  /** 碎片：重力、地面彈跳、旋轉；最後 30% 的壽命縮小。 */
  private renderDebris(dt: number): void {
    const st = this.style;
    let nr = 0;
    let ns = 0;
    let w = 0;
    const capS = this.debrisShard.instanceMatrix.count;
    for (let i = 0; i < this.chunkCount; i++) {
      const c = this.chunks[i]!;
      c.age += dt;
      if (c.age >= c.life) continue;
      // 保留：搬到前面（陣列保持緊密）。
      if (w !== i) {
        this.chunks[i] = this.chunks[w]!;
        this.chunks[w] = c;
      }
      w++;
      c.vy -= st.debrisGravity * dt;
      c.px += c.vx * dt;
      c.py += c.vy * dt;
      c.pz += c.vz * dt;
      c.ax += c.wx * dt;
      c.ay += c.wy * dt;
      c.az += c.wz * dt;
      const half = c.size * (c.shard ? 0.12 : 0.4);
      if (c.py - half < c.floor) {
        c.py = c.floor + half;
        if (c.vy < 0) c.vy = -c.vy * st.debrisBounce;
        c.vx *= 0.6;
        c.vz *= 0.6;
        c.wx *= 0.5;
        c.wy *= 0.5;
        c.wz *= 0.5;
        // 薄片落地後躺平。
        if (c.shard) {
          c.ax += (Math.round(c.ax / Math.PI) * Math.PI - c.ax) * 0.4;
          c.az += (Math.round(c.az / Math.PI) * Math.PI - c.az) * 0.4;
        }
      }
      const t = c.age / c.life;
      const s = c.size * (t > 0.7 ? Math.max(0.01, 1 - (t - 0.7) / 0.3) : 1);
      const mesh = c.shard ? this.debrisShard : this.debrisRock;
      if (c.shard && ns >= capS) continue;
      const j = c.shard ? ns++ : nr++;
      _q.setFromEuler(_e.set(c.ax, c.ay, c.az, 'XYZ'));
      _m.compose(_v.set(c.px, c.py, c.pz), _q, _s.set(s, s, s));
      _m.toArray(mesh.instanceMatrix.array, j * 16);
      const tint = mesh.geometry.getAttribute('aTint').array as Uint8Array;
      tint[j * 4] = c.r;
      tint[j * 4 + 1] = c.g;
      tint[j * 4 + 2] = c.b;
      tint[j * 4 + 3] = c.rough;
      const part = mesh.geometry.getAttribute('aPart').array as Uint8Array;
      part[j * 4 + 1] = c.mat;
      part[j * 4 + 3] = 1;
    }
    this.chunkCount = w;
    for (let k = 0; k < 2; k++) {
      const m = k === 0 ? this.debrisRock : this.debrisShard;
      const n = k === 0 ? nr : ns;
      m.count = n;
      m.visible = n > 0;
      if (n > 0) {
        flush(m.instanceMatrix, n);
        flush(m.geometry.getAttribute('aTint') as THREE.InstancedBufferAttribute, n);
        flush(m.geometry.getAttribute('aPart') as THREE.InstancedBufferAttribute, n);
      }
    }
  }

  /** 目前畫出的敵人數（監看；不含殘骸與生成中的）。 */
  get drawn(): number {
    let n = 0;
    for (const k of this.kinds.values()) n += k.count;
    return n;
  }

  /** 網格數（draw call 上限估計）。 */
  get meshCount(): number {
    let n = 0;
    for (const k of this.kinds.values()) n += k.levels.length + (k.shield ? 1 : 0);
    return n;
  }

  /** 每種敵人的網格數（文件、測試）。 */
  meshCountOf(defId: string): number {
    const k = this.kinds.get(defId);
    return k ? k.levels.length + (k.shield ? 1 : 0) : 0;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.lit.dispose();
    this.depth.dispose();
    this.rows.dispose();
    this.bubbleMaterial.dispose();
    for (const m of this.shieldMaterials.values()) m.dispose();
    this.bolts.dispose();
    this.telegraphs.dispose();
    this.root.removeFromParent();
  }
}

function flush(a: THREE.BufferAttribute, count: number): void {
  a.clearUpdateRanges();
  a.addUpdateRange(0, count * a.itemSize);
  a.needsUpdate = true;
}

function approach(v: number, to: number, step: number): number {
  return v < to ? Math.min(to, v + step) : Math.max(to, v - step);
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** 碎石：壓扁、削角的多面體（邊長約 1）。 */
function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.DodecahedronGeometry(0.5, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.22 * Math.sin(x * 9 + y * 5) * Math.cos(z * 7 - x * 3);
    p.setXYZ(i, x * k * 1.15, y * k * 0.78, z * k);
  }
  g.computeVertexNormals();
  return finishDebris(g);
}

/** 外甲碎片：不規則的薄片（XZ 平面，直徑約 1）。 */
function shardGeometry(): THREE.BufferGeometry {
  const ring: [number, number][] = [[-0.46, -0.2], [-0.12, -0.46], [0.34, -0.36], [0.5, 0.06], [0.2, 0.44], [-0.3, 0.36]];
  const shape = new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -0.04, 0);
  return finishDebris(g.index ? g.toNonIndexed() : g);
}

function finishDebris(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const mask = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) mask.set([20, 255, 30, 128], i * 4);
  g.setAttribute('aMask', new THREE.BufferAttribute(mask, 4, true));
  return g;
}
