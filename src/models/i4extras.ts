/* 직렬 4기통 덧붙이: 터보차저 · 인터쿨러, 클러치 · 5단 변속기, 라디에이터 · 냉각 팬, 점화 순서 시계 */
import { Color3, DynamicTexture, Matrix, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3, type AbstractMesh } from "@babylonjs/core";
import { info, pipe, spline } from "../core/geom";
import type { Ctx } from "../core/types";
import { TAU, V3, clamp, rad } from "../core/util";
import { Flow } from "../engine/parts";

/** 날개 바퀴 (터빈 · 컴프레서): z 축으로 돈다 */
function wheel(ctx: Ctx, name: string, c: Vector3, r: number, blades: number, mat: StandardMaterial) {
  const { scene } = ctx;
  const n = new TransformNode(name, scene); n.position.copyFrom(c);
  const hub = MeshBuilder.CreateCylinder(name + "Hub", { height: 1.6, diameterTop: 0.8, diameterBottom: 2.0, tessellation: 24 }, scene); hub.rotation.x = Math.PI / 2; hub.parent = n; hub.material = mat;
  const bl = MeshBuilder.CreateBox(name + "Blade", { width: 0.12, height: r - 0.4, depth: 1.5 }, scene); bl.parent = n; bl.material = mat;
  for (let k = 0; k < blades; k++) bl.thinInstanceAdd(Matrix.RotationY(0.45).multiply(Matrix.Translation(0, (r - 0.4) / 2 + 0.4, 0)).multiply(Matrix.RotationZ((k / blades) * TAU)));
  return { n, hub, bl };
}
/** 달팽이 모양 하우징 (반투명) */
function volute(ctx: Ctx, name: string, c: Vector3, r: number, col: string) {
  const m = MeshBuilder.CreateTorus(name, { diameter: 2 * r, thickness: 2.2, tessellation: 40 }, ctx.scene); m.rotation.x = Math.PI / 2; m.position.copyFrom(c);
  m.material = ctx.M.mat(name + "Mat", { color: col, alpha: 0.35, spec: 0.6 }); m.metadata = { noShadow: true, noOcclude: true };
  return m;
}

export function buildTurbo(ctx: Ctx, D: number, L0: number, coll: Vector3, catTop: Vector3, throttleIn: Vector3) {
  const { scene, M } = ctx;
  const parts: AbstractMesh[] = [], naParts: AbstractMesh[] = [];
  const TC = V3(18.4, D - 16.8, 0), CC = TC.add(V3(0, 0, -7));
  const hot = M.mat("turbineMat", { color: "#8c7a6a", metal: true, unique: true });
  const tw = wheel(ctx, "turbineWheel", TC, 2.4, 11, hot), cw = wheel(ctx, "compWheel", CC, 2.8, 12, M.mat("compMat", { color: "#d9dee2", metal: true }));
  const tv = volute(ctx, "turbineHousing", TC, 3.2, "#9c7c64"), cv = volute(ctx, "compHousing", CC, 3.6, "#c9cfd4");
  const shaftHousing = MeshBuilder.CreateCylinder("chra", { height: 5, diameter: 2.6, tessellation: 24 }, scene); shaftHousing.rotation.x = Math.PI / 2; shaftHousing.position.copyFrom(TC.add(CC).scale(0.5)); shaftHousing.material = M.alu;
  const shaft = MeshBuilder.CreateCylinder("turboShaft", { height: 7.6, diameter: 0.6 }, scene); shaft.rotation.x = Math.PI / 2; shaft.position.copyFrom(shaftHousing.position); shaft.material = M.steel;
  info(tw.bl, "터빈 날개 바퀴", "배기가스가 달팽이 모양 하우징을 돌며 이 날개를 돌린다 — 그냥 버려지던 배기의 열과 압력 에너지를 다시 쓴다. 1분에 10 ~ 20 만 바퀴까지 돈다.");
  info(cw.bl, "컴프레서 날개 바퀴", "터빈과 한 축으로 이어져 함께 돌며 바깥 공기를 빨아 눌러 엔진으로 보낸다(과급). 공기를 더 많이 넣으면 연료도 더 넣을 수 있어 같은 배기량에서 힘이 세진다.");
  info(tv, "터빈 하우징", "수백 도의 배기가스가 지나는 내열 주철 달팽이 집. 부하가 크면 빨갛게 달아오른다.");
  info(cv, "컴프레서 하우징", "눌린 공기가 바깥 둘레로 모여 인터쿨러로 나간다.");
  info(shaftHousing, "센터 하우징", "두 날개 바퀴를 잇는 축과 베어링이 들어 있다. 엔진 오일과 냉각수가 이 뜨거운 베어링을 식힌다.");
  const wg = MeshBuilder.CreateCylinder("wastegate", { height: 2.2, diameter: 2.6, tessellation: 20 }, scene); wg.position.copyFrom(CC.add(V3(3.6, 1.2, 0))); wg.material = M.mat("wgMat", { color: "#3a6f9e", spec: 0.4 });
  const wgRod = pipe(scene, "wgRod", [CC.add(V3(3.6, 0, 0)), TC.add(V3(3.0, 0, -1))], 0.12, M.steel);
  info(wg, "웨이스트게이트 작동기", "과급 압력이 정해진 값을 넘으면 막대가 밸브를 열어 배기가스 일부가 터빈을 비켜 가게 한다 — 터빈이 너무 빨리 돌지 않게 한다.");
  const toTurb = pipe(scene, "toTurbine", spline([coll, coll.add(V3(1.6, -1.2, 0)), TC.add(V3(-1.2, 2.6, 0))], 8), 1.25, hot, false);
  const fromTurb = pipe(scene, "fromTurbine", spline([TC.add(V3(0, 0, 1.4)), TC.add(V3(0, -1.2, 3.4)), V3(catTop.x, catTop.y + 2.2, 2.6), catTop], 8), 1.25, M.darkSteel, false);
  const filt = MeshBuilder.CreateCylinder("coneFilter", { height: 4.2, diameterTop: 3.0, diameterBottom: 4.6, tessellation: 24 }, scene); filt.rotation.x = Math.PI / 2; filt.position.copyFrom(CC.add(V3(0, 0, -5))); filt.material = M.mat("filtMat", { color: "#c0392b", spec: 0.2 });
  info(filt, "공기 거르개", "컴프레서로 들어가는 공기의 먼지를 거른다.");
  const ic = MeshBuilder.CreateBox("intercooler", { width: 20, height: 6.4, depth: 2.2 }, scene); ic.position.set(2, -17, L0 - 14); ic.material = M.mat("icMat", { color: "#a9b3bd", metal: true });
  const icFin = MeshBuilder.CreateBox("icFin", { width: 0.12, height: 6.0, depth: 2.3 }, scene); icFin.material = M.darkSteel;
  for (let k = 0; k < 40; k++) icFin.thinInstanceAdd(Matrix.Translation(-7.6 + k * 0.48, -17, L0 - 14));
  info(ic, "인터쿨러", "눌리면서 뜨거워진 공기(100 °C 넘게)를 달리는 바람으로 식힌다. 공기는 식을수록 빽빽해져(밀도↑) 같은 부피에 더 많은 산소가 들어가고, 노킹도 줄어든다.");
  const chargeA = spline([CC.add(V3(2.6, 2.2, 0)), CC.add(V3(4, 4, -4)), V3(20, -8, L0 - 8), V3(14, -15, L0 - 14), V3(12, -17, L0 - 14)], 8);
  const chargeB = spline([V3(-8, -17, L0 - 14), V3(-18, -12, L0 - 13), V3(-23, D + 4, L0 - 10), V3(-21, D + 12, L0 - 7), throttleIn], 8);
  const pm = M.mat("chargePipe", { color: "#3f7fbf", alpha: 0.45, spec: 0.7 });
  const pA = pipe(scene, "chargePipeA", chargeA, 1.3, pm, false), pB = pipe(scene, "chargePipeB", chargeB, 1.3, pm, false);
  for (const m of [pA, pB]) m.metadata = { ...(m.metadata || {}), noShadow: true, noOcclude: true };
  info(pA, "과급 공기 관", "컴프레서에서 눌린 뜨거운 공기가 인터쿨러로 간다.");
  info(pB, "과급 공기 관", "인터쿨러에서 식은 공기가 스로틀로 간다.");
  const fA = new Flow(scene, "chargeHot", chargeA, { count: 40, size: 0.42, color: "#ff9a5a", spread: 1.0 });
  const fB = new Flow(scene, "chargeCool", chargeB, { count: 60, size: 0.42, color: "#7fd8ff", spread: 1.0 });
  parts.push(tw.hub, tw.bl, cw.hub, cw.bl, tv, cv, shaftHousing, shaft, wg, wgRod, toTurb, fromTurb, filt, ic, icFin, pA, pB, fA.mesh, fB.mesh);
  // 자연 흡기일 때: 모음관 → 촉매로 곧게
  const na = pipe(scene, "naDown", spline([coll, coll.add(V3(0, -3, 0)), catTop], 6), 1.25, hot, false);
  naParts.push(na);
  let on = true, ang = 0;
  const api = {
    flows: [fA.mesh, fB.mesh],
    setOn(v: boolean) { on = v; for (const m of parts) m.setEnabled(v); for (const m of naParts) m.setEnabled(!v); },
    /** spin: 화면 회전 빠르기, load: 0~1 (배기 에너지), boostFrac: 0~1 */
    update(dt: number, spin: number, load: number, boostFrac: number, flowsVisible: boolean) {
      hot.emissiveColor.set(0.5 * load + 0.03, 0.1 * load, 0.01);
      if (!on) return;
      ang += dt * spin * (0.6 + 5 * boostFrac);
      tw.n.rotation.z = -ang; cw.n.rotation.z = -ang;
      fA.mesh.setEnabled(flowsVisible); fB.mesh.setEnabled(flowsVisible);
      if (flowsVisible) { fA.density = fB.density = clamp(0.2 + boostFrac, 0, 1); fA.update(dt, 0.15 + 0.4 * boostFrac); fB.update(dt, 0.12 + 0.35 * boostFrac); }
    },
  };
  api.setOn(false);
  return api;
}

/** 클러치 · 5단 수동 변속기 (플라이휠 뒤) */
export const GEARS = [3.58, 2.02, 1.35, 1.0, 0.81];
export const FINAL = 4.06, TIRE_R = 0.31;
export function buildDrivetrain(ctx: Ctx, L1: number) {
  const { scene, M } = ctx;
  const z0 = L1 + 4.0;
  const disc = new TransformNode("clutchDiscN", scene);
  const dm = MeshBuilder.CreateCylinder("clutchDisc", { height: 0.7, diameter: 21, tessellation: 64 }, scene); dm.rotation.x = Math.PI / 2; dm.parent = disc; dm.position.z = z0; dm.material = M.mat("liningMat", { color: "#6b5a46", spec: 0.1 });
  const hub = MeshBuilder.CreateCylinder("clutchHub", { height: 1.6, diameter: 5, tessellation: 24 }, scene); hub.rotation.x = Math.PI / 2; hub.parent = disc; hub.position.z = z0; hub.material = M.steel;
  const spr = MeshBuilder.CreateCylinder("damperSpring", { height: 2.4, diameter: 1.1, tessellation: 12 }, scene); spr.parent = disc; spr.material = M.mat("springMat", {});
  for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; spr.thinInstanceAdd(Matrix.RotationZ(Math.PI / 2 - a).multiply(Matrix.Translation(4.6 * Math.cos(a), 4.6 * Math.sin(a), z0))); }
  info(dm, "클러치 디스크", "플라이휠과 압력판 사이에 끼인 마찰판. 꽉 물려 있으면 엔진의 회전이 변속기로 전해지고, 페달을 밟아 떨어지면 엔진은 돌아도 변속기는 멈출 수 있다. 가운데 용수철이 출발할 때의 충격을 흡수한다.");
  const plate = new TransformNode("pressurePlateN", scene);
  const pp = MeshBuilder.CreateCylinder("pressurePlate", { height: 1.0, diameter: 21.5, tessellation: 64 }, scene); pp.rotation.x = Math.PI / 2; pp.position.z = z0 + 1.0; pp.parent = plate; pp.material = M.mat("ppMat", { color: "#9aa3ab", metal: true });
  const finger = MeshBuilder.CreateBox("diaphragmFinger", { width: 1.2, height: 6.4, depth: 0.25 }, scene); finger.parent = plate; finger.material = M.mat("diaMat", { color: "#4b5560", metal: true });
  for (let k = 0; k < 18; k++) { const a = (k / 18) * TAU; finger.thinInstanceAdd(Matrix.RotationZ(Math.PI / 2 - a).multiply(Matrix.Translation(5.6 * Math.cos(a), 5.6 * Math.sin(a), z0 + 1.9))); }
  const cover = MeshBuilder.CreateCylinder("clutchCover", { height: 3.2, diameter: 24, tessellation: 64, sideOrientation: Mesh.DOUBLESIDE }, scene); cover.rotation.x = Math.PI / 2; cover.position.z = z0 + 1.2; cover.material = M.mat("coverClutch", { color: "#7b858f", metal: true, alpha: 0.3 }); cover.metadata = { noShadow: true, noOcclude: true };
  info(pp, "압력판", "다이어프램 스프링의 힘으로 클러치 디스크를 플라이휠 쪽으로 세게 누른다.");
  info(finger, "다이어프램 스프링", "접시 모양 판 스프링. 페달을 밟으면 릴리스 베어링이 가운데 손가락들을 눌러, 바깥이 젖혀지며 압력판이 디스크에서 떨어진다.");
  const relB = MeshBuilder.CreateTorus("releaseBearing", { diameter: 4.4, thickness: 1.2, tessellation: 32 }, scene); relB.rotation.x = Math.PI / 2; relB.material = M.mat("relMat", { color: "#c9a43c", metal: true });
  info(relB, "릴리스 베어링", "클러치 페달과 이어져 다이어프램 스프링의 가운데를 누른다.");
  // 벨 하우징 · 변속기 상자
  const bellProf = [V3(17, 0, 0), V3(16, 0, 5), V3(11, 0, 9), V3(9, 0, 10.5)].map((p) => V3(p.x, p.z, 0));
  const bell = MeshBuilder.CreateLathe("bellHousing", { shape: bellProf, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, scene); bell.rotation.x = Math.PI / 2; bell.position.z = L1 + 1.0; bell.material = M.mat("bellMat", { color: "#c9cfd4", alpha: 0.2, spec: 0.6 }); bell.metadata = { noShadow: true, noOcclude: true };
  info(bell, "벨 하우징", "플라이휠과 클러치를 감싸 엔진과 변속기를 잇는 종 모양 알루미늄 집.");
  const zg0 = L1 + 11.5, zg1 = L1 + 34;
  const gb = MeshBuilder.CreateBox("gearbox", { width: 15, height: 17, depth: zg1 - zg0 }, scene); gb.position.set(0, -3.4, (zg0 + zg1) / 2); gb.material = M.mat("gbMat", { color: "#c9cfd4", alpha: 0.16, spec: 0.6 }); gb.metadata = { noShadow: true, noOcclude: true };
  info(gb, "변속기 (5단 수동)", "엔진의 회전을 바퀴에 알맞은 빠르기와 힘으로 바꾼다. 낮은 단(1단)은 회전을 많이 줄여 힘을 키우고(출발·오르막), 높은 단은 적게 줄여 빨리 달린다. 기어비 × 종감속비만큼 바퀴가 엔진보다 느리게 돈다.");
  const shM = M.forged;
  const inShaft = new TransformNode("inputShaftN", scene);
  const ish = MeshBuilder.CreateCylinder("inputShaft", { height: zg0 + 5 - z0, diameter: 1.8 }, scene); ish.rotation.x = Math.PI / 2; ish.position.z = (z0 + zg0 + 5) / 2; ish.parent = inShaft; ish.material = shM;
  info(ish, "입력축", "클러치 디스크 가운데에 끼워져 함께 도는 축.");
  const CY = -7.2, CD = 7.2;                      // 부축 높이, 축 사이 거리
  const gearMesh = (name: string, r: number, w: number, mat: StandardMaterial) => {
    const g = MeshBuilder.CreateCylinder(name, { height: w, diameter: 2 * r, tessellation: 40 }, scene); g.rotation.x = Math.PI / 2; g.material = mat;
    const t = MeshBuilder.CreateBox(name + "T", { width: 0.42, height: 0.6, depth: w }, scene); t.material = mat; t.parent = g; t.rotation.x = -Math.PI / 2;
    const n = Math.max(10, Math.round(r * 5));
    for (let k = 0; k < n; k++) { const a = (k / n) * TAU; t.thinInstanceAdd(Matrix.RotationZ(-a).multiply(Matrix.Translation(r * Math.sin(a), r * Math.cos(a), 0))); }
    return g;
  };
  const gM = M.mat("gearMat", { color: "#b5bec7", metal: true });
  const rIn = 2.9, rCi = CD - rIn;                // 입력 기어 · 부축 상시 물림 기어
  const ig = gearMesh("inputGear", rIn, 1.6, gM); ig.parent = inShaft; ig.position.z = zg0 + 3;
  const counter = new TransformNode("counterN", scene); counter.position.y = CY;
  const csh = MeshBuilder.CreateCylinder("counterShaft", { height: zg1 - zg0 - 2, diameter: 1.6 }, scene); csh.rotation.x = Math.PI / 2; csh.position.z = (zg0 + zg1) / 2; csh.parent = counter; csh.material = shM;
  const cg0 = gearMesh("counterGear", rCi, 1.6, gM); cg0.parent = counter; cg0.position.z = zg0 + 3;
  info(cg0, "상시 물림 기어", "입력축 기어와 늘 맞물려 부축을 돌린다.");
  const outShaft = new TransformNode("outputShaftN", scene);
  const osh = MeshBuilder.CreateCylinder("outputShaft", { height: zg1 + 8 - (zg0 + 5.5), diameter: 1.8 }, scene); osh.rotation.x = Math.PI / 2; osh.position.z = (zg0 + 5.5 + zg1 + 8) / 2; osh.parent = outShaft; osh.material = shM;
  info(osh, "출력축", "고른 단의 기어를 거쳐 줄어든 회전을 차동 기어와 바퀴 쪽으로 보낸다.");
  const kIn = rCi / rIn;
  const pairs = GEARS.map((ratio, i) => {
    const pr = ratio / kIn, rc = CD / (1 + pr), ro = CD - rc, z = zg0 + 7 + i * 4.6;
    const sel = M.mat("gearSel" + i, { color: "#b5bec7", metal: true, unique: true });
    const gc = gearMesh("cGear" + i, rc, 1.4, sel); gc.parent = counter; gc.position.z = z;
    const go = gearMesh("oGear" + i, ro, 1.4, sel); go.parent = outShaft; go.position.z = z;
    info(go, `${i + 1}단 기어`, `기어비 ${ratio.toFixed(2)} : 엔진이 ${ratio.toFixed(2)} 바퀴 돌 때 출력축이 1 바퀴 돈다(종감속 전).`);
    return { sel, ratio };
  });
  const lever = MeshBuilder.CreateCylinder("shiftLever", { height: 12, diameter: 0.7 }, scene); lever.position.set(0, 10.5, zg0 + 14); lever.material = M.black;
  const knob = MeshBuilder.CreateSphere("shiftKnob", { diameter: 2.4 }, scene); knob.position.set(0, 16.6, zg0 + 14); knob.material = M.black;
  info(lever, "변속 레버", "고른 단의 기어를 출력축에 물리게(싱크로나이저 슬리브를 밀어) 한다.");
  const lbl = ctx.label("", V3(0, 18.4, zg0 + 14), { cls: "val", maxDist: 160 });
  const st = { inAng: 0, inW: 0, outAng: 0, sep: 0 };
  return {
    zEnd: zg1,
    /** crankW: 화면 크랭크 각속도(rad/s), engaged: 클러치 물림, gear: 1~5 */
    update(dt: number, crankAng: number, crankW: number, engaged: boolean, gear: number) {
      st.sep += ((engaged ? 0 : 1) - st.sep) * Math.min(1, dt * 6);
      const target = engaged ? crankW : 0;
      st.inW += (target - st.inW) * Math.min(1, dt * (engaged ? 6 : 1.2));
      if (engaged && st.sep < 0.05) { st.inAng = crankAng; st.inW = crankW; } else st.inAng += st.inW * dt;
      disc.rotation.z = -st.inAng; inShaft.rotation.z = -st.inAng;
      disc.position.z = 0.35 * st.sep; plate.position.z = 0.8 * st.sep; plate.rotation.z = -crankAng; cover.rotation.y = 0;
      relB.position.z = z0 + 4.4 - 1.0 * st.sep;
      counter.rotation.z = st.inAng / kIn;
      const g = pairs[gear - 1];
      st.outAng += (st.inW / g.ratio) * dt; outShaft.rotation.z = -st.outAng;
      pairs.forEach((p, i) => p.sel.emissiveColor.set(i === gear - 1 ? 0.32 : 0, i === gear - 1 ? 0.22 : 0, i === gear - 1 ? 0.02 : 0));
      lever.rotation.z = (gear - 3) * 0.12; lever.rotation.x = gear % 2 ? -0.12 : 0.12; knob.position.set(Math.sin(-lever.rotation.z) * 6, 16.4, zg0 + 14 + Math.sin(lever.rotation.x) * 6);
      lbl.pos.copyFrom(knob.position.add(V3(0, 1.8, 0))); lbl.set(engaged ? `${gear}단` : "클러치 끊김");
    },
  };
}

/** 라디에이터 · 냉각 팬 · 아래 호스 */
export function buildRadiator(ctx: Ctx, D: number, L0: number, upperEnd: Vector3, pumpIn: Vector3) {
  const { scene, M } = ctx;
  const z = L0 - 30;
  const core = MeshBuilder.CreateBox("radCore", { width: 30, height: 22, depth: 2.6 }, scene); core.position.set(0, 7, z); core.material = M.mat("radCore", { color: "#9aa3ab", metal: true, alpha: 0.38 }); core.metadata = { noShadow: true, noOcclude: true };
  const fin = MeshBuilder.CreateBox("radTube", { width: 0.18, height: 21, depth: 2.7 }, scene); fin.material = M.mat("radTubeMat", { color: "#7f8a95", metal: true });
  for (let k = 0; k < 44; k++) fin.thinInstanceAdd(Matrix.Translation(-14.2 + k * 0.66, 7, z));
  const tanks = Mesh.MergeMeshes([MeshBuilder.CreateBox("t", { width: 2.6, height: 23, depth: 3.4 }, scene), MeshBuilder.CreateBox("t", { width: 2.6, height: 23, depth: 3.4 }, scene)], true)!;
  const pos = tanks.getVerticesData("position")!; for (let i = 0; i < pos.length; i += 3) { pos[i] += i < pos.length / 2 ? -16.3 : 16.3; pos[i + 1] += 7; pos[i + 2] += z; } tanks.setVerticesData("position", pos);
  tanks.material = M.mat("radTank", { color: "#2b2f35", spec: 0.3 });
  info(core, "라디에이터", "가는 관 수백 개와 얇은 핀 사이로 뜨거운 냉각수가 지나며, 달리는 바람과 팬 바람에 열을 버린다. 엔진 열의 약 1/3 이 여기로 나간다.");
  info(tanks, "라디에이터 탱크", "냉각수가 모였다가 관으로 나뉘어 흐른다.");
  const fanN = new TransformNode("fanN", scene); fanN.position.set(0, 7, z + 3.6);
  const shroud = MeshBuilder.CreateTorus("fanShroud", { diameter: 19, thickness: 1.0, tessellation: 48 }, scene); shroud.rotation.x = Math.PI / 2; shroud.position.set(0, 7, z + 3.6); shroud.material = M.black;
  const blade = MeshBuilder.CreateBox("fanBlade", { width: 3, height: 8, depth: 0.25 }, scene); blade.parent = fanN; blade.material = M.mat("fanBladeMat", { color: "#22262b", spec: 0.2 });
  for (let k = 0; k < 7; k++) blade.thinInstanceAdd(Matrix.RotationY(0.5).multiply(Matrix.Translation(0, 4.6, 0)).multiply(Matrix.RotationZ((k / 7) * TAU)));
  const motor = MeshBuilder.CreateCylinder("fanMotor", { height: 2.6, diameter: 3.6, tessellation: 24 }, scene); motor.rotation.x = Math.PI / 2; motor.position.set(0, 7, z + 5); motor.material = M.black;
  info(blade, "전동 냉각 팬", "차가 천천히 달리거나 서 있어 바람이 약할 때 냉각수 온도가 오르면 ECU 가 팬을 돌려 바람을 불어 준다.");
  const upper = pipe(scene, "radUpper", spline([upperEnd, upperEnd.add(V3(-2, 2, -6)), V3(-16.3, 15, z + 1.2)], 8), 1.1, M.rubber);
  const lowerPath = spline([V3(16.3, -2, z + 1.2), V3(14, -6, z + 8), V3(4, -4, L0 - 10), pumpIn], 8);
  const lower = pipe(scene, "radLower", lowerPath, 1.1, M.rubber);
  info(upper, "위 호스", "엔진에서 데워진 냉각수(약 90 °C)가 라디에이터로 들어간다.");
  info(lower, "아래 호스", "라디에이터에서 식은 냉각수가 물 펌프로 돌아간다.");
  const across = new Flow(scene, "radAcross", [V3(-15, 15, z), V3(15, 0, z)], { count: 60, size: 0.45, color: "#ff8a5a", spread: 9 });
  const back = new Flow(scene, "radBack", lowerPath, { count: 40, size: 0.42, color: "#3fa8ff", spread: 0.4 });
  const air = new Flow(scene, "radAir", [V3(0, 7, z - 10), V3(0, 7, z + 12)], { count: 50, size: 0.35, color: "#e9f6ff", spread: 18, alpha: 0.6 });
  return {
    flows: [across.mesh, back.mesh, air.mesh],
    update(dt: number, fanSpin: number, k: number, visible: boolean) {
      fanN.rotation.z -= dt * fanSpin;
      for (const f of [across, back, air]) f.mesh.setEnabled(visible);
      if (!visible) return;
      across.update(dt, 0.1 * k); back.update(dt, 0.12 * k); air.update(dt, 0.35);
      const m = across.mesh.material as StandardMaterial; m.emissiveColor = Color3.Lerp(Color3.FromHexString("#ff8a5a"), Color3.FromHexString("#3fa8ff"), 0.35);
    },
  };
}

/** 점화 순서 시계: 720° 원 위에 네 실린더가 180° 씩 떨어져 돈다 */
export function buildFiringDial(ctx: Ctx, c: Vector3, rotY: number) {
  const { scene } = ctx;
  const tex = new DynamicTexture("fireDial", { width: 512, height: 512 }, scene, true); tex.hasAlpha = true;
  const m = new StandardMaterial("fireDialMat", scene); m.emissiveTexture = tex; m.opacityTexture = tex; m.disableLighting = true; m.diffuseColor = Color3.Black(); m.backFaceCulling = false;
  const plane = MeshBuilder.CreatePlane("fireDialPlane", { size: 12 }, scene); plane.position.copyFrom(c); plane.rotation.y = rotY; plane.material = m; plane.metadata = { noShadow: true, noOcclude: true };
  ctx.glow.addExcludedMesh(plane);
  info(plane, "점화 순서 시계", "한 바퀴 = 크랭크 두 바퀴(720°). 네 점이 각 실린더가 지금 어느 행정에 있는지 보여 준다. 점이 '폭발' 띠에 들어가는 순서가 1 → 3 → 4 → 2 이고, 크랭크 반 바퀴(180°)마다 하나씩 들어간다.");
  const COLS = ["#ff6b5a", "#ffd23f", "#5dff8a", "#58b6ff"];
  let last = -1;
  return {
    mesh: plane,
    draw(phis: number[]) {
      const key = Math.round(phis[0]); if (key === last) return; last = key;
      const g = tex.getContext() as unknown as CanvasRenderingContext2D, cx = 256, R = 230, A = (p: number) => ((-90 + p / 2) * Math.PI) / 180;
      g.clearRect(0, 0, 512, 512);
      g.fillStyle = "rgba(6,40,70,.85)"; g.beginPath(); g.arc(cx, cx, R + 14, 0, TAU); g.fill();
      ["#7fd0ff", "#9fe6a0", "#ffb347", "#c9b7a8"].forEach((col, k) => { g.fillStyle = col; g.beginPath(); g.moveTo(cx, cx); g.arc(cx, cx, R, A(k * 180), A(k * 180 + 180)); g.closePath(); g.fill(); });
      g.fillStyle = "rgba(6,40,70,.95)"; g.beginPath(); g.arc(cx, cx, R - 70, 0, TAU); g.fill();
      g.font = "bold 30px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#06263f";
      ["흡입", "압축", "폭발", "배기"].forEach((t, k) => { const a = A(k * 180 + 90); g.fillText(t, cx + (R - 34) * Math.cos(a), cx + (R - 34) * Math.sin(a)); });
      phis.forEach((p, i) => {
        const a = A(p), x = cx + (R - 105) * Math.cos(a), y = cx + (R - 105) * Math.sin(a);
        g.strokeStyle = COLS[i]; g.lineWidth = 5; g.beginPath(); g.moveTo(cx, cx); g.lineTo(x, y); g.stroke();
        g.fillStyle = COLS[i]; g.beginPath(); g.arc(x, y, 26, 0, TAU); g.fill();
        g.fillStyle = "#06263f"; g.font = "bold 28px sans-serif"; g.fillText(String(i + 1), x, y + 1);
      });
      g.fillStyle = "#e6f6ff"; g.font = "bold 24px sans-serif"; g.fillText("1-3-4-2", cx, cx + 2);
      tex.update();
    },
  };
}

/** 메인 · 로드 베어링 셸과 스러스트 와셔 */
export function buildBearings(ctx: Ctx, rods: TransformNode[], mainZ: number[]) {
  const { scene, M } = ctx;
  const sm = M.mat("bearingShell", { color: "#d9b44a", metal: true });
  for (const r of rods) { const t = MeshBuilder.CreateTorus("rodShell", { diameter: 5.0, thickness: 0.25, tessellation: 40 }, scene); t.rotation.x = Math.PI / 2; t.parent = r; t.material = sm; info(t, "커넥팅 로드 베어링", "크랭크 핀을 감싸는 얇은 반달 금속 판 두 장. 사이의 오일 막 위로 미끄러진다."); }
  for (const z of mainZ) { const t = MeshBuilder.CreateTorus("mainShell", { diameter: 5.8, thickness: 0.28, tessellation: 40 }, scene); t.rotation.x = Math.PI / 2; t.position.z = z; t.material = sm; info(t, "메인 베어링", "크랭크축의 메인 저널을 받치는 베어링."); }
  const mid = mainZ[Math.floor(mainZ.length / 2)];
  for (const s of [-1, 1]) { const w = MeshBuilder.CreateTorus("thrustWasher", { diameter: 7.4, thickness: 0.3, tessellation: 40 }, scene); w.rotation.x = Math.PI / 2; w.position.z = mid + s * 1.25; w.material = sm; info(w, "스러스트 와셔", "클러치를 밟을 때 크랭크축이 앞뒤로 밀리는 힘을 받아, 축이 축 방향으로 움직이지 않게 한다."); }
  void Quaternion; void rad;
}
