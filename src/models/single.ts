/* 4행정 원리 — 실린더 하나를 앞에서 잘라 본 모형 */
import { Matrix, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3 } from "@babylonjs/core";
import { addShell, extrudeY, info, pipe, slabWithBores, spline } from "../core/geom";
import type { Ctx, Model, ModelApi } from "../core/types";
import { V3, clamp, lerp, rad, wrap } from "../core/util";
import { GEO, STROKE_NAMES, VALVE, computeCycle, fmep, strokeOf, volume, type Cycle } from "../engine/cycle";
import { Flow, makeCrankshaft, makeGas, makePistonRod, makePort, makeSparkPlug, makeValve } from "../engine/parts";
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
    { id: "graph", type: "select", label: "그래프", value: "pv", options: [["pv", "압력-부피 (P-V) 선도"], ["pt", "크랭크 각에 따른 압력"]] },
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
    <h3>P-V 선도와 일</h3>
    <p>기체가 피스톤에 한 일은 W = ∮ p dV, 곧 P-V 선도의 고리 넓이이다. 폭발 행정의 큰 고리(시계 방향)가 얻는 일, 흡입·배기의 작은 고리(반시계)는 공기를 들이고 내보내는 데 드는 일(펌프 손실)이다. 스로틀을 조금만 열면 흡기 압력이 낮아 펌프 손실이 커진다.</p>
    <span class="eq">η = 1 − 1 / r<sup>γ−1</sup> ≈ 1 − 1/10.5<sup>0.4</sup> ≈ 61 %<small>이상적인 오토 사이클의 열효율(압축비 r 이 클수록 높다). 실제로는 열손실·마찰·불완전 연소로 약 25 ~ 38 %</small></span>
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
    const gas = makeGas(ctx, 0);
    // ── 흡기 · 배기 통로 ──
    const portM = M.mat("portGlass", { color: "#cfe8ff", alpha: 0.22, spec: 0.8 });
    const sIn = vIn.seat, sEx = vEx.seat;
    const inPts = [V3(-19, D + 15, 0), V3(-16.5, D + 10, 0), V3(-12, D + 5.6, 0), V3(-7.6, D + 4.0, 0), V3(-4.6, D + 3.1, 0), V3(sIn.x - 0.1, sIn.y + 1.2, 0), V3(sIn.x + 0.1, sIn.y - 0.4, 0)];
    const exPts = [V3(sEx.x + 0.1, sEx.y - 0.4, 0), V3(sEx.x - 0.1, sEx.y + 1.2, 0), V3(4.6, D + 3.0, 0), V3(7.6, D + 3.6, 0), V3(11.5, D + 2.6, 0), V3(14.5, D - 2, 0), V3(15.5, D - 12, 0)];
    const inPort = makePort(ctx, "intakePort", inPts, 1.3, portM, { color: "#7fd8ff", count: 46 });
    const exPort = makePort(ctx, "exhaustPort", exPts, 1.3, M.mat("exGlass", { color: "#e8c8b0", alpha: 0.22, spec: 0.8 }), { color: "#c9a27a", count: 46 });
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
    ctx.label("흡기 밸브", vIn.seat.add(V3(-0.6, 1.2, -1.2)), { cls: "cool", ...MD });
    ctx.label("배기 밸브", vEx.seat.add(V3(0.6, 1.2, -1.2)), { cls: "hot", ...MD });
    ctx.label("흡기 캠축", vIn.camCenter.add(V3(0, 2.4, -1)), MD);
    ctx.label("배기 캠축", vEx.camCenter.add(V3(0, 2.4, -1)), MD);
    ctx.label("점화 플러그", V3(0.6, D + 7.6, -1), MD);
    ctx.label("스로틀 밸브", V3(-17.8, D + 13.4, -1), MD);
    ctx.label("연료 분사기", V3(-9.2, D + 9.4, -0.6), MD);
    ctx.label("배기관 · 촉매", V3(15.5, D - 14, -2.2), { cls: "hot", ...MD });
    ctx.label("플라이휠", V3(-10, -6, 12.2), MD);
    ctx.label("오일 팬", V3(6, -11.5, -6.6), MD);
    const tStroke = ctx.label("", V3(0, D + 1.6, -R - 0.6), { cls: "big", maxDist: 200 });

    // ── 상태 ──
    const st = { phi: 330, hold: false, target: -1, cyc: null as Cycle | null, key: "", pure: false };
    const helpers = [gas.gas, gas.flame, inPort.flow.mesh, exPort.flow.mesh, spray.mesh];
    const recompute = () => {
      const k = `${ctx.num("rpm")}|${ctx.num("throttle")}|${ctx.num("adv")}`;
      if (k === st.key && st.cyc) return st.cyc;
      st.key = k;
      st.cyc = computeCycle({ rpm: ctx.num("rpm"), throttle: ctx.num("throttle") / 100, advance: ctx.num("adv") });
      return st.cyc;
    };
    const at = (arr: Float32Array, phi: number) => { const i = Math.floor(phi), j = (i + 1) % 720, u = phi - i; return lerp(arr[i % 720], arr[j], u); };
    const pistonVel = (phi: number) => (volume((phi + 1) % 360) - volume(phi % 360)); // cm³/°

    return {
      defaultCam: "front",
      graphNote: "",
      cams: {
        front: { label: "앞에서 (단면)", target: [0, 13, 0], alpha: -Math.PI / 2, beta: 1.5, radius: 96 },
        chamber: { label: "연소실 가까이", target: [0, D - 1, 0], alpha: -Math.PI / 2 - 0.12, beta: 1.42, radius: 30 },
        valves: { label: "밸브 · 캠", target: [0, D + 8, 0], alpha: -Math.PI / 2 - 0.3, beta: 1.3, radius: 36 },
        crank: { label: "크랭크 · 로드", target: [0, 2, 0], alpha: -Math.PI / 2 + 0.45, beta: 1.32, radius: 40 },
        side: { label: "비스듬히", target: [0, 10, 2], alpha: -Math.PI / 2 - 0.75, beta: 1.15, radius: 90 },
        belt: { label: "뒤 (타이밍 벨트)", target: [0, 18, 12], alpha: Math.PI / 2 - 0.35, beta: 1.25, radius: 80 },
      },
      action(a) {
        if (a === "step") { st.hold = false; st.target = (Math.floor(wrap(st.phi + 0.5, 720) / 180) + 1) * 180; }
        if (a === "run") { st.hold = false; st.target = -1; }
      },
      stroke: () => strokeOf(st.phi),
      setPure(on) { st.pure = on; for (const m of helpers) m.setEnabled(!on); },
      update(dt) {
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
        thr.rotation.z = -0.5 + (ctx.num("throttle") / 100) * (Math.PI / 2 - 0.15);
        beltTeeth.update(dt, -((4 * Math.PI) / sec) * 2.4 / beltLen);
        tStroke.set(`${STROKE_NAMES[strokeOf(phi)]} 행정`);
      },
      readouts() {
        const cyc = recompute(), phi = st.phi, rpm = ctx.num("rpm");
        const p = at(cyc.p, phi), V = volume(phi % 360), T = at(cyc.T, phi);
        const bmep = cyc.imep - fmep(rpm) / 4;    // 실린더 하나: 마찰을 4기통 기준의 1/4 로 나눠 가짐
        const torque = (Math.max(0, bmep) * 1e5 * GEO.vd * 1e-6) / (4 * Math.PI);
        const kW = (torque * rpm * 2 * Math.PI) / 60 / 1000;
        const lin = vIn.lift() * 10, lex = vEx.lift() * 10;
        return [
          ["사이클 각 (크랭크 각)", `${phi.toFixed(0)}° (${(phi % 360).toFixed(0)}°)`],
          ["행정", STROKE_NAMES[strokeOf(phi)], "val"],
          ["흡기 밸브 · 배기 밸브", `${lin > 0.1 ? lin.toFixed(1) + " mm 열림" : "닫힘"} · ${lex > 0.1 ? lex.toFixed(1) + " mm 열림" : "닫힘"}`],
          ["실린더 부피", `${V.toFixed(0)} cm³`],
          ["실린더 압력", `${p.toFixed(1)} bar`, p > 30 ? "hot" : ""],
          ["기체 온도", `${(T - 273).toFixed(0)} °C`, T > 1200 ? "hot" : ""],
          ["최고 압력 (상사점 뒤)", `${cyc.pmax.toFixed(0)} bar (${(cyc.phiPmax - 360).toFixed(0)}°)`, cyc.knock ? "bad" : ""],
          ["노킹", cyc.knock ? "위험 — 점화가 너무 이르다" : "없음", cyc.knock ? "bad" : "good"],
          ["도시 열효율 (일 ÷ 연료 열)", `${(cyc.eta * 100).toFixed(0)} %`, "good"],
          ["한 사이클의 일 (P-V 고리 넓이)", `${cyc.W.toFixed(0)} J`],
          ["이 실린더 토크 · 출력", `${torque.toFixed(0)} N·m · ${kW.toFixed(1)} kW`, "good"],
          ["흡기관 압력", `${cyc.pint.toFixed(2)} bar`],
          ["실제 1초 폭발 횟수", `${(rpm / 120).toFixed(0)} 번 (${rpm} rpm)`],
        ];
      },
      draw(g, w, h) { const cyc = recompute(); drawCycleGraph(g, w, h, cyc, st.phi, String(ctx.val("graph"))); },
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
