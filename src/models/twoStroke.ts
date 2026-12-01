/* 2행정 가솔린 기관 — 크랭크실 소기 · 피스톤 포트 · 리드 밸브 · 팽창실 (공랭 단기통)
 *  좌표: 크랭크축 = z, 실린더 = y. 배기 포트 = +x 쪽, 소기 포트 · 흡기 = −x 쪽. 앞(−z) 반을 잘라 본다 */
import { Color3, Matrix, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { crossed } from "../core/audio";
import { addShell, extrudeY, info, pipe, spline } from "../core/geom";
import type { Ctx, Model, ModelApi } from "../core/types";
import { TAU, V3, clamp, lerp, wrap } from "../core/util";
import { GEO, crownY, fmep, pinY } from "../engine/cycle";
import { CR2, PORT, computeCycle2, exOpen, portOpen, trOpen, vol2, type Cycle2 } from "../engine/cycle2t";
import { Flow, makeArrow, makeCrankshaft, makePistonRod, makeSparkPlug } from "../engine/parts";
import { cycleSeconds, speedControls } from "./common";

const STAGES = ["폭발 (팽창)", "배기 · 소기", "압축 · 흡입"];

export const twoStroke: Model = {
  id: "two-stroke",
  name: "2행정 가솔린 기관 (크랭크실 소기 · 공랭)",
  short: "2행정",
  icon: "💨",
  sub: "밸브 없이 피스톤이 실린더 벽의 구멍(포트)을 여닫는다. 크랭크축이 한 바퀴 돌 때마다 한 번 폭발한다",
  chain: ["화학 에너지 (연료 + 오일)", "열에너지 (연소 가스)", "피스톤의 일", "크랭크축의 회전"],
  controls: [
    { id: "rpm", label: "엔진 회전수", min: 1000, max: 11000, step: 100, value: 4000, unit: " rpm", hint: "2행정은 가볍고 빨리 돌아 오토바이·예초기·선외기에 많이 쓴다" },
    { id: "throttle", label: "스로틀 (기화기 슬라이드)", min: 5, max: 100, step: 1, value: 60, unit: " %" },
    { id: "adv", label: "점화 시기 (상사점 전)", min: 0, max: 40, step: 1, value: 18, unit: "°" },
    ...speedControls(22),
    { id: "graph", type: "select", label: "그래프", value: "pt", options: [["pt", "실린더 · 크랭크실 압력과 포트 시기"], ["pv", "압력-부피 (P-V) 선도"]] },
    { id: "showFlow", type: "check", label: "혼합기 · 배기가스 흐름 보이기", value: true },
    { id: "showForce", type: "check", label: "가스가 피스톤을 미는 힘 화살표", value: true },
  ],
  explain: `
    <h3>크랭크 한 바퀴에 두 행정</h3>
    <ol>
      <li><b>위로 올라가는 행정 (압축 + 흡입)</b>: 피스톤 위에서는 실린더 속 혼합기를 누르고, 동시에 피스톤 아래 <b>크랭크실</b>은 부피가 커져 압력이 낮아지므로 <b>리드 밸브</b>가 열려 기화기에서 새 혼합기를 빨아들인다.</li>
      <li><b>아래로 내려가는 행정 (폭발 + 배기·소기)</b>: 상사점 조금 전 점화 → 폭발 압력이 피스톤을 민다. 피스톤이 내려가다 먼저 <b>배기 포트</b>를 열어 탄 가스가 빠져나가고(블로다운), 이어 <b>소기 포트</b>가 열리면 크랭크실에서 눌려 있던 새 혼합기가 실린더로 올라와 남은 탄 가스를 밀어낸다(소기).</li>
    </ol>
    <p>그래서 <b>밸브와 캠축이 없고</b>, 같은 크기·같은 회전수에서 4행정보다 폭발이 두 배 자주 일어나 가볍고 힘이 세다.</p>
    <h3>루프 소기와 손실</h3>
    <p>소기 포트에서 올라온 혼합기는 반대편 벽을 타고 올라가 고리 모양으로 돌며(루프 소기) 탄 가스를 배기 포트 쪽으로 밀어낸다. 하지만 배기 포트도 열려 있어 <b>새 혼합기 일부가 타지 않고 그대로 빠져나간다</b>(단락 손실) — 연비가 나쁘고 배기가스가 더러운 까닭이다. 크랭크실을 혼합기가 지나가므로 휘발유에 <b>2행정 오일</b>을 섞어 베어링을 적시는데, 이 오일도 함께 타서 흰 연기가 난다.</p>
    <h3>팽창실 (튠드 배기관)</h3>
    <p>배기관이 넓어졌다 좁아지는 모양이다. 배기 펄스가 넓어지는 곳에서 빨아내는 파동을, 좁아지는 곳에서 되돌아오는 파동을 만들어, 빠져나가려던 새 혼합기를 배기 포트가 닫히기 직전에 실린더로 되밀어 넣는다.</p>
    <h3>플라이휠 마그네토</h3>
    <p>크랭크축 끝의 플라이휠 안쪽에 영구 자석이 붙어 있고, 고정된 코일 옆을 지날 때 <span class="key">전자기 유도</span>로 전기가 생겨 점화 장치(CDI)에 쓴다 — 배터리 없이도 시동이 걸린다.</p>
    <p class="note">'🔊 엔진 소리'를 켜면 폭발마다 소리가 난다. 2행정은 한 바퀴마다 터져 같은 회전수의 4행정 단기통보다 두 배 자주, 높고 날카롭게 들린다.</p>`,
  build(ctx: Ctx): ModelApi {
    const { scene, M } = ctx;
    const D = GEO.deck, R = GEO.bore / 2, MD = { maxDist: 120 };
    const yB = crownY(180), yE = crownY(PORT.epo), yT = crownY(PORT.tpo);
    const GAP = 0.45;
    // 반 고리(뒤쪽: 0 ~ π, 앞쪽: −π ~ 0) — 포트 자리는 비워 둔다
    const ring = (r0: number, r1: number, front: boolean, gapEx: boolean, gapTr: boolean, seg = 28): [number, number][] => {
      let a0 = front ? -Math.PI : 0, a1 = front ? 0 : Math.PI;
      if (front) { if (gapTr) a0 += GAP; if (gapEx) a1 -= GAP; } else { if (gapEx) a0 += GAP; if (gapTr) a1 -= GAP; }
      const out: [number, number][] = [];
      for (let k = 0; k <= seg; k++) { const a = a0 + ((a1 - a0) * k) / seg; out.push([r1 * Math.cos(a), r1 * Math.sin(a)]); }
      for (let k = seg; k >= 0; k--) { const a = a0 + ((a1 - a0) * k) / seg; out.push([r0 * Math.cos(a), r0 * Math.sin(a)]); }
      return out;
    };
    const finM = M.mat("finMat", { color: "#b9c0c6", spec: 0.35, double: true });
    const wallParts: [Mesh[], Mesh[]] = [[], []];
    const bands: [number, number, boolean, boolean][] = [[6, yB, false, false], [yB, yT, true, true], [yT, yE, true, false], [yE, D, false, false]];
    for (const [y0, y1, ge, gt] of bands) for (const f of [0, 1]) wallParts[f].push(extrudeY(scene, "barrel", ring(R, R + 0.9, f === 1, ge, gt), y0, y1));
    // 냉각 핀
    for (let y = 7.2; y < D - 0.3; y += 1.15) {
      const ge = y > yB - 0.6 && y < yE + 0.6, gt = y > yB - 0.6 && y < yT + 0.6;
      for (const f of [0, 1]) wallParts[f].push(extrudeY(scene, "fin", ring(R + 0.9, R + 4.4 - 0.6 * Math.abs(y - 14) / 8, f === 1, ge, gt), y, y + 0.35));
    }
    const barrel = Mesh.MergeMeshes(wallParts[0], true)!, barrelCut = Mesh.MergeMeshes(wallParts[1], true)!;
    addShell(ctx, barrel, barrelCut, finM);
    info(barrel, "실린더 (공랭 · 냉각 핀)", "실린더 바깥의 얇은 판(냉각 핀)이 넓은 면적으로 달리는 바람에 열을 버린다(공랭). 벽에는 배기 포트(오른쪽)와 소기 포트(왼쪽) 구멍이 뚫려 있다.");
    // 헤드 (반구에 가까운 연소실 + 냉각 핀)
    const disc = (r: number, front: boolean, seg = 28): [number, number][] => { const out: [number, number][] = []; for (let k = 0; k <= seg; k++) { const a = (front ? -Math.PI : 0) + (Math.PI * k) / seg; out.push([r * Math.cos(a), r * Math.sin(a)]); } return out; };
    const hP: [Mesh[], Mesh[]] = [[], []];
    for (const f of [0, 1]) {
      hP[f].push(extrudeY(scene, "headRing", ring(R - 0.6, R + 4.0, f === 1, false, false), D, D + 0.9));
      hP[f].push(extrudeY(scene, "headTop", disc(R + 4.0, f === 1), D + 0.9, D + 2.8));
      for (let y = D + 3.1; y < D + 6.5; y += 0.9) hP[f].push(extrudeY(scene, "headFin", ring(1.4, R + 3.4 - (y - D - 3) * 0.5, f === 1, false, false), y, y + 0.3));
    }
    const head = Mesh.MergeMeshes(hP[0], true)!, headCut = Mesh.MergeMeshes(hP[1], true)!;
    addShell(ctx, head, headCut, M.alu);
    info(head, "실린더 헤드", "연소실 지붕과 점화 플러그 구멍만 있다 — 밸브도 캠축도 없다. 헤드에도 냉각 핀이 있다.");
    // 크랭크실 (뒤 반 · 앞 반)
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const b = MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene); b.position.set(x, y, z); return b; };
    const ccB = Mesh.MergeMeshes([box(18, 15, 0.7, 0, -1.5, 5.6), box(0.7, 15, 5.6, -9, -1.5, 2.8), box(0.7, 15, 5.6, 9, -1.5, 2.8), box(18, 0.7, 5.6, 0, -9, 2.8), box(18, 0.7, 5.6, 0, 6, 2.8)], true)!;
    const ccF = Mesh.MergeMeshes([box(18, 15, 0.7, 0, -1.5, -5.6), box(0.7, 15, 5.6, -9, -1.5, -2.8), box(0.7, 15, 5.6, 9, -1.5, -2.8), box(18, 0.7, 5.6, 0, -9, -2.8), box(18, 0.7, 5.6, 0, 6, -2.8)], true)!;
    addShell(ctx, ccB, ccF, M.alu);
    info(ccB, "크랭크실 (밀폐)", "4행정과 달리 오일을 담지 않고 꼭 막혀 있다. 피스톤 아래의 이 공간이 펌프가 되어 새 혼합기를 빨아들였다가 눌러서 실린더로 밀어 올린다.");
    const ccGasM = new StandardMaterial("ccGas", scene); ccGasM.disableLighting = true; ccGasM.diffuseColor = Color3.Black(); ccGasM.emissiveColor = Color3.FromHexString("#3fa8ff"); ccGasM.alpha = 0.1; ccGasM.backFaceCulling = false;
    const ccGas = MeshBuilder.CreateBox("ccGas", { width: 16.8, height: 13.6, depth: 9.6 }, scene); ccGas.position.set(0, -1.5, 0); ccGas.material = ccGasM; ccGas.isPickable = false; ccGas.metadata = { noShadow: true, noOcclude: true }; ctx.glow.addExcludedMesh(ccGas);
    // 크랭크 · 피스톤 · 로드
    const crank = makeCrankshaft(ctx, [{ z: 0, angle: 0 }], { mainZ: [-3.6, 3.6], noseZ: -7, tailZ: 11.6 });
    const pr = makePistonRod(ctx, 0, "2t");
    for (const z of [-4.9, 4.9]) { const s = MeshBuilder.CreateTorus("crankSeal", { diameter: 4.4, thickness: 0.5, tessellation: 32 }, scene); s.rotation.x = Math.PI / 2; s.position.z = z; s.material = M.rubber; info(s, "크랭크 실(오일 실)", "크랭크축이 크랭크실 벽을 지나는 곳을 막는 고무 고리. 새면 크랭크실 압력이 빠져 엔진이 힘을 못 낸다."); }
    const plug = makeSparkPlug(ctx, 0, 0);
    // 연소실 기체
    const gm = new StandardMaterial("gas2", scene); gm.disableLighting = true; gm.diffuseColor = Color3.Black(); gm.alpha = 0.3; gm.backFaceCulling = false;
    const gas = MeshBuilder.CreateCylinder("gas2", { height: 1, diameter: 2 * R - 0.16, tessellation: 40 }, scene); gas.material = gm; gas.isPickable = false; gas.metadata = { noShadow: true, noOcclude: true };
    const fm = new StandardMaterial("flame2", scene); fm.disableLighting = true; fm.diffuseColor = Color3.Black(); fm.alpha = 0.55; fm.backFaceCulling = false;
    const flame = MeshBuilder.CreateSphere("flame2", { diameter: 2, segments: 24 }, scene); flame.material = fm; flame.isPickable = false; flame.metadata = { noShadow: true, noOcclude: true };
    ctx.glow.addExcludedMesh(gas);
    // 배기 포트 → 팽창실 → 소음기
    const exPath = spline([V3(R - 0.4, (yB + yE) / 2 + 0.3, 0), V3(R + 3, (yB + yE) / 2 + 0.6, 0), V3(R + 7.5, 13.5, 0), V3(13.5, 7, 0), V3(14.5, -2, 0), V3(15, -10, 0), V3(16.5, -16, 0), V3(20, -19.5, 0), V3(28, -20, 0)], 10);
    const rAt = (t: number) => t < 0.12 ? 1.35 : t < 0.38 ? lerp(1.35, 3.6, (t - 0.12) / 0.26) : t < 0.56 ? 3.6 : t < 0.72 ? lerp(3.6, 0.9, (t - 0.56) / 0.16) : t < 0.86 ? 0.9 : 2.3;
    const exPipe = MeshBuilder.CreateTube("expansionChamber", { path: exPath, radiusFunction: (i) => rAt(i / (exPath.length - 1)), tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene);
    exPipe.material = M.mat("chamberMat", { color: "#c9ced3", alpha: 0.3, spec: 0.8 }); exPipe.metadata = { noShadow: true, noOcclude: true };
    info(exPipe, "팽창실 (튠드 배기관)", "넓어지는 원뿔 · 굵은 배 · 좁아지는 원뿔 · 가는 관(스팅어) · 소음기. 배기 펄스의 반사파로 탄 가스를 빨아내고 빠져나간 새 혼합기를 되밀어 넣어 힘을 키운다. 회전수가 맞으면 힘이 확 세진다(파워 밴드).");
    // 소기 통로 (크랭크실 → 소기 포트)
    const trPath = spline([V3(-5.5, 2.5, 0), V3(-(R + 2.2), 6, 0), V3(-(R + 2.2), yB - 0.5, 0), V3(-(R + 0.9), (yB + yT) / 2, 0), V3(-R + 0.5, (yB + yT) / 2 + 0.6, 0)], 10);
    const trPipe = pipe(scene, "transfer", trPath, 1.05, M.mat("trGlass", { color: "#bfe6ff", alpha: 0.25, spec: 0.8 }), false); trPipe.metadata = { noShadow: true, noOcclude: true };
    info(trPipe, "소기 통로 (트랜스퍼 포트)", "크랭크실에서 실린더 벽의 소기 포트로 이어지는 길. 피스톤이 내려가 포트가 열리면 크랭크실에서 눌려 있던 새 혼합기가 이 길로 솟아오른다.");
    // 흡기: 공기 거르개 → 기화기 → 리드 밸브 → 크랭크실
    const inPath = spline([V3(-24, 1.5, 0), V3(-18, 1.5, 0), V3(-13, 1.5, 0), V3(-9.4, 1.2, 0), V3(-6, 0.5, 0)], 8);
    const inPipe = pipe(scene, "intake2t", inPath, 1.3, M.mat("trGlass", {}), false); inPipe.metadata = { noShadow: true, noOcclude: true };
    const carb = MeshBuilder.CreateBox("carb", { width: 4, height: 3.6, depth: 3.6 }, scene); carb.position.set(-15, 1.5, 0); carb.material = M.mat("carbMat", { color: "#c9cfd4", spec: 0.5, alpha: 0.5 }); carb.metadata = { noShadow: true, noOcclude: true };
    const slide = MeshBuilder.CreateBox("carbSlide", { width: 1.4, height: 3, depth: 2.6 }, scene); slide.material = M.brass;
    const bowl = MeshBuilder.CreateCylinder("floatBowl", { height: 2.2, diameter: 3.2, tessellation: 24 }, scene); bowl.position.set(-15, -1.6, 0); bowl.material = M.alu;
    const fuelLv = MeshBuilder.CreateCylinder("bowlFuel", { height: 1.0, diameter: 2.9, tessellation: 24 }, scene); fuelLv.position.set(-15, -2.1, 0); fuelLv.material = M.mat("fuel2t", { color: "#6fbf3a", alpha: 0.7 });
    info(carb, "기화기", "공기가 좁은 목(벤투리)을 빠르게 지나며 압력이 낮아지면 뜨개 통의 연료가 빨려 나와 안개가 된다(베르누이 원리). 스로틀 슬라이드가 오르내리며 공기 양을 조절한다.");
    info(slide, "스로틀 슬라이드", "가속 그립과 줄로 이어진 판. 올라갈수록 공기 길이 넓어지고, 붙은 바늘도 올라가 연료가 더 나온다.");
    info(bowl, "뜨개 통", "연료를 일정한 높이로 담아 둔다. 2행정 연료는 휘발유에 2행정 오일을 약 2 % 섞은 것이다(초록빛).");
    const airF = MeshBuilder.CreateCylinder("airFilter", { height: 4.4, diameter: 6, tessellation: 32 }, scene); airF.rotation.z = Math.PI / 2; airF.position.set(-22, 1.5, 0); airF.material = M.black;
    info(airF, "공기 거르개", "먼지를 거른다.");
    const reedCage = MeshBuilder.CreateCylinder("reedCage", { height: 2.2, diameter: 3.6, tessellation: 3 }, scene); reedCage.rotation.z = -Math.PI / 2; reedCage.position.set(-9.6, 1.2, 0); reedCage.material = M.mat("reedCageMat", { color: "#4a5058", metal: true });
    const petals: TransformNode[] = [];
    for (const s of [-1, 1]) { const n = new TransformNode("petalN", scene); n.position.set(-8.6, 1.2 + s * 1.3, 0); const pm = MeshBuilder.CreateBox("reedPetal", { width: 2.2, height: 0.08, depth: 2.8 }, scene); pm.position.x = 1.0; pm.parent = n; pm.material = M.mat("reedMat", { color: "#2b2f35", spec: 0.6 }); info(pm, "리드 밸브", "얇은 탄소 섬유(또는 강철) 판. 크랭크실 압력이 바깥보다 낮을 때만 휘어 열려 혼합기를 들이고, 높아지면 닫혀 거꾸로 새지 않게 한다."); petals.push(n); }
    // 플라이휠 마그네토 · CDI
    const fw = new TransformNode("magnetoRotor", scene); fw.parent = crank.node;
    const rotor = MeshBuilder.CreateCylinder("magRotor", { height: 2.6, diameter: 14, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE }, scene); rotor.rotation.x = Math.PI / 2; rotor.position.z = 10.2; rotor.parent = fw; rotor.material = M.mat("rotorMat", { color: "#5d6873", metal: true, alpha: 0.55 });
    const mag = MeshBuilder.CreateBox("magnet", { width: 2.6, height: 1.0, depth: 2.0 }, scene); mag.parent = fw; mag.material = M.red;
    for (const a of [0, Math.PI]) mag.thinInstanceAdd(Matrix.Compose(Vector3.One(), Quaternion.RotationAxis(new Vector3(0, 0, 1), -a), V3(6.1 * Math.sin(a), 6.1 * Math.cos(a), 10.2)));
    const coilM = M.mat("magCoil", { color: "#c8773a", metal: true, unique: true });
    const coil = MeshBuilder.CreateCylinder("magCoil", { height: 2.6, diameter: 2.4, tessellation: 20 }, scene); coil.position.set(0, -4.2, 10.2); coil.material = coilM;
    const cdi = box(3.6, 1.6, 2.4, 10, 8, 6); cdi.material = M.black;
    info(rotor, "플라이휠 마그네토", "크랭크축 끝에서 도는 컵 모양 플라이휠. 안쪽의 영구 자석(빨강)이 고정된 코일 옆을 지날 때마다 코일 속 자기장이 바뀌어 전기가 유도된다.");
    info(coil, "발전 코일", "자석이 지날 때 전자기 유도로 전압이 생긴다(구리색이 빛나는 때). 이 전기로 축전기를 채웠다가 점화 순간 점화 코일에 쏟아 붓는다.");
    info(cdi, "CDI (축전기 방전 점화 장치)", "코일이 만든 전기를 축전기에 모았다가, 크랭크 위치에 맞춰 한꺼번에 점화 코일로 방전시켜 플러그에 불꽃을 튀긴다.");
    const ignPath = spline([V3(10, 8, 6), V3(6, D + 12, 3), V3(1.4, D + 11, 0)], 8);
    pipe(scene, "ignWire2", ignPath, 0.18, M.mat("wireMat", { color: "#15181c" }));
    const ignPulse = new Flow(scene, "ignPulse2", ignPath, { count: 10, size: 0.45, color: "#bfe6ff", spread: 0 });
    // 흐름 알갱이
    const inF = new Flow(scene, "in2t", inPath, { count: 40, size: 0.34, color: "#7fd8ff", spread: 0.9 });
    const loop = [V3(-R + 0.8, (yB + yT) / 2 + 1.2, 0), V3(-R + 1.0, D - 1.5, 0), V3(-1.5, D + 0.3, 0), V3(1.5, D + 0.3, 0), V3(R - 1.0, D - 2.5, 0), V3(R - 0.8, (yB + yE) / 2 + 0.6, 0)];
    const trF = new Flow(scene, "tr2t", [...trPath, ...spline(loop, 8)], { count: 70, size: 0.36, color: "#7fd8ff", spread: 0.9 });
    const exF = new Flow(scene, "ex2t", exPath, { count: 90, size: 0.4, color: "#c9a27a", spread: 1.6 });
    const scF = new Flow(scene, "sc2t", [V3(-R + 0.6, (yB + yT) / 2 + 0.6, 0), V3(0, (yB + yE) / 2 + 0.4, 0.5), ...exPath.slice(0, 40)], { count: 18, size: 0.34, color: "#7fd8ff", spread: 0.8 });
    const smoke = new Flow(scene, "oilSmoke", [V3(28, -20, 0), V3(36, -16, 2), V3(44, -9, 4)], { count: 30, size: 1.1, color: "#e8eef2", spread: 2.2, alpha: 0.35 });
    const aP = makeArrow(ctx, "fGas2", "#ff8a3d", 0.6);
    const helpers = [inF.mesh, trF.mesh, exF.mesh, scF.mesh, smoke.mesh, ignPulse.mesh, ccGas, gas, flame, ...aP.meshes];
    // 이름표
    ctx.label("배기 포트", V3(R + 1.2, yE + 0.6, -0.6), { cls: "hot", ...MD });
    ctx.label("소기 포트", V3(-R - 1.2, yT + 0.6, -0.6), { cls: "cool", ...MD });
    ctx.label("팽창실", V3(14.5, -1, -3.6), { cls: "hot", ...MD });
    ctx.label("리드 밸브", V3(-9.4, 3.6, -1), MD);
    ctx.label("기화기", V3(-15, 4, -1.8), MD);
    ctx.label("크랭크실", V3(-6, -7, -5.8), MD);
    ctx.label("피스톤", V3(0, 0, -R), { node: pr.piston, cls: "val", ...MD });
    ctx.label("냉각 핀", V3(-R - 3.5, D - 2, 0.4), MD);
    ctx.label("점화 플러그", V3(0.6, D + 7.6, -1), MD);
    ctx.label("플라이휠 마그네토", V3(-6, 6, 10.2), MD);
    ctx.label("크랭크축", V3(0, -3.2, -5), MD);
    const tStage = ctx.label("", V3(0, D + 1.6, -R - 0.6), { cls: "big", maxDist: 200 });

    const st = { th: 300, cyc: null as Cycle2 | null, key: "", pure: false, last: 300 };
    const recompute = () => {
      const k = `${ctx.num("rpm")}|${ctx.num("throttle")}|${ctx.num("adv")}`;
      if (k !== st.key || !st.cyc) { st.key = k; st.cyc = computeCycle2({ rpm: ctx.num("rpm"), throttle: ctx.num("throttle") / 100, advance: ctx.num("adv") }); }
      return st.cyc;
    };
    const at = (a: Float32Array, t: number) => { const i = Math.floor(wrap(t, 360)), u = wrap(t, 360) - i; return lerp(a[i % 360], a[(i + 1) % 360], u); };
    const stage = (t: number) => (t < PORT.epo ? 0 : t < PORT.epc ? 1 : 2);
    const C = (h: string) => Color3.FromHexString(h);
    const cMix = C("#3f9cff"), cHot = C("#5fe0c0"), cBurn = C("#ff7a1f"), cEx = C("#8a7f74");
    let flowsOn = true;
    const setFlows = (on: boolean) => { flowsOn = on; for (const m of [inF.mesh, trF.mesh, exF.mesh, scF.mesh, smoke.mesh]) m.setEnabled(on); };

    return {
      defaultCam: "front",
      graphNote: "파랑 띠: 소기 포트 열림, 주황 띠: 배기 포트 열림, 초록 띠: 리드 밸브 열림. 굵은 선: 실린더 압력, 가는 선: 크랭크실 압력.",
      cams: {
        front: { label: "앞에서 (단면)", target: [0, 8, 0], alpha: -Math.PI / 2, beta: 1.5, radius: 92 },
        ports: { label: "포트 가까이", target: [0, 15, 0], alpha: -Math.PI / 2 - 0.08, beta: 1.45, radius: 32 },
        crankcase: { label: "크랭크실 · 리드 밸브", target: [-7, 1, 0], alpha: -Math.PI / 2 - 0.1, beta: 1.45, radius: 40 },
        pipe: { label: "팽창실", target: [12, -4, 0], alpha: -Math.PI / 2 + 0.25, beta: 1.35, radius: 70 },
        magneto: { label: "마그네토 (뒤)", target: [0, 0, 10], alpha: Math.PI / 2 + 0.35, beta: 1.35, radius: 42 },
        side: { label: "비스듬히", target: [0, 8, 0], alpha: -Math.PI / 2 - 0.8, beta: 1.15, radius: 95 },
      },
      stroke: undefined,
      setPure(on) { st.pure = on; for (const m of helpers) m.setEnabled(!on); if (!on) setFlows(!!ctx.val("showFlow")); },
      update(dt) {
        const cyc = recompute();
        const sec = cycleSeconds(ctx) / 2;           // 2행정은 한 바퀴가 한 사이클
        st.last = st.th;
        st.th = wrap(st.th + (360 / sec) * dt, 360);
        const t = st.th;
        crank.set(t); pr.set(t);
        // 폭발음: 상사점 뒤 8° 를 지날 때
        if (dt > 0 && crossed(st.last, t, 8, 360)) ctx.audio.fire("2t", clamp(cyc.pmax / 45, 0.2, 1) * (0.5 + 0.5 * ctx.num("throttle") / 100), 0);
        // 점화 · 마그네토
        const sp = wrap(t - cyc.spark, 360); plug.set(sp < 6 ? 1 - sp / 6 : 0);
        const magA = wrap(t, 180); coilM.emissiveColor.set(magA < 25 ? 0.9 * (1 - magA / 25) : 0, magA < 25 ? 0.35 * (1 - magA / 25) : 0, 0);
        // 리드 밸브 · 기화기 슬라이드
        const reed = at(cyc.reed, t);
        petals[0].rotation.z = 0.5 * reed; petals[1].rotation.z = -0.5 * reed;
        const thr = ctx.num("throttle") / 100; slide.position.set(-15, 1.5 + 1.6 * thr, 0);
        const xb = at(cyc.xb, t), T = at(cyc.T, t), p = at(cyc.p, t);
        tStage.set(STAGES[stage(t)] + (stage(t) === 2 && reed > 0.05 ? " — 크랭크실은 흡입 중" : stage(t) === 0 && t < 60 ? " — 크랭크실은 압축 중" : ""));
        if (st.pure) return;
        // 연소실 기체
        const top = D + 0.8, bot = crownY(t), h = Math.max(0.05, top - bot);
        gas.scaling.y = h; gas.position.set(0, bot + h / 2, 0);
        let col: Color3;
        const s = stage(t);
        if (s === 0) col = xb < 0.01 ? cHot : Color3.Lerp(cHot, cBurn, clamp(xb * 1.2, 0, 1)).scale(lerp(1, 0.6, clamp((t - 40) / 60, 0, 1)) + 0.15);
        else if (s === 1) col = trOpen(t) ? Color3.Lerp(cEx, cMix, clamp((t - PORT.tpo) / 90, 0, 1)) : cEx;
        else col = t < 330 ? Color3.Lerp(cMix, cHot, clamp((T - 330) / 400, 0, 1)) : Color3.Lerp(cHot, cBurn, clamp(xb * 1.2, 0, 1));
        gm.emissiveColor = col;
        const on = xb > 0.002 && xb < 0.995 && (t > 300 || t < 90);
        flame.setEnabled(on);
        if (on) { const rr = Math.min(R, 0.6 + R * 1.25 * Math.cbrt(xb)); flame.scaling.set(rr, Math.min(rr, h * 0.95), rr); flame.position.set(0, top - Math.min(rr, h * 0.95) * 0.55, 0); fm.emissiveColor = Color3.Lerp(C("#fff2a8"), C("#ff6a1a"), xb); fm.alpha = 0.6 * (1 - xb * 0.6); }
        ccGasM.alpha = clamp(0.04 + (at(cyc.pcc, t) - 0.5) * 0.2, 0.03, 0.18);
        // 흐름
        const want = !!ctx.val("showFlow"); if (want !== flowsOn) setFlows(want);
        const k = Math.min(4, 9 / (sec * 2));
        if (flowsOn) {
          inF.density = reed; inF.update(dt, 0.15 + 0.6 * reed * k);
          const tro = portOpen(t, PORT.tpo), exo = portOpen(t, PORT.epo);
          trF.density = clamp(tro * 1.6, 0, 1); trF.update(dt, 0.05 + 0.5 * tro * k);
          exF.density = clamp(exo * 1.4, 0, 1); exF.update(dt, 0.05 + (0.35 + (t < PORT.epo + 30 ? 0.6 : 0)) * exo * k);
          scF.density = clamp(tro * exo * 3 * cyc.shortCircuit * 3, 0, 1); scF.update(dt, 0.1 + 0.6 * tro * k);
          smoke.density = clamp(thr * 0.8, 0.15, 0.8); smoke.update(dt, 0.12);
        }
        const spk = wrap(t - cyc.spark, 360); ignPulse.density = spk > 345 || spk < 1 ? 1 : 0; ignPulse.update(dt, 2.5);
        // 힘 화살표
        const fOn = !!ctx.val("showForce"); aP.node.setEnabled(fOn);
        if (fOn) { const F = Math.max(0, (p - 1) * 1e5 * GEO.area * 1e-4), L = Math.min(14, F / 2600); aP.set(V3(0, bot + 0.4 + L, -R - 0.6), V3(0, -L, 0)); }
        void exOpen; void TAU; void pinY;
      },
      readouts() {
        const cyc = recompute(), t = st.th, rpm = ctx.num("rpm");
        const p = at(cyc.p, t), pc = at(cyc.pcc, t), T = at(cyc.T, t);
        const bmep = cyc.imep - fmep(rpm) * 0.8;                        // 밸브 기구가 없어 마찰이 조금 적다
        const torque = Math.max(0, (bmep * 1e5 * GEO.vd * 1e-6) / (2 * Math.PI));
        const kW = (torque * rpm * 2 * Math.PI) / 60000;
        const pct = (x: number) => `${Math.round(x * 100)} %`;
        return [
          ["크랭크 각", `${t.toFixed(0)}°`],
          ["지금", STAGES[stage(t)], "val"],
          ["배기 포트 · 소기 포트", `${portOpen(t, PORT.epo) > 0 ? pct(portOpen(t, PORT.epo)) + " 열림" : "닫힘"} · ${portOpen(t, PORT.tpo) > 0 ? pct(portOpen(t, PORT.tpo)) + " 열림" : "닫힘"}`],
          ["리드 밸브 (흡기)", at(cyc.reed, t) > 0.05 ? "열림 — 크랭크실로 흡입" : "닫힘"],
          ["실린더 압력 · 크랭크실 압력", `${p.toFixed(1)} · ${pc.toFixed(2)} bar`, p > 25 ? "hot" : ""],
          ["기체 온도", `${(T - 273).toFixed(0)} °C`, T > 1200 ? "hot" : ""],
          ["최고 압력", `${cyc.pmax.toFixed(0)} bar (상사점 뒤 ${cyc.phiPmax.toFixed(0)}°)`, cyc.knock ? "bad" : ""],
          ["한 바퀴의 일 (P-V 고리)", `${cyc.W.toFixed(0)} J`],
          ["토크 · 출력", `${torque.toFixed(0)} N·m · ${kW.toFixed(1)} kW`, "good"],
          ["새 혼합기 손실 (단락)", pct(cyc.shortCircuit), "warn"],
          ["열효율 (일 ÷ 공급한 연료)", pct(cyc.eta), "good"],
          ["유효 압축비 (배기 포트 닫힌 뒤)", `${CR2.toFixed(1)} : 1`],
          ["실제 1초 폭발 횟수", `${(rpm / 60).toFixed(0)} 번 (4행정의 2배)`],
          ["노킹", cyc.knock ? "위험" : "없음", cyc.knock ? "bad" : "good"],
        ];
      },
      draw(g, w, h) {
        const cyc = recompute(), mode = String(ctx.val("graph"));
        g.clearRect(0, 0, w, h); g.font = "11px system-ui, sans-serif";
        const L = 40, Rr = w - 10, T = 16, B = h - 24;
        if (mode === "pv") {
          const pMin = 0.3, pMax = 80, Y = (p: number) => B - ((Math.log10(Math.max(pMin, p)) - Math.log10(pMin)) / (Math.log10(pMax) - Math.log10(pMin))) * (B - T);
          const vMax = vol2(180) * 1.03, vMin = vol2(0) * 0.9, X = (v: number) => L + ((v - vMin) / (vMax - vMin)) * (Rr - L);
          g.strokeStyle = "rgba(255,255,255,.22)"; g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(Rr, B); g.stroke();
          g.fillStyle = "rgba(230,244,255,.7)"; g.textAlign = "right"; for (const tk of [0.5, 1, 5, 20, 60]) g.fillText(String(tk), L - 4, Y(tk) + 4);
          g.strokeStyle = "#ffb347"; g.lineWidth = 2.2; g.beginPath(); for (let i = 0; i <= 360; i++) { const x = X(vol2(i)), y = Y(cyc.p[i % 360]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
          g.fillStyle = "#ffe14a"; g.beginPath(); g.arc(X(vol2(st.th)), Y(at(cyc.p, st.th)), 5.5, 0, TAU); g.fill();
          g.textAlign = "center"; g.fillStyle = "rgba(230,244,255,.7)"; g.fillText("부피 → (상사점 … 하사점)", (L + Rr) / 2, h - 8);
          g.textAlign = "left"; g.fillText("압력 (bar, 로그)", L + 4, T - 3);
          g.textAlign = "right"; g.fillText(`일 ${cyc.W.toFixed(0)} J / 한 바퀴`, Rr, T - 3);
          return;
        }
        const X = (d: number) => L + (d / 360) * (Rr - L), Y = (p: number) => B - (Math.min(p, 50) / 50) * (B - T);
        const band = (a: number, b: number, col: string, y0: number, y1: number) => { g.fillStyle = col; g.fillRect(X(a), y0, X(b) - X(a), y1 - y0); };
        band(PORT.epo, PORT.epc, "rgba(255,138,74,.22)", T, B); band(PORT.tpo, PORT.tpc, "rgba(63,168,255,.25)", T, B);
        for (let i = 0; i < 360; i++) if (cyc.reed[i] > 0.05) band(i, i + 1, "rgba(93,255,138,.18)", T, B);
        g.strokeStyle = "rgba(255,255,255,.22)"; g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(Rr, B); g.stroke();
        g.strokeStyle = "#ffb347"; g.lineWidth = 2.4; g.beginPath(); for (let i = 0; i <= 360; i++) { const y = Y(cyc.p[i % 360]); i ? g.lineTo(X(i), y) : g.moveTo(X(i), y); } g.stroke();
        const Yc = (p: number) => B - ((p - 0.3) / 1.4) * (B - T) * 0.5;
        g.strokeStyle = "#7fd8ff"; g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i <= 360; i++) { const y = Yc(cyc.pcc[i % 360]); i ? g.lineTo(X(i), y) : g.moveTo(X(i), y); } g.stroke();
        g.fillStyle = "#ffe14a"; g.fillRect(X(st.th) - 1, T, 2, B - T);
        g.fillStyle = "rgba(230,244,255,.8)"; g.textAlign = "left"; g.fillText("실린더 압력 (bar)", L + 4, T - 3);
        g.textAlign = "right"; g.fillStyle = "#7fd8ff"; g.fillText("크랭크실 압력 (0.3 ~ 1.7 bar)", Rr, T - 3);
        g.fillStyle = "rgba(230,244,255,.7)"; for (const tk of [0, 10, 20, 30, 40, 50]) g.fillText(String(tk), L - 4, Y(tk) + 4);
        g.textAlign = "center"; for (const [d, s] of [[0, "상사점"], [90, "90°"], [180, "하사점"], [270, "270°"], [360, "상사점"]] as [number, string][]) g.fillText(s, X(d), h - 8);
      },
    };
  },
};
