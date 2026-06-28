// 梦幻水族箱 - 生态养鱼版 主逻辑（3D / WebGL 渲染由 render3d.js 负责）
"use strict";

// 鱼缸内部边界（厘米，世界坐标 y 向上）。由 render3d.js 的 R3D.tank 同步。
let TB = { hx: 60, hz: 23, floor: 9, ceil: 49, midY: 29 };
function syncBounds() {
  if (window.R3D && R3D.tank) {
    const t = R3D.tank;
    TB.hx = t.w / 2; TB.hz = t.d / 2; TB.floor = t.floor; TB.ceil = t.ceil;
    TB.midY = (t.floor + t.ceil) / 2;
  }
}
let fishIdSeq = 1, plantIdSeq = 1;

// ---------- 配置 ----------
const THEMES = {
  ocean:    { name: "深海蓝", top: "#1b6fae", bottom: "#041a30", sand: "#d8c08a", ray: "rgba(170,220,255,0.10)" },
  tropical: { name: "热带礁", top: "#16a6b8", bottom: "#063b3f", sand: "#efe0a8", ray: "rgba(200,255,240,0.12)" },
  sunset:   { name: "晚霞橙", top: "#7a4bb0", bottom: "#241032", sand: "#e8b890", ray: "rgba(255,200,170,0.10)" },
  emerald:  { name: "翡翠绿", top: "#1f9c6b", bottom: "#04261c", sand: "#cfd49a", ray: "rgba(190,255,210,0.10)" },
  midnight: { name: "午夜紫", top: "#2a2f6b", bottom: "#070914", sand: "#9aa0c0", ray: "rgba(160,180,255,0.08)" },
};
const DECOR_TYPES = {
  rock:    { name: "🪨 礁石" },
  castle:  { name: "🏰 城堡" },
  bubbler: { name: "🫧 气泡石" },
};

const SOFT_CAP = 18;   // 超过则停止繁殖
const HARD_CAP = 34;   // 鱼数量上限

// 节奏调节（数值越大节奏越慢）
const GROW_MULT = 1.7;        // 成长更慢（鱼苗→成鱼耗时拉长）
const BREED_GEST_MULT = 3.0;  // 两次繁殖之间的间隔更长
const BREED_SURVIVE = 0.4;    // 仔鱼存活率
const MAX_DAMAGE = 2.4;       // 每秒最大健康损失（让生病/死亡过程更缓慢）

// 防破产：大学生身份，每“月”从生活费里拨出养鱼基金
const MONTH_MS = 4 * 60 * 1000;  // 4 分钟现实时间 = 游戏中的 1 个月
const STIPEND = 800;             // 每月生活费补贴

// 存档槽位
const SLOT_COUNT = 3;
function slotSaveKey(i) { return `aq3_save_${i}`; }
function slotEcoKey(i) { return `aq3_eco_${i}`; }
let currentSlot = null;

// ---------- 游戏状态 ----------
const DEFAULT_STATE = {
  money: 200,
  fish: [],
  plants: [],
  theme: "ocean",
  decor: ["bubbler", "rock"],
  lastStipend: 0,
  month: 1,
};

let state = JSON.parse(JSON.stringify(DEFAULT_STATE));
let foods = [];
let bubbles = [];
const mouse = { x: -999, y: -999, active: false };

function loadStateFromSlot(i) {
  try {
    const raw = localStorage.getItem(slotSaveKey(i));
    if (raw) return { state: Object.assign(JSON.parse(JSON.stringify(DEFAULT_STATE)), JSON.parse(raw)), fresh: false };
  } catch (e) {}
  return { state: JSON.parse(JSON.stringify(DEFAULT_STATE)), fresh: true };
}
function saveState() {
  if (currentSlot == null) return;
  const slim = {
    money: state.money,
    theme: state.theme,
    decor: state.decor,
    lastStipend: state.lastStipend,
    month: state.month,
    fish: state.fish.filter((f) => !f.dead).map((f) => ({
      speciesId: f.speciesId, gender: f.gender, growth: f.growth,
      health: f.health, hunger: f.hunger, age: f.age,
    })),
    plants: state.plants.map((p) => ({ speciesId: p.speciesId, growth: p.growth })),
  };
  localStorage.setItem(slotSaveKey(currentSlot), JSON.stringify(slim));
  saveEco();
}
function speciesById(id) { return FISH_SPECIES.find((s) => s.id === id); }
function plantById(id) { return PLANT_SPECIES.find((s) => s.id === id); }
function makePlant(speciesId, growth) {
  const sp = plantById(speciesId); if (!sp) return null;
  return { id: plantIdSeq++, speciesId, sp, growth: growth != null ? growth : 0.3 };
}

// ---------- 鱼对象 ----------
function adultLen(sp) { return 60 * sp.size; }
function fishLen(f) { return adultLen(f.sp) * (0.32 + 0.68 * f.growth); }

function stageOf(f) {
  if (f.growth < 0.34) return "fry";       // 鱼苗
  if (f.growth < 0.82) return "juv";       // 幼鱼
  return "adult";                          // 成鱼
}
const STAGE_NAME = { fry: "鱼苗", juv: "幼鱼", adult: "成鱼" };

function createFish(speciesId, opts = {}) {
  const sp = speciesById(speciesId);
  if (!sp) return null;
  return {
    id: fishIdSeq++,
    speciesId, sp,
    gender: opts.gender || (Math.random() < 0.5 ? "M" : "F"),
    growth: opts.growth != null ? opts.growth : 0.06,
    age: opts.age || 0,
    health: opts.health != null ? opts.health : 100,
    hunger: opts.hunger != null ? opts.hunger : 20,
    breedCD: opts.breedCD != null ? opts.breedCD : 45 + Math.random() * 45,
    dead: false, deadTimer: 0,
    x: opts.x != null ? opts.x : (Math.random() - 0.5) * (TB.hx * 2 - 14),
    y: opts.y != null ? opts.y : TB.floor + 5 + Math.random() * (TB.ceil - TB.floor - 12),
    z: opts.z != null ? opts.z : (Math.random() - 0.5) * (TB.hz * 2 - 10),
    vx: (Math.random() < 0.5 ? -1 : 1) * sp.speed * 6,
    vy: (Math.random() - 0.5) * 2,
    vz: (Math.random() - 0.5) * sp.speed * 4,
    state: "wander",
  };
}
function addFishToState(speciesId, opts) {
  const f = createFish(speciesId, opts);
  if (f) state.fish.push(f);
  return f;
}

// 把存档中的纯数据重建为运行时对象
function applyRuntime() {
  state.fish = (state.fish || []).map((f) => createFish(f.speciesId, f)).filter(Boolean);
  state.plants = (state.plants || []).map((p) => makePlant(p.speciesId, p.growth)).filter(Boolean);
}

// ---------- 鱼的健康评估（根据水质是否符合习性）----------
function assessFish(f, dt) {
  const sp = f.sp;
  const e = eco;
  let dmg = 0;
  const issues = [];

  // 水温
  if (e.temp < sp.tempMin) { dmg += (sp.tempMin - e.temp) * 0.45; issues.push("水温过低"); }
  else if (e.temp > sp.tempMax) { dmg += (e.temp - sp.tempMax) * 0.55; issues.push("水温过高"); }

  // pH
  if (e.ph < sp.phMin) { dmg += (sp.phMin - e.ph) * 2.2; issues.push("pH 偏酸"); }
  else if (e.ph > sp.phMax) { dmg += (e.ph - sp.phMax) * 2.2; issues.push("pH 偏碱"); }

  // 氨 / 亚硝酸盐（有毒）
  const tox = 1 / sp.hardiness;
  if (e.nh3 > 0.05 * sp.hardiness) { dmg += (e.nh3 - 0.05 * sp.hardiness) * 14 * tox; issues.push("氨中毒"); }
  if (e.no2 > 0.1 * sp.hardiness) { dmg += (e.no2 - 0.1 * sp.hardiness) * 9 * tox; issues.push("亚硝酸盐中毒"); }
  // 硝酸盐（慢性）
  if (e.no3 > 45) { dmg += (e.no3 - 45) * 0.04; issues.push("硝酸盐过高"); }

  // 溶氧
  const o2need = 4.5 / sp.hardiness;
  if (e.o2 < o2need) { dmg += (o2need - e.o2) * 1.8; issues.push("缺氧"); }

  // KH 与习性差距（影响渗透/适应）
  if (e.kh < sp.khMin - 1) { dmg += (sp.khMin - 1 - e.kh) * 0.18; }
  else if (e.kh > sp.khMax + 2) { dmg += (e.kh - sp.khMax - 2) * 0.14; }

  // 饥饿
  if (f.hunger > 60) { dmg += (f.hunger - 60) * 0.06; if (f.hunger > 85) issues.push("严重饥饿"); }

  // 幼体更脆弱
  const st = stageOf(f);
  if (st === "fry") dmg *= 1.3; else if (st === "juv") dmg *= 1.1;

  // 限制每秒最大损伤：生病到死亡是个缓慢过程，给玩家足够时间补救
  dmg = Math.min(dmg, MAX_DAMAGE);

  if (dmg <= 0.3 && f.hunger < 55) {
    f.health = Math.min(100, f.health + 5 * dt);
  } else {
    f.health = Math.max(0, f.health - dmg * dt);
  }
  f._issues = issues;
}

// ---------- 鱼的更新（成长 / 行为 / 生死，三维坐标）----------
function updateFish(f, dt) {
  const sp = f.sp;

  if (f.dead) {
    // 尸体上浮到水面并腐败
    f.deadTimer -= dt;
    f.vy += dt * 8; if (f.vy > 6) f.vy = 6;
    f.vx *= 0.94; f.vz *= 0.94;
    f.y += f.vy * dt;
    if (f.y > TB.ceil - 1.5) { f.y = TB.ceil - 1.5; f.vy = 0; }
    return;
  }

  f.age += dt;
  f.hunger = Math.min(100, f.hunger + dt * 0.7);

  assessFish(f, dt);
  if (f.health <= 0) { f.dead = true; f.deadTimer = 8; f.vy = 3; return; }

  const fed = f.hunger < 55 ? 1 : 0.25;
  const hp = f.health > 50 ? 1 : 0.4;
  f.growth = Math.min(1, f.growth + (dt / (sp.growTime * GROW_MULT)) * fed * hp);

  // —— 三维游动 AI ——
  let tx = null, ty = null, tz = null, mode = "wander";

  if (mouse.active) {
    const dx = mouse.x - f.x, dy = mouse.y - f.y, dz = (mouse.z || 0) - f.z;
    const d = Math.max(0.1, Math.hypot(dx, dy, dz));
    if (d < 14) { mode = "flee"; f.vx -= (dx / d) * dt * 50; f.vy -= (dy / d) * dt * 50; f.vz -= (dz / d) * dt * 50; }
    else if (d < 48) { mode = "curious"; tx = mouse.x; ty = mouse.y; tz = mouse.z || 0; }
  }

  let nf = null, nd = 1e9;
  for (const food of foods) {
    const d = Math.hypot(food.x - f.x, food.y - f.y, food.z - f.z);
    if (d < nd) { nd = d; nf = food; }
  }
  if (nf && nd < 80 && f.hunger > 8) {
    mode = "feed"; tx = nf.x; ty = nf.y; tz = nf.z;
    if (nd < fishLen(f) * 0.55) { nf.eaten = true; f.hunger = Math.max(0, f.hunger - 26); }
  }

  const base = sp.speed * 8;
  if (tx !== null) {
    const dx = tx - f.x, dy = ty - f.y, dz = tz - f.z;
    const d = Math.max(0.1, Math.hypot(dx, dy, dz));
    const boost = mode === "feed" ? 36 : 18;
    f.vx += (dx / d) * dt * boost; f.vy += (dy / d) * dt * boost; f.vz += (dz / d) * dt * boost;
  } else if (mode !== "flee") {
    if (Math.random() < 0.02) { f.vx += (Math.random() - 0.5) * base; f.vy += (Math.random() - 0.5) * base * 0.4; f.vz += (Math.random() - 0.5) * base * 0.8; }
    f.state = "wander";
  }

  const sickSlow = f.health < 35 ? 0.4 : 1;
  const maxV = base * sickSlow * (mode === "flee" ? 3.2 : mode === "feed" ? 2.4 : 1.3);
  const v = Math.hypot(f.vx, f.vy, f.vz);
  if (v > maxV) { const k = maxV / v; f.vx *= k; f.vy *= k; f.vz *= k; }
  f.vx *= 0.96; f.vy *= 0.93; f.vz *= 0.96;
  if (v < base * 0.18 && mode === "wander") f.vx += (f.vx >= 0 ? 1 : -1) * base * 0.2 + (Math.random() - 0.5);

  f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;

  const mx = TB.hx - 3, mz = TB.hz - 3;
  if (f.x < -mx) { f.x = -mx; f.vx = Math.abs(f.vx); }
  if (f.x > mx) { f.x = mx; f.vx = -Math.abs(f.vx); }
  if (f.z < -mz) { f.z = -mz; f.vz = Math.abs(f.vz); }
  if (f.z > mz) { f.z = mz; f.vz = -Math.abs(f.vz); }
  if (f.y < TB.floor + 2) { f.y = TB.floor + 2; f.vy = Math.abs(f.vy) * 0.6; }
  if (f.y > TB.ceil - 2) { f.y = TB.ceil - 2; f.vy = -Math.abs(f.vy) * 0.6; }

  if (f.breedCD > 0) f.breedCD -= dt;
}

// ---------- 繁殖 ----------
let breedTimer = 0;
function updateBreeding(dt) {
  breedTimer -= dt;
  if (breedTimer > 0) return;
  breedTimer = 2.5;

  const alive = state.fish.filter((f) => !f.dead);
  if (alive.length >= SOFT_CAP) return;

  // 按品种分组
  const groups = {};
  for (const f of alive) {
    if (stageOf(f) !== "adult" || f.health < 70 || f.hunger > 45) continue;
    (groups[f.speciesId] = groups[f.speciesId] || []).push(f);
  }
  for (const id in groups) {
    const g = groups[id];
    const males = g.filter((f) => f.gender === "M");
    const females = g.filter((f) => f.gender === "F");
    if (!males.length || !females.length) continue;
    for (const mom of females) {
      if (mom.breedCD > 0) continue;
      if (state.fish.filter((f) => !f.dead).length >= SOFT_CAP) break;
      const sp = mom.sp;
      mom.breedCD = sp.gestation * BREED_GEST_MULT;
      const n = sp.brood[0] + Math.floor(Math.random() * (sp.brood[1] - sp.brood[0] + 1));
      const babies = Math.max(1, Math.round(n * BREED_SURVIVE)); // 仔鱼有夭折
      for (let i = 0; i < babies; i++) {
        addFishToState(id, { growth: 0.05, x: mom.x + (Math.random() - 0.5) * 10, y: mom.y + (Math.random() - 0.5) * 6, z: mom.z + (Math.random() - 0.5) * 10, health: 100, hunger: 30 });
      }
      toast(`🐣 「${sp.name}」繁殖成功，新增 ${babies} 条鱼苗！`);
      updateHUD();
    }
  }
}

// 移除腐败完成的尸体（返回本帧产生的额外氨）
function cleanupDead(dt) {
  let extraAmmonia = 0;
  const remain = [];
  for (const f of state.fish) {
    if (f.dead) {
      extraAmmonia += 0.02 * f.sp.bioload; // 腐败释放氨
      if (f.deadTimer <= 0) continue;      // 移除
    }
    remain.push(f);
  }
  state.fish = remain;
  return extraAmmonia;
}

// ---------- 程序化绘制一条鱼（原点朝向 +x）----------
function drawFishShape(c, sp, len, phase, eatFlash) {
  const L = len;
  let bw, bh;
  switch (sp.shape) {
    case "round": bw = L * 0.5; bh = L * 0.42; break;
    case "tall":  bw = L * 0.42; bh = L * 0.62; break;
    case "disc":  bw = L * 0.52; bh = L * 0.55; break;
    case "slim":  bw = L * 0.5; bh = L * 0.22; break;
    case "long":
    default:      bw = L * 0.55; bh = L * 0.32; break;
  }
  const tailSwing = Math.sin(phase) * 0.5;

  c.save();
  c.translate(-bw * 0.9, 0);
  c.rotate(tailSwing * 0.35);
  c.fillStyle = sp.finColor; c.globalAlpha = 0.92;
  const tl = L * (sp.tail === "long" || sp.tail === "veil" || sp.tail === "flow" ? 0.7 : 0.45);
  const th = bh * (sp.tail === "fan" ? 1.5 : sp.tail === "fork" ? 1.3 : sp.tail === "flow" ? 2.0 : sp.tail === "veil" ? 1.9 : 1.2);
  c.beginPath();
  if (sp.tail === "fork") {
    c.moveTo(0, 0); c.lineTo(-tl, -th); c.lineTo(-tl * 0.55, 0); c.lineTo(-tl, th);
  } else {
    c.moveTo(0, 0);
    c.quadraticCurveTo(-tl * 0.7, -th, -tl, -th * 0.7);
    c.quadraticCurveTo(-tl * 0.6, 0, -tl, th * 0.7);
    c.quadraticCurveTo(-tl * 0.7, th, 0, 0);
  }
  c.closePath(); c.fill(); c.restore(); c.globalAlpha = 1;

  c.fillStyle = sp.finColor; c.globalAlpha = 0.85;
  c.beginPath();
  const dfh = sp.shape === "tall" ? bh * 0.9 : bh * 0.55;
  c.moveTo(bw * 0.1, -bh * 0.85);
  c.quadraticCurveTo(-bw * 0.2, -bh - dfh, -bw * 0.55, -bh * 0.7);
  c.lineTo(bw * 0.2, -bh * 0.6); c.closePath(); c.fill();

  c.beginPath();
  c.moveTo(0, bh * 0.7);
  c.quadraticCurveTo(-bw * 0.1, bh + dfh * 0.7, -bw * 0.35, bh * 0.6);
  c.lineTo(bw * 0.1, bh * 0.5); c.closePath(); c.fill();
  c.globalAlpha = 1;

  c.save(); c.fillStyle = sp.finColor; c.globalAlpha = 0.7;
  c.translate(bw * 0.15, bh * 0.25);
  c.rotate(Math.sin(phase * 1.3) * 0.3 + 0.4);
  c.beginPath(); c.ellipse(0, bh * 0.3, bw * 0.28, bh * 0.18, 0, 0, Math.PI * 2); c.fill();
  c.restore(); c.globalAlpha = 1;

  const grad = c.createLinearGradient(0, -bh, 0, bh);
  grad.addColorStop(0, lighten(sp.bodyColor, 35));
  grad.addColorStop(0.5, sp.bodyColor);
  grad.addColorStop(1, darken(sp.bodyColor, 25));
  c.fillStyle = grad;
  c.beginPath();
  c.moveTo(bw, 0);
  c.quadraticCurveTo(bw * 0.5, -bh, -bw * 0.2, -bh * 0.9);
  c.quadraticCurveTo(-bw * 0.95, -bh * 0.4, -bw * 0.95, 0);
  c.quadraticCurveTo(-bw * 0.95, bh * 0.4, -bw * 0.2, bh * 0.9);
  c.quadraticCurveTo(bw * 0.5, bh, bw, 0);
  c.closePath(); c.fill();

  c.save(); c.clip();
  drawPattern(c, sp, bw, bh);
  if (eatFlash > 0) { c.fillStyle = "rgba(255,255,255," + (eatFlash * 0.5) + ")"; c.fillRect(-bw, -bh, bw * 2, bh * 2); }
  c.restore();

  c.fillStyle = "rgba(255,255,255,0.18)";
  c.beginPath(); c.ellipse(bw * 0.1, -bh * 0.45, bw * 0.5, bh * 0.22, -0.2, 0, Math.PI * 2); c.fill();

  const ex = bw * 0.6, ey = -bh * 0.18, er = Math.max(2.2, L * 0.05);
  c.fillStyle = "#fff"; c.beginPath(); c.arc(ex, ey, er, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#101418"; c.beginPath(); c.arc(ex + er * 0.25, ey, er * 0.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = "rgba(255,255,255,0.9)"; c.beginPath(); c.arc(ex + er * 0.05, ey - er * 0.25, er * 0.22, 0, Math.PI * 2); c.fill();
}

function drawPattern(c, sp, bw, bh) {
  c.globalAlpha = 0.85;
  if (sp.pattern === "stripesV") {
    c.fillStyle = sp.accentColor;
    const n = 4;
    for (let i = 0; i < n; i++) {
      const x = -bw * 0.6 + (i / (n - 1)) * bw * 1.2;
      c.beginPath();
      c.moveTo(x - bw * 0.06, -bh); c.lineTo(x + bw * 0.06, -bh);
      c.lineTo(x + bw * 0.02, bh); c.lineTo(x - bw * 0.1, bh);
      c.closePath(); c.fill();
    }
  } else if (sp.pattern === "stripesH") {
    c.fillStyle = sp.accentColor; c.fillRect(-bw, -bh * 0.18, bw * 2, bh * 0.36);
  } else if (sp.pattern === "spots") {
    c.fillStyle = sp.accentColor;
    for (let i = 0; i < 7; i++) {
      const x = -bw * 0.5 + ((i * 97) % 100) / 100 * bw;
      const y = -bh * 0.5 + ((i * 53) % 100) / 100 * bh;
      c.beginPath(); c.arc(x, y, bh * 0.12, 0, Math.PI * 2); c.fill();
    }
  } else if (sp.pattern === "patches") {
    c.fillStyle = sp.accentColor;
    c.beginPath(); c.ellipse(-bw * 0.1, -bh * 0.1, bw * 0.4, bh * 0.5, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = darken(sp.bodyColor, 60);
    c.beginPath(); c.ellipse(bw * 0.4, bh * 0.2, bw * 0.22, bh * 0.3, 0, 0, Math.PI * 2); c.fill();
  }
  c.globalAlpha = 1;
}

function hexToRgb(h) {
  h = h.replace("#", "");
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function lighten(hex, amt) { const [r, g, b] = hexToRgb(hex); return `rgb(${Math.min(255, r + amt)},${Math.min(255, g + amt)},${Math.min(255, b + amt)})`; }
function darken(hex, amt) { const [r, g, b] = hexToRgb(hex); return `rgb(${Math.max(0, r - amt)},${Math.max(0, g - amt)},${Math.max(0, b - amt)})`; }

// ---------- 食物（三维，吃不完会腐败污染水体）----------
function spawnFood(x, y, z, n = 6) {
  const avail = Math.min(n, Math.floor(eco.equip.foodStock));
  if (avail <= 0) { toast("🍤 鱼粮不够了，去商店补货吧～"); return false; }
  eco.equip.foodStock -= avail;
  for (let i = 0; i < avail; i++) {
    foods.push({
      x: x + (Math.random() - 0.5) * 10,
      y: (y != null ? y : TB.ceil - 4) + (Math.random() - 0.5) * 3,
      z: z + (Math.random() - 0.5) * 10,
      vy: -2 - Math.random() * 2, life: 30, eaten: false,
    });
  }
  updateHUD();
  return true;
}
function updateFoods(dt) {
  let decayAmmonia = 0;
  for (const f of foods) {
    f.vy -= dt * 4; if (f.vy < -12) f.vy = -12;
    f.y += f.vy * dt;
    if (f.y < TB.floor + 0.5) { f.y = TB.floor + 0.5; f.vy = 0; }
    f.life -= dt;
    decayAmmonia += 0.0006;            // 残留食物缓慢释放氨
  }
  foods = foods.filter((f) => !f.eaten && f.life > 0);
  return decayAmmonia;
}

// 气泡 / 装饰 / 布局：3D 场景由 render3d.js 处理，这里保留计数与空操作以兼容旧调用
function initBubbles() {}
function layoutPlants() {}
function bubblerCount() { return (state.decor || []).filter((d) => d === "bubbler").length; }

// ---------- 活体水草：生长 ----------
function updatePlants(dt) {
  let extraAmmonia = 0;
  const remain = [];
  const light = eco.equip.lightLevel;
  for (const p of state.plants) {
    const sp = p.sp;
    const lf = Math.min(1.2, light / Math.max(0.05, sp.lightNeed));
    const cf = eco.co2 >= 6 ? 1 : eco.co2 / 6;
    const nf = (eco.no3 + eco.nh3) > 0.5 ? 1 : 0.3;
    const favor = lf * 0.6 + cf * 0.25 + nf * 0.15;
    p.growth += (favor - 0.55) * sp.growthRate * 0.06 * dt;
    p.growth = Math.min(1, p.growth);
    if (p.growth <= 0.02) { extraAmmonia += 0.05; continue; } // 化水死亡释放养分
    remain.push(p);
  }
  if (remain.length !== state.plants.length) { state.plants = remain; }
  return extraAmmonia;
}

function tankBioload() {
  let b = 0;
  for (const f of state.fish) { if (!f.dead) b += f.sp.bioload * (0.3 + 0.7 * f.growth); }
  return b;
}

// ---------- 主循环 ----------
let last = performance.now();
let hudTimer = 0;
function loop(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;

  if (!(window.R3D && R3D.ready)) { requestAnimationFrame(loop); return; }
  if (currentSlot == null) { R3D.frame(dt, eco); requestAnimationFrame(loop); return; }

  // 生态更新
  const foodAmm = updateFoods(dt);
  const plantAmm = updatePlants(dt);
  const corpseAmm = cleanupDead(dt);
  updateEco(dt, {
    bioload: tankBioload(),
    plants: state.plants,
    extraAmmonia: foodAmm + plantAmm + corpseAmm,
    bubblerCount: bubblerCount(),
  });

  for (const f of state.fish) updateFish(f, dt);
  updateBreeding(dt);

  // 同步并渲染 3D 场景
  R3D.ensureFish(state.fish);
  R3D.ensurePlants(state.plants);
  R3D.syncFoods(foods);
  R3D.frame(dt, eco);

  hudTimer -= dt;
  if (hudTimer <= 0) { hudTimer = 0.4; checkStipend(); updateHUD(); updateDashboard(); }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------- 鼠标 / 触摸（在 3D 画布上拾取喂食点）----------
function attachPointer() {
  const el = R3D.domElement;
  if (!el || el._aqWired) return;
  el._aqWired = true;
  let down = null, moved = false;
  el.addEventListener("pointermove", (e) => {
    const p = R3D.screenToTank(e.clientX, e.clientY);
    if (p) { mouse.x = p.x; mouse.y = p.y; mouse.z = p.z; mouse.active = true; }
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) moved = true;
  });
  el.addEventListener("pointerleave", () => { mouse.active = false; });
  el.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; moved = false; });
  window.addEventListener("pointerup", (e) => {
    if (down && !moved && currentSlot != null) {
      const p = R3D.screenToTank(e.clientX, e.clientY);
      if (p) spawnFood(p.x, p.y, p.z, 6);
    }
    down = null;
  });
}

// ---------- HUD ----------
const elMoney = document.getElementById("money");
const elFishCount = document.getElementById("fishCount");
const elFood = document.getElementById("foodCount");
const elStipend = document.getElementById("stipend");
function updateHUD() {
  elMoney.textContent = Math.floor(state.money);
  const alive = state.fish.filter((f) => !f.dead).length;
  elFishCount.textContent = alive;
  elFood.textContent = Math.floor(eco.equip.foodStock);
  if (elStipend) elStipend.textContent = stipendCountdown();
}

// ---------- 生活费补贴（防破产）----------
function stipendCountdown() {
  if (currentSlot == null || !state.lastStipend) return "--:--";
  let ms = state.lastStipend + MONTH_MS - Date.now();
  if (ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function checkStipend() {
  if (currentSlot == null) return;
  if (!state.lastStipend) { state.lastStipend = Date.now(); return; }
  let granted = 0, guard = 0;
  while (Date.now() - state.lastStipend >= MONTH_MS && guard < 24) {
    state.money += STIPEND;
    state.lastStipend += MONTH_MS;
    state.month = (state.month || 1) + 1;
    granted++; guard++;
  }
  if (granted > 0) {
    updateHUD(); saveState();
    toast(`🎓 第 ${state.month} 月生活费到账：养鱼基金 +${STIPEND * granted} 金币`);
  }
}

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

// ---------- 水质面板 ----------
const dashBody = document.getElementById("dashBody");
const STATUS_COLOR = { good: "#7ee787", warn: "#ffcc4d", bad: "#ff5c5c" };
function updateDashboard() {
  if (!dashBody || document.getElementById("dashboard").classList.contains("collapsed")) return;
  const order = ["temp", "ph", "o2", "co2", "kh", "nh3", "no2", "no3"];
  let html = "";
  for (const k of order) {
    const info = PARAM_INFO[k];
    const st = paramStatus(k);
    html += `<div class="dash-row">
      <span class="dash-label">${info.icon} ${info.label}</span>
      <span class="dash-val" style="color:${STATUS_COLOR[st]}">${info.fmt(eco[k])}<small>${info.unit}</small></span>
    </div>`;
  }
  const cyc = Math.round(cycleHealth() * 100);
  const cycColor = cyc > 70 ? STATUS_COLOR.good : cyc > 35 ? STATUS_COLOR.warn : STATUS_COLOR.bad;
  html += `<div class="dash-sep"></div>
    <div class="dash-row"><span class="dash-label">🦠 硝化系统</span>
      <span class="dash-val" style="color:${cycColor}">${cyc}%</span></div>
    <div class="dash-bar"><div style="width:${cyc}%;background:${cycColor}"></div></div>`;
  dashBody.innerHTML = html;
}

// ---------- 商店（鱼 / 水草 / 用品 三个标签）----------
const shopGrid = document.getElementById("shopGrid");
let shopTab = "fish";
function setShopTab(tab) {
  shopTab = tab;
  document.querySelectorAll(".shop-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  renderShop();
}
function rangeText(sp) {
  return `🌡️${sp.tempMin}-${sp.tempMax}°C · pH ${sp.phMin}-${sp.phMax} · KH ${sp.khMin}-${sp.khMax}`;
}
function renderShop() {
  shopGrid.innerHTML = "";
  if (shopTab === "fish") {
    for (const sp of FISH_SPECIES) shopGrid.appendChild(fishCard(sp));
  } else if (shopTab === "plant") {
    for (const sp of PLANT_SPECIES) shopGrid.appendChild(plantCard(sp));
  } else {
    for (const it of SUPPLY_ITEMS) shopGrid.appendChild(supplyCard(it));
  }
}
function priceTag(canAfford, price) {
  return canAfford ? "购买" : "金币不足";
}
function fishCard(sp) {
  const card = document.createElement("div");
  card.className = "fish-card";
  card.appendChild(makePreview(sp));
  card.insertAdjacentHTML("beforeend",
    `<div class="fish-name">${sp.name} <span class="tag">${sp.diet}</span></div>
     <div class="fish-latin">${sp.latin}</div>
     <div class="fish-req">${rangeText(sp)}</div>
     <div class="fish-desc">${sp.desc}</div>
     <div class="fish-meta"><span>💰 ${sp.price} <small>(鱼苗)</small></span><span class="fish-income">卖成鱼 ${sp.sellBase}💰</span></div>`);
  const btn = document.createElement("button");
  btn.className = "buy-btn"; btn.textContent = "购买鱼苗";
  btn.onclick = () => buyFish(sp);
  card.appendChild(btn);
  if (state.money < sp.price) { btn.disabled = true; btn.textContent = "金币不足"; }
  return card;
}
function plantCard(sp) {
  const card = document.createElement("div");
  card.className = "fish-card";
  const prev = makePlantPreview(sp);
  card.appendChild(prev);
  card.insertAdjacentHTML("beforeend",
    `<div class="fish-name">${sp.name}</div>
     <div class="fish-latin">${sp.latin}</div>
     <div class="fish-req">需光照 ${Math.round(sp.lightNeed*100)}% · 净化力 ${"★".repeat(Math.round(sp.noUptake*30))||"★"}</div>
     <div class="fish-desc">${sp.desc}</div>
     <div class="fish-meta"><span>💰 ${sp.price}</span><span class="fish-income">产氧·吸污</span></div>`);
  const btn = document.createElement("button");
  btn.className = "buy-btn"; btn.textContent = "种植";
  btn.onclick = () => buyPlant(sp);
  card.appendChild(btn);
  if (state.money < sp.price) { btn.disabled = true; btn.textContent = "金币不足"; }
  return card;
}
function supplyCard(it) {
  const card = document.createElement("div");
  card.className = "fish-card";
  card.insertAdjacentHTML("beforeend",
    `<div class="supply-icon">${it.icon}</div>
     <div class="fish-name">${it.name}</div>
     <div class="fish-desc">${it.desc}</div>
     <div class="fish-meta"><span>💰 ${it.price}</span></div>`);
  const btn = document.createElement("button");
  btn.className = "buy-btn"; btn.textContent = "购买使用";
  btn.onclick = () => buySupply(it);
  card.appendChild(btn);
  if (state.money < it.price) { btn.disabled = true; btn.textContent = "金币不足"; }
  return card;
}

function makePreview(sp) {
  const cv = document.createElement("canvas");
  cv.width = 380; cv.height = 170; cv.className = "fish-preview";
  const c = cv.getContext("2d");
  let ph = 0;
  (function frame() {
    c.clearRect(0, 0, cv.width, cv.height);
    const g = c.createRadialGradient(190, 60, 20, 190, 90, 220);
    g.addColorStop(0, "#0e4a72"); g.addColorStop(1, "#04121f");
    c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
    c.save(); c.translate(190, 95);
    ph += 0.12; drawFishShape(c, sp, Math.min(150, 95 * sp.size + 40), ph, 0);
    c.restore();
    if (cv.isConnected) requestAnimationFrame(frame);
  })();
  return cv;
}
function makePlantPreview(sp) {
  const cv = document.createElement("canvas");
  cv.width = 380; cv.height = 170; cv.className = "fish-preview";
  const c = cv.getContext("2d");
  (function frame() {
    c.clearRect(0, 0, cv.width, cv.height);
    const g = c.createLinearGradient(0, 0, 0, 170);
    g.addColorStop(0, "#0e4a72"); g.addColorStop(1, "#04121f");
    c.fillStyle = g; c.fillRect(0, 0, cv.width, cv.height);
    drawPlantPreview(c, sp);
    if (cv.isConnected) requestAnimationFrame(frame);
  })();
  return cv;
}
function drawPlantPreview(c, sp) {
  const col = sp.color, x = 190, base = 150;
  const t = performance.now() * 0.001;
  c.save();
  if (sp.style === "stem") {
    c.strokeStyle = col; c.lineWidth = 5; c.lineCap = "round";
    for (let i = 0; i < 5; i++) { const ox = x - 28 + i * 14; const hgt = 90 + (i % 2) * 30; const sway = Math.sin(t * 1.2 + i) * 14;
      c.beginPath(); c.moveTo(ox, base); c.quadraticCurveTo(ox + sway * 0.5, base - hgt * 0.5, ox + sway, base - hgt); c.stroke(); }
  } else if (sp.style === "moss") {
    c.fillStyle = col; for (let i = 0; i < 14; i++) { const ox = x - 30 + (i / 13) * 60; const oy = base - ((i * 37) % 8); c.beginPath(); c.arc(ox, oy - (i % 3) * 5, 7, 0, Math.PI * 2); c.fill(); }
  } else {
    c.fillStyle = col; for (let i = 0; i < 7; i++) { const a = -Math.PI * 0.85 + (i / 6) * Math.PI * 0.7; const sway = Math.sin(t + i) * 0.06;
      c.save(); c.translate(x, base); c.rotate(a + sway); c.beginPath(); c.ellipse(0, -45, 9, 45, 0, 0, Math.PI * 2); c.fill(); c.restore(); }
  }
  c.restore();
}

// ---------- 购买 ----------
function buyFish(sp) {
  if (state.money < sp.price) return toast("💸 金币不足～");
  if (state.fish.filter((f) => !f.dead).length >= HARD_CAP) return toast("🐟 鱼缸已满，先卖掉一些吧");
  state.money -= sp.price;
  addFishToState(sp.id, { growth: 0.06, gender: Math.random() < 0.5 ? "M" : "F", hunger: 25 });
  updateHUD(); renderShop(); saveState();
  toast(`🐣 「${sp.name}」鱼苗已入缸！记得调好水质让它健康长大～`);
}
function buyPlant(sp) {
  if (state.money < sp.price) return toast("💸 金币不足～");
  if (state.plants.length >= 10) return toast("🌿 水草已种满");
  state.money -= sp.price;
  const pl = makePlant(sp.id, 0.3); if (pl) state.plants.push(pl);
  updateHUD(); renderShop(); saveState();
  toast(`🌿 种下了「${sp.name}」，它会帮你净化水质`);
}
function buySupply(it) {
  if (state.money < it.price) return toast("💸 金币不足～");
  state.money -= it.price;
  switch (it.effect) {
    case "bacteria": ecoAddBacteria(); toast("🦠 投入硝化细菌，硝化系统增强！"); break;
    case "kh": ecoDoseKH(true); toast("🧪 已提升 KH，pH 更稳定"); break;
    case "khdown": ecoDoseKH(false); toast("💧 已降低 KH/pH，营造软水"); break;
    case "food": eco.equip.foodStock += 200; toast("🍤 鱼粮 +200"); break;
    case "filter": ecoUpgradeFilter(); toast(`⚙️ 过滤升级至 Lv.${eco.equip.filterTier}，细菌承载力提升！`); refreshEquip(); break;
  }
  updateHUD(); renderShop(); saveState();
}

// ---------- 卖鱼 ----------
const sellList = document.getElementById("sellList");
function sellValue(f) {
  const st = stageOf(f);
  const hf = 0.45 + 0.55 * (f.health / 100);
  if (st === "adult") return Math.round(f.sp.sellBase * hf);
  if (st === "juv") return Math.round(f.sp.sellBase * 0.5 * hf);
  return Math.round(f.sp.fryValue * hf);
}
function renderSell() {
  const alive = state.fish.filter((f) => !f.dead);
  if (!alive.length) { sellList.innerHTML = `<p class="empty-tip">鱼缸里还没有鱼。先去鱼店买些鱼苗，养大、繁殖后再来出售吧！</p>`; return; }
  // 按品种聚合一个“全部出售成鱼”的便捷区，同时逐条列出
  let html = "";
  alive.forEach((f, idx) => {
    const st = stageOf(f);
    const v = sellValue(f);
    const g = f.gender === "M" ? "♂" : "♀";
    const hp = Math.round(f.health);
    const hpc = hp > 50 ? "#7ee787" : hp > 25 ? "#ffcc4d" : "#ff5c5c";
    html += `<div class="sell-row">
      <span class="sell-name">${f.sp.name} <span class="gender">${g}</span> <span class="stage">${STAGE_NAME[st]}</span></span>
      <span class="sell-hp" style="color:${hpc}">❤ ${hp}%</span>
      <span class="sell-price">💰 ${v}</span>
      <button class="sell-btn" data-i="${idx}">卖出</button>
    </div>`;
  });
  sellList.innerHTML = html;
  sellList.querySelectorAll(".sell-btn").forEach((b) => {
    b.onclick = () => {
      const f = state.fish.filter((x) => !x.dead)[parseInt(b.dataset.i)];
      if (!f) return;
      const v = sellValue(f);
      state.money += v; f.dead = true; f.deadTimer = 0.01;
      updateHUD(); renderSell(); saveState();
      toast(`💵 卖出「${f.sp.name}」，+${v} 金币`);
    };
  });
}
document.getElementById("btnSellAdults").onclick = () => {
  const adults = state.fish.filter((f) => !f.dead && stageOf(f) === "adult");
  if (!adults.length) return toast("暂无可出售的成鱼");
  let total = 0;
  for (const f of adults) { total += sellValue(f); f.dead = true; f.deadTimer = 0.01; }
  state.money += total;
  updateHUD(); renderSell(); saveState();
  toast(`💵 批量卖出 ${adults.length} 条成鱼，+${total} 金币`);
};

// ---------- 设备控制 ----------
function refreshEquip() {
  const q = eco.equip;
  document.getElementById("heaterToggle").classList.toggle("on", q.heaterOn);
  document.getElementById("heaterToggle").textContent = q.heaterOn ? "加热棒：开" : "加热棒：关";
  const ht = document.getElementById("heaterTarget"); ht.value = q.heaterTarget;
  document.getElementById("heaterTargetVal").textContent = q.heaterTarget + "°C";
  const ls = document.getElementById("lightSlider"); ls.value = Math.round(q.lightLevel * 100);
  document.getElementById("lightVal").textContent = Math.round(q.lightLevel * 100) + "%";
  document.getElementById("co2Toggle").classList.toggle("on", q.co2On);
  document.getElementById("co2Toggle").textContent = q.co2On ? "CO₂：开" : "CO₂：关";
  document.getElementById("filterInfo").textContent = `当前过滤等级 Lv.${q.filterTier}`;
}
document.getElementById("heaterToggle").onclick = () => { eco.equip.heaterOn = !eco.equip.heaterOn; refreshEquip(); saveEco(); };
document.getElementById("heaterTarget").oninput = (e) => { eco.equip.heaterTarget = +e.target.value; refreshEquip(); };
document.getElementById("heaterTarget").onchange = saveEco;
document.getElementById("lightSlider").oninput = (e) => { eco.equip.lightLevel = (+e.target.value) / 100; refreshEquip(); };
document.getElementById("lightSlider").onchange = saveEco;
document.getElementById("co2Toggle").onclick = () => { eco.equip.co2On = !eco.equip.co2On; refreshEquip(); saveEco(); };
document.getElementById("btnWaterChange").onclick = () => { ecoWaterChange(0.35); refreshEquip(); updateDashboard(); saveEco(); toast("🚰 换水 35%：污染物大幅降低"); };
document.getElementById("btnUpgradeFilterEq").onclick = () => {
  const cost = 120;
  if (state.money < cost) return toast("💸 升级过滤需要 120 金币");
  state.money -= cost; ecoUpgradeFilter(); refreshEquip(); updateHUD(); saveState();
  toast(`⚙️ 过滤升级至 Lv.${eco.equip.filterTier}`);
};

// ---------- 装饰 ----------
const themeRow = document.getElementById("themeRow");
const decorRow = document.getElementById("decorRow");
function renderDecorPanel() {
  themeRow.innerHTML = "";
  for (const key of Object.keys(THEMES)) {
    const th = THEMES[key];
    const chip = document.createElement("div");
    chip.className = "decor-chip" + (state.theme === key ? " active" : "");
    const sw = document.createElement("div");
    sw.className = "decor-swatch"; sw.style.background = `linear-gradient(180deg, ${th.top}, ${th.bottom})`;
    chip.appendChild(sw); chip.appendChild(document.createTextNode(th.name));
    chip.onclick = () => { state.theme = key; if (window.R3D) R3D.setTheme(key); renderDecorPanel(); saveState(); toast("🎨 已切换水景：" + th.name); };
    themeRow.appendChild(chip);
  }
  decorRow.innerHTML = "";
  for (const key of Object.keys(DECOR_TYPES)) {
    const count = (state.decor || []).filter((d) => d === key).length;
    const chip = document.createElement("div");
    chip.className = "decor-chip";
    chip.innerHTML = `<div style="font-size:24px;margin-bottom:6px">${DECOR_TYPES[key].name.split(" ")[0]}</div>${DECOR_TYPES[key].name.split(" ")[1]} <span style="color:#7ee787">×${count}</span>`;
    chip.title = "左键添加，右键移除";
    chip.onclick = () => addDecor(key);
    chip.oncontextmenu = (e) => { e.preventDefault(); removeDecor(key); };
    decorRow.appendChild(chip);
  }
}
function addDecor(key) {
  if ((state.decor || []).length >= 9) return toast("🪸 装饰满了（最多 9 个）");
  state.decor.push(key); renderDecorPanel(); initBubbles(); saveState();
}
function removeDecor(key) {
  const i = state.decor.lastIndexOf(key);
  if (i >= 0) { state.decor.splice(i, 1); renderDecorPanel(); initBubbles(); saveState(); }
}

// ---------- 弹窗 ----------
const shopModal = document.getElementById("shopModal");
const decorModal = document.getElementById("decorModal");
const sellModal = document.getElementById("sellModal");
const equipModal = document.getElementById("equipModal");
function openModal(m) { m.classList.remove("hidden"); }
function closeModal(m) { m.classList.add("hidden"); }
document.getElementById("btnShop").onclick = () => { renderShop(); openModal(shopModal); };
document.getElementById("btnDecor").onclick = () => { renderDecorPanel(); openModal(decorModal); };
document.getElementById("btnSell").onclick = () => { renderSell(); openModal(sellModal); };
document.getElementById("btnEquip").onclick = () => { refreshEquip(); openModal(equipModal); };
document.querySelectorAll(".shop-tab").forEach((b) => { b.onclick = () => setShopTab(b.dataset.tab); });
document.querySelectorAll("[data-close]").forEach((b) => {
  b.onclick = () => [shopModal, decorModal, sellModal, equipModal].forEach(closeModal);
});
[shopModal, decorModal, sellModal, equipModal].forEach((m) => {
  m.addEventListener("click", (e) => { if (e.target === m) closeModal(m); });
});

document.getElementById("btnFeed").onclick = () => {
  if (spawnFood((Math.random() - 0.5) * TB.hx, TB.ceil - 4, (Math.random() - 0.5) * TB.hz, 8)) toast("🍤 撒下了一把鱼食！");
};

// 水质面板折叠
document.getElementById("btnWater").onclick = () => {
  const d = document.getElementById("dashboard");
  d.classList.toggle("collapsed");
  if (!d.classList.contains("collapsed")) updateDashboard();
};

// ---------- 壁纸模式 ----------
const btnExitWall = document.getElementById("btnExitWall");
function enterWallpaper() {
  document.body.classList.add("wallpaper");
  if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  toast("🖼️ 壁纸模式：移动鼠标投喂，鱼会与你互动（Esc 退出）");
  pokeUI();
}
function exitWallpaper() {
  document.body.classList.remove("wallpaper");
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
document.getElementById("btnWallpaper").onclick = enterWallpaper;
btnExitWall.onclick = exitWallpaper;
document.addEventListener("keydown", (e) => { if (e.key === "Escape") exitWallpaper(); });
let uiTimer = null;
function pokeUI() {
  document.body.classList.add("show-ui");
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => document.body.classList.remove("show-ui"), 2500);
}
window.addEventListener("mousemove", () => { if (document.body.classList.contains("wallpaper")) pokeUI(); });

// ---------- 存档系统 ----------
function slotSummary(i) {
  try {
    const raw = localStorage.getItem(slotSaveKey(i));
    if (!raw) return null;
    const s = JSON.parse(raw);
    return { money: Math.floor(s.money || 0), fish: (s.fish || []).length, month: s.month || 1 };
  } catch (e) { return null; }
}
function setupStarter() {
  addFishToState("guppy", { gender: "M", growth: 0.9, hunger: 20, breedCD: 50 });
  addFishToState("guppy", { gender: "F", growth: 0.9, hunger: 20, breedCD: 50 });
  const pl = makePlant("elodea", 0.4); if (pl) state.plants.push(pl);
  state.lastStipend = Date.now();
  state.month = 1;
}
function loadSlot(i) {
  if (currentSlot != null) saveState();
  currentSlot = i;
  localStorage.setItem("aq3_current", String(i));
  setEcoKey(slotEcoKey(i));

  syncBounds();
  const r = loadStateFromSlot(i);
  state = r.state;
  applyRuntime();
  loadEco();
  recomputePH();

  foods = [];

  if (r.fresh) {
    setupStarter();
    setTimeout(() => toast("👋 欢迎新缸主！开局有一对孔雀鱼和一棵水草。每 4 分钟到账 800 元生活费补贴，破产也不怕，安心慢慢养～"), 600);
  } else if (!state.lastStipend) {
    state.lastStipend = Date.now();
  }
  checkStipend();

  if (window.R3D) { R3D.setTheme(state.theme); R3D.ensureFish(state.fish); R3D.ensurePlants(state.plants); }
  renderShop(); refreshEquip(); updateHUD(); updateDashboard(); saveState();
  closeModal(archiveModal);
}
function resetSlot(i) {
  localStorage.removeItem(slotSaveKey(i));
  localStorage.removeItem(slotEcoKey(i));
  if (currentSlot === i) currentSlot = null;
  loadSlot(i);
}
function deleteSlot(i) {
  localStorage.removeItem(slotSaveKey(i));
  localStorage.removeItem(slotEcoKey(i));
  if (currentSlot === i) { currentSlot = null; localStorage.removeItem("aq3_current"); }
  renderArchive();
}

const archiveModal = document.getElementById("archiveModal");
const archiveList = document.getElementById("archiveList");
function renderArchive() {
  archiveList.innerHTML = "";
  for (let i = 0; i < SLOT_COUNT; i++) {
    const sum = slotSummary(i);
    const card = document.createElement("div");
    card.className = "slot-card" + (currentSlot === i ? " current" : "");
    if (sum) {
      card.innerHTML = `<div class="slot-title">存档 ${i + 1}${currentSlot === i ? " · 游玩中" : ""}</div>
        <div class="slot-info">💰 ${sum.money}　🐟 ${sum.fish}　🗓️ 第 ${sum.month} 月</div>
        <div class="slot-actions">
          <button class="btn btn-primary" data-act="enter" data-i="${i}">进入</button>
          <button class="btn" data-act="reset" data-i="${i}">重新开始</button>
          <button class="btn slot-del" data-act="delete" data-i="${i}">删除</button>
        </div>`;
    } else {
      card.innerHTML = `<div class="slot-title">存档 ${i + 1}</div>
        <div class="slot-info empty">— 空存档 —</div>
        <div class="slot-actions"><button class="btn btn-primary" data-act="new" data-i="${i}">＋ 新建并进入</button></div>`;
    }
    archiveList.appendChild(card);
  }
  archiveList.querySelectorAll("button[data-act]").forEach((b) => {
    const i = parseInt(b.dataset.i), act = b.dataset.act;
    b.onclick = () => {
      if (act === "enter" || act === "new") loadSlot(i);
      else if (act === "reset") { if (confirm(`确定把「存档 ${i + 1}」重新开始吗？当前进度将清空。`)) resetSlot(i); }
      else if (act === "delete") { if (confirm(`确定删除「存档 ${i + 1}」？此操作不可恢复。`)) deleteSlot(i); }
    };
  });
}
document.getElementById("btnArchive").onclick = () => { if (currentSlot != null) saveState(); renderArchive(); openModal(archiveModal); };
document.getElementById("archiveClose").onclick = () => { if (currentSlot != null) closeModal(archiveModal); };
archiveModal.addEventListener("click", (e) => { if (e.target === archiveModal && currentSlot != null) closeModal(archiveModal); });

// ---------- 启动 ----------
function boot() {
  loadEco(); recomputePH();
  initBubbles(); renderShop(); refreshEquip(); updateHUD();
  const cur = localStorage.getItem("aq3_current");
  renderArchive();
  if (cur != null && slotSummary(parseInt(cur))) loadSlot(parseInt(cur));
  else openModal(archiveModal);
}
function startWhenReady() {
  syncBounds();
  attachPointer();
  boot();
  const ld = document.getElementById("loading");
  if (ld) { ld.classList.add("hide"); setTimeout(() => ld.remove(), 900); }
}
if (window.R3D && R3D.ready) startWhenReady();
else window.addEventListener("r3d-ready", startWhenReady, { once: true });

setInterval(saveState, 8000);
if (new URLSearchParams(location.search).get("wallpaper") === "1") document.body.classList.add("wallpaper");
