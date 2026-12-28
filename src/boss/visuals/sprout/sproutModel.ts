// 萌芽主機。八棱種莢的外緣和四片萼瓣沿用共用受擊體，琥珀色只留給可破壞的部位。
import type { EnemyVisualDef, VisualPart } from '@/ai/EnemyDef';
import { block, diamond, lathe, plate } from '@/ai/warden/parts';
import { BOSS_SHAPE as S } from '@/boss/Boss';
import { FLAT, arc, coreGem, emitter, layFlat, turned } from '@/boss/visuals/coreParts';

export const SPROUT_BONES = {
  petals: ['legFL', 'legFR', 'legBL', 'legBR'],
  emitters: ['armL', 'armR'],
  gems: ['maskL', 'maskR'],
  core: 'head',
} as const;

const bark = 0x504336;
const jade = 0x45674d;
const bone = 0xe3d8af;
const skin = { color: jade, roughness: 0.72, metalness: 0.08 };
const shell = { thickness: 0.12, bevel: 0.03 };

function calyx(i: number): VisualPart[] {
  const anim = SPROUT_BONES.petals[i]!;
  const a = 45 + 90 * i;
  const y = S.petalY + (i % 2) * 0.02;
  return [
    layFlat(plate([[0.06, 0], ...arc(S.hingeRadius, -44, 44, 8)], [0, 0, y], 'mask', anim,
      { thickness: 0.2, bevel: 0.05, color: 0x943f59 }), a),
    layFlat(plate([[0.1, 0], [1.2, -0.88], [1.77, -0.3], [1.77, 0.3], [1.2, 0.88]],
      [0, 0, y + 0.105], 'trim', anim, { color: 0xdc887b, thickness: 0.035 }), a),
    layFlat(plate([[0.18, 0], [1.42, -0.09], [1.8, 0], [1.42, 0.09]],
      [0, 0, y + 0.13], 'trim', anim, { color: bone, thickness: 0.04 }), a),
  ];
}

// 前後兩面都有沉入萼片裡的陶面具。眉骨向兩頰延伸，眼縫用敵方訊號色。
function face(): VisualPart[] {
  const z = -FLAT;
  const parts: VisualPart[] = [
    plate([[-0.75, 1.05], [0, 1.34], [0.75, 1.05], [0.62, 0.04], [0, -0.55], [-0.62, 0.04]],
      [0, 0, z], 'mask', 'bob', { ...shell, color: bone }),
    diamond([0.19, 0.78, 0.22], [0, 0.27, z - 0.08], 'trim', 'bob', { color: 0xb0a47c }),
  ];
  for (const s of [-1, 1]) {
    parts.push(block([0.49, 0.09, 0.07], [s * 0.36, 0.42, z - 0.08], 'eye', 'bob', { rot: [0, 0, s * 15] }),
      block([0.68, 0.13, 0.12], [s * 0.4, 0.64, z - 0.1], 'trim', 'bob', { color: jade, rot: [0, 0, s * 20] }));
  }
  return parts;
}

function parts(): VisualPart[] {
  const out: VisualPart[] = [];
  // 每次脫落四片。外層是淺綠苞片，剝開才露出深紫的內層。
  for (let layer = 0; layer < 3; layer++) {
    for (const a of [45, 135, 225, 315]) {
      out.push(turned(plate([[-0.77, -0.24], [0, -0.42], [0.77, -0.24], [0.63, 0.06], [0, 0.45], [-0.63, 0.06]],
        [0, -0.22 + layer * 0.59, -FLAT - 0.035], 'plate', 'bob', { ...shell, color: [0x77925c, 0x96b278, 0xbace88][layer]! }), a));
    }
  }
  out.push(
    lathe([[2.12, -0.59], [2.36, -0.48], [2.36, 1.34], [2.28, 1.42], [S.innerRadius, 1.42], [1.4, 0], [0.02, -0.4]],
      [0, 0, 0], 'mask', 'bob', { sides: 8, flat: true, color: 0x61334c }),
    block([S.baseHalf[0] * 2, S.baseHalf[1] * 2, S.baseHalf[2] * 2], [0, S.baseY, 0], 'body', 'bob', { color: bark, bevel: 0.08 }),
    { shape: 'sphere', size: [1.6, 1.6, 1.6], offset: [0, S.keelY, 0], material: 'trim', anim: 'bob', ...skin },
    ...face(), ...face().map((p) => turned(p, 180)),
    ...[0, 1, 2, 3].flatMap(calyx),
    ...emitter(0, 'armL', 'maskL', skin), ...emitter(1, 'armR', 'maskR', skin),
    coreGem('head'),
  );
  return out;
}

export const SPROUT_CORE: EnemyVisualDef = {
  bodyColor: bark, trimColor: jade, plateColor: 0x92ad71,
  plateFinish: [0.65, 0.04], focus: [0, 0.4, 0], parts: parts(),
};
