/* 4행정 원리 — 실린더 하나를 앞에서 잘라 본 모형 */
import { Matrix, Mesh, MeshBuilder, PointLight, Quaternion, TransformNode, Vector3 } from "@babylonjs/core";
import { addShell, extrudeY, info, pipe, slabWithBores, spline } from "../core/geom";
import type { Ctx, Model, ModelApi } from "../core/types";
import { TAU, V3, clamp, lerp, rad, wrap } from "../core/util";
import { GEO, STROKE_NAMES, VALVE, computeCycle, crownY, fmep, strokeOf, volume, type Cycle } from "../engine/cycle";
import { Flow, makeArrow, makeCrankshaft, makeGas, makePistonRod, makePort, makeSparkPlug, makeValve } from "../engine/parts";
import { makeMolecules } from "../engine/molecules";
import { Color3, DynamicTexture, StandardMaterial } from "@babylonjs/core";
import { drawEnergyGraph, drawPistonGraph, energyShares } from "./extraGraphs";
import { drawTimingGraph } from "./timingGraph";
import { crossed } from "../core/audio";
import { cycleSeconds, speedControls } from "./common";
import { drawCycleGraph } from "./graph";

export const single: Model = {
  id: "four-stroke",
  name: "4행정 가솔린 기관 (실린더 하나)",
  short: "4행정 원리",
  icon: "🔥",
  sub: "흡입 → 압축 → 폭발(팽창) → 배기. 크랭크축이 두 바퀴 도는 동안 피스톤이 네 번 오르내리며 한 번 폭발한다",
  chain: ["화학 에너지 (연료)", "열에너지 (연소 가스)", "피스톤의 일", "크랭크축의 회전"],
  controls: [
    { id: "rpm", label: "엔진 회전수", min: 800, max: 6500, step: 100, value: 2000, unit: " rpm", hint: "화면은 아주 느리게 보여 준다. 2000 rpm 이면 실제로는 1초에 약 17 번 폭발한다" },
    { id: "throttle", label: "가속 페달 (스로틀 열림)", min: 10, max: 100, step: 1, value: 60, unit: " %", hint: "스로틀 밸브를 열수록 공기를 많이 들이마셔 연료도 많이 넣고, 폭발 압력과 힘(토크)이 커진다" },
    { id: "adv", label: "점화 시기 (상사점 전)", min: 0, max: 45, step: 1, value: 20, unit: "°", hint: "불이 다 번지는 데 시간이 걸려 상사점보다 조금 일찍 불을 붙인다. 너무 이르면 압축 중에 압력이 올라 손해이고 노킹이 생기며, 너무 늦으면 압력이 덜 오른다" },
    ...speedControls(22),
    { id: "afr", label: "공기 : 연료 (공연비)", min: 10, max: 21, step: 0.1, value: 14.7, fmt: (v) => `${v.toFixed(1)} : 1 ${v < 13.8 ? "(진함)" : v > 15.6 ? "(묽음)" : "(이론 공연비)"}`, hint: "공기 14.7 g 에 연료 1 g 이 남김없이 타는 비율. 진하면 산소가 모자라 일부 연료가 타지 않고 검은 연기가 나고, 묽으면 느리게 타다가 너무 묽으면 불이 붙지 않는다(실화)" },
    { id: "graph", type: "select", label: "그래프", value: "pv", options: [["pv", "압력-부피 (P-V) 선도"], ["pt", "크랭크 각에 따른 압력"], ["timing", "밸브 타이밍 · 점화"], ["piston", "피스톤 위치 · 속도"], ["energy", "연료 에너지가 가는 곳"]] },
    { id: "showMol", type: "check", label: "실린더 속 알갱이 (공기 · 연료 · CO₂ · H₂O)", value: true },
    { id: "showForce", type: "check", label: "힘 화살표 (가스 압력 · 로드 · 크랭크)", value: true },
    { type: "button", label: "▶▮ 다음 행정까지 움직이고 멈추기", action: "step" },
    { type: "button", label: "▶ 계속 돌리기", action: "run" },
  ],
  explain: `
    <h3>4행정 사이클</h3>
    <ol>
      <li><b>흡입</b> (피스톤 ↓, 흡기 밸브 열림): 피스톤이 내려가며 실린더 안 압력이 낮아져 공기와 연료가 섞인 <b>혼합기</b>가 빨려 들어온다.</li>
      <li><b>압축</b> (피스톤 ↑, 두 밸브 닫힘): 혼합기를 약 1/10 부피로 누른다(압축비 10.5). 압력은 약 15 ~ 20 기압, 온도는 400 °C 가까이 오른다.</li>
      <li><b>폭발 (팽창)</b> (피스톤 ↓): 상사점 조금 전에 점화 플러그가 불꽃을 튀기면 불꽃이 퍼지며 연소 가스의 온도가 2000 °C 를 넘고 압력이 수십 기압이 되어 피스톤을 세게 밀어낸다. <b>일을 하는 유일한 행정</b>이다.</li>
      <li><b>배기</b> (피스톤 ↑, 배기 밸브 열림): 다 탄 가스를 밀어낸다.</li>
    </ol>
    <p>네 행정 동안 크랭크축은 <b>두 바퀴</b>, 캠축은 <b>한 바퀴</b> 돈다. 무거운 플라이휠이 폭발 행정에서 얻은 회전 운동 에너지로 나머지 세 행정을 이어 준다.</p>
    <h3>실린더 속에서 일어나는 일</h3>
    <p>하늘색 알갱이는 공기(산소·질소), 노란 알갱이는 휘발유 증기이다. 흡입 때 흡기 밸브 쪽부터 차오르고, 압축 때 피스톤이 올라가며 좁은 곳에 빽빽이 눌린다(소용돌이치는 흐름 = 텀블이 잘 섞어 준다). 점화 플러그에서 시작한 불꽃 앞면이 퍼지며 지나간 곳의 알갱이는 <b>이산화 탄소(회색)와 물(흰색)</b>로 바뀌고 뜨겁게 빛난다.</p>
    <span class="eq">2 C₈H₁₈ + 25 O₂ → 16 CO₂ + 18 H₂O + 열<small>휘발유(옥테인)가 산소와 만나 타는 반응 — 공기 14.7 g 에 연료 1 g 이 알맞은 비율이다</small></span>
    <h3>힘이 전해지는 길</h3>
    <p>가스 압력 p 가 피스톤 머리(넓이 A)를 <b>F = p·A</b> 로 민다(주황). 이 힘은 커넥팅 로드를 따라(노랑) 크랭크 핀에 전해지고, 그 가운데 크랭크 반지름에 수직인 성분(초록)만이 크랭크축을 돌리는 토크가 된다. 그래서 상사점 바로 위에서는 압력이 가장 커도 토크가 거의 0 이고, 크랭크가 조금 돈 뒤에 토크가 커진다 — 점화 시기를 그에 맞춰 조절하는 까닭이다.</p>
    <h3>공연비 · 노킹</h3>
    <ul>
      <li><b>이론 공연비 14.7 : 1</b>: 연료가 공기 속 산소와 남김없이 반응하는 비율. 삼원 촉매도 이 비율에서 가장 잘 일한다.</li>
      <li><b>진하면</b>(연료가 많음): 산소가 모자라 일부 연료가 타지 않고 일산화 탄소·그을음이 생겨 꼬리관에서 <b>검은 연기</b>가 난다. 불꽃은 조금 빠르고 노킹은 줄지만 연비가 나쁘다.</li>
      <li><b>묽으면</b>(공기가 많음): 불꽃이 느리게 퍼져 압력이 덜 오르고, 약 19.5 : 1 보다 묽으면 불꽃이 아예 번지지 못한다(<b>실화</b> — 폭발이 없음).</li>
      <li><b>노킹</b>: 불꽃 앞면이 도착하기 전에 끝쪽에 남은 혼합기가 높은 압력·온도로 스스로 폭발하는 것. 빨간 섬광과 '딱' 소리로 보였다. 압력 파동이 피스톤을 두드려 엔진이 상한다.</li>
    </ul>
    <h3>P-V 선도와 일</h3>
    <p>기체가 피스톤에 한 일은 W = ∮ p dV, 곧 P-V 선도의 고리 넓이이다. 폭발 행정의 큰 고리(시계 방향)가 얻는 일, 흡입·배기의 작은 고리(반시계)는 공기를 들이고 내보내는 데 드는 일(펌프 손실)이다. 스로틀을 조금만 열면 흡기 압력이 낮아 펌프 손실이 커진다.</p>
    <span class="eq">η = 1 − 1 / r<sup>γ−1</sup> ≈ 1 − 1/10.5<sup>0.4</sup> ≈ 61 %<small>이상적인 오토 사이클의 열효율(압축비 r 이 클수록 높다). 실제로는 열손실·마찰·불완전 연소로 약 25 ~ 38 %</small></span>
    <h3>가스 교환 — 들어오고 나가는 길</h3>
    <ul>
      <li><b>흡입</b>: 피스톤이 내려가 늘어난 부피만큼 새 혼합기가 흡기 통로 → 열린 흡기 밸브의 틈(파랗게 빛남)으로 빨려 들어온다.</li>
      <li><b>배기</b>: 하사점 조금 전 배기 밸브가 열리면(주황으로 빛남) 아직 압력이 높은 탄 가스가 압력 차로 확 빠져나간다(<b>블로다운</b> — 절반 가까이). 나머지는 올라오는 피스톤이 밀어낸다. 탄 가스는 배기 통로 → 촉매 → 소음기 → 꼬리관으로 나간다.</li>
      <li><b>잔류 가스</b>: 연소실 틈에 남은 탄 가스 일부(회색 알갱이)는 빠지지 못하고 다음 혼합기와 섞인다.</li>
    </ul>
    <h3>밸브 타이밍</h3>
    <p>흡기 밸브는 상사점 8° 전에 열려 하사점 48° 뒤에 닫히고, 배기 밸브는 하사점 48° 전에 열려 상사점 8° 뒤에 닫힌다. 기체의 관성을 이용해 더 많이 들이고 더 잘 내보내기 위해서이다. 상사점 근처에서 두 밸브가 함께 열린 때를 <b>밸브 겹침</b>이라 한다.</p>
    <p class="note">노킹: 점화가 너무 이르거나 압축이 지나치면 불꽃이 닿기 전에 남은 혼합기가 스스로 폭발해 '딱딱' 소리와 함께 엔진을 상하게 한다.</p>`,
  build(ctx: Ctx): ModelApi {
    const { scene, M } = ctx;
    const D = GEO.deck, R = GEO.bore / 2;
    const MD = { maxDist: 120 };
    // ── 블록 · 헤드 · 크랭크실 (뒤쪽 반은 늘, 앞쪽 반은 '잘라 보기'에서 숨김) ──
    const half = (name: string, x0: number, x1: number, d: number, bores: number[], y0: number, y1: number, front: boolean) =>
      extrudeY(scene, name, bores.length ? slabWithBores(x0, x1, d, bores, R, front) : (front ? [[x0, 0], [x0, -d], [x1, -d], [x1, 0]] : [[x0, 0], [x1, 0], [x1, d], [x0, d]]), y0, y1);
    const blockM = M.iron, headM = M.alu;
    const blk = half("block", -7.4, 7.4, 6.6, [0], 6, D, false), blkC = half("blockCut", -7.4, 7.4, 6.6, [0], 6, D, true);
    addShell(ctx, blk, blkC, blockM);
    info(blk, "실린더 블록", "실린더(피스톤이 오르내리는 구멍)를 품은 주철 덩어리. 둘레에 냉각수 통로가 있어 연소열을 식힌다. 앞쪽 반을 잘라 속을 보였다.");
    const hd = Mesh.MergeMeshes([half("hdC", -7.8, 7.8, 6.6, [0], D, D + 1.0, false), half("hdS", -7.8, 7.8, 6.6, [], D + 1.0, D + 5.5, false)], true)!;
    const hdC = Mesh.MergeMeshes([half("hdC2", -7.8, 7.8, 6.6, [0], D, D + 1.0, true), half("hdS2", -7.8, 7.8, 6.6, [], D + 1.0, D + 5.5, true)], true)!;
    addShell(ctx, hd, hdC, headM);
    info(hd, "실린더 헤드", "실린더 위를 덮는 알루미늄 덩어리. 연소실 지붕, 흡기·배기 통로, 밸브, 점화 플러그 구멍이 있다.");
    const gasket = MeshBuilder.CreateBox("gasket", { width: 15.6, height: 0.16, depth: 13.2 }, scene); gasket.position.set(0, D - 0.02, 0); gasket.material = M.mat("gasketMat", { color: "#3a3f45", metal: true });
    gasket.scaling.z = 0.5; gasket.position.z = 3.3;
    info(gasket, "헤드 개스킷", "블록과 헤드 사이를 막아 폭발 압력과 냉각수·오일이 새지 않게 하는 얇은 금속판.");
    // 냉각수 통로 (단면에 보이는 파란 칸)
    const wj = MeshBuilder.CreateBox("waterJacket", { width: 1.1, height: D - 9, depth: 0.05 }, scene); wj.material = M.mat("coolant", { color: "#2e86d8", emissive: "#06182e" }); ctx.glow.addExcludedMesh(wj);
    for (const s of [-1, 1]) wj.thinInstanceAdd(MeshTransform(s * (R + 1.2), (D + 9) / 2 - 0.4, -0.02));
    info(wj, "냉각수 통로 (워터 재킷)", "실린더 둘레를 감싸고 냉각수가 흐르는 빈 공간. 연소열의 약 1/3 이 냉각수로 빠져나가 라디에이터에서 공기로 버려진다.");
    // 크랭크실
    const ccB = Mesh.MergeMeshes([box(20, 16, 0.7, 0, -2, 6.6), box(0.7, 16, 6.6, -10, -2, 3.3), box(0.7, 16, 6.6, 10, -2, 3.3)], true)!;
    const ccF = Mesh.MergeMeshes([box(20, 16, 0.7, 0, -2, -6.6), box(0.7, 16, 6.6, -10, -2, -3.3), box(0.7, 16, 6.6, 10, -2, -3.3)], true)!;
    addShell(ctx, ccB, ccF, blockM);
    info(ccB, "크랭크실", "크랭크축이 도는 아래쪽 공간. 아래에 엔진 오일을 담은 오일 팬이 붙어 있다.");
    const pan = Mesh.MergeMeshes([box(18, 0.5, 13, 0, -13.5, 0), box(0.5, 3.5, 13, -9, -11.8, 0), box(0.5, 3.5, 13, 9, -11.8, 0), box(18, 3.5, 0.5, 0, -11.8, 6.5)], true)!;
    pan.material = M.mat("panMat", { color: "#4a5058", metal: true });
    info(pan, "오일 팬", "엔진 오일을 담는 그릇. 오일 펌프가 이 오일을 빨아 베어링·캠·실린더 벽에 보내 마찰을 줄이고 열을 식힌다.");
    const oil = MeshBuilder.CreateGround("oil", { width: 17.4, height: 12.6 }, scene); oil.position.set(0, -12.0, 0); oil.material = M.mat("oilMat", { color: "#b5761c", spec: 0.9, power: 80, alpha: 0.85 });
    info(oil, "엔진 오일", "윤활유. 금속 부품 사이에 얇은 기름막을 만들어 직접 닿지 않게 한다.");
    // ── 크랭크축 · 피스톤 · 로드 ──
    const crank = makeCrankshaft(ctx, [{ z: 0, angle: 0 }], { mainZ: [-3.6, 3.6], noseZ: -9, tailZ: 13 });
    const pr = makePistonRod(ctx, 0);
    // 플라이휠 (뒤)
    const fw = new TransformNode("flywheel", scene); fw.parent = crank.node;
    const fwd = MeshBuilder.CreateCylinder("flyDisk", { height: 1.6, diameter: 24, tessellation: 64 }, scene); fwd.rotation.x = Math.PI / 2; fwd.position.z = 12.2; fwd.parent = fw; fwd.material = M.mat("flyMat", { color: "#7b858f", metal: true });
    const gear = MeshBuilder.CreateBox("ringTooth", { width: 0.5, height: 0.9, depth: 1.4 }, scene); gear.parent = fw; gear.material = M.darkSteel;
    for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2; gear.thinInstanceAdd(MeshRot(a, 12.3 * Math.sin(a), 12.3 * Math.cos(a), 12.2)); }
    const mark = MeshBuilder.CreateBox("flyMark", { width: 1.0, height: 3, depth: 0.1 }, scene); mark.position.set(0, 9.5, 11.35); mark.parent = fw; mark.material = M.red;
    info(fwd, "플라이휠", "크랭크축 끝의 무거운 원판. 폭발 행정에서 받은 회전 운동 에너지를 저장했다가 흡입·압축·배기 행정 동안 크랭크축을 계속 돌린다. 둘레의 톱니에 시동 모터가 물린다. 빨간 표시는 1번 실린더 상사점.");
    // ── 밸브 기구 · 캠축 ──
    const vIn = makeValve(ctx, "in", 0, 0), vEx = makeValve(ctx, "ex", 0, 0);
    const camShafts: Mesh[] = [];
    for (const v of [vIn, vEx]) {
      const sh = MeshBuilder.CreateCylinder("camShaft", { height: 13.5, diameter: 2.2, tessellation: 24 }, scene); sh.rotation.x = Math.PI / 2; sh.position.set(v.camCenter.x, v.camCenter.y, 3.6); sh.material = M.forged;
      info(sh, "캠축 (DOHC)", "캠이 붙은 축. 흡기용·배기용 캠축이 따로 있다(DOHC: 위에 캠축이 두 개). 크랭크축과 타이밍 벨트로 이어져 그 절반 빠르기로 돈다 — 두 바퀴(한 사이클)에 밸브가 한 번씩 열린다.");
      camShafts.push(sh);
    }
    const camBoxB = Mesh.MergeMeshes([box(18, 11.5, 0.6, 0, D + 11.2, 6.3), box(0.6, 11.5, 6.6, -8.7, D + 11.2, 3.3), box(0.6, 11.5, 6.6, 8.7, D + 11.2, 3.3), box(18, 0.7, 6.6, 0, D + 17.3, 3.3)], true)!;
    const camBoxF = Mesh.MergeMeshes([box(18, 11.5, 0.6, 0, D + 11.2, -6.3), box(0.6, 11.5, 6.6, -8.7, D + 11.2, -3.3), box(0.6, 11.5, 6.6, 8.7, D + 11.2, -3.3), box(18, 0.7, 6.6, 0, D + 17.3, -3.3)], true)!;
    addShell(ctx, camBoxB, camBoxF, M.mat("coverMat", { color: "#2c3138", spec: 0.35, double: true }));
    info(camBoxB, "헤드 커버 (캠 커버)", "캠축과 밸브 기구를 덮어 오일이 튀어 나가지 않게 한다.");
    // ── 점화 플러그 · 기체 ──
    const plug = makeSparkPlug(ctx, 0, 0);
    // 실린더 압력계: 연소실에 이어진 계기
    const gaugeT = new DynamicTexture("pGauge", { width: 256, height: 256 }, scene, true); gaugeT.hasAlpha = true;
    const gaugeM = new StandardMaterial("pGaugeMat", scene); gaugeM.emissiveTexture = gaugeT; gaugeM.opacityTexture = gaugeT; gaugeM.disableLighting = true; gaugeM.diffuseColor = Color3.Black(); gaugeM.backFaceCulling = false;
    const gauge = MeshBuilder.CreatePlane("pressureGauge", { size: 6.4 }, scene); gauge.position.set(-11, D + 3.2, -1.2); gauge.material = gaugeM; gauge.metadata = { noShadow: true, noOcclude: true };
    ctx.glow.addExcludedMesh(gauge);
    pipe(scene, "gaugeTube", spline([V3(-8.2, D + 3.2, -0.6), V3(-6.4, D + 2.4, -0.3), V3(-4.6, D + 0.6, 0)], 6), 0.14, M.copper);
    info(gauge, "실린더 압력계", "연소실 압력을 바늘로 보인다. 흡입 때 대기압보다 조금 낮다가(부압), 압축하면 15 ~ 20 bar, 폭발 직후 30 ~ 60 bar 까지 치솟는다.");
    let gaugeP = -1;
    const drawGauge = (p: number) => {
      const g = gaugeT.getContext() as unknown as CanvasRenderingContext2D, c = 128, r = 112, A = (v: number) => Math.PI * 0.75 + (Math.min(v, 60) / 60) * Math.PI * 1.5;
      g.clearRect(0, 0, 256, 256);
      g.fillStyle = "rgba(6,30,52,.92)"; g.beginPath(); g.arc(c, c, r + 10, 0, TAU); g.fill();
      g.lineWidth = 9; g.strokeStyle = "#1c4a6e"; g.beginPath(); g.arc(c, c, r - 8, A(0), A(60)); g.stroke();
      g.strokeStyle = "#ff6b3a"; g.beginPath(); g.arc(c, c, r - 8, A(40), A(60)); g.stroke();
      g.fillStyle = "#cfe8ff"; g.font = "bold 20px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      for (const t of [0, 20, 40, 60]) { const a = A(t); g.fillText(String(t), c + (r - 34) * Math.cos(a), c + (r - 34) * Math.sin(a)); }
      const a = A(p); g.strokeStyle = "#ffd23f"; g.lineWidth = 6; g.beginPath(); g.moveTo(c, c); g.lineTo(c + (r - 14) * Math.cos(a), c + (r - 14) * Math.sin(a)); g.stroke();
      g.fillStyle = "#ffd23f"; g.beginPath(); g.arc(c, c, 9, 0, TAU); g.fill();
      g.fillStyle = "#e6f6ff"; g.font = "bold 30px sans-serif"; g.fillText(`${p.toFixed(1)}`, c, c + 46); g.font = "18px sans-serif"; g.fillText("bar", c, c + 74);
      gaugeT.update();
    };
    // 노킹: 끝쪽 혼합기가 스스로 폭발하는 빨간 섬광
    const knockM = new StandardMaterial("knockMat", scene); knockM.disableLighting = true; knockM.diffuseColor = Color3.Black(); knockM.emissiveColor = Color3.FromHexString("#ff2a2a"); knockM.alpha = 0.8;
    const knockSp = MeshBuilder.CreateSphere("knockSpot", { diameter: 1.3, segments: 10 }, scene); knockSp.material = knockM; knockSp.isPickable = false; knockSp.metadata = { noShadow: true, noOcclude: true };
    for (const [x, z] of [[-3.4, -1.4], [3.3, 1.6], [-2.6, 2.4], [2.8, -2.2]]) knockSp.thinInstanceAdd(Matrix.Translation(x, 0, z));
    knockSp.setEnabled(false);
    const tKnock = ctx.label("노킹! 끝쪽 혼합기가 스스로 폭발", V3(0, D + 2.2, -GEO.bore / 2 - 0.8), { cls: "hot", maxDist: 120 }); tKnock.hidden = true;
    let knockT = 0;
    const gas = makeGas(ctx, 0);
    const aP = makeArrow(ctx, "fGas", "#ff8a3d", 0.6), aRod = makeArrow(ctx, "fRod", "#ffd23f", 0.45), aTq = makeArrow(ctx, "fTq", "#5dff8a", 0.45);
    const tF = ctx.label("", V3(0, 0, 0), { cls: "hot", maxDist: 120 });
    // 베어링 셸 · 밸브 시트 · 밸브 가이드
    const shellM = M.mat("bearingShell", { color: "#d9b44a", metal: true });
    const bigShell = MeshBuilder.CreateTorus("rodShell", { diameter: 5.0, thickness: 0.25, tessellation: 40 }, scene); bigShell.rotation.x = Math.PI / 2; bigShell.parent = pr.rod; bigShell.material = shellM;
    info(bigShell, "베어링 셸", "크랭크 핀과 커넥팅 로드 사이의 얇은 반달 모양 금속 판. 사이에 오일 막이 생겨 쇠끼리 닿지 않고 미끄러진다.");
    for (const z of [-3.6, 3.6]) { const t = MeshBuilder.CreateTorus("mainShell", { diameter: 5.8, thickness: 0.28, tessellation: 40 }, scene); t.rotation.x = Math.PI / 2; t.position.z = z; t.material = shellM; info(t, "메인 베어링 셸", "크랭크축의 메인 저널을 받치는 베어링."); }
    const seatM = M.mat("seatMat", { color: "#c9a43c", metal: true }), guideM = M.mat("guideMat", { color: "#a67b4b", metal: true });
    for (const [v, kind] of [[vIn, "in"], [vEx, "ex"]] as const) {
      const s2 = kind === "in" ? -1 : 1;
      const seat = MeshBuilder.CreateTorus("valveSeat", { diameter: kind === "in" ? 3.3 : 2.8, thickness: 0.28, tessellation: 36 }, scene);
      seat.position.copyFrom(v.seat.add(V3(0, 0.12, 0))); seat.rotation.z = -s2 * rad(18); seat.material = seatM;
      info(seat, "밸브 시트", "밸브가 닫힐 때 꼭 맞물려 앉는 단단한 고리. 여기가 새면 압축이 빠져 힘이 줄어든다.");
      const gd = MeshBuilder.CreateCylinder("valveGuide", { height: 3.6, diameter: 1.1, tessellation: 16 }, scene);
      gd.position.copyFrom(v.seat.add(v.dir.scale(3.4))); gd.rotation.z = -s2 * rad(18); gd.material = guideM;
      info(gd, "밸브 가이드", "밸브 줄기가 곧게 오르내리도록 잡아 주는 관.");
    }
    // 점화 신호선 (ECU → 점화 코일)
    const ecu = MeshBuilder.CreateBox("ecu", { width: 5, height: 3.2, depth: 1.4 }, scene); ecu.position.set(12.5, D + 16, 3.5); ecu.material = M.mat("ecuMat", { color: "#3d4752", spec: 0.4 });
    info(ecu, "ECU (엔진 제어 장치)", "크랭크 위치 센서로 크랭크 각을 읽어, 알맞은 순간에 점화 코일의 전류를 끊는다. 그 순간 코일에 수만 볼트가 유도되어 플러그에 불꽃이 튄다.");
    const wPath = spline([V3(10, D + 16, 3.5), V3(5, D + 16.5, 2.5), V3(1.6, D + 12.4, 0.8)], 8);
    pipe(scene, "ignWire", wPath, 0.18, M.mat("wireMat", { color: "#15181c" }));
    const pulse = new Flow(scene, "ignPulse", wPath, { count: 10, size: 0.45, color: "#bfe6ff", spread: 0 });
    // 냉각수 흐름 (워터 재킷)
    const coolF = [-1, 1].map((s2) => new Flow(scene, "coolFlow", [V3(s2 * (R + 1.2), 9, -0.15), V3(s2 * (R + 1.2), D - 1, -0.15)], { count: 16, size: 0.42, color: "#3fa8ff", spread: 0.5 }));
    // 4행정 사이클 시계
    const dialC = V3(-19.5, -5, -1);
    const dT = new DynamicTexture("dialTex", { width: 512, height: 512 }, scene, true);
    dT.hasAlpha = true;
    const dm = new StandardMaterial("dialMat", scene); dm.emissiveTexture = dT; dm.opacityTexture = dT; dm.disableLighting = true; dm.diffuseColor = Color3.Black(); dm.backFaceCulling = false;
    const dial = MeshBuilder.CreatePlane("cycleDial", { size: 11 }, scene); dial.position.copyFrom(dialC); dial.material = dm; dial.metadata = { noShadow: true, noOcclude: true };
    ctx.glow.addExcludedMesh(dial);
    const needle = MeshBuilder.CreateBox("dialNeedle", { width: 0.35, height: 4.4, depth: 0.1 }, scene); needle.setPivotPoint(V3(0, -2.2, 0)); needle.position.copyFrom(dialC.add(V3(0, 2.2, -0.08)));
    needle.material = M.mat("needleMat", { color: "#ffe14a", unlit: true }); ctx.glow.addExcludedMesh(needle); needle.isPickable = false; needle.metadata = { noShadow: true, noOcclude: true };
    info(dial, "4행정 사이클 시계", "바늘이 한 바퀴 = 크랭크축 두 바퀴 = 한 사이클. 색 띠는 네 행정, 파랑·주황 눈금은 흡기·배기 밸브가 열리고 닫히는 때, 번개는 점화 시기. 캠축과 같은 빠르기로 돈다.");
    let dialSpark = -999;
    const drawDial = (spark: number) => {
      const g = dT.getContext() as unknown as CanvasRenderingContext2D, c = 256, Rr = 236, A = (phi: number) => ((-90 + phi / 2) * Math.PI) / 180;
      g.clearRect(0, 0, 512, 512);
      g.fillStyle = "rgba(6,40,70,.82)"; g.beginPath(); g.arc(c, c, Rr + 14, 0, 2 * Math.PI); g.fill();
      ["#7fd0ff", "#9fe6a0", "#ffb347", "#c9b7a8"].forEach((col, k) => { g.fillStyle = col; g.beginPath(); g.moveTo(c, c); g.arc(c, c, Rr, A(k * 180), A(k * 180 + 180)); g.closePath(); g.fill(); });
      g.fillStyle = "rgba(6,40,70,.94)"; g.beginPath(); g.arc(c, c, Rr - 62, 0, 2 * Math.PI); g.fill();
      g.font = "bold 34px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#06263f";
      ["흡입", "압축", "폭발", "배기"].forEach((t, k) => { const a = A(k * 180 + 90); g.fillText(t, c + (Rr - 31) * Math.cos(a), c + (Rr - 31) * Math.sin(a)); });
      const arc = (open: number, dur: number, r: number, col: string) => { g.strokeStyle = col; g.lineWidth = 14; g.lineCap = "round"; g.beginPath(); g.arc(c, c, r, A(open), A(open + dur)); g.stroke(); g.lineCap = "butt"; };
      arc(VALVE.in.open, VALVE.in.dur, Rr - 80, "#3fa8ff");
      arc(VALVE.ex.open, VALVE.ex.dur, Rr - 100, "#ff8a4a");
      const a = A(spark); g.strokeStyle = "#ffe14a"; g.lineWidth = 8; g.beginPath(); g.moveTo(c + (Rr - 112) * Math.cos(a), c + (Rr - 112) * Math.sin(a)); g.lineTo(c + (Rr + 12) * Math.cos(a), c + (Rr + 12) * Math.sin(a)); g.stroke();
      g.fillStyle = "#e6f6ff"; g.font = "bold 30px sans-serif"; g.fillText("4행정 시계", c, c - 28);
      g.font = "19px sans-serif"; g.fillStyle = "#3fa8ff"; g.fillText("━ 흡기 밸브 열림", c, c + 6);
      g.fillStyle = "#ff8a4a"; g.fillText("━ 배기 밸브 열림", c, c + 32); g.fillStyle = "#ffe14a"; g.fillText("━ 점화", c, c + 58);
      dT.update();
    };
    // ── 흡기 · 배기 통로 ──
    const portM = M.mat("portGlass", { color: "#cfe8ff", alpha: 0.22, spec: 0.8 });
    const sIn = vIn.seat, sEx = vEx.seat;
    const inPts = [V3(-19, D + 15, 0), V3(-16.5, D + 10, 0), V3(-12, D + 5.6, 0), V3(-7.6, D + 4.0, 0), V3(-4.6, D + 3.1, 0), V3(sIn.x - 0.1, sIn.y + 1.2, 0), V3(sIn.x + 0.1, sIn.y - 0.4, 0)];
    const exPts = [V3(sEx.x + 0.1, sEx.y - 0.4, 0), V3(sEx.x - 0.1, sEx.y + 1.2, 0), V3(4.6, D + 3.0, 0), V3(7.6, D + 3.6, 0), V3(11.5, D + 2.6, 0), V3(14.5, D - 2, 0), V3(15.5, D - 12, 0)];
    const inPort = makePort(ctx, "intakePort", inPts, 1.3, portM, { color: "#7fd8ff", count: 46 });
    const exGlassM = M.mat("exGlass", { color: "#e8c8b0", alpha: 0.24, spec: 0.8, unique: true });
    const exPort = makePort(ctx, "exhaustPort", exPts, 1.3, exGlassM, { color: "#ff9a4a", count: 80, size: 0.38 });
    // 실린더 속 알갱이: 흡기 통로 → 흡기 밸브 틈 → 실린더 → 배기 밸브 틈 → 배기 통로 (가스 교환)
    const mol = makeMolecules(scene, 0, 0, 240, {
      inPath: inPort.path, exPath: exPort.path.slice(0, Math.floor(exPort.path.length * 0.8)),
      inGap: () => vIn.seat.subtract(vIn.dir.scale(vIn.lift() * 0.6 + 0.35)),
      exGap: () => vEx.seat.subtract(vEx.dir.scale(vEx.lift() * 0.6 + 0.35)),
    });
    ctx.glow.addExcludedMesh(mol.mesh);
    // 블로다운 섬광 · 소음기 · 꼬리관 배기
    const blowLight = new PointLight("blowdown", V3(sEx.x + 2.5, sEx.y + 1.6, -1), scene); blowLight.diffuse = Color3.FromHexString("#ff8a3d"); blowLight.range = 16; blowLight.intensity = 0;
    const muffler = MeshBuilder.CreateCylinder("muffler", { height: 8, diameter: 4.6, tessellation: 32 }, scene); muffler.rotation.z = Math.PI / 2; muffler.position.set(21, D - 29, 0); muffler.material = M.mat("mufflerMat", { color: "#8f979e", metal: true });
    pipe(scene, "mufflerIn", spline([V3(15.5, D - 26, 0), V3(15.5, D - 28, 0), V3(17, D - 29, 0)], 6), 1.1, M.darkSteel);
    pipe(scene, "tailPipe", [V3(25, D - 29, 0), V3(30, D - 29, 0)], 0.8, M.darkSteel);
    info(muffler, "소음기 (머플러)", "속의 여러 칸막이와 구멍 뚫린 관을 지나며 배기 압력파가 서로 부딪쳐 약해진다. 폭발할 때마다 '펑' 하던 소리가 '부웅' 하는 낮은 소리로 바뀐다.");
    const tailPath = [V3(15.5, D - 12, 0), V3(15.5, D - 20, 0), V3(15.5, D - 27, 0), V3(17.5, D - 29, 0), V3(30, D - 29, 0)];
    const tailF = new Flow(scene, "tailFlow", tailPath, { count: 50, size: 0.36, color: "#ffb070", spread: 0.8 });
    const puff = new Flow(scene, "tailPuff", [V3(30, D - 29, 0), V3(36, D - 27.5, 0), V3(42, D - 24, 1)], { count: 26, size: 1.0, color: "#cfd6dc", spread: 1.6, alpha: 0.35 });
    // 밸브 열림 표시
    const vInM = M.mat("valveIn", {}), vExM = M.mat("valveEx", {});
    const tIn = ctx.label("", vIn.seat.add(V3(-0.6, 1.2, -1.2)), { cls: "cool", maxDist: 120 }), tEx = ctx.label("", vEx.seat.add(V3(0.6, 1.2, -1.2)), { cls: "hot", maxDist: 120 });
    const tOverlap = ctx.label("밸브 겹침 — 두 밸브가 함께 열림", V3(0, D + 3.2, -GEO.bore / 2 - 0.8), { cls: "val", maxDist: 120 });
    const tBlow = ctx.label("블로다운: 배기 밸브가 열리자 탄 가스가 확 빠져나감", V3(sEx.x + 3.5, sEx.y + 3, -1.3), { cls: "hot", maxDist: 120 });
    let blowT = 0;
    info(inPort.mesh, "흡기 통로 · 흡기관", "공기 거르개와 스로틀을 지난 공기가 흡기 밸브로 가는 길. 여기에 연료 분사기가 연료를 뿜어 공기와 섞는다.");
    info(exPort.mesh, "배기 통로 · 배기관", "다 탄 가스가 배기 밸브를 지나 촉매 변환기와 머플러로 나가는 길.");
    const thr = new TransformNode("throttle", scene); thr.position.copyFrom(V3(-17.8, D + 12.3, 0));
    const tb = MeshBuilder.CreateCylinder("throttleBody", { height: 2.4, diameter: 3.4, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE }, scene); tb.position.copyFrom(thr.position); tb.rotation.z = -0.5; tb.material = M.mat("tbMat", { color: "#c9cfd4", alpha: 0.35 });
    tb.metadata = { noShadow: true, noOcclude: true };
    const plate = MeshBuilder.CreateCylinder("throttlePlate", { height: 0.15, diameter: 2.5, tessellation: 32 }, scene); plate.parent = thr; plate.material = M.brass;
    thr.rotation.z = -0.5;
    info(plate, "스로틀 밸브", "가속 페달과 이어진 둥근 판. 돌아 열리는 만큼 공기가 들어가고, 엔진 제어 장치가 그 공기량에 맞춰 연료를 뿜는다. 조금 열면 흡기관 압력이 대기압보다 많이 낮아진다(부압).");
    const inj = MeshBuilder.CreateCylinder("injector", { height: 4.2, diameter: 1.0, tessellation: 16 }, scene); inj.position.set(-8.2, D + 7.2, 0.0); inj.rotation.z = 0.5; inj.material = M.mat("injMat", { color: "#2f3d4a", spec: 0.4 });
    info(inj, "연료 분사기 (인젝터)", "전자 밸브가 1000 분의 몇 초 동안 열려 높은 압력의 휘발유를 안개처럼 뿜는다. 뿜는 시간으로 연료량을 정한다(공기 14.7 : 연료 1 의 무게비).");
    const spray = new Flow(scene, "fuelSpray", [V3(-7.3, D + 5.4, 0), V3(-5.0, D + 3.4, 0)], { count: 30, size: 0.18, color: "#ffe08a", spread: 0.7 });
    const cat = MeshBuilder.CreateCylinder("catalyst", { height: 6, diameter: 4.4, tessellation: 32 }, scene); cat.position.set(15.5, D - 17, 0); cat.material = M.mat("catMat", { color: "#9aa3ab", metal: true });
    const exTail = pipe(scene, "exTail", [V3(15.5, D - 20, 0), V3(15.5, D - 26, 0)], 1.2, M.darkSteel);
    void exTail;
    info(cat, "촉매 변환기", "배기가스 속 일산화 탄소·탄화수소·질소 산화물을 백금·로듐 촉매로 이산화 탄소·물·질소로 바꾼다.");
    const airBox = MeshBuilder.CreateBox("airBox", { width: 6, height: 4, depth: 6 }, scene); airBox.position.set(-19.5, D + 17.4, 0); airBox.material = M.black;
    info(airBox, "공기 거르개", "먼지를 걸러 깨끗한 공기만 엔진으로 들여보낸다.");
    // ── 타이밍 벨트 (뒤) ──
    const zB = 14.6;
    const crankPul = MeshBuilder.CreateCylinder("crankPulley", { height: 1.4, diameter: 4.4, tessellation: 40 }, scene); crankPul.rotation.x = Math.PI / 2; crankPul.position.z = zB; crankPul.parent = crank.node; crankPul.material = M.steel;
    const camPul: TransformNode[] = [];
    for (const v of [vIn, vEx]) {
      const n = new TransformNode("camPulN", scene); n.position.set(v.camCenter.x, v.camCenter.y, zB);
      const pm = MeshBuilder.CreateCylinder("camPulley", { height: 1.4, diameter: 8.8, tessellation: 48 }, scene); pm.rotation.x = Math.PI / 2; pm.parent = n; pm.material = M.steel;
      const mk = MeshBuilder.CreateBox("camMark", { width: 0.4, height: 2.4, depth: 0.2 }, scene); mk.position.set(0, 3, -0.8); mk.parent = n; mk.material = M.red;
      info(pm, "캠 풀리", "크랭크 풀리보다 지름이 두 배라 절반 빠르기로 돈다.");
      const sh2 = MeshBuilder.CreateCylinder("camExt", { height: zB - 10.3, diameter: 1.6 }, scene); sh2.rotation.x = Math.PI / 2; sh2.position.set(v.camCenter.x, v.camCenter.y, (zB + 10.3) / 2); sh2.material = M.forged;
      camPul.push(n);
    }
    const beltPath = beltLoop([{ c: V3(0, 0, zB), r: 2.4 }, { c: V3(vEx.camCenter.x, vEx.camCenter.y, zB), r: 4.6 }, { c: V3(vIn.camCenter.x, vIn.camCenter.y, zB), r: 4.6 }]);
    const belt = pipe(scene, "timingBelt", beltPath, 0.35, M.mat("beltMat", { color: "#1f2328", spec: 0.2 }), false);
    info(belt, "타이밍 벨트", "크랭크축과 캠축을 톱니 벨트로 이어, 피스톤의 위치와 밸브가 열리는 때를 정확히 맞춘다. 끊어지면 밸브와 피스톤이 부딪칠 수 있다.");
    const beltTeeth = new Flow(scene, "beltTeeth", beltPath, { count: 70, size: 0.4, color: "#ffd23f", spread: 0 });
    let beltLen = 0; for (let i = 1; i < beltPath.length; i++) beltLen += Vector3.Distance(beltPath[i - 1], beltPath[i]);
    // ── 이름표 ──
    ctx.label("실린더 블록", V3(-6.6, 12, -0.2), MD);
    ctx.label("실린더 헤드", V3(6.8, D + 4.6, -0.2), MD);
    ctx.label("피스톤", V3(0, 0, -R), { node: pr.piston, cls: "val", ...MD });
    ctx.label("커넥팅 로드", V3(0, 7, -1), { node: pr.rod, ...MD });
    ctx.label("크랭크축", V3(0, -3.2, -5), MD);
    ctx.label("소음기", V3(21, D - 26.4, -2.4), MD);
    ctx.label("흡기 캠축", vIn.camCenter.add(V3(0, 2.4, -1)), MD);
    ctx.label("배기 캠축", vEx.camCenter.add(V3(0, 2.4, -1)), MD);
    ctx.label("점화 플러그", V3(0.6, D + 7.6, -1), MD);
    ctx.label("스로틀 밸브", V3(-17.8, D + 13.4, -1), MD);
    ctx.label("연료 분사기", V3(-9.2, D + 9.4, -0.6), MD);
    ctx.label("배기관 · 촉매", V3(15.5, D - 14, -2.2), { cls: "hot", ...MD });
    ctx.label("플라이휠", V3(-10, -6, 12.2), MD);
    ctx.label("오일 팬", V3(6, -11.5, -6.6), MD);
    ctx.label("4행정 사이클 시계", dialC.add(V3(0, 6, 0)), { cls: "val", ...MD });
    ctx.label("ECU", V3(12.5, D + 18, 3.5), MD);
    ctx.label("밸브 시트 · 가이드", vEx.seat.add(V3(1.6, 3.6, -1)), MD);
    const tStroke = ctx.label("", V3(0, D + 1.6, -R - 0.6), { cls: "big", maxDist: 200 });

    // ── 상태 ──
    const st = { phi: 330, hold: false, target: -1, cyc: null as Cycle | null, key: "", pure: false, prev: -1 };
    const helpers = [gas.gas, gas.flame, inPort.flow.mesh, exPort.flow.mesh, spray.mesh, mol.mesh, dial, needle, pulse.mesh, ...coolF.map((f) => f.mesh), aP.node, aRod.node, aTq.node, tailF.mesh, puff.mesh];
    const forceVis = () => !st.pure && !!ctx.val("showForce");
    const recompute = () => {
      const k = `${ctx.num("rpm")}|${ctx.num("throttle")}|${ctx.num("adv")}|${ctx.num("afr")}`;
      if (k === st.key && st.cyc) return st.cyc;
      st.key = k;
      st.cyc = computeCycle({ rpm: ctx.num("rpm"), throttle: ctx.num("throttle") / 100, advance: ctx.num("adv"), afr: ctx.num("afr") });
      return st.cyc;
    };
    const at = (arr: Float32Array, phi: number) => { const i = Math.floor(phi), j = (i + 1) % 720, u = phi - i; return lerp(arr[i % 720], arr[j], u); };
    const pistonVel = (phi: number) => (volume((phi + 1) % 360) - volume(phi % 360)); // cm³/°

    return {
      defaultCam: "front",
      graphNote: "",
      cams: {
        front: { label: "앞에서 (단면)", target: [0, 13, 0], alpha: -Math.PI / 2, beta: 1.5, radius: 96 },
        plug: { label: "점화 플러그 가까이", target: [0, D + 1.5, 0], alpha: -Math.PI / 2 - 0.2, beta: 1.5, radius: 9 },
        gauge: { label: "압력계", target: [-9, D + 2.6, -1], alpha: -Math.PI / 2 - 0.12, beta: 1.45, radius: 22 },
        chamber: { label: "연소실 가까이", target: [0, D - 1, 0], alpha: -Math.PI / 2 - 0.12, beta: 1.42, radius: 30 },
        valves: { label: "밸브 · 캠", target: [0, D + 8, 0], alpha: -Math.PI / 2 - 0.3, beta: 1.3, radius: 36 },
        crank: { label: "크랭크 · 로드", target: [0, 2, 0], alpha: -Math.PI / 2 + 0.45, beta: 1.32, radius: 40 },
        side: { label: "비스듬히", target: [0, 10, 2], alpha: -Math.PI / 2 - 0.75, beta: 1.15, radius: 90 },
        forces: { label: "힘의 전달", target: [0, 8, 0], alpha: -Math.PI / 2 - 0.05, beta: 1.5, radius: 52 },
        dial: { label: "사이클 시계", target: [-11, 0, -1], alpha: -Math.PI / 2 + 0.1, beta: 1.52, radius: 46 },
        belt: { label: "뒤 (타이밍 벨트)", target: [0, 18, 12], alpha: Math.PI / 2 - 0.35, beta: 1.25, radius: 80 },
      },
      action(a) {
        if (a === "step") { st.hold = false; st.target = (Math.floor(wrap(st.phi + 0.5, 720) / 180) + 1) * 180; }
        if (a === "run") { st.hold = false; st.target = -1; }
      },
      stroke: () => strokeOf(st.phi),
      setPure(on) { st.pure = on; for (const m of helpers) m.setEnabled(!on); tF.hidden = on; tOverlap.hidden = tBlow.hidden = on; },
      update(dt, dtReal) {
        const cyc = recompute();
        const sec = cycleSeconds(ctx);
        if (!st.hold) {
          const dphi = (720 / sec) * dt;
          if (st.target >= 0) {
            const tgt = st.target % 720, rem = wrap(tgt - st.phi, 720);
            if (dphi >= rem || rem > 700) { st.phi = tgt; st.hold = true; st.target = -1; }
            else st.phi = wrap(st.phi + dphi, 720);
          } else st.phi = wrap(st.phi + dphi, 720);
        }
        const phi = st.phi, th = phi % 360;
        if (st.prev >= 0 && st.prev !== phi) {
          if (crossed(st.prev, phi, 368, 720) && !cyc.misfire) ctx.audio.fire("4t", clamp(cyc.pmax / 50, 0.2, 1) * (0.45 + 0.55 * ctx.num("throttle") / 100), 0);
          if (cyc.knock && crossed(st.prev, phi, 382, 720)) { knockT = 1; ctx.audio.tick(1.0); }
          for (const a of [(VALVE.in.open + VALVE.in.dur) % 720, (VALVE.ex.open + VALVE.ex.dur) % 720]) if (crossed(st.prev, phi, a, 720)) ctx.audio.tick(0.4);
          if (crossed(st.prev, phi, VALVE.ex.open, 720)) blowT = 1;
        }
        st.prev = phi;
        crank.set(th); pr.set(th);
        vIn.update(phi); vEx.update(phi);
        for (const n of camPul) n.rotation.z = -rad(phi) / 2;
        const xb = at(cyc.xb, phi), T = at(cyc.T, phi);
        if (!st.pure) gas.set(th, phi, xb, T);
        const sp = wrap(phi - cyc.spark, 720);
        plug.set(sp < 5 ? 1 - sp / 5 : 0);
        // 기체 흐름: 피스톤이 움직이는 빠르기와 밸브 열림에 비례
        const pv = Math.abs(pistonVel(phi)) / 1.0;
        const li = vIn.lift() / VALVE.in.lift, le = vEx.lift() / VALVE.ex.lift;
        inPort.flow.density = clamp(li * 1.3, 0, 1); inPort.flow.update(dt, 0.02 + 0.5 * li * (pv / 1.0) * (9 / sec));
        exPort.flow.density = clamp(le * 1.3, 0, 1); exPort.flow.update(dt, 0.02 + 0.5 * le * (pv / 1.0) * (9 / sec) + (phi > 480 && phi < 560 ? 0.3 * (9 / sec) : 0));
        const injOn = phi > 590 && phi < 690; spray.density = injOn ? 1 : 0; spray.update(dt, 1.4);
        // 밸브: 열린 만큼 빛나고 이름표에 열림 양
        const lmmI = vIn.lift() * 10, lmmE = vEx.lift() * 10;
        vInM.emissiveColor.set(0.08 * li, 0.3 * li, 0.85 * li); vExM.emissiveColor.set(0.95 * le, 0.42 * le, 0.08 * le);
        tIn.set(lmmI > 0.1 ? `흡기 밸브 열림 ${lmmI.toFixed(1)} mm` : "흡기 밸브 닫힘"); tEx.set(lmmE > 0.1 ? `배기 밸브 열림 ${lmmE.toFixed(1)} mm` : "배기 밸브 닫힘");
        tIn.el.className = "tag " + (lmmI > 0.1 ? "cool" : ""); tEx.el.className = "tag " + (lmmE > 0.1 ? "hot" : "");
        tOverlap.hidden = st.pure || !(lmmI > 0.1 && lmmE > 0.1);
        // 배기: 블로다운 섬광 · 배기 통로가 뜨거운 가스로 빛남 · 꼬리관 연기
        blowT = Math.max(0, blowT - dtReal * 1.6);
        blowLight.intensity = st.pure ? 0 : 3.5 * blowT;
        tBlow.hidden = st.pure || !(phi > VALVE.ex.open && phi < VALVE.ex.open + 50);
        const exHeat = le * clamp((T - 500) / 900, 0.25, 1);
        exGlassM.emissiveColor.set(0.55 * exHeat + 0.6 * blowT, 0.22 * exHeat + 0.25 * blowT, 0.05 * exHeat);
        if (!st.pure) {
          tailF.density = clamp(le * 1.5 + 0.1, 0, 1); tailF.update(dt, 0.05 + 0.45 * le * (9 / sec) + 0.4 * blowT);
          puff.density = clamp((le + 0.15) * (cyc.afr < 13.5 ? 1.6 : 1), 0.15, 1); puff.update(dt, 0.12 + 0.25 * le);
          puff.setColor(cyc.afr < 13.5 ? "#2a2c30" : cyc.misfire ? "#e8ecef" : "#cfd6dc");
        }
        thr.rotation.z = -0.5 + (ctx.num("throttle") / 100) * (Math.PI / 2 - 0.15);
        beltTeeth.update(dt, -((4 * Math.PI) / sec) * 2.4 / beltLen);
        tStroke.set(`${STROKE_NAMES[strokeOf(phi)]} 행정`);
        // 압력계 · 노킹 섬광
        { const pg = at(cyc.p, phi); if (Math.abs(pg - gaugeP) > 0.05) { gaugeP = pg; drawGauge(pg); } }
        knockT = Math.max(0, knockT - dtReal * 2.2);
        knockSp.setEnabled(!st.pure && knockT > 0); knockSp.position.y = D + 0.3; knockSp.scaling.setAll(0.4 + knockT); knockM.alpha = 0.85 * knockT;
        tKnock.hidden = st.pure || knockT <= 0;
        gauge.setEnabled(!st.pure);
        if (!st.pure) {
          // 실린더 속 알갱이
          const molOn = !!ctx.val("showMol"); mol.mesh.setEnabled(molOn);
          const flameR = xb > 0.002 && xb < 0.999 ? Math.min(GEO.bore, 0.6 + (GEO.bore / 2) * 1.6 * Math.cbrt(xb)) : xb >= 0.999 ? 99 : 0;
          if (molOn) { mol.update(dt, phi, xb, flameR, 9 / sec); (gas.gas.material as StandardMaterial).alpha *= 0.55; }
          // 힘 화살표: F = (p − 1 bar)·A → 로드 방향 → 크랭크 핀 접선 성분
          const fOn = forceVis();
          for (const a of [aP, aRod, aTq]) a.node.setEnabled(fOn);
          tF.hidden = !fOn;
          if (fOn) {
            const p = at(cyc.p, phi), F = Math.max(0, (p - 1) * 1e5 * GEO.area * 1e-4);
            const t = rad(th), pin = V3(GEO.r * Math.sin(t), GEO.r * Math.cos(t), 0), yp = crownY(th);
            const rodDir = V3(0, yp - GEO.compH, 0).subtract(pin).normalize();
            const Frod = F / Math.max(0.2, rodDir.y);
            const tang = V3(Math.cos(t), -Math.sin(t), 0);
            const Ft = Frod * Vector3.Dot(rodDir.scale(-1), tang);
            const sc = 1 / 2600;
            aP.set(V3(0, yp + 0.4 + Math.min(14, F * sc), -GEO.bore / 2 - 0.6), V3(0, -Math.min(14, F * sc), 0));
            aRod.set(pin.add(rodDir.scale(Math.min(11, Frod * sc))).add(V3(0, 0, -2.6)), rodDir.scale(-Math.min(11, Frod * sc)));
            aTq.set(pin.add(V3(0, 0, -2.8)), tang.scale(Math.sign(Ft) * Math.min(9, Math.abs(Ft) * sc)));
            aTq.node.setEnabled(Math.abs(Ft) * sc > 0.1);
            tF.pos.copyFrom(V3(0, yp + 1.2 + Math.min(14, F * sc), -GEO.bore / 2 - 0.6)); tF.set(`가스가 미는 힘 ${(F / 1000).toFixed(1)} kN`); tF.hidden = F * sc < 0.4;
          }
          const spk = wrap(phi - cyc.spark, 720); pulse.density = spk > 690 || spk < 1 ? 1 : 0; pulse.update(dt, 2.5);
          for (const f of coolF) f.update(dt, 0.12 * Math.min(4, 9 / sec));
          needle.rotation.z = -rad(phi / 2);
          if (Math.abs(cyc.spark - dialSpark) > 0.1) { dialSpark = cyc.spark; drawDial(cyc.spark); }
        }
      },
      readouts() {
        const cyc = recompute(), phi = st.phi, rpm = ctx.num("rpm");
        const p = at(cyc.p, phi), V = volume(phi % 360), T = at(cyc.T, phi);
        const bmep = cyc.imep - fmep(rpm);        // 마찰 평균 유효 압력은 실린더마다 같다
        const torque = (Math.max(0, bmep) * 1e5 * GEO.vd * 1e-6) / (4 * Math.PI);
        const kW = (torque * rpm * 2 * Math.PI) / 60 / 1000;
        const lin = vIn.lift() * 10, lex = vEx.lift() * 10;
        return [
          ["사이클 각 (크랭크 각)", `${phi.toFixed(0)}° (${(phi % 360).toFixed(0)}°)`],
          ["행정", STROKE_NAMES[strokeOf(phi)], "val"],
          ["흡기 밸브 · 배기 밸브", `${lin > 0.1 ? lin.toFixed(1) + " mm 열림" : "닫힘"} · ${lex > 0.1 ? lex.toFixed(1) + " mm 열림" : "닫힘"}`],
          ["실린더 부피", `${V.toFixed(0)} cm³`],
          ["피스톤 위치 (상사점에서)", `${((GEO.r + GEO.rod + GEO.compH - crownY(phi % 360)) * 10).toFixed(0)} mm`],
          ["피스톤을 미는 힘 F = p·A", `${(Math.max(0, (p - 1) * 1e5 * GEO.area * 1e-4) / 1000).toFixed(1)} kN`, p > 20 ? "hot" : ""],
          ["실린더 압력", `${p.toFixed(1)} bar`, p > 30 ? "hot" : ""],
          ["기체 온도", `${(T - 273).toFixed(0)} °C`, T > 1200 ? "hot" : ""],
          ["최고 압력 (상사점 뒤)", `${cyc.pmax.toFixed(0)} bar (${(cyc.phiPmax - 360).toFixed(0)}°)`, cyc.knock ? "bad" : ""],
          ["노킹", cyc.knock ? "일어남 — 점화를 늦추거나 공연비를 조금 진하게" : "없음", cyc.knock ? "bad" : "good"],
          ["공연비 · 연소", cyc.misfire ? `${cyc.afr.toFixed(1)} : 1 — 너무 묽어 실화 (폭발 없음)` : cyc.afr < 13.5 ? `${cyc.afr.toFixed(1)} : 1 — 진함: 연료 ${Math.round((1 - cyc.afr / 14.7) * 100)} % 가 못 타 검은 연기` : cyc.afr > 15.6 ? `${cyc.afr.toFixed(1)} : 1 — 묽음: 느리게 탐 (연소 ${cyc.burnDur.toFixed(0)}°)` : `${cyc.afr.toFixed(1)} : 1 — 이론 공연비`, cyc.misfire ? "bad" : cyc.afr < 13.5 || cyc.afr > 15.6 ? "warn" : "good"],
          ["도시 열효율 (일 ÷ 연료 열)", `${(cyc.eta * 100).toFixed(0)} %`, "good"],
          ["연료 열 → 축 일 · 배기 · 냉각", (() => { const e = energyShares(cyc, rpm); return `${(e.work * 100).toFixed(0)} · ${(e.exhaust * 100).toFixed(0)} · ${(e.cooling * 100).toFixed(0)} %`; })()],
          ["한 사이클의 일 (P-V 고리 넓이)", `${cyc.W.toFixed(0)} J`],
          ["이 실린더 토크 · 출력", `${torque.toFixed(0)} N·m · ${kW.toFixed(1)} kW`, "good"],
          ["흡기관 압력", `${cyc.pint.toFixed(2)} bar`],
          ["실제 1초 폭발 횟수", `${(rpm / 120).toFixed(0)} 번 (${rpm} rpm)`],
        ];
      },
      draw(g, w, h) {
        const cyc = recompute(), mode = String(ctx.val("graph"));
        if (mode === "piston") drawPistonGraph(g, w, h, st.phi, ctx.num("rpm"));
        else if (mode === "timing") drawTimingGraph(g, w, h, st.phi, 0, cyc.spark);
        else if (mode === "energy") drawEnergyGraph(g, w, h, cyc, ctx.num("rpm"));
        else drawCycleGraph(g, w, h, cyc, st.phi, mode);
      },
    };

    function box(w: number, h: number, d: number, x: number, y: number, z: number) {
      const b = MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene); b.position.set(x, y, z); return b;
    }
  },
};

function MeshTransform(x: number, y: number, z: number) { return Matrix.Translation(x, y, z); }
function MeshRot(a: number, x: number, y: number, z: number) { return Matrix.Compose(Vector3.One(), Quaternion.RotationAxis(new Vector3(0, 0, 1), -a), new Vector3(x, y, z)); }

/** 풀리 여러 개를 감싸는 벨트 경로 (볼록 껍질의 바깥 둘레) */
export function beltLoop(pul: { c: Vector3; r: number }[]) {
  const pts: { x: number; y: number }[] = [];
  for (const p of pul) for (let k = 0; k < 90; k++) { const a = (k / 90) * Math.PI * 2; pts.push({ x: p.c.x + p.r * Math.cos(a), y: p.c.y + p.r * Math.sin(a) }); }
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  const cr = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: typeof pts = [], up: typeof pts = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of [...pts].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  const z = pul[0].c.z;
  const path = hull.map((p) => V3(p.x, p.y, z));
  path.push(path[0].clone());
  return spline(path, 2);
}
