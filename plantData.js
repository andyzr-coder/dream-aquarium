// 水草（活体）与生态用品数据
//
// 水草字段：
//  price       购买价
//  lightNeed   所需光照(0..1)，光照低于此值会生长不良
//  co2Use      满状态每株每秒消耗 CO2 速率系数
//  o2Out       充足光照下每株每秒产氧系数（夜间会反过来耗氧）
//  noUptake    每株每秒吸收硝酸盐(NO3)系数（净化水质的关键）
//  nh4Uptake   每株每秒优先吸收氨/铵系数
//  growthRate  生长速度系数
//  color       叶片颜色
//  style       绘制风格：grass(丛草) / stem(有茎) / rosette(皇冠状) / moss(矮丛)

const PLANT_SPECIES = [
  {
    id: "anubias", name: "水榕", latin: "Anubias barteri",
    price: 35, lightNeed: 0.2, co2Use: 0.02, o2Out: 0.06, noUptake: 0.05, nh4Uptake: 0.03,
    growthRate: 0.4, color: "#2f8f4e", style: "rosette",
    desc: "极皮实的阴性草，低光低 CO2 也能活，是新手稳定水质的首选。",
  },
  {
    id: "moss", name: "爪哇莫斯", latin: "Taxiphyllum barbieri",
    price: 25, lightNeed: 0.25, co2Use: 0.02, o2Out: 0.05, noUptake: 0.06, nh4Uptake: 0.05,
    growthRate: 0.7, color: "#3aa85e", style: "moss",
    desc: "匍匐生长的苔藓，是幼鱼苗的天然庇护所，能少量吸收氨氮。",
  },
  {
    id: "elodea", name: "水蕴草", latin: "Egeria densa",
    price: 20, lightNeed: 0.45, co2Use: 0.05, o2Out: 0.14, noUptake: 0.14, nh4Uptake: 0.10,
    growthRate: 1.3, color: "#4fbf6a", style: "stem",
    desc: "生长爆炸的‘氧气工厂’，疯狂吸收硝酸盐与氨，是压制污染的主力。",
  },
  {
    id: "sword", name: "亚马逊皇冠草", latin: "Echinodorus",
    price: 45, lightNeed: 0.5, co2Use: 0.06, o2Out: 0.12, noUptake: 0.12, nh4Uptake: 0.07,
    growthRate: 0.9, color: "#359b54", style: "rosette",
    desc: "大型背景草，根系发达，能从底床吸收大量养分，造景与净化兼备。",
  },
  {
    id: "rotala", name: "红蝴蝶", latin: "Rotala rotundifolia",
    price: 55, lightNeed: 0.75, co2Use: 0.09, o2Out: 0.16, noUptake: 0.10, nh4Uptake: 0.06,
    growthRate: 1.1, color: "#cf5b6a", style: "stem",
    desc: "高光强 CO2 才会爆红的红草，净化力强但娇气，光照或 CO2 不足会化水。",
  },
];

// 生态用品 / 设备耗材
const SUPPLY_ITEMS = [
  {
    id: "bacteria", name: "硝化细菌", icon: "🦠", price: 40,
    desc: "一瓶浓缩硝化菌，立即大幅提升缸内硝化细菌数量，快速建立/恢复硝化系统。",
    effect: "bacteria",
  },
  {
    id: "khbuffer", name: "KH 提升剂", icon: "🧪", price: 25,
    desc: "碳酸盐缓冲剂，提高 KH，稳定 pH、防止酸跌。软水鱼慎用。",
    effect: "kh",
  },
  {
    id: "khdown", name: "降酸软水剂", icon: "💧", price: 25,
    desc: "降低 KH 与 pH，营造弱酸软水环境（七彩、灯鱼、神仙鱼适用）。",
    effect: "khdown",
  },
  {
    id: "food", name: "高级鱼粮", icon: "🍤", price: 8,
    desc: "补充一大袋鱼粮（+200）。喂食能加速鱼的成长与繁殖，但过量会污染水体。",
    effect: "food",
  },
  {
    id: "filter", name: "升级过滤系统", icon: "⚙️", price: 120,
    desc: "提升过滤滤材容量，可承载更多硝化细菌，大幅提高水体净化上限。可叠加。",
    effect: "filter",
  },
];

if (typeof module !== "undefined") module.exports = { PLANT_SPECIES, SUPPLY_ITEMS };
