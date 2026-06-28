// 3D 渲染层（Three.js / WebGL）
// 负责：玻璃鱼缸、水体、底砂、鹅卵石、气泡、灯光、环境反射、相机/轨道控制，
//       以及程序化高精度鱼模型与活体水草。对外通过 window.R3D 暴露接口供 game.js 调用。
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// 1 个场景单位 = 1 厘米
const TANK = { w: 120, d: 46, h: 52, glass: 0.8, sand: 7, floor: 9, ceil: 49 };

let renderer, scene, camera, controls, clock;
let sunLight, sandMat, waterMesh, glassGroup, bubbles;
const fishGroup = new THREE.Group();
const plantGroup = new THREE.Group();
const foodGroup = new THREE.Group();
const fishMap = new Map();   // id -> { mesh, body, caudal, pects, mat, fish }
const plantMap = new Map();  // id -> { mesh, plant }
const foodPool = [];
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let midPlane;                // 用于鼠标拾取的水中平面

const THEME_COLORS = {
  ocean:    { bg: ["#0a2740", "#02060d"], water: "#1f6f9e", sand: "#d8c08a" },
  tropical: { bg: ["#0a3a3e", "#021014"], water: "#1aa6b0", sand: "#efe0a8" },
  sunset:   { bg: ["#3a1f47", "#0a0410"], water: "#7a4bb0", sand: "#e8b890" },
  emerald:  { bg: ["#0c3a2a", "#02160e"], water: "#1f9c6b", sand: "#cfd49a" },
  midnight: { bg: ["#10183a", "#02030a"], water: "#2a3f8b", sand: "#9aa0c0" },
};

function gradientTexture(c0, c1) {
  const cv = document.createElement("canvas"); cv.width = 8; cv.height = 256;
  const g = cv.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, c0); grd.addColorStop(1, c1);
  g.fillStyle = grd; g.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function sandTexture(base) {
  const s = 512; const cv = document.createElement("canvas"); cv.width = cv.height = s;
  const g = cv.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  // 颗粒
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * s, y = Math.random() * s;
    const l = (Math.random() - 0.5) * 60;
    g.fillStyle = `rgba(${l > 0 ? 255 : 0},${l > 0 ? 255 : 0},${l > 0 ? 230 : 0},${Math.abs(l) / 255 * 0.5})`;
    g.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

function initRenderer() {
  const canvas = document.createElement("canvas");
  canvas.id = "gl";
  document.body.insertBefore(canvas, document.body.firstChild);
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

function initScene() {
  scene = new THREE.Scene();
  clock = new THREE.Clock();

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 2000);
  camera.position.set(0, 30, 150);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0, 24, 0);
  controls.minDistance = 60;
  controls.maxDistance = 320;
  controls.maxPolarAngle = Math.PI * 0.52;
  controls.minPolarAngle = Math.PI * 0.12;

  // 环境反射（让虹彩/玻璃更真实）
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  // 灯光
  scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x223344, 0.7));
  sunLight = new THREE.DirectionalLight(0xffffff, 2.2);
  sunLight.position.set(40, 120, 60);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 10; sunLight.shadow.camera.far = 320;
  sunLight.shadow.camera.left = -90; sunLight.shadow.camera.right = 90;
  sunLight.shadow.camera.top = 90; sunLight.shadow.camera.bottom = -90;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  // 缸内顶灯
  const topLight = new THREE.SpotLight(0xeaf6ff, 120, 220, Math.PI * 0.45, 0.6, 1.2);
  topLight.position.set(0, TANK.h + 40, 0);
  topLight.target.position.set(0, 0, 0);
  scene.add(topLight); scene.add(topLight.target);

  buildBackground("ocean");
  buildTank();
  buildSubstrate("ocean");
  buildWater("ocean");
  buildBubbles();

  midPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z=0 平面

  scene.add(fishGroup, plantGroup, foodGroup);
}

function buildBackground(theme) {
  const t = THEME_COLORS[theme] || THEME_COLORS.ocean;
  scene.background = gradientTexture(t.bg[0], t.bg[1]);
}

function buildTank() {
  glassGroup = new THREE.Group();
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbfe6ff, metalness: 0, roughness: 0.03,
    transmission: 0.92, thickness: 1.2, ior: 1.5,
    transparent: true, opacity: 0.35, side: THREE.DoubleSide,
    depthWrite: false,
  });
  const W = TANK.w, H = TANK.h, D = TANK.d, t = TANK.glass;
  const panels = [
    [W + t * 2, H, t, 0, H / 2, -D / 2 - t / 2],   // back
    [W + t * 2, H, t, 0, H / 2, D / 2 + t / 2],     // front
    [t, H, D, -W / 2 - t / 2, H / 2, 0],            // left
    [t, H, D, W / 2 + t / 2, H / 2, 0],             // right
  ];
  for (const [w, h, d, x, y, z] of panels) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassMat);
    m.position.set(x, y, z); glassGroup.add(m);
  }
  // 缸底（不透明深色）
  const base = new THREE.Mesh(new THREE.BoxGeometry(W + t * 2, t, D + t * 2),
    new THREE.MeshStandardMaterial({ color: 0x10161d, roughness: 0.8 }));
  base.position.set(0, -t / 2, 0); base.receiveShadow = true; glassGroup.add(base);
  // 缸边框
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x0c1014, roughness: 0.6, metalness: 0.3 });
  const rim = new THREE.Mesh(new THREE.BoxGeometry(W + t * 3, 1.4, D + t * 3), frameMat);
  rim.position.set(0, H, 0); glassGroup.add(rim);
  scene.add(glassGroup);
}

function buildSubstrate(theme) {
  const t = THEME_COLORS[theme] || THEME_COLORS.ocean;
  const geo = new THREE.PlaneGeometry(TANK.w, TANK.d, 80, 40);
  geo.rotateX(-Math.PI / 2);
  // 起伏
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const hgt = Math.sin(x * 0.18) * Math.cos(z * 0.2) * 0.9 + (Math.random() * 0.6);
    pos.setY(i, TANK.sand + hgt);
  }
  geo.computeVertexNormals();
  sandMat = new THREE.MeshStandardMaterial({ map: sandTexture(t.sand), roughness: 0.95, metalness: 0.0 });
  injectCaustics(sandMat);
  const sand = new THREE.Mesh(geo, sandMat);
  sand.receiveShadow = true;
  sand.name = "sand";
  scene.add(sand);
  scatterPebbles();
}

// 在底砂材质里注入程序化焦散光斑
function injectCaustics(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    mat.userData.shader = shader;
    shader.vertexShader = "varying vec3 vWPos;\n" + shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      "#include <worldpos_vertex>\n vWPos = (modelMatrix * vec4(position,1.0)).xyz;"
    );
    shader.fragmentShader = "uniform float uTime;\nvarying vec3 vWPos;\n" + shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>
       vec2 cp = vWPos.xz * 0.12;
       float c = 0.0;
       c += sin(cp.x*1.7 + uTime*0.8) * sin(cp.y*1.9 - uTime*0.7);
       c += sin(cp.x*2.7 - uTime*0.6 + 1.3) * sin(cp.y*2.3 + uTime*0.9);
       c = pow(max(c*0.5+0.5,0.0), 3.0);
       gl_FragColor.rgb += vec3(0.45,0.6,0.7) * c * 0.5;`
    );
  };
}

function scatterPebbles() {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.9, flatShading: true });
  const N = 90;
  const inst = new THREE.InstancedMesh(geo, mat, N);
  const dummy = new THREE.Object3D();
  const cols = [0x8a8f96, 0x6f747a, 0xa89f8e, 0x55585e];
  inst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  for (let i = 0; i < N; i++) {
    const x = (Math.random() - 0.5) * (TANK.w - 8);
    const z = (Math.random() - 0.5) * (TANK.d - 8);
    const s = 0.8 + Math.random() * 2.2;
    dummy.position.set(x, TANK.sand + s * 0.4, z);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dummy.scale.set(s, s * (0.5 + Math.random() * 0.4), s);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
    const c = new THREE.Color(cols[i % cols.length]);
    inst.setColorAt(i, c);
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = true; inst.receiveShadow = true;
  scene.add(inst);
}

function buildWater(theme) {
  const t = THEME_COLORS[theme] || THEME_COLORS.ocean;
  const geo = new THREE.BoxGeometry(TANK.w, TANK.ceil - TANK.sand, TANK.d);
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(t.water), transmission: 1.0, thickness: 30,
    roughness: 0.18, ior: 1.33, transparent: true, opacity: 0.45,
    depthWrite: false, metalness: 0, attenuationDistance: 90,
    attenuationColor: new THREE.Color(t.water),
  });
  waterMesh = new THREE.Mesh(geo, mat);
  waterMesh.position.set(0, (TANK.ceil + TANK.sand) / 2, 0);
  scene.add(waterMesh);
  // 水面（轻微波动的薄片）
  const surfGeo = new THREE.PlaneGeometry(TANK.w, TANK.d, 40, 20);
  surfGeo.rotateX(-Math.PI / 2);
  const surfMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(t.water), roughness: 0.1, metalness: 0,
    transparent: true, opacity: 0.25, side: THREE.DoubleSide,
  });
  const surf = new THREE.Mesh(surfGeo, surfMat);
  surf.position.set(0, TANK.ceil, 0);
  surf.name = "surface";
  waterMesh.userData.surf = surf;
  scene.add(surf);
}

function buildBubbles() {
  const N = 120;
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    arr[i * 3] = (Math.random() - 0.5) * TANK.w;
    arr[i * 3 + 1] = TANK.sand + Math.random() * (TANK.ceil - TANK.sand);
    arr[i * 3 + 2] = (Math.random() - 0.5) * TANK.d;
  }
  geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.9, transparent: true, opacity: 0.5, depthWrite: false });
  bubbles = new THREE.Points(geo, mat);
  bubbles.userData.bx = 0;
  scene.add(bubbles);
}

function updateBubbles(dt) {
  const p = bubbles.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i) + dt * (6 + (i % 5));
    let x = p.getX(i) + Math.sin(performance.now() * 0.001 + i) * 0.05;
    if (y > TANK.ceil) { y = TANK.sand + 1; x = bubbles.userData.bx + (Math.random() - 0.5) * 16; }
    p.setX(i, x); p.setY(i, y);
  }
  p.needsUpdate = true;
}

function onResize() {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// ================= 鱼模型 =================
const SHAPE_RATIO = {
  long:  { hy: 0.26, hx: 0.135 },
  slim:  { hy: 0.18, hx: 0.105 },
  round: { hy: 0.42, hx: 0.20 },
  tall:  { hy: 0.55, hx: 0.12 },
  disc:  { hy: 0.62, hx: 0.145 },
};
function bodyRadius(v) {
  // 沿身体的半径包络：鼻端小、前段最饱满、尾端收细
  const vv = Math.pow(Math.max(0, Math.min(1, v)), 0.82);
  return Math.pow(Math.sin(Math.PI * vv), 0.7);
}

const patternCache = new Map();
function patternTexture(sp) {
  if (patternCache.has(sp.id)) return patternCache.get(sp.id);
  const Wt = 512, Ht = 256;
  const cv = document.createElement("canvas"); cv.width = Wt; cv.height = Ht;
  const g = cv.getContext("2d");
  // 背腹渐变：y(=绕身一周) 0.25 背部(深) 0.75 腹部(浅)
  const grad = g.createLinearGradient(0, 0, 0, Ht);
  const top = shade(sp.bodyColor, -40), mid = sp.bodyColor, belly = sp.bellyColor || shade(sp.bodyColor, 60);
  grad.addColorStop(0.0, mid); grad.addColorStop(0.22, top);
  grad.addColorStop(0.5, mid); grad.addColorStop(0.78, belly); grad.addColorStop(1.0, mid);
  g.fillStyle = grad; g.fillRect(0, 0, Wt, Ht);

  g.save();
  if (sp.pattern === "stripesV") {
    g.fillStyle = withAlpha(sp.accentColor, 0.9);
    const n = sp.id === "clownfish" ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const x = Wt * (0.18 + 0.64 * (i / (n - 1 || 1)));
      const w = Wt * (sp.id === "clownfish" ? 0.06 : 0.035);
      g.fillRect(x - w / 2, 0, w, Ht);
    }
  } else if (sp.pattern === "stripesH") {
    g.fillStyle = withAlpha(sp.accentColor, 0.95);
    g.fillRect(0, Ht * 0.44, Wt, Ht * 0.12);          // 侧线亮带
    g.fillStyle = withAlpha(shade(sp.accentColor, -30), 0.6);
    g.fillRect(0, Ht * 0.56, Wt, Ht * 0.06);
  } else if (sp.pattern === "spots") {
    g.fillStyle = withAlpha(sp.accentColor, 0.85);
    for (let i = 0; i < 60; i++) {
      const x = Math.random() * Wt, y = Math.random() * Ht, r = 2 + Math.random() * 6;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  } else if (sp.pattern === "patches") {
    for (let i = 0; i < 7; i++) {
      g.fillStyle = withAlpha(i % 2 ? sp.accentColor : shade(sp.bodyColor, -70), 0.85);
      const x = Math.random() * Wt, y = Math.random() * Ht;
      g.beginPath(); g.ellipse(x, y, 30 + Math.random() * 60, 20 + Math.random() * 40, Math.random() * 3, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  patternCache.set(sp.id, tex);
  return tex;
}

function buildBodyGeometry(sp) {
  const L = sp.lengthCm;
  const R = SHAPE_RATIO[sp.shape] || SHAPE_RATIO.long;
  const Hh = L * R.hy, Hw = L * R.hx;
  const N = 120, M = 28;            // 纵向/环向分段（高精度）
  const verts = [], uvs = [], idx = [];
  for (let s = 0; s <= N; s++) {
    const v = s / N;
    const z = -L / 2 + v * L;
    const r = Math.max(0.05, bodyRadius(v));   // 避免鼻/尾端半径为 0 导致法线 NaN
    const hy = Hh * r, hx = Hw * r;
    // 腹部更饱满：下半部半径略增
    for (let a = 0; a <= M; a++) {
      const th = (a / M) * Math.PI * 2;
      const cy = Math.sin(th), cx = Math.cos(th);
      const bellyBoost = cy < 0 ? 1 + 0.18 * (-cy) : 1;
      verts.push(hx * cx, hy * cy * bellyBoost, z);
      uvs.push(a / M, v);
    }
  }
  const row = M + 1;
  for (let s = 0; s < N; s++) {
    for (let a = 0; a < M; a++) {
      const i0 = s * row + a, i1 = i0 + 1, i2 = i0 + row, i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.userData.Hh = Hh; geo.userData.Hw = Hw; geo.userData.L = L;
  return geo;
}

function makeFishMaterial(sp, phase) {
  const mat = new THREE.MeshPhysicalMaterial({
    map: patternTexture(sp),
    roughness: sp.rough, metalness: sp.metal,
    clearcoat: 0.7, clearcoatRoughness: 0.35,
    iridescence: sp.irid, iridescenceIOR: 1.3, iridescenceThicknessRange: [120, 420],
    sheen: 0.6, sheenColor: new THREE.Color(0xffffff),
    envMapIntensity: 1.25, side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uPhase = { value: phase };
    shader.uniforms.uAmp = { value: sp.lengthCm * 0.12 };
    shader.uniforms.uFreq = { value: 6.0 };
    mat.userData.shader = shader;
    shader.vertexShader = "uniform float uTime,uPhase,uAmp,uFreq;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       float vlen = uv.y;
       float env = vlen*vlen;
       float bend = sin(vlen*uFreq - uTime*7.0 + uPhase) * uAmp * env;
       transformed.x += bend;`
    );
  };
  return mat;
}

function finFromPolygon(poly, mat) {
  // poly: [[z,y],...]，在 x=0 平面内，从质心扇形三角化
  let cz = 0, cy = 0;
  for (const p of poly) { cz += p[0]; cy += p[1]; }
  cz /= poly.length; cy /= poly.length;
  const verts = [0, cy, cz];
  for (const p of poly) verts.push(0, p[1], p[0]);
  const idx = [];
  for (let i = 1; i <= poly.length; i++) idx.push(0, i, i % poly.length + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

function buildFish(sp) {
  const phase = Math.random() * Math.PI * 2;
  const group = new THREE.Group();
  const geo = buildBodyGeometry(sp);
  const mat = makeFishMaterial(sp, phase);
  const body = new THREE.Mesh(geo, mat);
  body.castShadow = true;
  group.add(body);

  const L = sp.lengthCm, Hh = geo.userData.Hh;
  const finMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(sp.finColor), roughness: 0.4, metalness: sp.metal * 0.5,
    transmission: 0.35, thickness: 1, transparent: true, opacity: 0.9, side: THREE.DoubleSide,
    iridescence: sp.irid * 0.6, iridescenceIOR: 1.3, envMapIntensity: 1.1,
  });

  // 尾鳍
  const zT = L / 2;
  const longTail = (sp.tail === "flow" || sp.tail === "veil" || sp.tail === "long");
  const finLen = L * (longTail ? 0.5 : 0.26);
  const finH = Hh * (sp.tail === "fan" ? 1.6 : 1.3);
  const caudalPts = [];
  const n = 14;
  for (let k = 0; k <= n; k++) {
    const t = (k / n) * 2 - 1;
    let zz;
    if (sp.tail === "fork") zz = zT + finLen * (0.45 + 0.55 * Math.abs(t));
    else zz = zT + finLen * (1 - 0.4 * t * t);
    caudalPts.push([zz, finH * t]);
  }
  caudalPts.push([zT - 1, 0]);
  const caudal = finFromPolygon(caudalPts, finMat);
  group.add(caudal);

  // 背鳍 / 臀鳍
  const za = -L / 2 + L * 0.30, zb = -L / 2 + L * 0.66;
  const peak = Hh * ((sp.shape === "tall" || sp.shape === "disc") ? 1.5 : 1.1);
  group.add(finFromPolygon([[za, Hh * 0.5], [(za + zb) / 2, peak], [zb, Hh * 0.5]], finMat));
  group.add(finFromPolygon([[za + L * 0.06, -Hh * 0.5], [(za + zb) / 2, -peak * 0.6], [zb - L * 0.04, -Hh * 0.5]], finMat));

  // 胸鳍（左右，可摆动）
  const pects = [];
  for (const sgn of [1, -1]) {
    const pec = finFromPolygon([[0, 0], [L * 0.12, Hh * 0.5], [L * 0.16, -Hh * 0.2]], finMat);
    pec.position.set(sgn * geo.userData.Hw * 0.8, -Hh * 0.1, -L * 0.12);
    pec.rotation.y = sgn * 0.6;
    group.add(pec); pects.push({ mesh: pec, sgn });
  }

  // 眼睛
  const eyeR = Math.max(0.18, L * 0.035);
  const eyeZ = -L / 2 + L * 0.16;
  const sclera = new THREE.MeshStandardMaterial({ color: 0xfdfdfd, roughness: 0.3 });
  const pupilM = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.2 });
  const eyeX = geo.userData.Hw * 0.7, eyeY = Hh * 0.30;
  for (const sgn of [1, -1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(eyeR, 16, 16), sclera);
    e.position.set(sgn * eyeX, eyeY, eyeZ);
    group.add(e);
    const pu = new THREE.Mesh(new THREE.SphereGeometry(eyeR * 0.55, 12, 12), pupilM);
    pu.position.set(sgn * eyeX * 1.05, eyeY, eyeZ - eyeR * 0.35);
    group.add(pu);
  }

  return { group, body, mat, caudal, pects, phase };
}

const _tmpV = new THREE.Vector3();
function ensureFish(list) {
  const live = new Set();
  for (const f of list) {
    if (f.dead && f.deadTimer <= 0) continue;
    live.add(f.id);
    if (!fishMap.has(f.id)) {
      const built = buildFish(f.sp);
      built.fish = f;
      fishGroup.add(built.group);
      fishMap.set(f.id, built);
    } else {
      fishMap.get(f.id).fish = f;
    }
  }
  for (const [id, e] of fishMap) {
    if (!live.has(id)) { fishGroup.remove(e.group); disposeObj(e.group); fishMap.delete(id); }
  }
}

function updateFishMeshes(t) {
  for (const e of fishMap.values()) {
    const f = e.fish;
    e.group.position.set(f.x, f.y, f.z);
    const s = (0.34 + 0.66 * f.growth);
    e.group.scale.setScalar(s);
    // 朝向：鼻端(-z) 指向速度方向
    _tmpV.set(f.x + (f.vx || 0.001), f.y + (f.vy || 0), f.z + (f.vz || 0.001));
    e.group.lookAt(_tmpV);
    if (f.dead) { e.group.rotation.z += Math.PI; }
    if (e.mat.userData.shader) e.mat.userData.shader.uniforms.uTime.value = t;
    const sw = f.dead ? 0 : (f.health < 35 ? 0.4 : 1);
    e.caudal.rotation.y = Math.sin(t * 8 + e.phase) * 0.5 * sw;
    for (const p of e.pects) p.mesh.rotation.z = Math.sin(t * 6 + e.phase) * 0.35 * sw;
    // 生病/死亡：降低虹彩，泛灰
    const targetIrid = f.dead ? 0.0 : (f.health < 35 ? f.sp.irid * 0.2 : f.sp.irid);
    e.mat.iridescence += (targetIrid - e.mat.iridescence) * 0.1;
  }
}

// ================= 水草 =================
function plantMaterial(color, phase) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color), roughness: 0.7, metalness: 0.0,
    side: THREE.DoubleSide, transparent: true, opacity: 0.96,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uPhase = { value: phase };
    mat.userData.shader = shader;
    shader.vertexShader = "uniform float uTime,uPhase;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
       float h = clamp(position.y / 30.0, 0.0, 1.2);
       transformed.x += sin(uTime*1.3 + uPhase + h*2.0) * h * h * 2.4;
       transformed.z += cos(uTime*1.1 + uPhase + h*1.5) * h * h * 1.3;`
    );
  };
  return mat;
}
function blade(w, h) {
  const g = new THREE.PlaneGeometry(w, h, 1, 8);
  g.translate(0, h / 2, 0);
  return g;
}
function buildPlant(sp) {
  const phase = Math.random() * Math.PI * 2;
  const group = new THREE.Group();
  const mat = plantMaterial(sp.color, phase);
  if (sp.style === "stem") {
    for (let i = 0; i < 8; i++) {
      const h = 16 + Math.random() * 22, m = new THREE.Mesh(blade(2.6, h), mat);
      const a = Math.random() * Math.PI * 2, r = Math.random() * 5;
      m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      m.rotation.y = Math.random() * Math.PI; m.rotation.z = (Math.random() - 0.5) * 0.3;
      m.castShadow = true; group.add(m);
    }
  } else if (sp.style === "moss") {
    const ico = new THREE.IcosahedronGeometry(2.4, 1);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(ico, mat);
      m.position.set((Math.random() - 0.5) * 14, 1 + Math.random() * 3, (Math.random() - 0.5) * 10);
      m.scale.setScalar(0.6 + Math.random() * 0.8); group.add(m);
    }
  } else { // rosette
    for (let i = 0; i < 10; i++) {
      const h = 14 + Math.random() * 12, m = new THREE.Mesh(blade(4.5, h), mat);
      const a = (i / 10) * Math.PI * 2;
      m.position.set(Math.cos(a) * 3, 0, Math.sin(a) * 3);
      m.rotation.y = a; m.rotation.x = -0.5 - Math.random() * 0.3;
      m.castShadow = true; group.add(m);
    }
  }
  return { group, mat, phase };
}
function ensurePlants(list) {
  const live = new Set();
  const n = list.length;
  list.forEach((p, i) => {
    live.add(p.id);
    let e = plantMap.get(p.id);
    if (!e) { e = buildPlant(p.sp); e.group.castShadow = true; plantGroup.add(e.group); plantMap.set(p.id, e); }
    e.plant = p;
    const x = n <= 1 ? 0 : -TANK.w / 2 + 16 + (TANK.w - 32) * (i / (n - 1));
    const z = -TANK.d / 2 + 8 + (i % 3) * 7;
    e.group.position.set(x, TANK.sand, z);
  });
  for (const [id, e] of plantMap) {
    if (!live.has(id)) { plantGroup.remove(e.group); disposeObj(e.group); plantMap.delete(id); }
  }
}
function updatePlants(t) {
  for (const e of plantMap.values()) {
    if (e.mat.userData.shader) e.mat.userData.shader.uniforms.uTime.value = t;
    const s = 0.4 + 0.6 * (e.plant.growth || 0.3);
    e.group.scale.set(s, s, s);
  }
}

// ================= 食物 =================
function getFoodMesh(i) {
  if (foodPool[i]) return foodPool[i];
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.35, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xc98a4b, roughness: 0.8 })
  );
  foodGroup.add(m); foodPool[i] = m; return m;
}
function syncFoods(list) {
  for (let i = 0; i < foodPool.length; i++) foodPool[i].visible = false;
  list.forEach((f, i) => { const m = getFoodMesh(i); m.visible = true; m.position.set(f.x, f.y, f.z); });
}

// ================= 拾取 / 主题 / 工具 =================
function screenToTank(clientX, clientY) {
  ndc.x = (clientX / window.innerWidth) * 2 - 1;
  ndc.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  const pt = new THREE.Vector3();
  if (!raycaster.ray.intersectPlane(midPlane, pt)) return null;
  pt.x = Math.max(-TANK.w / 2 + 4, Math.min(TANK.w / 2 - 4, pt.x));
  pt.y = Math.max(TANK.floor + 2, Math.min(TANK.ceil - 3, pt.y));
  pt.z = 0;
  return { x: pt.x, y: pt.y, z: pt.z };
}
function setTheme(key) {
  const t = THEME_COLORS[key] || THEME_COLORS.ocean;
  buildBackground(key);
  if (sandMat) { sandMat.map = sandTexture(t.sand); sandMat.needsUpdate = true; }
  if (waterMesh) {
    waterMesh.material.color.set(t.water);
    waterMesh.material.attenuationColor.set(t.water);
    if (waterMesh.userData.surf) waterMesh.userData.surf.material.color.set(t.water);
  }
}
function disposeObj(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); }
  });
}
function hexToRgb(h) { h = h.replace("#", ""); if (h.length === 3) h = h.split("").map((x) => x + x).join(""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function shade(hex, amt) { const [r, g, b] = hexToRgb(hex); const c = (v) => Math.max(0, Math.min(255, v + amt)); return `rgb(${c(r)},${c(g)},${c(b)})`; }
function withAlpha(hex, a) { if (hex.startsWith("rgb")) return hex; const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }

// ================= 主循环帧 =================
function frame(dt, eco) {
  const t = clock.getElapsedTime();
  const light = eco ? eco.equip.lightLevel : 0.7;
  sunLight.intensity = 0.7 + light * 1.8;
  if (sandMat && sandMat.userData.shader) sandMat.userData.shader.uniforms.uTime.value = t;
  updateBubbles(dt);
  updateFishMeshes(t);
  updatePlants(t);
  if (waterMesh && waterMesh.userData.surf) waterMesh.userData.surf.position.y = TANK.ceil + Math.sin(t * 1.5) * 0.3;
  // 夜间压暗
  renderer.toneMappingExposure = 0.45 + light * 0.7;
  controls.update();
  renderer.render(scene, camera);
}

// ================= 公开接口 =================
const R3D = {
  ready: false,
  tank: TANK,
  domElement: null,
  ensureFish, ensurePlants, syncFoods, frame, setTheme, screenToTank,
};
function init() {
  initRenderer();
  initScene();
  R3D.domElement = renderer.domElement;
  window.addEventListener("resize", onResize);
  R3D.ready = true;
  window.dispatchEvent(new Event("r3d-ready"));
}
window.R3D = R3D;
init();
