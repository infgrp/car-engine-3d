/* 엔진 부품 — 크랭크축 · 커넥팅 로드 · 피스톤 · 밸브 · 캠 · 점화 플러그 · 흐르는 기체 알갱이
 *  좌표: 크랭크축 = z 축, 실린더 = y 축(위), 앞(카메라 쪽) = −z. 크랭크 각 θ 는 앞에서 보아 시계 방향 */
import { Color3, Mesh, MeshBuilder, PointLight, Quaternion, Scene, StandardMaterial, TransformNode, Vector3, type Material } from "@babylonjs/core";
import { extrudeZ, glowMat, info, pipe, spline } from "../core/geom";
import type { Ctx } from "../core/types";
import { TAU, V3, clamp, lerp, rad, wrap } from "../core/util";
import { GEO, VALVE, crownY, pinY, valveLift, valvePeak } from "./cycle";

/* ───── 흐르는 알갱이 (경로를 따라) ───── */
export class Flow {
  mesh: Mesh;
  private buf: Float32Array;
  private s: { u: number; ox: number; oy: number; oz: number }[] = [];
  private len: number[] = [];
  private total = 0;
  density = 1;
  constructor(scene: Scene, name: string, private path: Vector3[], o: { count?: number; size?: number; color?: string; spread?: number; alpha?: number } = {}) {
    const n = o.count ?? 40;
    this.mesh = MeshBuilder.CreateSphere(name, { diameter: o.size ?? 0.35, segments: 6 }, scene);
    const m = glowMat(scene, name + "Mat", o.color ?? "#ffffff", o.alpha ?? 1);
    this.mesh.material = m; this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.metadata = { noShadow: true, noOcclude: true };
    for (let i = 1; i < path.length; i++) { const d = Vector3.Distance(path[i - 1], path[i]); this.len.push(d); this.total += d; }
    const sp = o.spread ?? 0.3;
    for (let i = 0; i < n; i++) this.s.push({ u: Math.random(), ox: (Math.random() - 0.5) * sp, oy: (Math.random() - 0.5) * sp, oz: (Math.random() - 0.5) * sp });
    this.buf = new Float32Array(16 * n);
    for (let i = 0; i < n; i++) this.buf[i * 16 + 15] = 1;
    this.mesh.thinInstanceSetBuffer("matrix", this.buf, 16, false);
  }
  setColor(hex: string) { (this.mesh.material as StandardMaterial).emissiveColor = Color3.FromHexString(hex); }
  private at(u: number) {
    let d = u * this.total;
    for (let i = 0; i < this.len.length; i++) { if (d <= this.len[i]) return Vector3.Lerp(this.path[i], this.path[i + 1], d / this.len[i]); d -= this.len[i]; }
    return this.path[this.path.length - 1];
  }
  /** speed: 초당 경로 길이 비율 (음수면 거꾸로) */
  update(dt: number, speed: number) {
    const n = this.s.length, vis = Math.round(n * clamp(this.density, 0, 1));
    for (let i = 0; i < n; i++) {
      const q = this.s[i], o = i * 16;
      q.u = wrap(q.u + speed * dt, 1);
      const p = this.at(q.u), sc = i < vis ? 1 : 0;
      this.buf[o] = this.buf[o + 5] = this.buf[o + 10] = sc;
      this.buf[o + 12] = p.x + q.ox; this.buf[o + 13] = p.y + q.oy; this.buf[o + 14] = p.z + q.oz;
    }
    this.mesh.thinInstanceBufferUpdated("matrix");
  }
}

/* ───── 크랭크축 ───── */
export interface Throw { z: number; angle: number }   // 크랭크 핀의 z 위치와 위상(도)
export function makeCrankshaft(ctx: Ctx, throws: Throw[], o: { mainZ: number[]; noseZ: number; tailZ: number }) {
  const { scene, M } = ctx;
  const node = new TransformNode("crank", scene);
  const r = GEO.r, pinR = 2.4, mainR = 2.8, webT = 1.2;
  const parts: Mesh[] = [];
  const shaft = (z0: number, z1: number, rr: number, x = 0, y = 0) => {
    const m = MeshBuilder.CreateCylinder("cj", { height: Math.abs(z1 - z0), diameter: 2 * rr, tessellation: 32 }, scene);
    m.rotation.x = Math.PI / 2; m.position.set(x, y, (z0 + z1) / 2); m.bakeCurrentTransformIntoVertices(); parts.push(m); return m;
  };
  for (const z of o.mainZ) shaft(z - 1.1, z + 1.1, mainR);
  shaft(o.noseZ, o.mainZ[0] - 1.1, 1.6);
  shaft(o.mainZ[o.mainZ.length - 1] + 1.1, o.tailZ, 2.2);
  const cw: Mesh[] = [];
  for (const t of throws) {
    const a = rad(t.angle), px = r * Math.sin(a), py = r * Math.cos(a);
    shaft(t.z - 1.1, t.z + 1.1, pinR, px, py);
    for (const s of [-1, 1]) {
      const wz = t.z + s * (1.1 + webT / 2);
      // 크랭크 암: 핀과 메인 저널을 잇는 판
      const web = MeshBuilder.CreateBox("web", { width: 4.2, height: r + 2.6, depth: webT }, scene);
      web.position.set(0, (r) / 2, wz); web.rotation.z = -a; web.position.set(Math.sin(a) * r / 2, Math.cos(a) * r / 2, wz);
      web.bakeCurrentTransformIntoVertices(); parts.push(web);
      // 평형추: 핀 반대쪽 부채꼴
      const pts: [number, number][] = [[0, 0]];
      for (let k = 0; k <= 16; k++) { const b = Math.PI + a + ((k / 16) - 0.5) * 2.1; pts.push([6.2 * Math.sin(b), 6.2 * Math.cos(b)]); }
      cw.push(extrudeZ(scene, "cw", pts, wz - webT / 2, wz + webT / 2));
    }
  }
  const crank = Mesh.MergeMeshes(parts, true, true)!; crank.material = M.forged; crank.parent = node;
  const cws = Mesh.MergeMeshes(cw, true, true)!; cws.material = M.mat("cwMat", { color: "#6c757e", metal: true }); cws.parent = node;
  info(crank, "크랭크축", "피스톤의 위아래 왕복 운동을 커넥팅 로드를 통해 회전 운동으로 바꾸는 축. 크랭크 핀이 축에서 비켜 있어(반지름 = 행정의 절반) 피스톤이 한 번 오르내릴 때 한 바퀴 돈다. 단조한 강철로 만든다.");
  info(cws, "평형추", "크랭크 핀 반대쪽에 붙인 무거운 덩어리. 핀·로드·피스톤이 한쪽으로 쏠리는 무게를 맞춰 엔진의 떨림을 줄인다.");
  return { node, set(thetaDeg: number) { node.rotation.z = -rad(thetaDeg); } };
}

/* ───── 피스톤 + 커넥팅 로드 ───── */
export function makePistonRod(ctx: Ctx, x: number, name = "", z = 0) {
  const { scene, M } = ctx;
  const R = GEO.bore / 2 - 0.05, l = GEO.rod;
  const piston = new TransformNode("piston" + name, scene);
  const body = MeshBuilder.CreateCylinder("pistonBody", { height: 5.4, diameter: 2 * R, tessellation: 48 }, scene); body.position.y = GEO.compH - 2.7; body.parent = piston; body.material = M.piston;
  const dish = MeshBuilder.CreateCylinder("pistonDish", { height: 0.2, diameter: 2 * R - 2.2, tessellation: 40 }, scene); dish.position.y = GEO.compH - 0.08; dish.parent = piston; dish.material = M.mat("pistonTop", { color: "#9aa1a8", metal: true });
  const ringM = M.mat("ringMat", { color: "#3d434a", metal: true });
  for (const [k, y] of [[0, GEO.compH - 0.55], [1, GEO.compH - 1.05], [2, GEO.compH - 1.6]] as [number, number][]) {
    const ring = MeshBuilder.CreateTorus("ring", { diameter: 2 * R - 0.06, thickness: k === 2 ? 0.26 : 0.16, tessellation: 48 }, scene); ring.position.y = y; ring.parent = piston; ring.material = ringM;
    info(ring, k === 2 ? "오일 링" : "압축 링", k === 2 ? "실린더 벽에 묻은 엔진 오일을 긁어 내려 연소실로 올라가지 않게 한다." : "피스톤과 실린더 벽 사이의 틈을 막아 압축된 기체와 폭발 압력이 크랭크 쪽으로 새지 않게 한다.");
  }
  const pinM = MeshBuilder.CreateCylinder("gudgeon", { height: 6.6, diameter: 2.1, tessellation: 24 }, scene); pinM.rotation.x = Math.PI / 2; pinM.parent = piston; pinM.material = M.steel;
  info(body, "피스톤", "실린더 속을 위아래로 움직이는 알루미늄 합금 통. 흡입 때 내려가며 공기·연료를 빨아들이고, 압축 때 올라가 누르며, 폭발 때 연소 가스의 압력(수십 기압)을 받아 세게 밀려 내려간다.");
  info(pinM, "피스톤 핀", "피스톤과 커넥팅 로드의 작은 끝을 잇는 굵은 강철 핀. 로드가 좌우로 기울 수 있게 한다.");
  // 커넥팅 로드 (큰 끝을 원점, 작은 끝을 +y 로 l 만큼)
  const rod = new TransformNode("rod" + name, scene);
  const rm = M.mat("rodMat", { color: "#8b949d", metal: true });
  const beam = MeshBuilder.CreateBox("rodBeam", { width: 1.5, height: l - 4.2, depth: 1.8 }, scene); beam.position.y = l / 2 + 0.3; beam.parent = rod; beam.material = rm;
  const web = MeshBuilder.CreateBox("rodWeb", { width: 0.6, height: l - 4.2, depth: 2.3 }, scene); web.position.y = l / 2 + 0.3; web.parent = rod; web.material = rm;
  const big = MeshBuilder.CreateTorus("rodBig", { diameter: 6.0, thickness: 1.4, tessellation: 40 }, scene); big.rotation.x = Math.PI / 2; big.parent = rod; big.material = rm;
  const cap = MeshBuilder.CreateBox("rodCap", { width: 7.2, height: 1.0, depth: 2.0 }, scene); cap.position.y = -0.2; cap.parent = rod; cap.material = rm;
  const small = MeshBuilder.CreateTorus("rodSmall", { diameter: 3.0, thickness: 1.0, tessellation: 32 }, scene); small.rotation.x = Math.PI / 2; small.position.y = l; small.parent = rod; small.material = rm;
  for (const bx of [-3.2, 3.2]) { const b = MeshBuilder.CreateCylinder("rodBolt", { height: 2.6, diameter: 0.5 }, scene); b.position.set(bx, -0.4, 0); b.parent = rod; b.material = M.darkSteel; }
  info(beam, "커넥팅 로드", "피스톤 핀(작은 끝)과 크랭크 핀(큰 끝)을 잇는 막대. 피스톤이 받은 힘을 크랭크 핀에 전해 크랭크축을 돌린다. 가볍고 튼튼하도록 단면이 I 자 모양이다.");
  info(big, "커넥팅 로드 큰 끝", "크랭크 핀을 감싸는 고리. 둘로 나뉘어 볼트로 조이고, 안쪽의 얇은 베어링에 엔진 오일 막이 생겨 금속끼리 닿지 않는다.");
  piston.position.set(x, 0, z);
  return {
    piston, rod,
    set(thetaDeg: number) {
      const t = rad(thetaDeg), px = x + GEO.r * Math.sin(t), py = GEO.r * Math.cos(t), yp = pinY(thetaDeg);
      piston.position.set(x, yp, z);
      rod.position.set(px, py, z);
      rod.rotation.z = Math.atan2(-(x - px), yp - py);
    },
  };
}

/* ───── 밸브 · 스프링 · 버킷 · 캠 한 벌 ───── */
export interface ValveSet { update(phi: number): void; lift: () => number }
export function makeValve(ctx: Ctx, kind: "in" | "ex", x0: number, z: number, o: { k?: number; lobe?: boolean; glow?: boolean } = {}) {
  const { scene, M } = ctx;
  const D = GEO.deck, tilt = rad(18), s = kind === "in" ? -1 : 1;
  const ux = s * Math.sin(tilt), uy = Math.cos(tilt);
  const seat = V3(x0 + s * 2.0, D + 1.0, z);
  const dir = V3(ux, uy, 0);
  const vt = VALVE[kind];
  const k = o.k ?? 1, headD = (kind === "in" ? 3.4 : 2.9) * k, stemL = 10.6;
  const valve = new TransformNode("valve" + kind, scene);
  const vm = kind === "in" ? M.mat(o.glow ? `valveIn_${z}` : "valveIn", { color: "#c9d1d8", metal: true, unique: !!o.glow }) : M.mat(o.glow ? `valveEx_${z}` : "valveEx", { color: "#b49a86", metal: true, unique: !!o.glow });
  const head = MeshBuilder.CreateCylinder("vHead", { height: 0.45, diameterTop: headD - 0.6, diameterBottom: headD, tessellation: 36 }, scene); head.position.y = 0.2; head.parent = valve; head.material = vm;
  const stem = MeshBuilder.CreateCylinder("vStem", { height: stemL, diameter: 0.6, tessellation: 12 }, scene); stem.position.y = stemL / 2; stem.parent = valve; stem.material = vm;
  info(head, kind === "in" ? "흡기 밸브" : "배기 밸브", kind === "in"
    ? "흡입 행정에서 열려 공기와 연료가 섞인 혼합기를 실린더로 들여보낸다. 배기 밸브보다 크다(빨아들이는 쪽이 더 어렵기 때문)."
    : "배기 행정에서 열려 다 탄 가스를 내보낸다. 수백 도의 가스에 닿아 내열강으로 만든다.");
  // 스프링 (나선) — 아래끝은 헤드에 고정, 위끝은 밸브와 함께 움직인다
  const springM = M.mat("springMat", { color: "#4b8fd0", metal: true });
  const s0 = 5.6, s1 = 9.4;
  // 스프링은 한 번 만들고, 밸브가 열린 만큼 축 방향으로 눌러(scaling) 줄인다
  const sp: Vector3[] = []; for (let j = 0; j <= 112; j++) { const t = j / 112, a = t * 7 * TAU; sp.push(V3(1.15 * k * Math.cos(a), lerp(0, s1 - s0, t), 1.15 * k * Math.sin(a))); }
  const springNode = new TransformNode("springNode", scene);
  springNode.position.copyFrom(seat.add(V3(ux * s0, uy * s0, 0))); springNode.rotation.z = -s * tilt;
  const spring = MeshBuilder.CreateTube("vSpring", { path: sp, radius: 0.17 * k, tessellation: 6 }, scene);
  spring.parent = springNode; spring.material = springM;
  info(spring, "밸브 스프링", "캠이 밸브를 밀어 연 뒤 다시 닫아 주는 용수철. 1분에 수천 번 빠르게 닫혀야 해서 아주 단단하다.");
  const ret = MeshBuilder.CreateCylinder("vRet", { height: 0.4, diameter: 2.8 * k, tessellation: 24 }, scene); ret.position.y = s1 + 0.2; ret.parent = valve; ret.material = M.steel;
  const bucket = MeshBuilder.CreateCylinder("vBucket", { height: 1.9, diameter: 3.1 * k, tessellation: 32 }, scene); bucket.position.y = stemL + 0.95; bucket.parent = valve; bucket.material = M.mat("bucketMat", { color: "#d9dee2", metal: true });
  if (o.glow) bucket.material = vm;
  info(bucket, "버킷 태핏", "캠과 밸브 사이의 컵 모양 부품. 캠의 미는 힘을 받아 밸브를 곧게 눌러 내린다.");
  valve.position.copyFrom(seat); valve.rotation.z = -s * tilt;
  // 캠: 기초원 반지름 Rb + 돌기. 돌기 끝 방향을 지역 +x 로 만들고, 사이클 각에 맞춰 돌린다
  const Rb = 1.7, camC = seat.add(dir.scale(stemL + 1.9 + Rb));
  const poly: [number, number][] = [];
  for (let k = 0; k < 96; k++) {
    const b = (k / 96) * 360, d = b > 180 ? b - 360 : b, w = vt.dur / 4;
    const rr = Rb + (Math.abs(d) < w ? vt.lift * Math.cos((2 * Math.PI * d) / vt.dur) ** 2 : 0);
    poly.push([rr * Math.cos(rad(b)), rr * Math.sin(rad(b))]);
  }
  const lobe = extrudeZ(scene, "camLobe", poly, -0.85 * k, 0.85 * k);
  const camNode = new TransformNode("camLobeNode", scene); camNode.position.copyFrom(camC);
  lobe.parent = camNode; lobe.material = M.mat("camMat", { color: "#8e98a2", metal: true });
  info(lobe, kind === "in" ? "흡기 캠" : "배기 캠", "캠축에 붙은 달걀 모양 돌기. 캠축이 크랭크축의 절반 빠르기로 돌며, 돌기가 버킷을 누르는 동안만 밸브가 열린다. 돌기 모양이 밸브가 언제, 얼마나, 얼마 동안 열릴지 정한다.");
  const angA = Math.atan2(-dir.y, -dir.x), phiP = valvePeak(vt);
  let L = 0;
  return {
    camCenter: camC, seat, dir, mat: vm, parts: [head, stem, spring, ret, bucket] as Mesh[], lobe,
    lift: () => L,
    update(phi: number) {
      L = valveLift(phi, vt);
      valve.position.set(seat.x - dir.x * L, seat.y - dir.y * L, seat.z);
      camNode.rotation.z = angA - rad(wrap(phi - phiP, 720)) / 2;
      spring.scaling.y = (s1 - L - s0) / (s1 - s0);
    },
  } as ValveSet & { camCenter: Vector3; seat: Vector3; dir: Vector3; mat: StandardMaterial; parts: Mesh[]; lobe: Mesh };
}

/* ───── 점화 플러그 · 점화 코일 ───── */
export function makeSparkPlug(ctx: Ctx, x: number, z: number) {
  const { scene, M } = ctx;
  const D = GEO.deck;
  const n = new TransformNode("plug", scene); n.position.set(x, D + 1.0, z);
  const tip = MeshBuilder.CreateCylinder("plugTip", { height: 0.5, diameter: 0.25 }, scene); tip.position.y = -0.25; tip.parent = n; tip.material = M.steel;
  const thread = MeshBuilder.CreateCylinder("plugThread", { height: 2.2, diameter: 1.4, tessellation: 20 }, scene); thread.position.y = 1.1; thread.parent = n; thread.material = M.steel;
  const hex = MeshBuilder.CreateCylinder("plugHex", { height: 1.2, diameter: 2.1, tessellation: 6 }, scene); hex.position.y = 2.8; hex.parent = n; hex.material = M.steel;
  const ins = MeshBuilder.CreateCylinder("plugIns", { height: 4.2, diameterTop: 1.0, diameterBottom: 1.4, tessellation: 20 }, scene); ins.position.y = 5.5; ins.parent = n; ins.material = M.ceramic;
  const coil = MeshBuilder.CreateBox("ignCoil", { width: 2.6, height: 3.4, depth: 2.6 }, scene); coil.position.y = 9.4; coil.parent = n; coil.material = M.black;
  info(ins, "점화 플러그", "압축된 혼합기에 전기 불꽃을 튀겨 불을 붙인다. 위의 점화 코일이 12 V 를 수만 볼트로 높여 끝의 작은 틈에 불꽃 방전이 일어난다.");
  info(coil, "점화 코일", "전자기 유도(변압기 원리)로 배터리의 12 V 를 2 ~ 4 만 볼트로 높여 점화 플러그에 보낸다.");
  const sparkM = glowMat(scene, "sparkMat", "#bfe6ff");
  const spark = MeshBuilder.CreateSphere("spark", { diameter: 0.9, segments: 10 }, scene); spark.position.y = -0.55; spark.parent = n; spark.material = sparkM; spark.isPickable = false;
  spark.metadata = { noShadow: true };
  const light = new PointLight("sparkLight", V3(x, D + 0.4, z), scene); light.diffuse = Color3.FromHexString("#9fd8ff"); light.range = 14; light.intensity = 0;
  return {
    set(on: number) { spark.setEnabled(on > 0.02); spark.scaling.setAll(0.4 + on); light.intensity = 2.5 * on; },
  };
}

/* ───── 실린더 속 기체 (혼합기 · 불꽃 · 배기) ───── */
export function makeGas(ctx: Ctx, x: number, z = 0) {
  const { scene } = ctx;
  const R = GEO.bore / 2 - 0.08, roof = GEO.deck + 1.0;
  const gm = new StandardMaterial("gasMat" + x, scene);
  gm.disableLighting = true; gm.diffuseColor = Color3.Black(); gm.alpha = 0.32; gm.backFaceCulling = false;
  const gas = MeshBuilder.CreateCylinder("gas", { height: 1, diameter: 2 * R, tessellation: 40 }, scene); gas.material = gm; gas.isPickable = false;
  gas.metadata = { noShadow: true, noOcclude: true };
  const fm = new StandardMaterial("flameMat" + x, scene);
  fm.disableLighting = true; fm.diffuseColor = Color3.Black(); fm.emissiveColor = Color3.FromHexString("#ffb347"); fm.alpha = 0.55; fm.backFaceCulling = false;
  const flame = MeshBuilder.CreateSphere("flame", { diameter: 2, segments: 24 }, scene); flame.material = fm; flame.isPickable = false;
  flame.metadata = { noShadow: true, noOcclude: true };
  const C = (h: string) => Color3.FromHexString(h);
  const cMix = C("#5fd0ff"), cHot = C("#7fe6c8"), cBurn = C("#ff7a1f"), cEx = C("#8a7f74");
  return {
    gas, flame,
    set(thetaDeg: number, phi: number, xb: number, T: number) {
      const top = roof, bot = crownY(thetaDeg), h = Math.max(0.05, top - bot);
      gas.scaling.y = h; gas.position.set(x, bot + h / 2, z);
      const st = Math.floor(wrap(phi, 720) / 180);
      let c: Color3;
      if (st === 0) c = cMix.scale(0.9);
      else if (st === 1 && xb < 0.01) c = Color3.Lerp(cMix, cHot, clamp((T - 320) / 400, 0, 1));
      else if (xb > 0 && st <= 2) c = Color3.Lerp(cHot, cBurn, clamp(xb * 1.2, 0, 1)).scale(lerp(1, 0.55, clamp((phi - 420) / 120, 0, 1)) + 0.2);
      else c = Color3.Lerp(cBurn.scale(0.5), cEx, clamp((phi - 500) / 120, 0, 1));
      gm.emissiveColor = c;
      gm.alpha = st === 3 ? 0.22 : 0.32;
      const on = xb > 0.002 && xb < 0.995 && st >= 1 && st <= 2;
      flame.setEnabled(on);
      if (on) {
        const rr = Math.min(R, 0.6 + R * 1.25 * Math.cbrt(xb));
        flame.scaling.set(rr, Math.min(rr, h * 0.95), rr);
        flame.position.set(x, top - Math.min(rr, h * 0.95) * 0.55, z);
        fm.emissiveColor = Color3.Lerp(C("#fff2a8"), C("#ff6a1a"), xb);
        fm.alpha = 0.6 * (1 - xb * 0.6);
      }
    },
  };
}

/** 공기·배기 통로 관 (반투명) + 흐르는 알갱이 */
export function makePort(ctx: Ctx, name: string, pts: Vector3[], r: number, mat: Material, flow: { color: string; count?: number; size?: number }) {
  const path = spline(pts, 10);
  const m = pipe(ctx.scene, name, path, r, mat, false);
  m.metadata = { ...(m.metadata || {}), noShadow: true, noOcclude: true };
  const f = new Flow(ctx.scene, name + "Flow", path, { count: flow.count ?? 30, size: flow.size ?? 0.32, color: flow.color, spread: r * 0.9 });
  return { mesh: m, flow: f, path };
}

/* ───── 힘 화살표 (길이 = 크기) ───── */
export function makeArrow(ctx: Ctx, name: string, hex: string, dia = 0.5) {
  const { scene } = ctx;
  const n = new TransformNode(name, scene);
  const m = glowMat(scene, name + "Mat", hex);
  const sh = MeshBuilder.CreateCylinder(name + "S", { height: 1, diameter: dia, tessellation: 16 }, scene); sh.parent = n; sh.material = m;
  const hd = MeshBuilder.CreateCylinder(name + "H", { height: dia * 2.6, diameterTop: 0, diameterBottom: dia * 2.4, tessellation: 20 }, scene); hd.parent = n; hd.material = m;
  for (const q of [sh, hd]) { q.isPickable = false; q.metadata = { noShadow: true, noOcclude: true }; }
  ctx.glow.addExcludedMesh(sh); ctx.glow.addExcludedMesh(hd);
  const up = new Vector3(0, 1, 0);
  return {
    node: n, meshes: [sh, hd],
    set(from: Vector3, vec: Vector3) {
      const L = vec.length(); n.setEnabled(L > 0.08); if (L <= 0.08) return;
      const d = vec.scale(1 / L), hl = dia * 2.6, sl = Math.max(0.01, L - hl);
      n.position.copyFrom(from);
      n.rotationQuaternion = Quaternion.FromUnitVectorsToRef(up, d, n.rotationQuaternion ?? new Quaternion());
      sh.scaling.y = sl; sh.position.y = sl / 2; hd.position.y = sl + hl / 2;
    },
  };
}
