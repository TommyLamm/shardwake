// 自動試玩機器人（M5-08）：在遊戲頁面裡執行（scripts/playthrough.mjs 以字串注入，不能引用這個檔案以外的東西）。
//
// 規則：
//   - 只透過 input.setFrameSource 給輸入（移動、視角、按鍵），和玩家的按鍵走同一條路。不傳送、不開無敵、不改數值，也不直接呼叫任務流程。
//     錨點站的任務終端例外：走到終端按互動鍵打開畫面後，種子與選項用畫面同一組 setSelection／setSeed 設定，再點「出發」按鈕。
//   - 讀取遊戲狀態（敵人位置、場地攻擊、導航網格）只用來決定輸入，等於一個反應很好但不會背版的玩家：
//     視角有轉速上限與瞄準誤差，換目標有反應時間。
//   - 加速：game.frame 直接以固定的 1/60 秒連續推進（每畫面 2 個 120 Hz 固定步），略過 WebGL 繪製。模擬步長與步數和正常遊玩相同。
export function installPlaythroughBot(opts) {
  const sw = window.__shardwake;
  const BIT = sw.actionBit;
  const cfg = Object.assign(
    {
      /** 瞄準：最大轉速（度/秒）、收斂速度（1/s）、誤差（度，緩慢漂移的標準差）、換目標的反應時間（s）、後座補償比例。 */
      turnRate: 540,
      aimGain: 13,
      aimNoise: 0.7,
      reaction: 0.25,
      recoilComp: 0.8,
      /** 沒有進展超過這麼多秒就記錄卡住。 */
      stuckSeconds: 12,
      /** 同一個目標卡住幾次後放棄。 */
      maxStuck: 25,
      seed: 1,
      timeLimit: 2400,
    },
    opts,
  );
  const DEG = Math.PI / 180;
  const hz = sw.game.loop.config.hz;
  const DT = 1 / hz;
  let rs = (cfg.seed * 2654435761) >>> 0 || 1;
  const rnd = () => {
    rs ^= rs << 13;
    rs ^= rs >>> 17;
    rs ^= rs << 5;
    rs >>>= 0;
    return rs / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };
  const h2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const V = (p) => (Array.isArray(p) ? { x: p[0], y: p[1], z: p[2] } : { x: p.x, y: p.y, z: p.z });
  const r1 = (n) => Math.round(n * 10) / 10;
  const fmt = (p) => [r1(p.x), r1(p.y), r1(p.z)];

  const flow = sw.missionFlow.flow;
  const sys = sw.boss.system;
  const player = sw.player;
  const interaction = sw.game.getSystem('interaction');

  // ── 狀態與記錄 ─────────────────────────────────────────
  const S = {
    t: 0,
    steps: 0,
    yaw: 0,
    pitch: 0,
    noise: { y: 0, p: 0 },
    held: 0,
    prev: 0,
    wish: null, // {x,z} 世界方向
    aim: null, // 瞄準點
    aimKind: '',
    fire: false,
    tap: 0,
    keys: new Map(), // 動作 → 剩餘步數
    path: [],
    pathGoal: null,
    pathIdx: 0,
    pathAge: 99,
    pathPartial: false,
    link: false,
    target: null,
    targetSince: 0,
    strafe: null,
    strafeUntil: 0,
    cover: null,
    coverUntil: 0,
    best: Infinity,
    goalKey: '',
    progressAt: 0,
    stuckAt: {},
    unstickUntil: 0,
    unstick: null,
    climb: null,
    jumpPhase: 0,
    done: null,
  };
  const R = { shots: 0, pelletsHit: 0, hitShots: 0, bossShots: 0, bossHits: 0, damageTaken: {}, deaths: [], stuck: [], falls: 0, ammoUsed: { normal: 0, special: 0, heavy: 0 }, ammoPicked: { normal: 0, special: 0, heavy: 0 }, dryFire: 0, emptyTime: 0, waves: 0, rooms: [], bossPhases: [], bossEnds: [], bossAttacks: {}, climbs: { tries: 0, ok: 0 }, grapples: 0, dashes: 0, jumps: 0, notes: [] };
  const run = () => flow.run;
  const roomOf = (p) => {
    const r = run();
    if (!r) return null;
    const i = flow.roomAt(p, 0);
    if (i !== null) return `${i}:${r.mission.layout.rooms[i].moduleId}`;
    return r.inArena ? 'arena' : null;
  };
  const progress = () => (S.progressAt = S.t);
  const on = (n, f) => sw.bus.on(n, f);
  let lastShotHit = -1;
  on('weapon:fire', (e) => {
    R.shots++;
    if (sys.active) R.bossShots++;
    S.lastShotId = e.shotId;
  });
  on('combat:hit', (e) => {
    R.pelletsHit += e.hits;
    // 命中率以「有打中的發數」計（霰彈一發多顆只算一次；同一步的多次命中也只算一次）。
    if (S.lastShotId !== lastShotHit) {
      R.hitShots++;
      if (sys.active) R.bossHits++;
      lastShotHit = S.lastShotId;
    }
    progress();
  });
  on('player:damaged', (e) => {
    const k = String(e.weaponId || e.source || '?').replace(/#?\d+/g, '');
    R.damageTaken[k] = r1((R.damageTaken[k] ?? 0) + e.amount);
  });
  on('player:died', (e) => {
    R.deaths.push({ t: r1(run()?.stats.time ?? 0), pos: fmt(player.position), room: roomOf(player.position), stage: run()?.stageKind ?? null, by: e.weaponId || e.source, bossPhase: sys.active ? sys.boss.phaseIndex : null });
    resetMove();
    progress();
  });
  on('level:respawn', () => {
    R.falls++;
    R.notes.push(`${r1(S.t)}s 掉落 ${JSON.stringify(S.lastPos)} ${S.goalKey}`);
    resetMove();
  });
  on('weapon:dryFire', () => R.dryFire++);
  on('player:grappleAttach', () => R.grapples++);
  on('player:dash', () => R.dashes++);
  on('player:jump', () => R.jumps++);
  on('encounter:wave', () => (R.waves++, progress()));
  on('encounter:end', (e) => R.rooms.push({ room: roomOf(player.position), result: e.result, time: r1(e.time), kills: e.kills }));
  on('boss:phase', (e) => (R.bossPhases.push({ t: r1(sys.time), phase: e.phase, stage: e.stage }), progress()));
  on('boss:attack', (e) => e.stage === 'fire' && (R.bossAttacks[e.attack] = (R.bossAttacks[e.attack] ?? 0) + 1));
  on('boss:end', (e) => R.bossEnds.push({ result: e.result, time: r1(e.time), phase: e.phase }));
  const pools = sw.ammoPools;
  const poolAmount = (id) => pools.amounts[id] ?? 0;
  on('loot:pickup', (e) => {
    if (e.kind === 'ammo' && e.pool) R.ammoPicked[e.pool] += e.amount;
  });

  function resetMove() {
    S.path = [];
    S.pathGoal = null;
    S.strafe = null;
    S.cover = null;
    S.climb = null;
    S.target = null;
    S.unstick = null;
    S.best = Infinity;
    S.jumpPhase = 0;
  }
  const press = (a, steps = 4) => S.keys.set(a, Math.max(S.keys.get(a) ?? 0, steps));

  // ── 世界查詢 ─────────────────────────────────────────
  const feet = () => player.position;
  const eye = () => ({ x: feet().x, y: feet().y + player.state.eyeHeight, z: feet().z });
  const los = (a, b) => sw.enemies.lineOfSight(a, b);
  const navPoint = (p) => {
    const o = { x: 0, y: 0, z: 0 };
    return sw.nav.closestPoint(p, o) ? o : null;
  };
  const arenaInfo = () => {
    const r = run();
    if (!r) return null;
    if (S.arena?.run === r) return S.arena;
    const a = r.plan.arena;
    const prim = (re) => a.primitives.filter((p) => re.test(p.id)).map((p) => V(p.pos));
    const door = V(r.mission.layout.bossDoor.world.pos);
    const g = a.geometry;
    S.arena = {
      run: r,
      g,
      center: { x: g.center[0], y: g.floorY, z: g.center[1] },
      pylons: prim(/boss-pylon-\d$/),
      platforms: prim(/boss-platform-\d$/).map((p) => ({ x: p.x, y: g.floorY + 12, z: p.z })),
      cp: V(a.checkpoint.pos),
      door,
    };
    return S.arena;
  };

  // ── 導航 ─────────────────────────────────────────────
  function plan(goal) {
    const from = navPoint(feet()) ?? V(feet());
    const out = [];
    const n = sw.nav.findPath(from, goal, out);
    S.path = out.slice(0, n).map(V);
    S.pathGoal = V(goal);
    S.pathIdx = Math.min(1, Math.max(0, n - 1));
    S.pathAge = 0;
    const end = S.path[S.path.length - 1];
    S.pathPartial = !end || h2(end, goal) > 2.5 || Math.abs(end.y - goal.y) > 3;
  }
  const isLink = (a, b) => {
    for (const l of sw.nav.links) {
      if ((h2(a, l.start) < 1.2 && Math.abs(a.y - l.start.y) < 1.5 && h2(b, l.end) < 1.2 && Math.abs(b.y - l.end.y) < 1.5) || (h2(b, l.start) < 1.2 && Math.abs(b.y - l.start.y) < 1.5 && h2(a, l.end) < 1.2 && Math.abs(a.y - l.end.y) < 1.5)) return true;
    }
    return false;
  };
  function remaining() {
    const p = S.path;
    if (!p.length) return Infinity;
    let d = 0;
    let q = feet();
    for (let i = S.pathIdx; i < p.length; i++) {
      d += d3(q, p[i]);
      q = p[i];
    }
    return d;
  }
  /** 空中的補救：還差水平距離或高度時二段跳，再不夠就噴射。 */
  function airAssist(to) {
    const st = player.state;
    if (st.grounded) return;
    const f = feet();
    const vy = player.velocity.y;
    const dh = to.y - f.y;
    const dist = h2(f, to);
    const sp = Math.max(3, Math.hypot(player.velocity.x, player.velocity.z));
    // 以目前速度落到目標高度前能不能到。
    const disc = vy * vy - 2 * 24 * dh;
    const tLand = disc < 0 ? -1 : (vy + Math.sqrt(disc)) / 24;
    const short = tLand < 0 || tLand * sp < dist - 0.8;
    if (!short) return;
    if (vy < 2.5 && st.abilities.doubleJump.remaining > 0 && !S.keys.has('jump')) press('jump', 3);
    else if (vy < 2 && st.abilities.doubleJump.remaining === 0 && st.abilities.jet.fuel > 0.02) S.jet = true;
  }
  /** 沿導航網格走到 goal；到了回傳 true。 */
  function follow(goal, tol = 1.2, sprint = true) {
    const f = feet();
    S.pathAge += DT;
    const grounded = player.state.grounded;
    if (!S.pathGoal || d3(S.pathGoal, goal) > 1 || (S.pathAge > 0.8 && grounded && !S.link)) plan(goal);
    if (h2(f, goal) < tol && Math.abs(f.y - goal.y) < 2.2) return true;
    const p = S.path;
    if (p.length === 0) {
      S.wish = dir2(f, goal);
      return false;
    }
    while (S.pathIdx < p.length - 1 && h2(f, p[S.pathIdx]) < (S.link ? 0.7 : 0.55) && Math.abs(f.y - p[S.pathIdx].y) < 1.6 && (grounded || !S.link)) {
      S.pathIdx++;
      S.link = isLink(p[S.pathIdx - 1], p[S.pathIdx]);
      S.linkFrom = p[S.pathIdx - 1];
      if (S.link) S.linkJump = true;
    }
    const w = p[S.pathIdx];
    // 部分路徑走完了：直接往目標走（例如目標在網格外）。
    const to = S.pathIdx === p.length - 1 && h2(f, w) < 0.6 ? goal : w;
    S.wish = dir2(f, to);
    S.moveTo = to;
    const d = h2(f, to);
    if (grounded && S.link && S.linkJump) {
      const up = to.y - f.y;
      if (up > -0.4 || d > 2) {
        if (up > 0.45 && d > 5.5) {
          // 還太遠：先走近。
        } else press('jump', 3);
      }
      if (S.keys.has('jump')) S.linkJump = false;
    }
    if (S.link && grounded && !S.keys.has('jump') && d > 1 && S.t - (S.linkRetry ?? 0) > 0.8) {
      S.linkJump = true;
      S.linkRetry = S.t;
    }
    airAssist(to);
    // 矮牆：膝蓋高度被擋、頭頂沒有擋 → 跳（可攀爬）。
    if (grounded && S.steps % 12 === 0 && S.wish) {
      const v = { x: S.wish.x, y: 0, z: S.wish.z };
      const low = sw.physics.raycast({ x: f.x, y: f.y + 0.55, z: f.z }, v, 0.9);
      if (low && low.normal.y < 0.5 && !sw.physics.raycast({ x: f.x, y: f.y + 2.3, z: f.z }, v, 1.3) && Math.hypot(player.velocity.x, player.velocity.z) < 3) press('jump', 3);
    }
    // 沒有敵人時的長直線：Dash（充能滿才用）。
    if (sprint && grounded && !S.link && !S.target && d > 11 && player.state.abilities.dash.charges === player.state.abilities.dash.maxCharges && S.steps % 60 === 0) press('dash', 3);
    return false;
  }
  function dir2(a, b) {
    const x = b.x - a.x;
    const z = b.z - a.z;
    const l = Math.hypot(x, z);
    return l < 0.05 ? null : { x: x / l, z: z / l };
  }

  // ── 競技場移動（沒有導航網格：直線 + 繞過柱子）─────────────────
  function arenaSteer(to) {
    const A = arenaInfo();
    const f = feet();
    let w = dir2(f, to);
    if (!w) return;
    if (f.y < A.g.floorY + 9) {
      for (const c of A.pylons) {
        const dx = c.x - f.x;
        const dz = c.z - f.z;
        const along = dx * w.x + dz * w.z;
        if (along < 0 || along > Math.min(9, h2(f, to))) continue;
        const side = dx * -w.z + dz * w.x; // 柱子在左（>0）或右
        const perp = Math.abs(side);
        if (perp > 4.4) continue;
        const s = side > 0 ? -1 : 1;
        const k = Math.min(1.6, (4.6 - perp) / Math.max(1.5, along - 2.5) + 0.4);
        w = { x: w.x + -w.z * s * k, z: w.z + w.x * s * k };
        const l = Math.hypot(w.x, w.z);
        w = { x: w.x / l, z: w.z / l };
      }
    }
    S.wish = w;
    S.moveTo = to;
  }

  // ── 武器 ─────────────────────────────────────────────
  const W = sw.weapons;
  const PREF = {
    assaultRifle: (d) => (d < 45 ? 1 : 0.6),
    smg: (d) => (d < 16 ? 1.05 : 0.5),
    shotgun: (d) => (d < 9 ? 1.4 : d < 14 ? 0.7 : 0.1),
    handCannon: (d) => (d < 35 ? 0.9 : 0.6),
    railSniper: (d) => (d > 28 ? 1.15 : 0.55),
    plasmaLauncher: (d) => (d > 9 && d < 40 ? 0.75 : 0.05),
    burstRifle: (d) => (d < 45 ? 1 : 0.6),
    machineGun: (d) => (d < 35 ? 1 : 0.5),
    beamGun: (d) => (d < 25 ? 1 : 0.2),
  };
  const archetype = (w) => w.def.archetype ?? w.def.id;
  function usable(w) {
    if (!w) return false;
    if (w.heatDef) return true;
    return w.ammo > 0 || w.reserve > 0;
  }
  function chooseWeapon(dist, big) {
    const cur = W.active;
    let best = -1;
    let bs = -1;
    let curS = -1;
    W.slots.forEach((w, i) => {
      if (!usable(w)) return;
      let s = (PREF[archetype(w)] ?? (() => 0.8))(dist);
      if (big && archetype(w) === 'plasmaLauncher' && dist > 8) s = 1.5;
      if (!w.heatDef && w.ammo === 0) s *= 0.6;
      if (w === cur) curS = s;
      if (s > bs) {
        bs = s;
        best = i;
      }
    });
    if (best < 0) return false;
    if (W.slots[best] !== cur && (curS < 0 || bs > curS + 0.25) && W.phase !== 'swapping' && !S.keys.has(`weapon${best + 1}`) && S.t - (S.swapAt ?? -9) > 1) {
      press(`weapon${best + 1}`, 3);
      S.swapAt = S.t;
    }
    return true;
  }

  // ── 瞄準與開火 ─────────────────────────────────────────
  function setAim(point, kind, radius, id, vel) {
    const w = W.active;
    let p = V(point);
    const e = eye();
    const d = d3(e, p);
    const spd = w?.def.projectile?.speed ?? 0;
    if (spd > 0) {
      const t = Math.min(1.2, d / spd);
      if (vel) p = { x: p.x + vel.x * t, y: p.y + vel.y * t, z: p.z + vel.z * t };
      p.y += 0.5 * (w.def.projectile.gravity ?? 0) * t * t;
    }
    S.aim = p;
    S.aimKind = kind;
    S.aimRadius = radius;
    if (id !== S.aimId) {
      S.aimId = id;
      S.aimSince = S.t;
    }
  }
  function look(point, kind = 'look') {
    S.aim = V(point);
    S.aimKind = kind;
    S.aimRadius = 0.2;
  }

  // ── 目標選擇 ─────────────────────────────────────────
  const vel = new Map();
  function enemyList() {
    if (S.listAt === S.steps) return S.list;
    if (S.list && S.steps - S.listAt < 12) return S.list.filter((x) => x.e.alive);
    const e0 = eye();
    const out = [];
    for (const e of sw.enemies.enemies) {
      if (!e.alive) continue;
      const c = e.getCenter({ x: 0, y: 0, z: 0 });
      const v = vel.get(e.id);
      const dtv = v ? (S.steps - v.s) * DT : 0;
      const vv = v && dtv > 0 && dtv < 1 ? { x: (c.x - v.p.x) / dtv, y: (c.y - v.p.y) / dtv, z: (c.z - v.p.z) / dtv } : { x: 0, y: 0, z: 0 };
      vel.set(e.id, { s: S.steps, p: V(c) });
      const top = { x: 0, y: 0, z: 0 };
      e.eye(top);
      const vc = los(e0, c);
      const vh = vc || los(e0, top);
      out.push({ e, c, top, d: d3(e0, c), visible: vh, aim: vc ? c : top, v: vv });
    }
    S.list = out;
    S.listAt = S.steps;
    return out;
  }
  function pickTarget(list) {
    let best = null;
    let bs = Infinity;
    for (const x of list) {
      if (!x.visible || x.d > 70) continue;
      let s = x.d;
      if (x.e === S.target) s -= 6;
      if (x.e.def.id === 'longsight') s -= 8;
      if (x.e.flying) s -= 8;
      if (x.e.def.id === 'mite' || x.e.def.id === 'hound') s -= 6;
      if (x.e.def.frontShield && x.e.shieldUp) s += 8;
      if (s < bs) {
        bs = s;
        best = x;
      }
    }
    return best;
  }
  /** 導航網格上的橫移點：看得到目標、在喜好距離內、離爆炸落點與近戰敵人遠。 */
  function strafePoint(tgt, list) {
    const f = feet();
    let best = null;
    let bs = -Infinity;
    const flank = tgt.e.def.frontShield && tgt.e.shieldUp;
    for (let i = 0; i < 14; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 3 + rnd() * 6;
      let p = { x: f.x + Math.cos(a) * r, y: f.y, z: f.z + Math.sin(a) * r };
      if (flank) {
        const base = Math.atan2(f.z - tgt.c.z, f.x - tgt.c.x);
        const b = base + (S.flankDir ?? (S.flankDir = rnd() < 0.5 ? 1 : -1)) * (0.6 + rnd() * 0.9);
        const rr = 6 + rnd() * 3;
        p = { x: tgt.c.x + Math.cos(b) * rr, y: f.y, z: tgt.c.z + Math.sin(b) * rr };
      }
      const n = navPoint(p);
      if (!n || h2(n, p) > 1 || Math.abs(n.y - f.y) > 2) continue;
      let s = 0;
      const d = h2(n, tgt.c);
      if (!flank) s -= d < 8 ? (8 - d) * 1.5 : d > 24 ? (d - 24) * 0.7 : 0;
      if (los({ x: n.x, y: n.y + 1.6, z: n.z }, tgt.c)) s += 5;
      s -= dangerAt(n) * 6;
      // 橫著走（垂直於目標方向）比較不容易被打中。
      const mv = dir2(f, n);
      const tv = dir2(f, tgt.c);
      if (mv && tv) s += (1 - Math.abs(mv.x * tv.x + mv.z * tv.z)) * 4;
      for (const x of list) if (x.e !== tgt.e && h2(n, x.c) < 5) s -= 3;
      s += rnd();
      if (s > bs) {
        bs = s;
        best = n;
      }
    }
    return best;
  }
  /** 一般場地的危險：拋射物落點、堡壘的震地。 */
  function dangerAt(p) {
    let d = 0;
    sw.enemies.ordnance.pool.forEachActive((s) => {
      if (d3(p, s.landing) < s.radius + 0.6) d += 1;
    });
    for (const e of sw.enemies.enemies) if (e.alive && e.def.id === 'bulwark' && h2(p, e.position) < 6) d += 0.6;
    return d;
  }
  function coverPoint(list) {
    const f = feet();
    const seen = list.filter((x) => x.d < 60);
    let best = null;
    let bs = Infinity;
    for (let i = 0; i < 40; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 3 + rnd() * 18;
      const p = { x: f.x + Math.cos(a) * r, y: f.y, z: f.z + Math.sin(a) * r };
      const n = navPoint(p);
      if (!n || h2(n, p) > 1) continue;
      const h = { x: n.x, y: n.y + 1.3, z: n.z };
      let open = 0;
      for (const x of seen) if (los(h, x.top)) open++;
      const s = h2(n, f) + open * 9 + dangerAt(n) * 10;
      if (s < bs) {
        bs = s;
        best = n;
      }
    }
    return best;
  }

  // ── 任務行為 ─────────────────────────────────────────
  function goalKey(k) {
    if (S.goalKey !== k) {
      S.goalKey = k;
      S.best = Infinity;
      progress();
    }
  }
  function track(rem) {
    if (rem < S.best - 0.4) {
      S.best = rem;
      progress();
    }
  }
  function goTo(goal, key, tol) {
    goalKey(key);
    const r = follow(goal, tol);
    track(remaining());
    if (!S.aim && S.wish) {
      const f = feet();
      const to = S.moveTo ?? goal;
      look({ x: f.x + S.wish.x * 8, y: eye().y + Math.max(-4, Math.min(4, to.y - f.y)) * 0.5, z: f.z + S.wish.z * 8 });
    }
    return r;
  }

  function fight(list) {
    const h = sw.health.state;
    const tgt = pickTarget(list);
    const f = feet();
    // 護盾見底：躲起來等回復（回復延遲 3 秒）。躲藏點曝光了就換一個。
    if (((h.shield < 20 && h.health < 90) || h.shield < 3) && !S.cover && S.t > (S.coverNext ?? 0)) {
      S.cover = coverPoint(list);
      S.coverUntil = S.t + 10;
      S.coverNext = S.t + 11;
      S.coverMoved = S.t;
    }
    if (S.cover && S.t - S.coverMoved > 1.2 && h2(f, S.cover) < 1.2 && list.some((x) => x.visible && x.d < 45)) {
      S.cover = coverPoint(list) ?? S.cover;
      S.coverMoved = S.t;
    }
    if (S.cover && (S.t > S.coverUntil || h.shield > h.maxShield * 0.85)) S.cover = null;
    if (tgt) {
      if (S.target !== tgt.e) {
        S.target = tgt.e;
        S.targetSince = S.t;
        S.flankDir = null;
      }
      const c = tgt.aim;
      const live = tgt.e.getCenter({ x: 0, y: 0, z: 0 });
      const p = tgt.aim === tgt.c ? live : tgt.e.eye({ x: 0, y: 0, z: 0 });
      setAim(p, 'enemy', Math.max(0.25, (tgt.e.def.movement?.radius ?? 0.4) * 0.8), tgt.e.id, tgt.v);
      chooseWeapon(d3(eye(), c), tgt.e.def.id === 'bulwark');
    } else S.target = null;
    const ignore = goalKey;
    if (S.cover) {
      ignore('cover');
      follow(S.cover, 0.8, false);
      if (dangerAt(f) > 0 && S.wish) press('dash', 3);
      progressIf(true, 'cover');
      return;
    }
    if (tgt) {
      goalKey(`fight:${tgt.e.id}`);
      const near = list.some((x) => x.d < 4);
      if (!S.strafe || S.t > S.strafeUntil || h2(f, S.strafe) < 0.8 || (dangerAt(f) > 0 && dangerAt(S.strafe) > 0)) {
        S.strafe = strafePoint(tgt, list);
        S.strafeUntil = S.t + 1.6;
      }
      if (S.strafe) follow(S.strafe, 0.5, false);
      boltDash();
      grenade(tgt);
      S.ads = tgt.d > 14;
      if (tgt.d > 45) follow(navPoint(tgt.c) ?? tgt.c, 3);
      if ((near || dangerAt(f) > 0.9) && player.state.abilities.dash.charges > 0 && S.steps % 40 === 0) press('dash', 3);
      return;
    }
    // 看不到任何敵人：走向最近的（走路距離）。
    let best = null;
    let bd = Infinity;
    for (const x of list) {
      if (x.d < bd) {
        bd = x.d;
        best = x;
      }
    }
    if (best) {
      S.strafe = null;
      const g = navPoint(best.c) ?? navPoint({ x: best.c.x, y: best.c.y - 5, z: best.c.z }) ?? V(best.c);
      goalKey(`hunt:${best.e.id}`);
      follow(g, 1.5);
      track(remaining());
      S.huntInfo = { def: best.e.def.id, at: fmt(best.c), dist: r1(best.d), state: best.e.brain?.state ?? null };
      // 路徑走到底仍看不到：換個位置看。
      if (S.t - S.progressAt > 3) {
        if (!S.peek || h2(f, S.peek) < 1 || S.t > S.peekUntil) {
          for (let i = 0; i < 24; i++) {
            const a = rnd() * 6.283;
            const r = 3 + rnd() * 14;
            const n = navPoint({ x: best.c.x + Math.cos(a) * r, y: f.y, z: best.c.z + Math.sin(a) * r });
            if (n && los({ x: n.x, y: n.y + 1.6, z: n.z }, best.c)) {
              S.peek = n;
              S.peekUntil = S.t + 5;
              break;
            }
          }
        }
        if (S.peek && S.t < S.peekUntil) follow(S.peek, 0.8);
      }
      if (S.moveTo && S.wish) look({ x: f.x + S.wish.x * 8, y: eye().y, z: f.z + S.wish.z * 8 });
    }
  }
  /** 快打到自己的能量彈：往旁邊 Dash（只在地面、落點仍在導航網格上）。 */
  function boltDash() {
    const st = player.state;
    if (st.abilities.dash.charges < 1 || !st.grounded || S.link || S.t - (S.dashAt ?? -9) < 0.45) return;
    const c = { x: feet().x, y: feet().y + 1, z: feet().z };
    let hit = null;
    sw.enemies.bolts.pool.forEachActive((b) => {
      const rx = c.x - b.position.x;
      const ry = c.y - b.position.y;
      const rz = c.z - b.position.z;
      const v2 = b.velocity.x ** 2 + b.velocity.y ** 2 + b.velocity.z ** 2 || 1;
      const t = (rx * b.velocity.x + ry * b.velocity.y + rz * b.velocity.z) / v2;
      if (t < 0.02 || t > 0.22) return;
      const m = Math.hypot(rx - b.velocity.x * t, ry - b.velocity.y * t, rz - b.velocity.z * t);
      if (m < 0.8) hit = b;
    });
    if (!hit) return;
    const l = Math.hypot(hit.velocity.x, hit.velocity.z) || 1;
    for (const s of rnd() < 0.5 ? [1, -1] : [-1, 1]) {
      const w = { x: (-hit.velocity.z / l) * s, z: (hit.velocity.x / l) * s };
      const to = { x: feet().x + w.x * 7, y: feet().y, z: feet().z + w.z * 7 };
      const ok = run()?.inArena ? bossDanger(to, false) < 5 : sw.nav.isOnMesh(to, 0.6, 1.2);
      if (!ok) continue;
      S.wish = w;
      press('dash', 3);
      S.dashAt = S.t;
      return;
    }
  }
  /** 手雷：中距離的地面目標（有充能時）。 */
  function grenade(tgt) {
    if (tgt.e.flying || tgt.d < 8 || tgt.d > 24 || S.t - (S.grenadeAt ?? -99) < 3 || S.aimError > 0.05) return;
    press('grenade', 3);
    S.grenadeAt = S.t;
    R.grenades = (R.grenades ?? 0) + 1;
  }
  function progressIf(ok, _why) {
    // 躲藏最多 9 秒，不算卡住。
    if (ok && S.t - S.progressAt > 5) S.progressAt = S.t - 5;
  }

  function useItem(kindFilter, key, hold) {
    // 走到可互動物旁邊、看著它、按（住）互動鍵。
    let item = null;
    for (const it of interaction.items) if (it.enabled() && kindFilter(it)) item = it;
    if (!item) return false;
    const p = item.getPosition({ x: 0, y: 0, z: 0 });
    const f = feet();
    const use = (item.useRange ?? 2.6) - 0.3;
    if (d3(eye(), p) > use) {
      const n = navPoint(p) ?? navPoint({ x: p.x, y: p.y - 1, z: p.z }) ?? V(p);
      goTo(n, key, 0.3);
      if (h2(f, p) < 3.5) look(p);
      if (h2(f, n) < 0.4 && d3(eye(), p) > use) S.wish = dir2(f, p);
      return true;
    }
    look(p);
    S.wish = null;
    goalKey(`${key}:use`);
    if (interaction.state.focused === item && interaction.state.inRange) {
      if (hold) press('interact', 2);
      else if (S.steps % 40 === 0) press('interact', 6);
    }
    return true;
  }

  function lootGoal() {
    const f = feet();
    const h = sw.health.state;
    let best = null;
    let bd = 26;
    for (const it of sw.loot.spawner.items) {
      if (it.state !== 'settled') continue;
      const isAmmo = it.kind === 'ammo' && it.pool && poolFraction(it.pool) < 0.75;
      const isHeal = !isAmmo && it.kind !== 'credits' && it.kind !== 'weapon' && it.kind !== 'module' && it.kind !== 'ammo' && h.health < h.maxHealth * 0.8;
      if (!isAmmo && !isHeal) continue;
      if (S.lootSkip?.has(it.id)) continue;
      const d = d3(f, it.pos);
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    return best;
  }
  function poolFraction(id) {
    return poolAmount(id) / Math.max(1, pools.capacity(id));
  }
  function sweepLoot() {
    const it = lootGoal();
    if (!it) return false;
    const key = `loot:${it.id}`;
    if (S.lootKey !== key) {
      S.lootKey = key;
      S.lootSince = S.t;
    }
    if (S.t - S.lootSince > 8) {
      (S.lootSkip ??= new Set()).add(it.id);
      return false;
    }
    goTo(navPoint(it.pos) ?? V(it.pos), key, 0.3);
    return true;
  }
  function tidyReload() {
    const w = W.active;
    if (w && !w.heatDef && !w.reloading && w.ammo < w.mag * 0.7 && w.reserve > 0 && !S.keys.has('reload') && S.steps % 30 === 0) press('reload', 3);
  }

  // ── Boss 戰 ───────────────────────────────────────────
  function bossDanger(p, onTop) {
    const A = arenaInfo();
    const g = A.g;
    let d = 0;
    const low = p.y - g.floorY < 0.4;
    if (!onTop) {
      const m = 2.5;
      if (p.x < g.floorMin[0] + m || p.x > g.floorMax[0] - m || p.z < g.floorMin[1] + m || p.z > g.floorMax[1] - m) return 50;
      for (const c of A.pylons) if (h2(p, c) < 4.2) return 50;
    }
    if (low && sys.arcs.busy && sys.arcs.contains(p.x, p.z)) d += 10;
    const pr = sys.pour;
    if (low && pr.busy) {
      const lane = pr.laneAt(p.x, p.z);
      if (lane >= 0) {
        const v = pr.view(lane, { mode: 'off', progress: 0 });
        d += v.mode === 'hot' ? 10 : v.mode === 'warn' ? 4 + v.progress * 5 : 0;
      }
    }
    const hm = sys.hammer;
    if (hm.busy && hm.stage === 'active' && hm.set >= 0) {
      const a = hm.attack;
      const r = h2(p, hm.pos);
      if (hm.setTime < a.fallTime) d += r < a.radius + 0.8 ? 10 : r > a.radius + 3 ? 1.5 : 0;
      else if (hm.setTime < a.fallTime + a.ringDelay) d += r > a.radius - 0.5 && r < a.ringRadius + 0.8 ? 9 : 0;
    }
    if (sys.burst.busy && sys.burst.stage === 'warn') {
      sys.burst.origin.x ||= sys.boss.position.x;
      if (!sys.burst.covered({ feet: p, height: 1.8 }, sys.ray)) d += 9;
    }
    for (const i of sys.icefall.drops) if (!i.landed && h2(p, i.pos) < (sys.icefall.attack?.radius ?? 2.4) + 0.7) d += 8;
    const rt = sys.sprout.roots;
    if (rt.busy && !onTop) {
      const lane = rt.laneAt(p.x, p.z);
      if (lane >= 0) {
        if (lane % 2 === rt.warnParity) d += 3 + rt.warnProgress * 6;
        if (lane % 2 === rt.upParity && rt.upTime < 0.25) d += 8;
      }
    }
    for (const b of sys.sprout.bloom.blooms) if (!b.burst && h2(p, b.pos) < (sys.sprout.bloom.attack?.radius ?? 3.4) + 0.6) d += 8;
    return d;
  }
  function bossSpot(onTop, platform) {
    const f = feet();
    const A = arenaInfo();
    const b = sys.boss.position;
    let best = null;
    let bs = Infinity;
    const cand = [];
    if (onTop) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) cand.push({ x: platform.x + i * 1.2, y: platform.y, z: platform.z + j * 1.2 });
    else {
      cand.push(V(f));
      for (const r of [2, 4, 7, 10]) for (let k = 0; k < 12; k++) cand.push({ x: f.x + Math.cos((k * Math.PI) / 6) * r, y: A.g.floorY, z: f.z + Math.sin((k * Math.PI) / 6) * r });
      // 爐心爆燃：柱子背向 Boss 的一側。
      if (sys.burst.busy) for (const c of A.pylons) {
        const d = dir2(b, c);
        if (d) for (const o of [4.4, 5.4]) cand.push({ x: c.x + d.x * o, y: A.g.floorY, z: c.z + d.z * o });
      }
    }
    for (const p of cand) {
      let s = bossDanger(p, onTop);
      if (s >= 50) continue;
      const move = h2(p, f);
      s += move * (onTop ? 0.12 : 0.09);
      const r = h2(p, b);
      if (!onTop) {
        s += r < 8 ? (8 - r) * 0.8 : r > 20 ? (r - 20) * 0.15 : 0;
        if (!los({ x: p.x, y: p.y + 1.6, z: p.z }, b)) s += sys.burst.busy ? 0 : 1.2;
        // 平常也要一直動（躲能量彈）。
        if (move < 1.5) s += 0.5;
        const rel = Math.atan2(p.z - b.z, p.x - b.x) - Math.atan2(f.z - b.z, f.x - b.x);
        s += wrap(rel) * (S.orbit ?? 1) > 0 ? 0 : 0.35;
      } else {
        s += (r - h2(platform, b)) * 0.15; // 靠內側看得到晶核
        // 柱頂的抓鉤柱會擋住往場中央的射擊線：站到看得到晶核的位置。
        const core = sys.boss.coreCenter({ x: 0, y: 0, z: 0 });
        const e = { x: p.x, y: p.y + 1.65, z: p.z };
        const side = dir2(e, core) ?? { x: 0, z: 0 };
        for (const o of [-0.5, 0, 0.5]) if (!los(e, { x: core.x - side.z * o, y: core.y + 0.72, z: core.z + side.x * o })) s += 2;
      }
      if (s < bs) {
        bs = s;
        best = p;
      }
    }
    return { p: best, danger: best ? bossDanger(best, onTop) : 99, score: bs };
  }
  function bossJumps() {
    // 只在地面：雷射牆、霜環靠近時跳；地面電弧等躲不掉時留在空中。
    const f = feet();
    const g = arenaInfo().g;
    const st = player.state;
    const L = sys.lasers;
    const lowY = f.y - g.floorY;
    if (L.stage === 'active' && lowY < 1.2) {
      const dx = f.x - L.origin.x;
      const dz = f.z - L.origin.z;
      const r = Math.hypot(dx, dz);
      const phi = Math.atan2(dz, dx);
      const s = Math.sign(L.omega) || 1;
      // 玩家自己的切向速度也算進去。
      const own = (-Math.sin(phi) * player.velocity.x + Math.cos(phi) * player.velocity.z) / Math.max(1, r);
      for (let i = 0; i < L.walls; i++) {
        if (L.lengths[i] < r - 0.4) continue;
        let gap = wrap(phi - L.wallAngle(i)) * s;
        const rel = Math.max(0.05, Math.abs(L.omega) - own * s);
        const tta = (gap - 0.5 / Math.max(1, r)) / rel;
        if (gap > 0 && tta < 0.3 && st.grounded) press('jump', 3);
        else if (gap > -0.03 && tta < 0.12 && !st.grounded && lowY < 1.1 && player.velocity.y < 0) press('jump', 3);
      }
    }
    if (sys.rings.stage === 'active' && lowY < 1) {
      const r = h2(f, sys.rings.origin);
      for (const q of sys.rings.rings) {
        if (q.done || q.radius > r + 1) continue;
        const tta = (r - q.radius) / sys.rings.speed;
        if (tta < 0.28 && st.grounded) press('jump', 3);
      }
    }
    const hm = sys.hammer;
    if (hm.busy && hm.stage === 'active' && hm.attack) {
      const toRing = hm.attack.fallTime + hm.attack.ringDelay - hm.setTime;
      const r = h2(f, hm.pos);
      if (toRing > 0 && toRing < 0.25 && r > hm.attack.radius - 0.2 && r < hm.attack.ringRadius + 0.5 && st.grounded) press('jump', 3);
    }
    // 腳下通電：離開地面（跳 → 二段跳 → 噴射）。
    const live = (sys.arcs.stage === 'active' && sys.arcs.contains(f.x, f.z)) || (sys.arcs.stage === 'warn' && sys.arcs.warnTime - sys.arcs.time < 0.15 && sys.arcs.contains(f.x, f.z));
    const hot = sys.pour.busy && sys.pour.laneAt(f.x, f.z) >= 0 && sys.pour.view(sys.pour.laneAt(f.x, f.z), { mode: 'off', progress: 0 }).mode === 'hot';
    if (live || hot) {
      if (st.grounded) press('jump', 3);
      else if (player.velocity.y < -1 && lowY < 1.3) {
        if (st.abilities.doubleJump.remaining > 0) press('jump', 3);
        else S.jet = true;
      } else if (st.abilities.doubleJump.remaining === 0 && player.velocity.y < 0.5) S.jet = true;
    }
  }
  function missileDash(onTop) {
    if (onTop || player.state.abilities.dash.charges < 1 || S.t - (S.dashAt ?? -9) < 0.5) return;
    const e = eye();
    for (const m of sys.missiles.missiles) {
      if (!m.alive) continue;
      const d = d3(e, m.position);
      const sp = Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z) || 1;
      if (d / sp > 0.3) continue;
      const v = { x: m.velocity.x / sp, z: m.velocity.z / sp };
      const side = S.orbit ?? 1;
      const p = { x: feet().x - v.z * side * 7, y: feet().y, z: feet().z + v.x * side * 7 };
      const s = bossDanger(p, false) < 50 ? side : -side;
      const l = Math.hypot(v.x, v.z) || 1;
      S.wish = { x: (-v.z * s) / l, z: (v.x * s) / l };
      S.dodge = { w: S.wish, until: S.t + 0.18 };
      press('dash', 3);
      S.dashAt = S.t;
      return;
    }
  }
  /**
   * 用抓鉤上高台：站在跑牆柱靠場中央的一側（約 9 m），勾柱頂的抓鉤柱，升到柱頂附近按跳脫鉤，靠剩下的速度、二段跳與噴射甩到柱子後面的高台
   * （tests/playthrough-fixes.test.ts 用同一套輸入驗證四座高台都上得去）。直接勾高台會撞到台底。
   */
  function climb() {
    const A = arenaInfo();
    const f = feet();
    if (!S.climb) {
      let best = null;
      let bd = Infinity;
      for (const p of A.platforms) {
        const ix = Math.sign(A.center.x - p.x);
        const iz = Math.sign(A.center.z - p.z);
        const py = A.pylons.reduce((m, q) => (h2(q, p) < h2(m, p) ? q : m));
        const post = { x: py.x, y: A.g.floorY + 11.6, z: py.z };
        for (const ang of [20, 70]) {
          const s = { x: py.x + ix * Math.cos(ang * DEG) * 9, y: A.g.floorY, z: py.z + iz * Math.sin(ang * DEG) * 9 };
          const key = `${fmt(p)}${ang}`;
          const d = h2(s, f) + (S.climbFail?.get(key) ?? 0) * 12 + bossDanger(s, false) * 2;
          if (d < bd) {
            bd = d;
            best = { p, s, post, key };
          }
        }
      }
      S.climb = { ...best, st: 'move', t: S.t };
    }
    const C = S.climb;
    const gr = player.state.abilities.grapple;
    const top = C.p.y;
    const v = player.velocity;
    if (R.climbs.tries <= 3 && C.st !== 'move' && S.t - (C.log ?? 0) > 0.2) {
      C.log = S.t;
      (R.climbLog ??= []).push([C.st, gr.phase, ...fmt(f), r1(v.y), player.state.state]);
    }
    goalKey(`climb:${C.t.toFixed(0)}`);
    if (C.st === 'move') {
      arenaSteer(C.s);
      if (S.t - C.t > 12) S.climb = null;
      if (h2(f, C.s) < 1.2 && player.state.grounded && gr.ready) {
        C.st = 'aim';
        C.t = S.t;
      }
      return;
    }
    look(C.post, 'grapple');
    if (C.st === 'aim') {
      if (S.t - C.t > 0.2 && S.aimError < 0.4 * DEG && gr.ready) {
        C.st = 'pull';
        C.t = S.t;
        R.climbs.tries++;
        S.hook = true;
      } else if (S.t - C.t > 3) S.climb = null;
      return;
    }
    if (C.st === 'pull') {
      if (f.y > A.g.floorY + 8 || (S.t - C.t > 0.4 && gr.phase !== 'attached' && gr.phase !== 'flying')) {
        // 抓鉤中按跳：脫鉤並上拋。
        if (gr.phase === 'attached') press('jump', 2);
        C.st = 'over';
        C.t = S.t;
      }
      return;
    }
    S.hook = S.keys.has('jump') && gr.phase === 'attached';
    // 落在柱頂：從柱頂跳過去。
    if (player.state.grounded && f.y > A.g.floorY + 9.5 && f.y < top - 0.5) {
      S.wish = dir2(f, C.p);
      if (S.steps % 30 === 0) press('jump', 3);
      if (S.t - C.t > 9) S.climb = null;
      return;
    }
    const inside = Math.abs(f.x - C.p.x) < 3.4 && Math.abs(f.z - C.p.z) < 3.4;
    S.wish = f.y < top - 0.1 && inside ? null : dir2({ x: f.x + v.x * 0.3, z: f.z + v.z * 0.3 }, C.p);
    if (!player.state.grounded && v.y < 0 && (f.y < top + 0.3 || h2(f, C.p) > 3)) {
      if (player.state.abilities.doubleJump.remaining > 0) press('jump', 3);
      else S.jet = true;
    }
    if (player.state.grounded && f.y > top - 0.5) {
      R.climbs.ok++;
      S.climb = null;
      progress();
    } else if (S.t - C.t > 6 || (player.state.grounded && S.t - C.t > 0.4)) {
      (S.climbFail ??= new Map()).set(C.key, (S.climbFail.get(C.key) ?? 0) + 1);
      S.climb = null;
    }
  }

  function bossFight() {
    const A = arenaInfo();
    const f = feet();
    const boss = sys.boss;
    const onTop = A.platforms.find((p) => h2(f, p) < 5 && f.y > p.y - 0.6) ?? null;
    const p3 = boss.phase.weak === 'core';
    if (S.t > (S.orbitUntil ?? 0)) {
      S.orbit = rnd() < 0.5 ? 1 : -1;
      S.orbitUntil = S.t + 3 + rnd() * 5;
    }
    // 目標：看得到的護衛優先（近的），再來 Boss 的弱點。
    const list = enemyList();
    const guard = pickTarget(list.filter((x) => x.d < 45));
    const canHit = !boss.invulnerable && boss.state === 'fight';
    let bossAim = null;
    const e0 = eye();
    if (canHit) {
      if (p3) {
        const c = boss.coreCenter({ x: 0, y: 0, z: 0 });
        if (boss.weakExposed) bossAim = { p: { x: c.x, y: c.y + 0.72, z: c.z }, r: 0.4 };
      } else {
        const a = boss.emitterCenter(0, { x: 0, y: 0, z: 0 });
        const c = boss.emitterCenter(1, { x: 0, y: 0, z: 0 });
        const near = d3(e0, a) < d3(e0, c) ? a : c;
        bossAim = { p: near, r: 0.5 };
      }
      if (bossAim && !los(e0, bossAim.p)) bossAim = null;
    }
    const reserveOk = W.slots.some(usable);
    if (bossAim && (!guard || guard.d > 16 || p3)) {
      setAim(bossAim.p, 'boss', bossAim.r, 'boss');
      S.ads = d3(e0, bossAim.p) > 14;
      chooseWeapon(d3(e0, bossAim.p), true);
      S.target = null;
    } else if (guard) {
      S.target = guard.e;
      setAim(guard.e.getCenter({ x: 0, y: 0, z: 0 }), 'enemy', 0.4, guard.e.id, guard.v);
      chooseWeapon(guard.d, false);
    } else {
      S.target = null;
      look(boss.position);
      tidyReload();
    }
    goalKey(`boss:${boss.phaseIndex}`);
    if (boss.state !== 'fight' || (p3 && !boss.weakExposed && onTop)) progress();
    S.noAmmo = !reserveOk;
    // 第三階段血量低：下高台，躲到跑牆柱背後等護盾回復再上去。
    const hs = sw.health.state;
    const hp = (hs.shield ?? 0) + hs.health;
    if (!p3 || hp > 130 || S.t > (S.retreatEnd ?? 0)) S.retreat = false;
    if (p3 && !S.retreat && hp < 75 && S.t > (S.retreatEnd ?? 0) + 5) {
      S.retreat = true;
      S.retreatEnd = S.t + 12;
      S.climb = null;
      R.retreats = (R.retreats ?? 0) + 1;
    }
    if (S.retreat && !sys.burst.busy) {
      S.hook = false;
      const py = A.pylons.reduce((m, q) => (h2(q, f) < h2(m, f) ? q : m));
      const d = dir2(boss.position, py) ?? { x: 0, z: 1 };
      const s = { x: py.x + d.x * 4.4, y: A.g.floorY, z: py.z + d.z * 4.4 };
      if (h2(f, s) > 0.6) arenaSteer(s);
      progress();
      bossJumps();
      if (!onTop) missileDash(false);
      return;
    }
    // 移動。
    if (p3 && !onTop && (!sys.burst.busy || S.climb) && reserveOk && !(sys.hammer.busy && !S.climb)) {
      climb();
      if (S.climb?.st === 'move') bossJumps();
      return;
    }
    S.climb = null;
    S.hook = false;
    if (onTop) {
      if (!p3) {
        // 還沒到第三階段：往場中央走下台。
        S.wish = dir2(f, A.center);
        return;
      }
      if (S.steps % 12 === 0 || !S.spot) S.spot = bossSpot(true, onTop).p;
      if (S.spot && h2(f, S.spot) > 0.5) S.wish = dir2(f, S.spot);
      S.slow = true;
      return;
    }
    const ammoLow = poolFraction('normal') < 0.35;
    if (S.steps % 12 === 0 || !S.spot) {
      const s = bossSpot(false);
      S.spot = s.p;
      S.spotDanger = s.danger;
      const it = ammoLow || !reserveOk || sw.health.state.health < 50 ? lootGoal() : null;
      // 高台上的補給盒從地面拿不到，不要站在台下等。
      if (it && V(it.pos).y < A.g.floorY + 2 && bossDanger(V(it.pos), false) < 3) S.spot = V(it.pos);
    }
    // 被擠在角落（好幾秒沒移動）：先往場中央走一段。
    if (!S.anchor || h2(f, S.anchor.p) > 1.5) S.anchor = { p: V(f), t: S.t };
    else if (S.t - S.anchor.t > 4) {
      if (!(S.t < (S.unjam ?? 0))) R.notes.push(`${r1(S.t)}s 擠住 ${JSON.stringify(fmt(f))} spot ${JSON.stringify(S.spot && fmt(S.spot))} wish ${JSON.stringify(S.wish && [r1(S.wish.x), r1(S.wish.z)])} ${player.state.state}`);
      S.unjam = S.t + 2;
      S.anchor = null;
      press('jump', 3);
    }
    if (S.t < (S.unjam ?? 0)) S.wish = dir2(f, A.center);
    else if (S.spot) arenaSteer(S.spot);
    if (S.dodge && S.t < S.dodge.until) S.wish = S.dodge.w;
    bossJumps();
    missileDash(false);
    boltDash();
  }

  // ── 主決策 ───────────────────────────────────────────
  function decide() {
    S.wish = null;
    S.aim = null;
    S.jet = false;
    S.ads = false;
    S.slow = false;
    S.moveTo = null;
    const h = sw.health.state;
    const f = feet();
    if (sw.game.mode !== 'playing' || !h.alive) return;
    const r = run();
    if (!r) {
      // 錨點站：走到任務終端。
      const find = (it) => it.kind !== 'item' && /任務/.test(it.prompt().press + (it.prompt().hold ?? ''));
      if (!useItem(find, 'hub:terminal', false)) goalKey('hub:沒有找到任務終端');
      return;
    }
    if (!flow.inProgress) return;
    // 卡住：換個方向走幾秒。
    if (S.unstick && S.t < S.unstickUntil) {
      if (r.inArena) arenaSteer(S.unstick);
      else follow(S.unstick, 1);
      if (S.steps % 90 === 0) press('jump', 3);
      if (S.wish) look({ x: f.x + S.wish.x * 8, y: eye().y, z: f.z + S.wish.z * 8 });
      return;
    }
    S.unstick = null;
    const A = arenaInfo();
    if (r.inArena && (r.bossActive || sys.active)) {
      bossFight();
      return;
    }
    const list = enemyList();
    if (r.objective === 'uplink' && r.uplinkState === 'running') {
      const u = V(r.plan.uplink.pos);
      if (list.length) fight(list);
      else tidyReload();
      if (h2(f, u) > 6 && !(S.cover && h.health < 35)) {
        goTo(u, 'uplink:hold', 3);
      } else if (!list.length) sweepLoot();
      progressIf(true);
      return;
    }
    if (r.encounterRoom !== null || list.some((x) => x.visible || x.d < 40)) {
      if (list.length) {
        fight(list);
        return;
      }
      // 波次之間：補彈、撿彈藥、等待。
      tidyReload();
      if (!sweepLoot()) goalKey('encounter:wait');
      if (S.t - S.progressAt > 8) S.waited = (S.waited ?? 0) + DT;
      return;
    }
    S.target = null;
    tidyReload();
    // 撤離前與沒有敵人時：血不夠先等一下。
    if (r.stageKind !== 'extract' && h.shield < h.maxShield * 0.9 && S.t - (S.restAt ?? -99) > 0) {
      if (!S.restUntil || S.t > S.restUntil + 20) S.restUntil = S.t + 8;
      if (S.t < S.restUntil) {
        if (!sweepLoot()) goalKey('rest');
        return;
      }
    }
    if (r.stageKind !== 'extract' && sweepLoot()) return;
    if (r.stageKind === 'primary') {
      const c = r.plan;
      if (r.objective === 'exterminate') {
        const next = c.combatRooms.find((x) => !r.cleared.has(x));
        if (next === undefined) return;
        goRoom(next, `room:${next}`);
      } else if (r.objective === 'uplink') {
        const p = V(c.uplink.pos);
        if (h2(f, p) > 6) goTo(p, 'uplink:go', 1);
        else useItem((it) => it.kind === 'terminal' && h2(it.getPosition({ x: 0, y: 0, z: 0 }), p) < 3, 'uplink:start', true);
      } else if (r.objective === 'cores') {
        const next = r.cores.filter((x) => x.state === 'ground').sort((a, b) => a.room - b.room)[0];
        if (next) {
          const p = V(next.pos);
          if (h2(f, p) > 4) goTo(p, `core:${next.id}`, 1);
          else useItem((it) => it.kind === 'item' && h2(it.getPosition({ x: 0, y: 0, z: 0 }), p) < 1.5, `core:${next.id}`, false);
        } else goTo(V(c.collector), 'collector', 1);
      } else if (r.objective === 'assassinate') goRoom(c.target.room, 'target', V(c.target.pos));
      return;
    }
    if (r.stageKind === 'boss') {
      if (f.x > A.g.wallMin[0] && f.x < A.g.wallMax[0] && f.z > A.g.wallMin[1] && f.z < A.g.wallMax[1]) {
        goalKey('arena:enter');
        const to = { x: A.cp.x + (A.center.x - A.cp.x) * 0.45, y: A.g.floorY, z: A.cp.z + (A.center.z - A.cp.z) * 0.45 };
        arenaSteer(to);
        track(h2(f, to));
        look({ x: A.center.x, y: A.g.floorY + 6, z: A.center.z });
      } else if (S.pastDoor || h2(f, A.door) < 3) {
        S.pastDoor = h2(f, A.cp) < h2(A.door, A.cp) + 4;
        goalKey('arena:corridor');
        S.wish = dir2(f, A.cp);
        track(h2(f, A.cp));
        look({ x: A.center.x, y: eye().y, z: A.center.z });
      } else {
        const inn = dir2(A.cp, A.door);
        const p = { x: A.door.x + inn.x * 1.5, y: A.door.y, z: A.door.z + inn.z * 1.5 };
        goTo(navPoint(p) ?? p, 'boss:door', 1.5);
      }
      return;
    }
    const ex = V(r.plan.extract);
    goalKey('extract');
    if (h2(f, ex) > 1.5) {
      arenaSteer(ex);
      track(h2(f, ex));
      look({ x: ex.x, y: ex.y + 1.6, z: ex.z });
    } else progressIf(true);
  }
  function goRoom(i, key, at) {
    const r = run();
    const b = r.mission.layout.rooms[i].bounds;
    const c = at ?? { x: (b.min[0] + b.max[0]) / 2, y: b.min[1] + 1, z: (b.min[2] + b.max[2]) / 2 };
    if (S.roomGoal?.key !== key) {
      // 房間中央可能是水池或柱子：找最近中央、而且走得到的導航點（敵人生成點也在網格上）。
      let best = null;
      let bd = Infinity;
      const spawns = [navPoint(c), ...r.mission.data.checkpoints.filter((x) => x.id.startsWith(`r${i}-`)).map((x) => V(x.pos))].filter(Boolean);
      for (let k = 0; k < 40; k++) {
        const a = rnd() * 6.283;
        const q = rnd() * 9;
        const n = navPoint({ x: c.x + Math.cos(a) * q, y: b.min[1] + rnd() * Math.min(6, b.max[1] - b.min[1]), z: c.z + Math.sin(a) * q });
        if (n) spawns.push(n);
      }
      for (const n of spawns) {
        const out = [];
        const from = navPoint(feet());
        if (!from) break;
        const m = sw.nav.findPath(from, n, out);
        const end = m ? out[m - 1] : null;
        const reach = end && h2(end, n) < 1.5 && Math.abs(end.y - n.y) < 2;
        const s = h2(n, c) + Math.max(0, n.y - b.min[1] - 1) * 2 + (reach ? 0 : 200);
        if (s < bd) {
          bd = s;
          best = { p: V(n), reach };
        }
      }
      if (best && !best.reach) R.notes.push(`導航網格到不了房間 ${i}:${r.mission.layout.rooms[i].moduleId}（從 ${roomOf(feet())}）`);
      S.roomGoal = { key, p: best?.p ?? c };
    }
    if (goTo(S.roomGoal.p, key, 1.5) && S.t - S.progressAt > 3) S.roomGoal = null;
  }

  // ── 每個固定步的輸入 ───────────────────────────────────
  function source(out) {
    S.steps++;
    S.t += DT;
    S.lastPos = fmt(feet());
    decide();
    checkStuck();
    // 彈藥帳。
    for (const id of ['normal', 'special', 'heavy']) {
      const a = poolAmount(id);
      const p = S.pool?.[id];
      if (p !== undefined && a < p) R.ammoUsed[id] += p - a;
      (S.pool ??= {})[id] = a;
    }
    if (S.steps % 12 === 0) S.dry = !W.slots.some(usable);
    if (S.dry) R.emptyTime += DT;
    // 視角：有上限的轉速、慢慢漂移的誤差、部分補償後座。
    const k = Math.exp(-DT / 0.35);
    const n = cfg.aimNoise * Math.sqrt(1 - k * k);
    S.noise.y = S.noise.y * k + gauss() * n;
    S.noise.p = S.noise.p * k + gauss() * n * 0.7;
    S.aimError = 9;
    if (S.aim) {
      const e = eye();
      const dx = S.aim.x - e.x;
      const dy = S.aim.y - e.y;
      const dz = S.aim.z - e.z;
      const useNoise = S.aimKind === 'enemy' || S.aimKind === 'boss' ? 1 : 0;
      const ws = W.state;
      const by = Math.atan2(-dx, -dz);
      const bp = Math.atan2(dy, Math.hypot(dx, dz));
      // 跟槍：目標與自己移動造成的角速度（平滑、有上限），不然視角永遠落後一截。
      const same = S.ffId === S.aimId && S.ffKind === S.aimKind;
      const lim = 150 * DEG;
      const ry = same ? Math.max(-lim, Math.min(lim, wrap(by - S.ffY) / DT)) : 0;
      const rp = same ? Math.max(-lim, Math.min(lim, (bp - S.ffP) / DT)) : 0;
      S.ffRy = same ? S.ffRy + (ry - S.ffRy) * 0.12 : 0;
      S.ffRp = same ? S.ffRp + (rp - S.ffRp) * 0.12 : 0;
      S.ffY = by;
      S.ffP = bp;
      S.ffId = S.aimId;
      S.ffKind = S.aimKind;
      let ty = by + S.noise.y * DEG * useNoise;
      let tp = bp + S.noise.p * DEG * useNoise;
      if (useNoise) {
        ty -= ws.recoilYaw * DEG * cfg.recoilComp;
        tp -= ws.recoilPitch * DEG * cfg.recoilComp;
      }
      const max = cfg.turnRate * DEG * DT;
      const g = 1 - Math.exp(-cfg.aimGain * DT);
      const ey = wrap(ty - S.yaw);
      const ep = tp - S.pitch;
      S.aimError = Math.hypot(ey * Math.cos(S.pitch), ep);
      S.yaw = wrap(S.yaw + Math.max(-max, Math.min(max, ey * g + S.ffRy * DT * 0.95 * useNoise)));
      S.pitch = Math.max(-1.5, Math.min(1.5, S.pitch + Math.max(-max, Math.min(max, ep * g + S.ffRp * DT * 0.95 * useNoise))));
    }
    // 開火。
    const w = W.active;
    let fire = false;
    if (S.aim && (S.aimKind === 'enemy' || S.aimKind === 'boss') && w) {
      const d = d3(eye(), S.aim);
      const tol = Math.max(0.5 * DEG, Math.atan((S.aimRadius ?? 0.3) / Math.max(1, d))) * 1.15;
      if (S.t - (S.aimSince ?? 0) > cfg.reaction && S.aimError < tol) {
        const mode = w.def.fire?.mode ?? 'auto';
        fire = mode === 'auto' || (S.steps >> 2) % 2 === 0;
      }
      if (!w.heatDef && w.ammo === 0 && !w.reloading && w.reserve > 0 && !S.keys.has('reload')) press('reload', 3);
    }
    let held = 0;
    if (fire) held |= BIT.fire;
    for (const [a, left] of S.keys) {
      held |= BIT[a];
      if (left <= 1) S.keys.delete(a);
      else S.keys.set(a, left - 1);
    }
    // 噴射 = 二段跳用完後按住跳（燃料會自動耗盡）。
    if (S.jet) held |= BIT.jump;
    if (S.hook) held |= BIT.grapple;
    if (S.ads && !S.keys.has('dash')) held |= BIT.ads;
    // 互動的長按：連續按住。
    out.move.x = 0;
    out.move.y = 0;
    if (S.wish) {
      const fx = -Math.sin(S.yaw);
      const fz = -Math.cos(S.yaw);
      const m = S.slow ? 0.6 : 1;
      out.move.x = (S.wish.x * -fz + S.wish.z * fx) * m;
      out.move.y = (S.wish.x * fx + S.wish.z * fz) * m;
      if (out.move.y > 0.3) held |= BIT.moveForward;
      if (out.move.y < -0.3) held |= BIT.moveBack;
      if (out.move.x > 0.3) held |= BIT.moveRight;
      if (out.move.x < -0.3) held |= BIT.moveLeft;
    }
    held >>>= 0;
    out.yaw = S.yaw;
    out.pitch = S.pitch;
    out.held = held;
    out.pressed = (held & ~S.prev) >>> 0;
    out.released = (S.prev & ~held) >>> 0;
    S.prev = held;
    return true;
  }

  function checkStuck() {
    if (S.t - S.progressAt < cfg.stuckSeconds || S.done || sw.game.mode !== 'playing' || !sw.health.state.alive) return;
    const f = feet();
    if (S.dry) {
      // 沒有子彈、等補給：不是卡住，另外計時（emptyTime）。
      progress();
      return;
    }
    const key = S.goalKey.replace(/:.*(\d{2,}).*/, '');
    const n = (S.stuckAt[key] = (S.stuckAt[key] ?? 0) + 1);
    const r = run();
    const rec = {
      t: r1(S.t),
      mission: r1(r?.stats.time ?? 0),
      pos: fmt(f),
      room: roomOf(f),
      goal: S.goalKey,
      dest: S.pathGoal ? fmt(S.pathGoal) : null,
      remaining: Number.isFinite(remaining()) ? r1(remaining()) : null,
      partial: S.pathPartial,
      link: S.link,
      next: S.path[S.pathIdx] ? fmt(S.path[S.pathIdx]) : null,
      state: player.state.state,
      onMesh: sw.nav.isOnMesh(f, 0.6, 1),
      enemies: sw.enemies.aliveCount,
      hunt: S.goalKey.startsWith('hunt') || S.goalKey.startsWith('fight') ? (S.huntInfo ?? null) : undefined,
      ammo: W.slots.map((w) => (w ? `${archetype(w)}:${w.ammo}/${w.reserve}` : null)),
    };
    R.stuck.push(rec);
    S.newStuck = true;
    progress();
    if (n > cfg.maxStuck) {
      S.done = 'blocked';
      return;
    }
    // 換個地方再試。
    for (let i = 0; i < 20 && !S.unstick; i++) {
      const a = rnd() * 6.283;
      const q = 3 + rnd() * 7;
      const p = { x: f.x + Math.cos(a) * q, y: f.y, z: f.z + Math.sin(a) * q };
      if (r?.inArena) {
        if (bossDanger(p, false) < 50) S.unstick = p;
      } else S.unstick = navPoint(p);
    }
    S.unstickUntil = S.t + 2.5;
    S.path = [];
    S.pathGoal = null;
    S.roomGoal = null;
    S.climb = null;
    S.hook = false;
  }

  // ── 驅動 ─────────────────────────────────────────────
  const orig = sw.game.frame;
  const render = sw.renderer.render;
  let now = performance.now();
  let driving = false;
  /** 直接推進 n 個 1/60 秒的畫面（不繪製）；draw = 最後一個畫面照常繪製（截圖用）。 */
  function drive(n, draw = false) {
    let done = 0;
    driving = true;
    sw.renderer.render = noRender;
    try {
      for (let i = 0; i < n; i++) {
        if (S.done || S.newStuck || sw.hub.flow.busy || sw.game.mode !== 'playing' || flow.state === 'debrief') break;
        if (draw && i === n - 1) sw.renderer.render = render;
        now += 1000 / 60;
        orig(now);
        done++;
        if (S.t > cfg.timeLimit) S.done = 'timeout';
      }
    } finally {
      driving = false;
      sw.renderer.render = render;
    }
    return done;
  }
  function noRender(scene, camera) {
    camera?.updateMatrixWorld?.();
  }
  /** 把時間交還給瀏覽器的畫面迴圈（載入、選單時）或收回來。 */
  function hold(on) {
    if (on) {
      sw.game.frame = () => 0;
      sw.game.resetClock();
    } else {
      sw.game.frame = orig;
      sw.game.resetClock();
    }
  }
  sw.input.setFrameSource((out) => (driving ? source(out) : idle(out)));
  function idle(out) {
    out.move.x = out.move.y = 0;
    out.yaw = S.yaw;
    out.pitch = S.pitch;
    out.held = out.pressed = out.released = 0;
    S.prev = 0;
    return true;
  }
  const api = {
    S,
    R,
    cfg,
    drive,
    hold,
    draw() {
      sw.game.resetClock();
      orig(now);
    },
    beginMission() {
      const r = run();
      resetMove();
      S.goalKey = '';
      S.pastDoor = false;
      S.roomGoal = null;
      S.pool = undefined;
      const sp = r.mission.data.spawnPoints[0];
      S.yaw = player.look?.yaw ?? sp.yaw * DEG;
      S.pitch = 0;
      progress();
      return { seed: r.mission.seedText, biome: r.mission.biome, difficulty: r.selection.difficulty, objective: r.objective, rooms: r.mission.layout.rooms.map((x) => x.moduleId), combat: r.plan.combatRooms };
    },
    status() {
      const r = run();
      return { t: r1(S.t), mode: sw.game.mode, pause: sw.game.pauseReason ?? null, busy: sw.hub.flow.busy, flow: flow.state, stage: r?.stageKind ?? null, time: r1(r?.stats.time ?? 0), goal: S.goalKey, pos: fmt(feet()), room: roomOf(feet()), hp: `${Math.round(sw.health.state.shield)}/${Math.round(sw.health.state.health)}`, enemies: sw.enemies.aliveCount, cleared: r ? [...r.cleared] : [], deaths: R.deaths.length, boss: sys.active ? { phase: sys.boss.phaseIndex, state: sys.boss.state, frac: r1(sys.boss.fraction * 100), t: r1(sys.time) } : null, weapon: W.active ? `${archetype(W.active)} ${W.active.ammo}/${W.active.reserve}` : null, stuck: R.stuck.length, done: S.done, newStuck: S.newStuck === true };
    },
  };
  window.__bot = api;
  return api.status();
}
