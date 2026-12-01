/* 2행정 가솔린 기관 — 크랭크실 소기 · 피스톤 포트 · 리드 밸브 · 팽창실 (공랭 단기통)
 *  좌표: 크랭크축 = z, 실린더 = y. 배기 포트 = +x 쪽, 소기 포트 · 흡기 = −x 쪽. 앞(−z) 반을 잘라 본다 */
import { Color3, Matrix, Mesh, MeshBuilder, PointLight, Quaternion, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { crossed } from "../core/audio";
import { addShell, extrudeY, info, pipe, spline } from "../core/geom";
import type { Ctx, Model, ModelApi } from "../core/types";
import { TAU, V3, clamp, lerp, wrap } from "../core/util";
import { GEO, crownY, fmep, pinY } from "../engine/cycle";
import { CR2, PIPE_L, PORT, ccVolume, computeCycle2, exOpen, portOpen, powerCurve, trOpen, vol2, type Cycle2 } from "../engine/cycle2t";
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
    { id: "pv", type: "select", label: "파워 밸브 (배기 포트 높이)", value: "auto", options: [["auto", "자동 (회전수에 따라)"], ["closed", "닫힘 (낮은 포트 · 저속형)"], ["open", "열림 (높은 포트 · 고속형)"]] },
    { id: "graph", type: "select", label: "그래프", value: "pt", options: [["pt", "실린더 · 크랭크실 압력과 포트 시기"], ["wave", "팽창실 압력파 (배기 포트 앞)"], ["power", "출력 곡선 (회전수에 따른 힘)"], ["map", "포트 전개도 (실린더 벽을 펼친 그림)"], ["pv", "압력-부피 (P-V) 선도"]] },
    { id: "showMol", type: "check", label: "실린더 · 크랭크실 속 알갱이", value: true },
    { id: "showFlow", type: "check", label: "혼합기 · 배기가스 흐름 보이기", value: true },
    { id: "showForce", type: "check", label: "가스가 피스톤을 미는 힘 화살표", value: true },
    { id: "autoAdv", type: "check", label: "점화 시기 자동 (CDI 진각 곡선)", value: false, hint: "CDI 가 회전수에 맞춰 점화 시기를 바꾼다: 낮은 회전에선 늦게, 중간에선 일찍, 아주 높은 회전에선 다시 조금 늦게" },
    { id: "oilMix", type: "select", label: "연료 : 오일 섞는 비율", value: "50", options: [["25", "25 : 1 (오일 많음 — 연기 많음)"], ["50", "50 : 1 (보통)"], ["100", "100 : 1 (오일 적음 — 마모 위험)"]] },
    { type: "button", label: "🦵 시동 끄기 / 킥 걸기", action: "kick" },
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
    <h3>팽창실의 공명 — 파워 밴드</h3>
    <p>배기 포트가 열리는 순간 나간 강한 압력파(주황 고리)는 관을 따라 달려가, 넓어지는 원뿔에서는 <b>빨아내는 파동</b>(파랑)으로, 좁아지는 원뿔에서는 <b>미는 파동</b>(주황)으로 되돌아온다. 압력파의 빠르기(약 520 m/s)와 관 길이(약 0.86 m)는 정해져 있으므로, 되돌아오는 데 걸리는 크랭크 각은 회전수에 비례한다. 미는 파동이 <b>배기 포트가 닫히기 직전에</b> 도착하는 회전수(공명 회전수)에서 빠져나가던 새 혼합기가 실린더로 되밀려 들어가 힘이 확 세진다 — 이것이 2행정의 '파워 밴드'다('출력 곡선' 그래프).</p>
    <h3>파워 밸브</h3>
    <p>배기 포트가 높으면(일찍 열리면) 높은 회전에서 탄 가스가 충분히 빠지지만, 낮은 회전에서는 폭발 행정이 짧아지고 혼합기가 많이 샌다. 파워 밸브는 배기 포트 위에 들어가는 칼날 모양 판으로, 낮은 회전에서는 내려와 포트를 낮추고 높은 회전에서는 올라가 포트를 높여 두 가지 장점을 다 얻는다.</p>
    <h3>소기 포트 셋 (슈뉘를레 루프 소기)</h3>
    <p>배기 포트 양옆의 주 소기 포트 둘(뒤쪽 것이 보이고 앞쪽 것은 잘라 낸 쪽)과 배기 포트 맞은편의 부스트 포트가 혼합기를 맞은편 벽으로 비스듬히 뿜어 올린다. 흐름이 고리처럼 돌며 탄 가스를 배기 포트 쪽으로 밀어낸다.</p>
    <h3>가스 교환 — 포트로 나가고 들어오는 길</h3>
    <p>배기 포트가 열리는 순간 아직 압력이 높은 탄 가스 절반쯤이 확 빠져나간다(블로다운 — 섬광). 조금 뒤 소기 포트가 열리면 크랭크실에서 눌린 새 혼합기가 들어와 남은 탄 가스를 배기 포트로 밀어낸다. 끝내 빠지지 못한 탄 가스(회색)는 새 혼합기와 섞인 채 압축된다 — 4행정보다 잔류 가스가 많다. '포트 전개도' 그래프로 피스톤 머리가 포트 창을 여닫는 모습을 펼쳐 볼 수 있다.</p>
    <h3>킥 시동 · CDI 진각 · 기화기</h3>
    <ul>
      <li><b>킥 시동</b>: 발로 킥 레버를 밟으면 톱니(킥 기어)가 크랭크축을 몇 바퀴 빠르게 돌린다. 마그네토는 엔진이 돌아야 전기를 만드므로, 이때 처음 생긴 전기로 불꽃이 튀어 시동이 걸린다 — 배터리가 없어도 된다.</li>
      <li><b>CDI 진각</b>: 회전이 빠를수록 불꽃이 퍼지는 동안 크랭크가 더 많이 돌므로 점화를 일찍 한다. 다만 팽창실이 공명하는 높은 회전에서는 일부러 조금 늦춰 배기 온도를 올리고 노킹을 막는다.</li>
      <li><b>기화기</b>: 공기 통로가 좁아지는 목(벤투리)에서 공기가 빨라지면 압력이 낮아져(베르누이 원리) 메인 제트에서 연료가 빨려 나와 안개가 된다. 슬라이드에 달린 바늘이 제트 구멍을 얼마나 막느냐로 연료량이 정해진다.</li>
      <li><b>연료 : 오일 비율</b>: 오일이 많으면 흰 연기가 많고 점화 플러그가 더러워지며, 너무 적으면 피스톤과 베어링이 긁혀 엔진이 붙어 버린다(소착).</li>
    </ul>
    <h3>플라이휠 마그네토</h3>
    <p>크랭크축 끝의 플라이휠 안쪽에 영구 자석이 붙어 있고, 고정된 코일 옆을 지날 때 <span class="key">전자기 유도</span>로 전기가 생겨 점화 장치(CDI)에 쓴다 — 배터리 없이도 시동이 걸린다.</p>
    <p class="note">'🔊 엔진 소리'를 켜면 폭발마다 소리가 난다. 2행정은 한 바퀴마다 터져 같은 회전수의 4행정 단기통보다 두 배 자주, 높고 날카롭게 들린다.</p>`,
  build(ctx: Ctx): ModelApi {
    const { scene, M } = ctx;
    const D = GEO.deck, R = GEO.bore / 2, MD = { maxDist: 120 };
    const EPO_OPEN = 92, EPO_CLOSED = 104;
    const yB = crownY(180), yE = crownY(EPO_OPEN), yT = crownY(PORT.tpo);
    const GAP = 0.45;
    // 반 고리(뒤쪽: 0 ~ π, 앞쪽: −π ~ 0) — 포트 자리는 비워 둔다
    const arc = (r0: number, r1: number, a0: number, a1: number, seg = 22): [number, number][] => {
      const out: [number, number][] = [];
      for (let k = 0; k <= seg; k++) { const a = a0 + ((a1 - a0) * k) / seg; out.push([r1 * Math.cos(a), r1 * Math.sin(a)]); }
      for (let k = seg; k >= 0; k--) { const a = a0 + ((a1 - a0) * k) / seg; out.push([r0 * Math.cos(a), r0 * Math.sin(a)]); }
      return out;
    };
    /** 반 고리(뒤쪽 0 ~ π, 앞쪽 −π ~ 0). 배기(+x)·부스트(−x)·주 소기(±z) 포트 자리는 비운다 */
    const ring = (r0: number, r1: number, front: boolean, gapEx: boolean, gapTr: boolean, gapMain = false): [number, number][][] => {
      let a0 = front ? -Math.PI : 0, a1 = front ? 0 : Math.PI;
      if (front) { if (gapTr) a0 += GAP; if (gapEx) a1 -= GAP; } else { if (gapEx) a0 += GAP; if (gapTr) a1 -= GAP; }
      if (gapMain) { const mid = front ? -Math.PI / 2 : Math.PI / 2, g = 0.42; return [arc(r0, r1, a0, mid - g), arc(r0, r1, mid + g, a1)]; }
      return [arc(r0, r1, a0, a1)];
    };
    const finM = M.mat("finMat", { color: "#b9c0c6", spec: 0.35, double: true });
    const wallParts: [Mesh[], Mesh[]] = [[], []];
    const bands: [number, number, boolean, boolean][] = [[6, yB, false, false], [yB, yT, true, true], [yT, yE, true, false], [yE, D, false, false]];
    for (const [y0, y1, ge, gt] of bands) for (const f of [0, 1]) for (const poly of ring(R, R + 0.9, f === 1, ge, gt, gt)) wallParts[f].push(extrudeY(scene, "barrel", poly, y0, y1));
    // 냉각 핀
    for (let y = 7.2; y < D - 0.3; y += 1.15) {
      const ge = y > yB - 0.6 && y < yE + 0.6, gt = y > yB - 0.6 && y < yT + 0.6;
      for (const f of [0, 1]) for (const poly of ring(R + 0.9, R + 4.4 - 0.6 * Math.abs(y - 14) / 8, f === 1, ge, gt, gt)) wallParts[f].push(extrudeY(scene, "fin", poly, y, y + 0.35));
    }
    const barrel = Mesh.MergeMeshes(wallParts[0], true)!, barrelCut = Mesh.MergeMeshes(wallParts[1], true)!;
    addShell(ctx, barrel, barrelCut, finM);
    info(barrel, "실린더 (공랭 · 냉각 핀)", "실린더 바깥의 얇은 판(냉각 핀)이 넓은 면적으로 달리는 바람에 열을 버린다(공랭). 벽에는 배기 포트(오른쪽)와 소기 포트(왼쪽) 구멍이 뚫려 있다.");
    // 헤드 (반구에 가까운 연소실 + 냉각 핀)
    const disc = (r: number, front: boolean, seg = 28): [number, number][] => { const out: [number, number][] = []; for (let k = 0; k <= seg; k++) { const a = (front ? -Math.PI : 0) + (Math.PI * k) / seg; out.push([r * Math.cos(a), r * Math.sin(a)]); } return out; };
    const hP: [Mesh[], Mesh[]] = [[], []];
    for (const f of [0, 1]) {
      hP[f].push(extrudeY(scene, "headRing", ring(R - 0.6, R + 4.0, f === 1, false, false)[0], D, D + 0.9));
      hP[f].push(extrudeY(scene, "headTop", disc(R + 4.0, f === 1), D + 0.9, D + 2.8));
      for (let y = D + 3.1; y < D + 6.5; y += 0.9) hP[f].push(extrudeY(scene, "headFin", ring(1.4, R + 3.4 - (y - D - 3) * 0.5, f === 1, false, false)[0], y, y + 0.3));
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
    const chamberM = M.mat("chamberMat", { color: "#c9ced3", alpha: 0.3, spec: 0.8, unique: true });
    exPipe.material = chamberM; exPipe.metadata = { noShadow: true, noOcclude: true };
    const blowLight = new PointLight("blowdown2t", V3(R + 2.5, (yB + yE) / 2 + 1, -1), scene); blowLight.diffuse = Color3.FromHexString("#ff8a3d"); blowLight.range = 16; blowLight.intensity = 0;
    const portGlowM = new StandardMaterial("exPortGlow", scene); portGlowM.disableLighting = true; portGlowM.diffuseColor = Color3.Black(); portGlowM.emissiveColor = Color3.FromHexString("#ff7a2a"); portGlowM.alpha = 0;
    const portGlow = MeshBuilder.CreatePlane("exPortGlowPlane", { width: 2.6, height: 1 }, scene); portGlow.rotation.y = -Math.PI / 2; portGlow.material = portGlowM; portGlow.isPickable = false; portGlow.metadata = { noShadow: true, noOcclude: true };
    // 오일 펌프(자동 급유): 크랭크축에서 돌아가는 작은 펌프가 오일 탱크의 2행정 오일을 흡기관에 조금씩 넣는다
    const oilTank = MeshBuilder.CreateBox("oilTank", { width: 4, height: 5, depth: 3 }, scene); oilTank.position.set(-16, 12, 4); oilTank.material = M.mat("oilTankMat", { color: "#e9ecef", alpha: 0.55, spec: 0.4 }); oilTank.metadata = { noShadow: true, noOcclude: true };
    const oilIn = MeshBuilder.CreateBox("oilTankOil", { width: 3.6, height: 3.2, depth: 2.6 }, scene); oilIn.position.set(-16, 11.0, 4); oilIn.material = M.mat("oil2tMat", { color: "#3fa84a", alpha: 0.75 });
    const oilPump = MeshBuilder.CreateCylinder("oilPump2t", { height: 2.2, diameter: 2.6, tessellation: 20 }, scene); oilPump.rotation.x = Math.PI / 2; oilPump.position.set(-6.5, -6, -6); oilPump.material = M.alu;
    const oilPath = spline([V3(-16, 9.4, 4), V3(-14, 4, 3), V3(-9, -3, -3), V3(-6.5, -6, -5), V3(-8, -1, -3), V3(-11.6, 1.0, 1.0), V3(-11.6, 1.6, 0.4)], 8);
    pipe(scene, "oilLine2t", oilPath, 0.16, M.mat("oilLineMat", { color: "#b9e3b9", alpha: 0.7 }));
    const oilF = new Flow(scene, "oilDrops2t", oilPath, { count: 18, size: 0.28, color: "#3fdc5a", spread: 0 });
    info(oilTank, "2행정 오일 탱크 (자동 급유)", "휘발유에 오일을 미리 섞는 대신, 따로 담아 둔 2행정 오일을 펌프가 흡기관에 조금씩 넣는다(오일 : 연료 ≈ 1 : 50 ~ 1 : 100). 크랭크실을 지나는 혼합기 속 오일 안개가 베어링과 실린더 벽을 적신다.");
    info(oilPump, "오일 펌프", "크랭크축(또는 기어)으로 돌아가는 작은 플런저 펌프. 회전수와 스로틀 열림에 맞춰 오일 양을 늘린다.");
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
    const bowl = MeshBuilder.CreateCylinder("floatBowl", { height: 2.2, diameter: 3.2, tessellation: 24 }, scene); bowl.position.set(-15, -1.6, 0); bowl.material = M.mat("bowlGlass", { color: "#c9cfd4", alpha: 0.45, spec: 0.6 }); bowl.metadata = { noShadow: true, noOcclude: true };
    // 기화기 속: 벤투리 목 · 메인 제트 · 바늘 · 뜨개
    const venturi = MeshBuilder.CreateTorus("venturi", { diameter: 2.2, thickness: 0.7, tessellation: 32 }, scene); venturi.rotation.z = Math.PI / 2; venturi.position.set(-15, 1.5, 0); venturi.material = M.alu;
    const jet = MeshBuilder.CreateCylinder("mainJet", { height: 2.6, diameter: 0.35, tessellation: 12 }, scene); jet.position.set(-15, -0.2, 0); jet.material = M.brass;
    const jetNeedle = MeshBuilder.CreateCylinder("jetNeedle", { height: 2.6, diameterTop: 0.22, diameterBottom: 0.04, tessellation: 10 }, scene); jetNeedle.parent = slide; jetNeedle.position.y = -2.4; jetNeedle.material = M.steel;
    const floatM = MeshBuilder.CreateBox("carbFloat", { width: 2.2, height: 0.7, depth: 1.6 }, scene); floatM.position.set(-15, -1.7, 0); floatM.material = M.mat("floatMat", { color: "#3a3f45", spec: 0.3 });
    info(venturi, "벤투리 (기화기의 좁은 목)", "공기 길이 좁아지는 곳. 같은 양의 공기가 빨리 지나가야 하므로 속도가 빨라지고 압력이 낮아진다(베르누이 원리) — 그 낮은 압력이 연료를 빨아올린다.");
    info(jet, "메인 제트", "뜨개 통의 연료가 빨려 올라오는 작은 구멍의 관. 구멍 크기(번호)가 최대 연료량을 정한다.");
    info(jetNeedle, "제트 니들", "스로틀 슬라이드와 함께 오르내리는 가는 바늘. 끝이 가늘어서, 슬라이드가 올라갈수록 제트 구멍이 넓어져 연료가 더 나온다.");
    info(floatM, "뜨개 (플로트)", "연료 높이에 따라 뜨고 가라앉으며 바늘 밸브를 여닫아 뜨개 통의 연료 높이를 일정하게 지킨다.");
    const fuelMist = new Flow(scene, "carbMist", [V3(-15, 0.9, 0), V3(-15, 1.5, 0), V3(-12, 1.4, 0), V3(-9.4, 1.2, 0)], { count: 26, size: 0.2, color: "#ffe08a", spread: 0.6 });
    // 킥 레버 (앞쪽): 밟으면 아래로 돌며 킥 기어가 크랭크를 돌린다
    const kick = new TransformNode("kickN", scene); kick.position.set(7, -4.5, -7.2);
    const kArm = MeshBuilder.CreateBox("kickArm", { width: 9, height: 0.9, depth: 0.9 }, scene); kArm.position.x = 4.5; kArm.parent = kick; kArm.material = M.mat("kickMat", { color: "#2b2f35", metal: true });
    const kPeg = MeshBuilder.CreateCylinder("kickPeg", { height: 2.4, diameter: 1.0, tessellation: 16 }, scene); kPeg.rotation.x = Math.PI / 2; kPeg.position.set(9, 0, -1); kPeg.parent = kick; kPeg.material = M.rubber;
    const kHub = MeshBuilder.CreateCylinder("kickHub", { height: 1.4, diameter: 2.4, tessellation: 24 }, scene); kHub.rotation.x = Math.PI / 2; kHub.parent = kick; kHub.material = M.steel;
    info(kArm, "킥 레버", "발로 밟아 내리면 킥 축의 톱니가 크랭크축 쪽 기어를 돌려 엔진을 돌린다. 놓으면 용수철이 레버를 원래 자리로 되돌린다.");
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
    // ── 주 소기 포트 (뒤쪽) — 앞쪽에도 하나 있다(잘라 낸 쪽) ──
    const tr2Path = spline([V3(0, 5.4, 3.2), V3(0, 7, R + 2.2), V3(0, yB - 0.5, R + 2.2), V3(0, (yB + yT) / 2, R + 0.9), V3(-0.8, (yB + yT) / 2 + 0.6, R - 0.6)], 10);
    const tr2Pipe = pipe(scene, "transferMain", tr2Path, 1.0, M.mat("trGlass", {}), false); tr2Pipe.metadata = { noShadow: true, noOcclude: true };
    info(tr2Pipe, "주 소기 포트 (뒤)", "배기 포트 양옆에 하나씩 있는 주 소기 통로 가운데 뒤쪽 것(앞쪽 것은 잘라 낸 쪽에 있다). 혼합기를 배기 포트 맞은편 벽으로 비스듬히 뿜어 올려, 부스트 포트의 흐름과 함께 고리 모양으로 돌며 탄 가스를 밀어낸다(슈뉘를레 루프 소기).");
    const loop2 = [V3(-0.8, (yB + yT) / 2 + 1.0, R - 1.0), V3(-R + 1.4, D - 2, 1.6), V3(-1, D + 0.2, 0.6), V3(1.8, D + 0.1, 0), V3(R - 1.2, D - 2.6, 0), V3(R - 0.8, (yB + yE) / 2 + 0.6, 0)];
    const tr2F = new Flow(scene, "tr2tMain", [...tr2Path, ...spline(loop2, 8)], { count: 60, size: 0.36, color: "#7fd8ff", spread: 0.8 });
    // ── 원판형 크랭크 · 바늘 베어링 ──
    const stuffM = M.mat("stufferMat", { color: "#8c959e", metal: true });
    for (const z of [-1.75, 1.75]) {
      const d = MeshBuilder.CreateCylinder("stufferDisc", { height: 1.0, diameter: 11.4, tessellation: 48 }, scene); d.rotation.x = Math.PI / 2; d.position.z = z; d.parent = crank.node; d.material = stuffM;
      info(d, "원판형 크랭크 (스터퍼)", "2행정 크랭크는 꽉 찬 원판 모양이다. 크랭크실의 빈 부피를 줄여야 피스톤이 내려갈 때 혼합기가 더 세게 눌려(1차 압축비↑) 소기 포트로 힘차게 솟아오른다.");
    }
    const needle = MeshBuilder.CreateCylinder("needleRoller", { height: 1.9, diameter: 0.38, tessellation: 8 }, scene); needle.rotation.x = Math.PI / 2; needle.bakeCurrentTransformIntoVertices(); needle.parent = pr.rod; needle.material = M.steel;
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; needle.thinInstanceAdd(Matrix.Translation(2.55 * Math.cos(a), 2.55 * Math.sin(a), 0)); }
    info(needle, "바늘 롤러 베어링", "2행정은 오일 팬이 없어 오일을 뿌려 줄 수 없으므로, 미끄럼 베어링 대신 가는 바늘 모양 롤러가 굴러가는 베어링을 쓴다. 혼합기 속 오일 안개만으로도 윤활된다.");
    // ── 파워 밸브 ──
    const pvBlade = MeshBuilder.CreateBox("powerValve", { width: 0.5, height: 2.6, depth: 2.6 }, scene); pvBlade.material = M.mat("pvMat", { color: "#d4b13c", metal: true });
    const pvServo = MeshBuilder.CreateBox("pvServo", { width: 2.6, height: 1.8, depth: 2.2 }, scene); pvServo.position.set(R + 2.6, yE + 3.6, 2.8); pvServo.material = M.black;
    pipe(scene, "pvCable", spline([V3(R + 2.6, yE + 3.6, 1.6), V3(R + 1.6, yE + 2.8, 0.5), V3(R + 0.6, yE + 1.8, 0)], 6), 0.12, M.darkSteel);
    info(pvBlade, "파워 밸브 (배기 포트 높이 조절)", "배기 포트 위쪽에 들어가는 칼날 모양 밸브. 낮은 회전에서는 내려와 포트를 낮춰(배기 포트가 늦게 열림) 폭발 행정을 길게 쓰고 혼합기가 덜 새게 하며, 높은 회전에서는 올라가 포트를 높여 탄 가스가 일찍 충분히 빠지게 한다.");
    info(pvServo, "파워 밸브 서보 모터", "CDI 가 회전수를 보고 전동기를 돌려 줄로 파워 밸브를 오르내린다.");
    // ── 팽창실 압력파 고리 ──
    const waveRing = (name: string, col: string) => { const r = MeshBuilder.CreateTorus(name, { diameter: 2, thickness: 0.16, tessellation: 40 }, scene); r.material = M.mat(name + "M", { color: col, unlit: true }); r.isPickable = false; r.metadata = { noShadow: true, noOcclude: true }; return r; };
    const wOut = waveRing("waveOut", "#ffb347"), wBack = waveRing("waveBack", "#ff7a3a"), wSuck = waveRing("waveSuck", "#58b6ff");
    const placeRing = (r: Mesh, u: number) => {
      const n = exPath.length - 1, i = clamp(Math.round(u * n), 1, n - 1), p0 = exPath[i - 1], p1 = exPath[i + 1];
      const dir = p1.subtract(p0).normalize(), rr = rAt(i / n) * 1.02;
      r.position.copyFrom(exPath[i]); r.scaling.set(rr, 1, rr);
      r.rotationQuaternion = Quaternion.FromUnitVectorsToRef(new Vector3(0, 1, 0), dir, r.rotationQuaternion ?? new Quaternion());
    };
    // ── 실린더 · 크랭크실 속 알갱이 ──
    const mkDots = (name: string, n: number) => {
      const m = MeshBuilder.CreateSphere(name, { diameter: 0.34, segments: 6 }, scene), mt = new StandardMaterial(name + "M", scene);
      mt.disableLighting = true; mt.diffuseColor = Color3.Black(); mt.emissiveColor = Color3.White(); m.material = mt; m.isPickable = false; m.alwaysSelectAsActiveMesh = true; m.metadata = { noShadow: true, noOcclude: true };
      ctx.glow.addExcludedMesh(m);
      const buf = new Float32Array(16 * n), col = new Float32Array(4 * n);
      for (let i = 0; i < n; i++) { buf[i * 16 + 15] = 1; col[i * 4 + 3] = 1; }
      m.thinInstanceSetBuffer("matrix", buf, 16, false); m.thinInstanceSetBuffer("color", col, 4, false);
      return { m, buf, col };
    };
    const cylD = mkDots("mol2t", 170), ccD = mkDots("ccMol", 120);
    const cylP = [...Array(170).keys()].map((i) => ({ r: Math.sqrt(Math.random()) * 0.95, a: Math.random() * TAU, z: Math.random() * 2 - 1, fuel: i % 5 === 0, water: Math.random() < 0.53, seed: Math.random() }));
    const ccP = [...Array(120).keys()].map((i) => ({ x: (Math.random() * 2 - 1) * 8, y: -8 + Math.random() * 13.4, z: (Math.random() * 2 - 1) * 4.4, fuel: i % 5 === 0, seed: Math.random(), ph: Math.random() * TAU }));
    const MC = (h: string) => Color3.FromHexString(h);
    const AIR = MC("#2f8cff"), FUEL = MC("#ffc400"), CO2 = MC("#6f7882"), H2O = MC("#f2fbff"), HOT = MC("#ff6a10");
    let ccMax = 1, ccKey = "";
    const cumOf = (p: Vector3[]) => { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Vector3.Distance(p[i - 1], p[i])); return c; };
    const pathAt = (path: Vector3[], cum: number[], u: number, out: Vector3) => { const d = clamp(u, 0, 1) * cum[cum.length - 1]; let j = 1; while (j < cum.length - 1 && cum[j] < d) j++; return Vector3.LerpToRef(path[j - 1], path[j], (d - cum[j - 1]) / Math.max(1e-6, cum[j] - cum[j - 1]), out); };
    const exCum = cumOf(exPath), trCum = cumOf(trPath), tr2Cum = cumOf(tr2Path);
    const exGap = V3(R - 0.2, (yB + yE) / 2 + 0.4, 0), cyl = new Vector3(), tmpV = new Vector3();
    const updateMol = (dt: number, t: number, cyc: Cycle2, rate: number, clock: number) => {
      const bot = crownY(t), top = D + 0.8, h = Math.max(0.3, top - bot);
      const comb = t >= 300 || t < cyc.epo, xb = at(cyc.xb, t);
      const flameR = xb > 0.002 && xb < 0.999 ? Math.min(GEO.bore, 0.6 + (GEO.bore / 2) * 1.6 * Math.cbrt(xb)) : xb >= 0.999 ? 99 : 0;
      const TP = PORT.tpo, TC = PORT.tpc, EP = cyc.epo, EC = cyc.epc, TR = 30;
      cylP.forEach((q, i) => {
        q.a -= 1.5 * rate * dt * (0.7 + 0.6 * q.seed);
        const Rr = R - 0.35, px = Rr * q.r * Math.cos(q.a), py = clamp(bot + h * (0.5 + 0.46 * q.r * Math.sin(q.a)), bot + 0.15, top - 0.1);
        const zz = Rr * q.z * Math.sqrt(Math.max(0, 1 - (q.r * Math.cos(q.a)) ** 2)) * 0.95;
        cyl.set(px, py, zz);
        const dPlug = Math.hypot(px, top - py, zz);
        // 이 알갱이의 시각표: 빠져나가는 때(블로다운 절반 → 나머지는 소기에 밀려) · 새로 들어오는 때
        const residual = q.seed > cyc.trapped + 0.08;              // 끝내 빠지지 못한 탄 가스
        const tOut = q.seed < 0.5 ? EP + (q.seed / 0.5) * (TP - EP + 6) : TP + ((q.seed - 0.5) / 0.5) * (EC - 20 - TP);
        const tIn = Math.max(tOut + TR + 4, TP + (i / cylP.length) * (TC - TP));
        let sc = 1, burnt: boolean, heat = 0;
        const pos = tmpV;
        const out = !residual && t >= tOut && t < tOut + TR, gone = !residual && t >= tOut + TR && t < tIn - TR, coming = !residual && t >= tIn - TR && t < tIn;
        if (out) {                                                          // 실린더 → 배기 포트 → 팽창실
          const u = (t - tOut) / TR;
          if (u < 0.3) Vector3.LerpToRef(cyl, exGap, u / 0.3, pos); else pathAt(exPath, exCum, ((u - 0.3) / 0.7) * 0.55, pos);
          burnt = true; heat = 0.35 * (1 - u) + (t < TP ? 0.4 : 0);
        } else if (gone) { pos.copyFrom(cyl); sc = 0; burnt = false; }
        else if (coming) {                                                  // 소기 통로 → 소기 포트 → 실린더
          const u = 1 - (tIn - t) / TR, path = i % 2 ? trPath : tr2Path, cum = i % 2 ? trCum : tr2Cum;
          if (u < 0.65) pathAt(path, cum, 0.45 + (u / 0.65) * 0.55, pos); else Vector3.LerpToRef(path[path.length - 1], cyl, (u - 0.65) / 0.35, pos);
          burnt = false;
        } else {
          pos.copyFrom(cyl);
          const freshNow = !residual && (t >= tIn || t < EP);
          burnt = !freshNow;
          const comb2 = (t >= 330 || t < EP) && (dPlug < flameR || xb > 0.985) && xb > 0.002;
          if (freshNow && comb2) burnt = true;
          if (burnt) heat = comb ? (t < EP ? Math.max(0.1, 1 - t / EP) : 1) : 0.03;
        }
        const o = i * 16, c = i * 4;
        const k = burnt ? Color3.Lerp(q.water ? H2O : CO2, HOT, heat) : q.fuel ? FUEL : AIR;
        if (q.fuel && !burnt) sc *= 0.8;
        cylD.buf[o] = cylD.buf[o + 5] = cylD.buf[o + 10] = sc;
        cylD.buf[o + 12] = pos.x; cylD.buf[o + 13] = pos.y; cylD.buf[o + 14] = pos.z;
        cylD.col[c] = k.r; cylD.col[c + 1] = k.g; cylD.col[c + 2] = k.b;
      });
      cylD.m.thinInstanceBufferUpdated("matrix"); cylD.m.thinInstanceBufferUpdated("color");
      // 크랭크실: 들어 있는 혼합기 양(압력 × 부피)만큼 알갱이를 보인다
      if (ccKey !== st.key) { ccKey = st.key; ccMax = 0; for (let i = 0; i < 360; i++) ccMax = Math.max(ccMax, cyc.pcc[i] * ccVolume(i)); }
      const m = (at(cyc.pcc, t) * ccVolume(t)) / ccMax, nVis = Math.round(ccP.length * clamp(m, 0, 1));
      ccP.forEach((q, i) => {
        const o = i * 16, c = i * 4, on = i < nVis ? 1 : 0;
        ccD.buf[o] = ccD.buf[o + 5] = ccD.buf[o + 10] = on;
        ccD.buf[o + 12] = q.x + 0.5 * Math.sin(clock * 2 + q.ph); ccD.buf[o + 13] = q.y + 0.5 * Math.cos(clock * 1.6 + q.ph); ccD.buf[o + 14] = q.z;
        const k = q.fuel ? FUEL : AIR; ccD.col[c] = k.r; ccD.col[c + 1] = k.g; ccD.col[c + 2] = k.b;
      });
      ccD.m.thinInstanceBufferUpdated("matrix"); ccD.m.thinInstanceBufferUpdated("color");
    };
    const helpers = [fuelMist.mesh, inF.mesh, trF.mesh, tr2F.mesh, exF.mesh, scF.mesh, smoke.mesh, ignPulse.mesh, ccGas, gas, flame, ...aP.meshes, wOut, wBack, wSuck, cylD.m, ccD.m, oilF.mesh, portGlow];
    // 이름표
    ctx.label("배기 포트", V3(R + 1.2, yE + 0.6, -0.6), { cls: "hot", ...MD });
    ctx.label("부스트 포트", V3(-R - 1.2, yT + 0.6, -0.6), { cls: "cool", ...MD });
    ctx.label("주 소기 포트 (뒤)", V3(0, yT + 1.2, R + 2.4), { cls: "cool", ...MD });
    ctx.label("파워 밸브", V3(R + 2.6, yE + 4.8, 2.8), { cls: "val", ...MD });
    ctx.label("원판형 크랭크", V3(-4, -4.6, -2.4), MD);
    ctx.label("오일 탱크 · 펌프", V3(-16, 15.4, 4), MD);
    ctx.label("킥 레버", V3(13, -3.4, -8.4), MD);
    ctx.label("벤투리 · 메인 제트", V3(-15, -3.6, -1.8), MD);
    const tKick = ctx.label("", V3(4, 6.5, -6), { cls: "hot", maxDist: 160 });
    const tBlow2 = ctx.label("블로다운: 배기 포트가 열리자 탄 가스가 확 빠져나감", V3(R + 4, (yB + yE) / 2 + 3, -1.4), { cls: "hot", maxDist: 120 });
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

    const st = { th: 300, cyc: null as Cycle2 | null, key: "", pure: false, last: 300, blow: 0, run: "run" as "off" | "kick" | "run", spd: 1, kickT: 0, fired: 0, adv: 18, epo: 98, clock: 0, curveKey: "", curve: [] as { rpm: number; kW: number; Nm: number }[] };
    const epoFor = (rpm: number) => { const m = String(ctx.val("pv")); return m === "open" ? EPO_OPEN : m === "closed" ? EPO_CLOSED : EPO_CLOSED + (EPO_OPEN - EPO_CLOSED) * clamp((rpm - 5500) / 2500, 0, 1); };
    const recompute = () => {
      const ep = Math.round(st.epo);
      const rpmA = ctx.num("rpm");
      if (ctx.val("autoAdv")) { const a = Math.round(rpmA < 1500 ? 8 : rpmA < 6000 ? 8 + (20 * (rpmA - 1500)) / 4500 : 28 - (10 * Math.min(1, (rpmA - 6000) / 4000))); if (a !== ctx.num("adv")) ctx.set("adv", a); }
      const k = `${rpmA}|${ctx.num("throttle")}|${ctx.num("adv")}|${ep}`;
      if (k !== st.key || !st.cyc) { st.key = k; st.cyc = computeCycle2({ rpm: rpmA, throttle: ctx.num("throttle") / 100, advance: ctx.num("adv"), epo: ep }); }
      return st.cyc;
    };
    const at = (a: Float32Array, t: number) => { const i = Math.floor(wrap(t, 360)), u = wrap(t, 360) - i; return lerp(a[i % 360], a[(i + 1) % 360], u); };
    const stage = (t: number) => { const c = st.cyc; const e = c ? c.epo : PORT.epo; return t < e ? 0 : t < 360 - e ? 1 : 2; };
    const C = (h: string) => Color3.FromHexString(h);
    const cMix = C("#3f9cff"), cHot = C("#5fe0c0"), cBurn = C("#ff7a1f"), cEx = C("#8a7f74");
    let flowsOn = true;
    const setFlows = (on: boolean) => { flowsOn = on; for (const m of [inF.mesh, trF.mesh, tr2F.mesh, exF.mesh, scF.mesh, smoke.mesh, wOut, wBack, wSuck]) m.setEnabled(on); };

    return {
      defaultCam: "front",
      graphNote: "파랑 띠: 소기 포트 열림, 주황 띠: 배기 포트 열림, 초록 띠: 리드 밸브 열림. 굵은 선: 실린더 압력, 가는 선: 크랭크실 압력.",
      cams: {
        front: { label: "앞에서 (단면)", target: [0, 8, 0], alpha: -Math.PI / 2, beta: 1.5, radius: 92 },
        kick: { label: "킥 시동", target: [6, -2, -6], alpha: -Math.PI / 2 + 0.35, beta: 1.3, radius: 40 },
        carb: { label: "기화기 속", target: [-14, 0.5, 0], alpha: -Math.PI / 2 - 0.15, beta: 1.4, radius: 16 },
        ports: { label: "포트 가까이", target: [0, 15, 0], alpha: -Math.PI / 2 - 0.08, beta: 1.45, radius: 32 },
        scav: { label: "소기 포트 셋", target: [0, 14, 1], alpha: -Math.PI / 2 - 0.9, beta: 1.2, radius: 34 },
        valve: { label: "파워 밸브", target: [R + 1, 16, 0], alpha: -Math.PI / 2 + 0.5, beta: 1.3, radius: 22 },
        crankcase: { label: "크랭크실 · 리드 밸브", target: [-7, 1, 0], alpha: -Math.PI / 2 - 0.1, beta: 1.45, radius: 40 },
        pipe: { label: "팽창실", target: [12, -4, 0], alpha: -Math.PI / 2 + 0.25, beta: 1.35, radius: 70 },
        magneto: { label: "마그네토 (뒤)", target: [0, 0, 10], alpha: Math.PI / 2 + 0.35, beta: 1.35, radius: 42 },
        side: { label: "비스듬히", target: [0, 8, 0], alpha: -Math.PI / 2 - 0.8, beta: 1.15, radius: 95 },
      },
      setPure(on) { st.pure = on; for (const m of helpers) m.setEnabled(!on); tBlow2.hidden = on; tKick.hidden = on || st.run === "run"; if (!on) setFlows(!!ctx.val("showFlow")); },
      action(a) {
        if (a !== "kick") return;
        if (st.run === "off") { st.run = "kick"; st.kickT = 0; st.fired = 0; } else st.run = "off";
      },
      update(dt, dtReal) {
        const cyc = recompute();
        const sec = cycleSeconds(ctx) / 2;           // 2행정은 한 바퀴가 한 사이클
        // 킥 시동: 꺼짐 → 킥(레버가 내려가며 크랭크를 돌림) → 첫 폭발 → 운전
        const firing = st.run === "run" || (st.run === "kick" && st.kickT > 0.7);
        if (st.run === "off") st.spd = Math.max(0, st.spd - dtReal * 0.7);
        else if (st.run === "kick") {
          st.kickT += dtReal;
          st.spd += ((st.kickT < 0.7 ? 0.35 : 0.6 + 0.4 * clamp((st.kickT - 0.7) / 1.0, 0, 1)) - st.spd) * Math.min(1, dtReal * 4);
          if (st.kickT > 1.9) st.run = "run";
        } else st.spd += (1 - st.spd) * Math.min(1, dtReal * 2);
        const kk = st.run === "kick" ? (st.kickT < 0.55 ? st.kickT / 0.55 : Math.max(0, 1 - (st.kickT - 0.55) / 0.5)) : 0;
        kick.rotation.z = -1.15 * kk;
        tKick.hidden = st.pure || st.run === "run";
        tKick.set(st.run === "off" ? (st.spd > 0.02 ? "엔진 꺼지는 중 — 점화 멈춤" : "엔진 꺼짐 — '🦵 킥 걸기' 단추를 누르세요") : st.kickT < 0.7 ? "킥! 레버를 밟아 크랭크를 돌림 — 마그네토가 전기를 만들기 시작" : "첫 폭발! 엔진이 스스로 돈다");
        st.last = st.th;
        st.th = wrap(st.th + (360 / sec) * dt * st.spd, 360);
        const t = st.th;
        crank.set(t); pr.set(t);
        // 폭발음: 상사점 뒤 8° 를 지날 때
        if (dt > 0 && firing && st.spd > 0.05 && crossed(st.last, t, 8, 360)) { ctx.audio.fire("2t", clamp(cyc.pmax / 45, 0.2, 1) * (0.5 + 0.5 * ctx.num("throttle") / 100), 0); st.fired++; }
        // 점화 · 마그네토
        const sp = wrap(t - cyc.spark, 360); plug.set(firing && sp < 6 ? 1 - sp / 6 : 0);
        const magA = wrap(t, 180); coilM.emissiveColor.set(magA < 25 ? 0.9 * (1 - magA / 25) : 0, magA < 25 ? 0.35 * (1 - magA / 25) : 0, 0);
        // 리드 밸브 · 기화기 슬라이드
        const reed = at(cyc.reed, t);
        petals[0].rotation.z = 0.5 * reed; petals[1].rotation.z = -0.5 * reed;
        const thr = ctx.num("throttle") / 100; slide.position.set(-15, 1.5 + 1.6 * thr, 0);
        const xb = firing ? at(cyc.xb, t) : 0, T = firing ? at(cyc.T, t) : 330, p = firing ? at(cyc.p, t) : Math.min(at(cyc.p, t), 12);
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
          const tro = portOpen(t, PORT.tpo), exo = portOpen(t, cyc.epo);
          trF.density = clamp(tro * 1.6, 0, 1); trF.update(dt, 0.05 + 0.5 * tro * k);
          tr2F.density = clamp(tro * 1.6, 0, 1); tr2F.update(dt, 0.05 + 0.5 * tro * k);
          // 압력파: 배기 포트가 열린 때(EPO)부터의 각을 되돌아오는 데 걸리는 각(waveDeg)으로 나눈 비율
          const f = (t - cyc.epo) / cyc.waveDeg, U = 0.68;
          wOut.setEnabled(f > 0 && f < 0.5); if (f > 0 && f < 0.5) placeRing(wOut, U * 2 * f);
          wBack.setEnabled(f >= 0.5 && f < 1.05); if (f >= 0.5 && f < 1.05) placeRing(wBack, Math.max(0.01, U * (2 - 2 * f)));
          wSuck.setEnabled(f > 0.18 && f < 0.37); if (f > 0.18 && f < 0.37) placeRing(wSuck, 0.25 * (0.37 - f) / 0.19);
          exF.density = clamp(exo * 1.4, 0, 1); exF.update(dt, 0.05 + (0.35 + (t < cyc.epo + 30 ? 0.6 : 0)) * exo * k);
          scF.density = clamp(tro * exo * 3 * cyc.shortCircuit * 3, 0, 1); scF.update(dt, 0.1 + 0.6 * tro * k);
          const mix = Number(ctx.val("oilMix")); smoke.density = clamp(thr * 0.8 * (50 / mix) * (firing ? 1 : 0.1), 0.05, 1); smoke.update(dt, 0.12);
          fuelMist.density = clamp(reed * 1.4 * (0.3 + thr), 0, 1); fuelMist.update(dt, 0.25 + 0.5 * reed);
        }
        const spk = wrap(t - cyc.spark, 360); ignPulse.density = spk > 345 || spk < 1 ? 1 : 0; ignPulse.update(dt, 2.5);
        // 힘 화살표
        const fOn = !!ctx.val("showForce"); aP.node.setEnabled(fOn);
        if (fOn) { const F = Math.max(0, (p - 1) * 1e5 * GEO.area * 1e-4), L = Math.min(14, F / 2600); aP.set(V3(0, bot + 0.4 + L, -R - 0.6), V3(0, -L, 0)); }
        // 배기 포트 섬광 · 팽창실 열 · 오일 방울
        if (dt > 0 && crossed(st.last, t, cyc.epo, 360)) st.blow = 1;
        st.blow = Math.max(0, st.blow - dtReal * 1.6);
        const exo2 = portOpen(t, cyc.epo);
        blowLight.intensity = st.pure ? 0 : 3.5 * st.blow;
        const yTop = crownY(cyc.epo), yBot = Math.max(crownY(t), yB);
        portGlow.position.set(R - 0.05, (yTop + yBot) / 2, 0); portGlow.scaling.y = Math.max(0.01, yTop - yBot);
        portGlowM.alpha = st.pure ? 0 : clamp(exo2 * 1.5, 0, 0.75) * (0.4 + 0.6 * clamp(at(cyc.T, t) / 1400, 0, 1));
        tBlow2.hidden = st.pure || !(t > cyc.epo && t < cyc.epo + 30);
        const loadH = clamp((ctx.num("throttle") / 100) * (ctx.num("rpm") / 9000), 0, 1);
        chamberM.emissiveColor.set(0.45 * loadH + 0.5 * st.blow, 0.12 * loadH + 0.2 * st.blow, 0.02);
        if (!st.pure) { oilF.density = clamp(0.2 + ctx.num("throttle") / 100, 0, 1); oilF.update(dt, 0.05 + 0.1 * (ctx.num("rpm") / 6000)); }
        // 파워 밸브 · 알갱이
        st.epo += (epoFor(ctx.num("rpm")) - st.epo) * Math.min(1, dtReal * 3);
        pvBlade.position.set(R + 0.3, crownY(st.epo) + 1.3, 0);
        st.clock += dt;
        const molOn = !!ctx.val("showMol"); cylD.m.setEnabled(molOn); ccD.m.setEnabled(molOn);
        if (molOn) { updateMol(dt, t, cyc, Math.min(4, 9 / (sec * 2)), st.clock); gm.alpha = 0.16; } else gm.alpha = 0.3;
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
          ["배기 포트 · 소기 포트", `${portOpen(t, cyc.epo) > 0 ? pct(portOpen(t, cyc.epo)) + " 열림" : "닫힘"} · ${portOpen(t, PORT.tpo) > 0 ? pct(portOpen(t, PORT.tpo)) + " 열림" : "닫힘"}`],
          ["리드 밸브 (흡기)", at(cyc.reed, t) > 0.05 ? "열림 — 크랭크실로 흡입" : "닫힘"],
          ["실린더 압력 · 크랭크실 압력", `${p.toFixed(1)} · ${pc.toFixed(2)} bar`, p > 25 ? "hot" : ""],
          ["기체 온도", `${(T - 273).toFixed(0)} °C`, T > 1200 ? "hot" : ""],
          ["최고 압력", `${cyc.pmax.toFixed(0)} bar (상사점 뒤 ${cyc.phiPmax.toFixed(0)}°)`, cyc.knock ? "bad" : ""],
          ["한 바퀴의 일 (P-V 고리)", `${cyc.W.toFixed(0)} J`],
          ["토크 · 출력", `${torque.toFixed(0)} N·m · ${kW.toFixed(1)} kW`, "good"],
          ["새 혼합기 손실 (단락)", pct(cyc.shortCircuit), "warn"],
          ["파워 밸브", `${cyc.epo <= EPO_OPEN + 1 ? "열림 (높은 포트)" : cyc.epo >= EPO_CLOSED - 1 ? "닫힘 (낮은 포트)" : "움직이는 중"} — 배기 포트가 상사점 뒤 ${cyc.epo}° 에 열림`, "val"],
          ["팽창실 공명 회전수", `${Math.round(cyc.tuned / 100) * 100} rpm${cyc.tune > 0.6 ? " — 지금 파워 밴드!" : ""}`, cyc.tune > 0.6 ? "good" : ""],
          ["되돌아온 압력파", (() => { const d = cyc.epc - (cyc.epo + cyc.waveDeg); return d > 10 ? `배기 포트가 닫히기 ${d.toFixed(0)}° 전에 도착 (너무 이름 — 회전을 올리면 맞아짐)` : d < -10 ? `배기 포트가 닫힌 뒤 ${(-d).toFixed(0)}° 에 도착 (늦음)` : "배기 포트가 닫히기 직전 도착 — 혼합기를 되밀어 넣음"; })(), cyc.tune > 0.6 ? "good" : "warn"],
          ["열효율 (일 ÷ 공급한 연료)", pct(cyc.eta), "good"],
          ["유효 압축비 (배기 포트 닫힌 뒤)", `${CR2.toFixed(1)} : 1`],
          ["실제 1초 폭발 횟수", `${(rpm / 60).toFixed(0)} 번 (4행정의 2배)`],
          ["엔진 상태", st.run === "off" ? "꺼짐" : st.run === "kick" ? `킥 시동 중 (폭발 ${st.fired} 번)` : "운전 중", st.run === "run" ? "good" : "warn"],
          ["점화 시기", `상사점 전 ${ctx.num("adv")}°${ctx.val("autoAdv") ? " (CDI 자동 진각)" : ""}`],
          ["연료 : 오일", (() => { const m = Number(ctx.val("oilMix")); return m <= 25 ? "25 : 1 — 윤활 넉넉, 흰 연기 많음" : m >= 100 ? "100 : 1 — 연기 적지만 소착(긁힘) 위험" : "50 : 1 — 보통"; })(), Number(ctx.val("oilMix")) >= 100 ? "warn" : ""],
          ["노킹", cyc.knock ? "위험" : "없음", cyc.knock ? "bad" : "good"],
        ];
      },
      draw(g, w, h) {
        const cyc = recompute(), mode = String(ctx.val("graph"));
        g.clearRect(0, 0, w, h); g.font = "11px system-ui, sans-serif";
        const L = 40, Rr = w - 10, T = 16, B = h - 24;
        if (mode === "map") {
          // 실린더 벽을 배기 포트 맞은편(부스트 포트)에서 잘라 펼친 그림. 가로: 둘레 각, 세로: 높이
          const top = D, bot = yB - 1.2, X = (deg: number) => L + (deg / 360) * (Rr - L), Y = (y: number) => T + ((top - y) / (top - bot)) * (B - T);
          g.fillStyle = "rgba(200,210,220,.14)"; g.fillRect(L, T, Rr - L, B - T);
          const win = (c: number, w: number, yt: number, col: string, txt: string) => {
            g.fillStyle = col; g.fillRect(X(c - w / 2), Y(yt), X(c + w / 2) - X(c - w / 2), Y(bot + 0.2) - Y(yt));
            g.fillStyle = "#e6f6ff"; g.textAlign = "center"; g.fillText(txt, X(c), Y(yt) - 4);
          };
          const yEx = crownY(cyc.epo);
          win(180, 78, yEx, "rgba(255,138,74,.75)", "배기"); win(95, 46, yT, "rgba(63,168,255,.7)", "주 소기"); win(265, 46, yT, "rgba(63,168,255,.7)", "주 소기");
          win(0 + 14, 28, yT, "rgba(63,168,255,.55)", "부스트"); win(346, 28, yT, "rgba(63,168,255,.55)", "");
          if (cyc.epo > 93) { g.setLineDash([4, 3]); g.strokeStyle = "#ffd23f"; g.beginPath(); g.moveTo(X(141), Y(crownY(92))); g.lineTo(X(219), Y(crownY(92))); g.stroke(); g.setLineDash([]); g.fillStyle = "#ffd23f"; g.fillText("파워 밸브가 막은 부분", X(180), Y(crownY(92)) - 14); }
          const yc = crownY(st.th);
          g.fillStyle = "rgba(220,226,232,.5)"; g.fillRect(L, Y(yc), Rr - L, B - Y(yc));
          g.fillStyle = "rgba(60,70,80,.9)"; for (const dy of [0.55, 1.05]) g.fillRect(L, Y(yc - dy) - 1, Rr - L, 2);
          g.strokeStyle = "#ffe14a"; g.lineWidth = 2.5; g.beginPath(); g.moveTo(L, Y(yc)); g.lineTo(Rr, Y(yc)); g.stroke();
          g.fillStyle = "#06263f"; g.textAlign = "center"; g.fillText("피스톤 (머리가 포트를 가리거나 열어 준다)", (L + Rr) / 2, Math.min(B - 6, Y(yc) + 16));
          g.fillStyle = "rgba(230,244,255,.8)"; g.textAlign = "left"; g.fillText("실린더 벽을 펼친 그림 (위 = 헤드 쪽)", L + 2, T - 3);
          g.textAlign = "center"; for (const [d, t2] of [[0, "부스트 쪽"], [90, "뒤"], [180, "배기 쪽"], [270, "앞"], [360, "부스트 쪽"]] as [number, string][]) g.fillText(t2, X(d), h - 8);
          return;
        }
        if (mode === "power") {
          const ck = `${ctx.num("throttle")}|${ctx.num("adv")}|${ctx.val("pv")}`;
          if (ck !== st.curveKey) { st.curveKey = ck; st.curve = powerCurve(ctx.num("throttle") / 100, ctx.num("adv"), epoFor, fmep); }
          const cv = st.curve, kMax = Math.max(...cv.map((q) => q.kW)) * 1.15, nMax = Math.max(...cv.map((q) => q.Nm)) * 1.15;
          const X = (r: number) => L + ((r - 2000) / 9000) * (Rr - L - 30);
          g.strokeStyle = "rgba(255,255,255,.22)"; g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(Rr - 30, B); g.lineTo(Rr - 30, T); g.stroke();
          const tuned = (360 - 2 * epoFor(cyc.tuned)) * 520 / (6 * 2 * PIPE_L);
          g.setLineDash([4, 4]); g.strokeStyle = "rgba(93,255,138,.6)"; g.beginPath(); g.moveTo(X(tuned), T); g.lineTo(X(tuned), B); g.stroke(); g.setLineDash([]);
          g.strokeStyle = "#ffb347"; g.lineWidth = 2.4; g.beginPath(); cv.forEach((q, i) => { const y = B - (q.kW / kMax) * (B - T); i ? g.lineTo(X(q.rpm), y) : g.moveTo(X(q.rpm), y); }); g.stroke();
          g.strokeStyle = "#58b6ff"; g.beginPath(); cv.forEach((q, i) => { const y = B - (q.Nm / nMax) * (B - T); i ? g.lineTo(X(q.rpm), y) : g.moveTo(X(q.rpm), y); }); g.stroke();
          g.fillStyle = "#ffe14a"; g.fillRect(X(ctx.num("rpm")) - 1, T, 2, B - T);
          g.fillStyle = "#ffb347"; g.textAlign = "left"; g.fillText(`출력 kW (최대 ${Math.max(...cv.map((q) => q.kW)).toFixed(0)})`, L + 4, T - 3);
          g.fillStyle = "#58b6ff"; g.textAlign = "right"; g.fillText("토크 N·m", Rr - 30, T - 3);
          g.fillStyle = "rgba(93,255,138,.9)"; g.textAlign = "center"; g.fillText("공명", X(tuned), B - 4);
          g.fillStyle = "rgba(230,244,255,.7)"; for (const r of [2000, 4000, 6000, 8000, 10000]) g.fillText(String(r / 1000) + "천", X(r), h - 8);
          g.textAlign = "right"; g.fillText("rpm", Rr, h - 8);
          return;
        }
        if (mode === "wave") {
          const X = (d: number) => L + (d / 360) * (Rr - L), W = cyc.waveDeg, e = cyc.epo;
          const pp = (d: number) => 1 + (d > e && d < e + 80 ? 1.6 * Math.exp(-(d - e) / 14) : 0) - 0.45 * Math.exp(-(((d - (e + 0.36 * W)) / 14) ** 2)) + 0.55 * Math.exp(-(((d - (e + W)) / 12) ** 2));
          const Y = (p: number) => B - ((p - 0.3) / 2.6) * (B - T);
          g.fillStyle = "rgba(255,138,74,.18)"; g.fillRect(X(e), T, X(cyc.epc) - X(e), B - T);
          g.strokeStyle = "rgba(255,255,255,.22)"; g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(Rr, B); g.moveTo(L, Y(1)); g.lineTo(Rr, Y(1)); g.stroke();
          g.strokeStyle = "#ffb347"; g.lineWidth = 2.4; g.beginPath(); for (let d = 0; d <= 360; d += 2) { const y = Y(pp(d)); d ? g.lineTo(X(d), y) : g.moveTo(X(d), y); } g.stroke();
          g.strokeStyle = "#ff6b5a"; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(cyc.epc), T); g.lineTo(X(cyc.epc), B); g.stroke(); g.setLineDash([]);
          g.fillStyle = "#ffe14a"; g.fillRect(X(st.th) - 1, T, 2, B - T);
          g.fillStyle = "rgba(230,244,255,.85)"; g.textAlign = "left"; g.fillText("배기 포트 앞 압력 (bar)", L + 4, T - 3);
          g.textAlign = "center"; g.fillStyle = "#58b6ff"; g.fillText("빨아냄", X(e + 0.36 * W), Y(0.5));
          g.fillStyle = "#ff7a3a"; g.fillText("되밀기", X(Math.min(358, e + W)), Y(1.7)); g.fillStyle = "#ff6b5a"; g.fillText("포트 닫힘", X(cyc.epc), T + 10);
          g.fillStyle = "rgba(230,244,255,.7)"; for (const [d, s2] of [[0, "상사점"], [180, "하사점"], [360, "상사점"]] as [number, string][]) g.fillText(s2, X(d), h - 8);
          return;
        }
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
        band(cyc.epo, cyc.epc, "rgba(255,138,74,.22)", T, B); band(PORT.tpo, PORT.tpc, "rgba(63,168,255,.25)", T, B);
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
