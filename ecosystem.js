// 水族箱生态 / 水化学模拟核心
// 模拟：水温、光照、CO2、溶解氧 O2、碳酸盐硬度 KH、pH，
//       以及氮循环（氨 NH3 → 亚硝酸盐 NO2 → 硝酸盐 NO3）与硝化细菌种群。
"use strict";

// 模拟加速系数：让化学变化在几分钟内可观察
const SIM = 0.9;
const AMBIENT_TEMP = 23; // 室温

// 默认生态状态（也是新缸初始值）
const DEFAULT_ECO = {
  temp: 24,
  co2: 6,        // ppm
  o2: 8,         // mg/L
  kh: 5,         // dKH
  ph: 7.2,       // 由 co2/kh 推导
  nh3: 0,        // 氨/铵 ppm
  no2: 0,        // 亚硝酸盐 ppm
  no3: 5,        // 硝酸盐 ppm
  aob: 0.06,     // 氨氧化菌（亚硝化菌）相对种群
  nob: 0.03,     // 亚硝酸氧化菌（硝化菌）相对种群
  equip: {
    heaterOn: true,
    heaterTarget: 25,
    lightLevel: 0.6,   // 实际光照 0..1
    co2On: false,
    filterTier: 1,     // 过滤等级（决定细菌承载上限）
    foodStock: 200,    // 鱼粮库存
  },
};

let eco = JSON.parse(JSON.stringify(DEFAULT_ECO));

// 存档槽位：由 game.js 通过 setEcoKey() 指定当前槽位对应的存储键
let ECO_KEY = "aquarium_eco_v1";
function setEcoKey(k) { ECO_KEY = k; }

function loadEco() {
  try {
    const raw = localStorage.getItem(ECO_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      eco = Object.assign(JSON.parse(JSON.stringify(DEFAULT_ECO)), s);
      eco.equip = Object.assign({}, DEFAULT_ECO.equip, s.equip || {});
    } else {
      eco = JSON.parse(JSON.stringify(DEFAULT_ECO));
    }
  } catch (e) {}
  return eco;
}
function saveEco() {
  localStorage.setItem(ECO_KEY, JSON.stringify(eco));
}

// ---- 工具函数 ----
function mm(x, k) { return x <= 0 ? 0 : x / (x + k); }           // 米氏方程
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// 溶氧饱和度随温度升高而下降
function o2Saturation(temp) { return clamp(14.6 - 0.35 * temp, 4, 14); }

// 细菌活性随温度变化（约 26°C 最佳）
function bacteriaTempFactor(temp) {
  if (temp < 8 || temp > 40) return 0.02;
  const f = Math.exp(-Math.pow((temp - 27) / 9, 2));
  return clamp(f, 0.05, 1);
}

// 由 CO2 与 KH 推导 pH：CO2(ppm) = 3 * KH * 10^(7 - pH)
function recomputePH() {
  const kh = Math.max(0.1, eco.kh);
  const co2 = Math.max(0.2, eco.co2);
  let ph = 7 + Math.log10((3 * kh) / co2);
  // KH 过低时缓冲能力弱，pH 容易波动（酸跌风险）
  if (eco.kh < 1.5) ph += (Math.random() - 0.5) * (1.5 - eco.kh) * 0.4;
  eco.ph = clamp(ph, 3.5, 9.5);
}

// 滤材可承载的细菌上限
function filterCapacity() { return 0.8 + eco.equip.filterTier * 1.1; }
// 水面交换/曝气强度（过滤 + 气泡石）
function aeration(bubblerCount) { return 0.05 + eco.equip.filterTier * 0.04 + bubblerCount * 0.03; }

// ---- 核心更新 ----
// env = { bioload, plants:[{sp,growth}], extraAmmonia, bubblerCount }
function updateEco(dt, env) {
  const d = dt * SIM;
  const e = eco;
  const light = e.equip.lightLevel;
  const bio = env.bioload || 0;
  const plants = env.plants || [];

  // --- 温度 ---
  if (e.equip.heaterOn) e.temp += (e.equip.heaterTarget - e.temp) * 0.6 * d;
  e.temp += (AMBIENT_TEMP - e.temp) * 0.05 * d;
  e.temp = clamp(e.temp, 5, 40);
  const tf = bacteriaTempFactor(e.temp);

  // --- 氨的产生（生物负载 + 食物/尸体腐败）---
  const ammoniaIn = bio * 0.012 + (env.extraAmmonia || 0);
  e.nh3 += ammoniaIn * d;

  // --- 硝化作用 ---
  const aobProc = 0.9 * e.aob * mm(e.nh3, 0.4) * tf;   // 氨 -> 亚硝
  e.nh3 -= aobProc * d;
  e.no2 += aobProc * d;
  const nobProc = 0.8 * e.nob * mm(e.no2, 0.4) * tf;   // 亚硝 -> 硝酸
  e.no2 -= nobProc * d;
  e.no3 += nobProc * d;

  // --- 硝化菌种群增减 ---
  const cap = filterCapacity();
  e.aob += e.aob * (0.10 * mm(e.nh3, 0.25) * tf - 0.012) * d;
  e.nob += e.nob * (0.09 * mm(e.no2, 0.25) * tf - 0.012) * d;
  e.aob = clamp(e.aob, 0.01, cap);
  e.nob = clamp(e.nob, 0.005, cap);

  // --- 水草：吸收养分、消耗 CO2、产氧 ---
  let plantNo3 = 0, plantNh3 = 0, plantCo2 = 0, plantO2 = 0;
  for (const p of plants) {
    const sp = p.sp; const g = p.growth || 0;
    const effLight = clamp(light / Math.max(0.05, sp.lightNeed), 0, 1.2);
    plantNo3 += sp.noUptake * g * (0.4 + 0.6 * effLight);
    plantNh3 += sp.nh4Uptake * g * (0.4 + 0.6 * effLight);
    if (light > 0.12) {
      plantCo2 += sp.co2Use * g * effLight;
      plantO2 += sp.o2Out * g * effLight;
    } else {
      plantO2 -= sp.o2Out * g * 0.3; // 夜间呼吸耗氧
    }
  }
  e.no3 -= plantNo3 * d;
  e.nh3 -= plantNh3 * d;
  e.co2 -= plantCo2 * d;

  // --- CO2 ---
  const respiration = bio * 0.02 + (e.aob + e.nob) * 0.015; // 鱼+细菌呼吸产 CO2
  e.co2 += respiration * d;
  if (e.equip.co2On) e.co2 += 1.4 * d;                 // CO2 钢瓶注入
  e.co2 -= (e.co2 - 4) * 0.08 * d;                     // 与空气平衡（逸散）
  e.co2 = clamp(e.co2, 0.2, 60);

  // --- O2 ---
  const sat = o2Saturation(e.temp);
  const aer = aeration(env.bubblerCount || 0);
  e.o2 += (sat - e.o2) * aer * d;          // 水面/曝气交换
  e.o2 += plantO2 * d;                      // 水草产氧
  e.o2 -= respiration * 1.6 * d;            // 呼吸耗氧
  e.o2 = clamp(e.o2, 0, sat + 4);

  // --- KH（碳酸盐缓冲）---
  // 硝化作用产酸消耗碱度；缓慢自然流失
  e.kh -= (aobProc + nobProc) * 0.15 * d;
  e.kh -= 0.002 * d;
  e.kh = clamp(e.kh, 0, 30);

  // --- 清理极小值 ---
  if (e.nh3 < 0.0005) e.nh3 = 0;
  if (e.no2 < 0.0005) e.no2 = 0;
  if (e.no3 < 0) e.no3 = 0;

  recomputePH();
}

// ---- 玩家操作 ----
function ecoWaterChange(fraction) {
  // 换水：按比例把污染物拉向新水水平，并把温度/pH 拉回中性方向
  const f = clamp(fraction, 0, 0.9);
  eco.nh3 *= 1 - f;
  eco.no2 *= 1 - f;
  eco.no3 *= 1 - f;
  eco.co2 = eco.co2 * (1 - f) + 5 * f;
  eco.kh = eco.kh * (1 - f) + 4 * f;       // 新水 KH≈4
  eco.temp = eco.temp * (1 - f) + AMBIENT_TEMP * f * 0.5 + eco.temp * f * 0.5;
  eco.o2 = eco.o2 * (1 - f) + o2Saturation(eco.temp) * f;
  recomputePH();
}
function ecoAddBacteria() {
  const cap = filterCapacity();
  eco.aob = clamp(eco.aob + cap * 0.6, 0, cap);
  eco.nob = clamp(eco.nob + cap * 0.5, 0, cap);
}
function ecoDoseKH(up) {
  if (up) eco.kh = clamp(eco.kh + 3, 0, 30);
  else eco.kh = clamp(eco.kh - 2.5, 0.2, 30);
  recomputePH();
}
function ecoUpgradeFilter() { eco.equip.filterTier += 1; }

// ---- UI 用：参数定义与状态评估 ----
// status: good / warn / bad
const PARAM_INFO = {
  temp: { label: "水温", icon: "🌡️", unit: "°C", fmt: (v) => v.toFixed(1) },
  ph:   { label: "pH",  icon: "⚗️", unit: "",   fmt: (v) => v.toFixed(2) },
  o2:   { label: "溶氧", icon: "🫧", unit: "mg/L", fmt: (v) => v.toFixed(1) },
  co2:  { label: "CO₂", icon: "💨", unit: "ppm", fmt: (v) => v.toFixed(1) },
  kh:   { label: "KH碳酸盐", icon: "🪨", unit: "dKH", fmt: (v) => v.toFixed(1) },
  nh3:  { label: "氨 NH₃", icon: "☠️", unit: "ppm", fmt: (v) => v.toFixed(3) },
  no2:  { label: "亚硝酸盐", icon: "⚠️", unit: "ppm", fmt: (v) => v.toFixed(3) },
  no3:  { label: "硝酸盐", icon: "🟡", unit: "ppm", fmt: (v) => v.toFixed(1) },
};

function paramStatus(key) {
  const v = eco[key];
  switch (key) {
    case "nh3": return v < 0.05 ? "good" : v < 0.25 ? "warn" : "bad";
    case "no2": return v < 0.05 ? "good" : v < 0.3 ? "warn" : "bad";
    case "no3": return v < 30 ? "good" : v < 60 ? "warn" : "bad";
    case "o2":  return v > 6 ? "good" : v > 4 ? "warn" : "bad";
    case "kh":  return v >= 2 && v <= 20 ? "good" : v >= 1 ? "warn" : "bad";
    case "ph":  return v >= 6 && v <= 8.2 ? "good" : v >= 5.5 && v <= 8.8 ? "warn" : "bad";
    case "co2": return v >= 3 && v <= 35 ? "good" : "warn";
    case "temp": return v >= 18 && v <= 30 ? "good" : v >= 14 && v <= 33 ? "warn" : "bad";
  }
  return "good";
}

// 细菌系统是否“开缸完成”（能压住氨与亚硝）
function cycleHealth() {
  const cap = filterCapacity();
  return clamp(((eco.aob + eco.nob) / (cap * 1.4)), 0, 1);
}

if (typeof module !== "undefined") {
  module.exports = { eco, updateEco, DEFAULT_ECO };
}
