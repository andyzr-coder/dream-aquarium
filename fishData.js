// 现实观赏鱼数据库（含生态/生物学习性）
// 每条鱼通过参数在 canvas 上程序化绘制，无需外部图片
// shape: round/long/tall/disc/slim   pattern: none/stripesV/stripesH/spots/patches
//
// 生物学字段：
//  price     购买价（买到的是鱼苗 fry）
//  sellBase  成鱼出售基准价   fryValue 鱼苗/幼鱼出售价
//  size      成鱼体型系数（影响绘制大小与生物负载）
//  tempMin/tempMax/tempIdeal  适宜水温(°C)
//  phMin/phMax    适宜 pH
//  khMin/khMax    适宜碳酸盐硬度 KH(dKH)
//  hardiness 强健度：>1 耐受力强不易生病，<1 娇贵敏感
//  bioload   生物负载系数：越大产生越多氨/越耗氧
//  growTime  从鱼苗长成成鱼所需“成长点”秒数(健康喂饱时)
//  matureAge 性成熟可繁殖的年龄(秒)
//  gestation 一对亲鱼产卵/产仔的间隔(秒)
//  brood     [最少,最多] 每胎数量
//  livebearer 是否卵胎生(直接生小鱼)
//  diet      食性（仅作说明）

const FISH_SPECIES = [
  {
    id: "guppy", name: "孔雀鱼", latin: "Poecilia reticulata",
    price: 30, sellBase: 22, fryValue: 8, income: 1,
    size: 0.7, shape: "slim", bodyColor: "#5ad1c4", accentColor: "#ff7aa8", finColor: "#ff9ec4",
    pattern: "spots", tail: "fan", speed: 1.5,
    tempMin: 22, tempMax: 28, tempIdeal: 25, phMin: 6.8, phMax: 7.8, khMin: 6, khMax: 16,
    hardiness: 1.4, bioload: 0.5, growTime: 45, matureAge: 55, gestation: 30, brood: [3, 7], livebearer: true,
    diet: "杂食", desc: "入门级热带鱼，繁殖力惊人的卵胎生鱼，新手赚钱首选。喜偏硬弱碱水质。",
  },
  {
    id: "neon", name: "霓虹灯鱼", latin: "Paracheirodon innesi",
    price: 25, sellBase: 20, fryValue: 7, income: 1,
    size: 0.55, shape: "slim", bodyColor: "#2e6fd6", accentColor: "#ff3b5c", finColor: "#9ad0ff",
    pattern: "stripesH", tail: "fork", speed: 1.9,
    tempMin: 22, tempMax: 26, tempIdeal: 24, phMin: 5.5, phMax: 7.0, khMin: 1, khMax: 6,
    hardiness: 0.8, bioload: 0.3, growTime: 50, matureAge: 70, gestation: 45, brood: [2, 4], livebearer: false,
    diet: "杂食", desc: "荧光蓝绿带的小型灯鱼，偏爱弱酸软水，群游最美，繁殖需稳定水质。",
  },
  {
    id: "goldfish", name: "金鱼", latin: "Carassius auratus",
    price: 60, sellBase: 45, fryValue: 14, income: 2,
    size: 1.1, shape: "round", bodyColor: "#ff8a1e", accentColor: "#ffd27a", finColor: "#ffba5e",
    pattern: "none", tail: "veil", speed: 0.9,
    tempMin: 16, tempMax: 24, tempIdeal: 21, phMin: 7.0, phMax: 8.0, khMin: 6, khMax: 18,
    hardiness: 1.3, bioload: 1.6, growTime: 70, matureAge: 90, gestation: 55, brood: [3, 6], livebearer: false,
    diet: "杂食", desc: "经典冷水鱼，怕热！排泄量大极易污染水体，需要强大的过滤与硝化系统。",
  },
  {
    id: "betta", name: "斗鱼", latin: "Betta splendens",
    price: 80, sellBase: 65, fryValue: 20, income: 3,
    size: 0.9, shape: "long", bodyColor: "#d62246", accentColor: "#7b2ff7", finColor: "#ff5277",
    pattern: "none", tail: "flow", speed: 0.8,
    tempMin: 24, tempMax: 30, tempIdeal: 27, phMin: 6.0, phMax: 7.5, khMin: 1, khMax: 8,
    hardiness: 1.2, bioload: 0.5, growTime: 55, matureAge: 75, gestation: 50, brood: [2, 5], livebearer: false,
    diet: "肉食", desc: "泰国斗鱼，能呼吸空气较耐低氧，喜高温。雄性好斗，繁殖期会筑泡巢。",
  },
  {
    id: "clownfish", name: "小丑鱼", latin: "Amphiprion ocellaris",
    price: 120, sellBase: 95, fryValue: 28, income: 4,
    size: 0.8, shape: "long", bodyColor: "#ff6a00", accentColor: "#ffffff", finColor: "#ff8a33",
    pattern: "stripesV", tail: "fan", speed: 1.2,
    tempMin: 24, tempMax: 27, tempIdeal: 26, phMin: 7.9, phMax: 8.4, khMin: 8, khMax: 14,
    hardiness: 0.9, bioload: 0.6, growTime: 65, matureAge: 95, gestation: 60, brood: [2, 4], livebearer: false,
    diet: "杂食", desc: "海水鱼，需要高 pH、高硬度的‘海水’环境，对水质波动较敏感。",
  },
  {
    id: "angelfish", name: "神仙鱼", latin: "Pterophyllum scalare",
    price: 150, sellBase: 110, fryValue: 32, income: 5,
    size: 1.2, shape: "tall", bodyColor: "#eef2f5", accentColor: "#2b2b2b", finColor: "#cfd8df",
    pattern: "stripesV", tail: "fork", speed: 0.9,
    tempMin: 24, tempMax: 29, tempIdeal: 27, phMin: 6.0, phMax: 7.5, khMin: 2, khMax: 8,
    hardiness: 1.0, bioload: 0.9, growTime: 75, matureAge: 100, gestation: 60, brood: [3, 6], livebearer: false,
    diet: "杂食", desc: "体形高耸优雅，喜弱酸软水。会成对护卵，是极具观赏与繁殖价值的慈鲷。",
  },
  {
    id: "discus", name: "七彩神仙", latin: "Symphysodon",
    price: 280, sellBase: 240, fryValue: 70, income: 8,
    size: 1.25, shape: "disc", bodyColor: "#f25c05", accentColor: "#1b7ae0", finColor: "#ff8a33",
    pattern: "stripesV", tail: "fan", speed: 0.7,
    tempMin: 28, tempMax: 31, tempIdeal: 30, phMin: 5.5, phMax: 6.8, khMin: 1, khMax: 4,
    hardiness: 0.5, bioload: 1.0, growTime: 95, matureAge: 130, gestation: 70, brood: [2, 5], livebearer: false,
    diet: "肉食", desc: "热带鱼皇后，娇贵至极！要求高温、弱酸软水与极洁净水质，幼鱼靠舔食亲鱼体表黏液长大。",
  },
  {
    id: "parrot", name: "血鹦鹉", latin: "Hybrid Cichlid",
    price: 200, sellBase: 150, fryValue: 40, income: 6,
    size: 1.15, shape: "round", bodyColor: "#ff2e3f", accentColor: "#ff6b6b", finColor: "#ff5252",
    pattern: "none", tail: "fan", speed: 0.85,
    tempMin: 24, tempMax: 28, tempIdeal: 26, phMin: 6.5, phMax: 7.5, khMin: 4, khMax: 10,
    hardiness: 1.1, bioload: 1.0, growTime: 80, matureAge: 110, gestation: 65, brood: [2, 5], livebearer: false,
    diet: "杂食", desc: "人工杂交慈鲷，体色喜庆，强健好养，但多数个体杂交不育、较难繁殖。",
  },
  {
    id: "molly", name: "黑玛丽", latin: "Poecilia sphenops",
    price: 40, sellBase: 30, fryValue: 10, income: 1,
    size: 0.8, shape: "long", bodyColor: "#1f1f24", accentColor: "#3a3a44", finColor: "#2c2c33",
    pattern: "none", tail: "fan", speed: 1.1,
    tempMin: 24, tempMax: 28, tempIdeal: 26, phMin: 7.2, phMax: 8.2, khMin: 10, khMax: 25,
    hardiness: 1.3, bioload: 0.6, growTime: 50, matureAge: 65, gestation: 35, brood: [4, 8], livebearer: true,
    diet: "杂食", desc: "墨黑丝绒色的卵胎生鱼，喜偏硬弱碱水，繁殖快，是稳定的‘产仔机器’。",
  },
  {
    id: "oscar", name: "地图鱼", latin: "Astronotus ocellatus",
    price: 180, sellBase: 140, fryValue: 38, income: 6,
    size: 1.35, shape: "long", bodyColor: "#3a2418", accentColor: "#ff7a1e", finColor: "#5a3a26",
    pattern: "patches", tail: "fan", speed: 0.95,
    tempMin: 23, tempMax: 28, tempIdeal: 26, phMin: 6.0, phMax: 7.5, khMin: 4, khMax: 12,
    hardiness: 1.1, bioload: 1.8, growTime: 90, matureAge: 120, gestation: 70, brood: [3, 6], livebearer: false,
    diet: "肉食", desc: "大型慈鲷，食量与排泄量惊人，是水质的重大考验。会认主人讨食。",
  },
  {
    id: "koi", name: "锦鲤", latin: "Cyprinus rubrofuscus",
    price: 350, sellBase: 300, fryValue: 60, income: 10,
    size: 1.6, shape: "long", bodyColor: "#ffffff", accentColor: "#ff4d2e", finColor: "#f2f2f2",
    pattern: "patches", tail: "fan", speed: 0.8,
    tempMin: 15, tempMax: 25, tempIdeal: 20, phMin: 7.0, phMax: 8.5, khMin: 6, khMax: 18,
    hardiness: 1.4, bioload: 2.2, growTime: 110, matureAge: 150, gestation: 80, brood: [3, 6], livebearer: false,
    diet: "杂食", desc: "庭院冷水鱼王，体型巨大、负载极高，需要极强过滤。耐寒强健，名贵个体价值连城。",
  },
  {
    id: "arowana", name: "银龙鱼", latin: "Osteoglossum bicirrhosum",
    price: 600, sellBase: 520, fryValue: 110, income: 18,
    size: 1.9, shape: "long", bodyColor: "#c9d4dc", accentColor: "#aebfcc", finColor: "#d8e2ea",
    pattern: "none", tail: "long", speed: 1.0,
    tempMin: 24, tempMax: 30, tempIdeal: 28, phMin: 6.0, phMax: 7.5, khMin: 1, khMax: 8,
    hardiness: 1.0, bioload: 2.0, growTime: 120, matureAge: 170, gestation: 90, brood: [1, 3], livebearer: false,
    diet: "肉食", desc: "风水鱼之王，口孵繁殖。体型巨大、对溶氧要求高，是顶级玩家的目标。",
  },
];

// 真实成鱼尺寸(cm) 与 3D 材质参数（虹彩/金属感/粗糙度/体高比例）
// irid: 虹彩强度(鱼鳞结构色)；metal: 金属感；rough: 粗糙度；bellyColor: 腹部颜色(渐变)
const FISH_3D_SPEC = {
  guppy:     { lengthCm: 5,  irid: 0.85, metal: 0.15, rough: 0.30, bellyColor: "#eafff8" },
  neon:      { lengthCm: 4,  irid: 1.00, metal: 0.20, rough: 0.25, bellyColor: "#f2fbff" },
  goldfish:  { lengthCm: 18, irid: 0.30, metal: 0.25, rough: 0.35, bellyColor: "#ffd9a0" },
  betta:     { lengthCm: 7,  irid: 0.70, metal: 0.20, rough: 0.35, bellyColor: "#7a1030" },
  clownfish: { lengthCm: 8,  irid: 0.25, metal: 0.10, rough: 0.45, bellyColor: "#ffd2b0" },
  angelfish: { lengthCm: 14, irid: 0.40, metal: 0.15, rough: 0.40, bellyColor: "#fbfdff" },
  discus:    { lengthCm: 18, irid: 0.55, metal: 0.15, rough: 0.40, bellyColor: "#ffd9a8" },
  parrot:    { lengthCm: 20, irid: 0.30, metal: 0.20, rough: 0.45, bellyColor: "#ff8a8a" },
  molly:     { lengthCm: 9,  irid: 0.45, metal: 0.30, rough: 0.40, bellyColor: "#2a2a30" },
  oscar:     { lengthCm: 30, irid: 0.25, metal: 0.15, rough: 0.50, bellyColor: "#5a3a26" },
  koi:       { lengthCm: 45, irid: 0.30, metal: 0.20, rough: 0.40, bellyColor: "#f7f7f7" },
  arowana:   { lengthCm: 75, irid: 0.90, metal: 0.55, rough: 0.20, bellyColor: "#e6eef4" },
};
for (const sp of FISH_SPECIES) {
  Object.assign(sp, FISH_3D_SPEC[sp.id] || { lengthCm: 10, irid: 0.4, metal: 0.2, rough: 0.4, bellyColor: sp.bodyColor });
}

if (typeof module !== "undefined") module.exports = { FISH_SPECIES };
