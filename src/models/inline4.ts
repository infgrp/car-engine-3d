/* 직렬 4기통 DOHC 16밸브 엔진 — 크랭크축을 따라 세로로 잘라 본 모형
 *  엔진 좌표: 크랭크축 = z 축(실린더 1 이 −z 앞쪽), 흡기 = −x 쪽, 배기 = +x 쪽. 잘라 낸 쪽 = x < 0 (카메라 쪽) */
import { Color3, DynamicTexture, Matrix, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3, type AbstractMesh } from "@babylonjs/core";
import { addShell, extrudeY, extrudeZ, info, pipe, slabWithBores, spline } from "../core/geom";
import type { Ctx, Model, ModelApi } from "../core/types";
import { TAU, V3, clamp, lerp, rad, wrap } from "../core/util";
import { GEO, STROKE_NAMES, computeCycle, fmep, strokeOf, volume, type Cycle } from "../engine/cycle";
import { Flow, makeArrow, makeCrankshaft, makeGas, makePistonRod, makePort, makeSparkPlug, makeValve } from "../engine/parts";
import { crossed } from "../core/audio";
import { cycleSeconds, speedControls } from "./common";
import { drawCycleGraph } from "./graph";
import { beltLoop } from "./single";
import { drawTimingGraph } from "./timingGraph";
import { FINAL, GEARS, TIRE_R, buildBearings, buildDrivetrain, buildFiringDial, buildRadiator, buildTurbo } from "./i4extras";
import { makeMolecules } from "../engine/molecules";

const P = 9.6;                                 // 실린더 간격
const CZ = [-1.5 * P, -0.5 * P, 0.5 * P, 1.5 * P];
const FIRE = [1, 3, 4, 2];                     // 점화 순서
const OFF = [0, 540, 180, 360];                // 실린더 1~4 의 사이클 위상 지연 (1-3-4-2)
const COLS = ["#ff6b5a", "#ffd23f", "#5dff8a", "#58b6ff"];

/** 흡기 캠 위상(VVT, 크랭크 각 °): 중간 회전·부하에서 앞당긴다 */
const vvtOf = (rpm: number, th: number) => Math.round(clamp(32 * (0.35 + 0.65 * th) * (1 - Math.abs(rpm - 3200) / 3800), 0, 30));

export const inline4: Model = {
  id: "inline4",
  name: "직렬 4기통 DOHC 16밸브 엔진",
  short: "직렬 4기통",
  icon: "⚙",
  sub: "실린더 넷이 한 줄로 서서 1-3-4-2 순서로 번갈아 폭발한다. 크랭크축이 반 바퀴 돌 때마다 한 번씩 폭발해 회전이 고르다",
  chain: ["연료의 화학 에너지", "4개 실린더의 폭발", "크랭크축의 회전", "변속기 · 바퀴 / 발전기"],
  controls: [
    { id: "rpm", label: "엔진 회전수", min: 700, max: 7000, step: 100, value: 2500, unit: " rpm" },
    { id: "throttle", label: "가속 페달 (스로틀 열림)", min: 5, max: 100, step: 1, value: 70, unit: " %" },
    { id: "adv", label: "점화 시기 (상사점 전)", min: 0, max: 45, step: 1, value: 22, unit: "°" },
    ...speedControls(30),
    { id: "vvtOn", type: "check", label: "가변 밸브 타이밍 (VVT) 켜기", value: true, hint: "회전수와 가속 페달에 따라 흡기 캠의 위상을 바꾼다" },
    { id: "graph", type: "select", label: "그래프", value: "torque", options: [["torque", "실린더마다의 토크와 합"], ["timing", "밸브 타이밍 (1번 실린더)"], ["pv", "1번 실린더 P-V 선도"]] },
    { id: "turbo", type: "check", label: "터보차저 · 인터쿨러 달기", value: false, hint: "배기가스로 터빈을 돌려 공기를 눌러 넣는다. 회전수가 오르면 과급 압력이 늦게 따라 오른다(터보 랙)" },
    { id: "gear", type: "select", label: "변속 단수", value: "3", options: [["1", "1단 (3.58)"], ["2", "2단 (2.02)"], ["3", "3단 (1.35)"], ["4", "4단 (1.00 직결)"], ["5", "5단 (0.81)"]] },
    { id: "clutch", type: "check", label: "클러치 페달 밟기 (동력 끊기)", value: false },
    { id: "inj", type: "select", label: "연료 분사 방식", value: "port", options: [["port", "흡기 포트 분사 (MPI, 약 4 bar)"], ["gdi", "실린더 직접 분사 (GDI, 약 200 bar)"]] },
    { type: "button", label: "🔑 시동 끄기 / 걸기", action: "key" },
    { id: "showMol", type: "check", label: "실린더 속 알갱이 (공기 · 연료 · CO₂ · H₂O)", value: true },
    { id: "hideIntake", type: "check", label: "흡기 다기관·연료 레일 숨기기", value: false },
    { id: "showFluids", type: "check", label: "엔진 오일·냉각수 흐름 보이기", value: true },
  ],
  explain: `
    <h3>왜 실린더가 여럿일까?</h3>
    <p>실린더 하나는 크랭크축 두 바퀴(720°)에 한 번만 폭발해 힘이 들쭉날쭉하다. 실린더 넷을 180° 씩 어긋나게 폭발시키면 <b>반 바퀴마다 한 번</b> 폭발이 일어나 회전이 훨씬 고르고, 같은 크기에서 더 큰 힘을 낸다.</p>
    <h3>점화 순서 1-3-4-2</h3>
    <p>1·4 번 크랭크 핀은 같은 쪽, 2·3 번은 반대쪽에 있다. 그래서 1·4 번 피스톤이 함께 오르내리고 2·3 번이 반대로 움직인다. 같이 움직이는 짝 가운데 하나는 압축, 하나는 배기 행정이라 폭발은 1 → 3 → 4 → 2 순서로 이어진다.</p>
    <h3>잘라 보기에서 밸브를 보는 법</h3>
    <p>실린더마다 흡기 밸브 2 개는 흡기 쪽(앞)에, 배기 밸브 2 개는 배기 쪽(뒤)에 있어 옆에서 보면 배기 밸브가 흡기 밸브 뒤에 숨는다. 그래서 '잘라 보기'에서는 실린더마다 <b>흡기 밸브 하나를 잘라 내고 헤드를 반투명하게</b> 하여, 흡기 밸브(파랑) 하나와 배기 밸브(주황) 하나가 나란히 보이게 했다. 흡입 행정에서는 흡기 밸브만, 배기 행정에서는 배기 밸브만 열린다(상사점 근처 잠깐 동안은 둘 다 열리는 밸브 겹침).</p>
    <h3>DOHC 16밸브 · 가변 밸브 타이밍</h3>
    <p>흡기·배기 캠축이 따로 있고 실린더마다 흡기 2 · 배기 2 밸브가 있다. 흡기 캠 풀리 속 <b>VVT 위상기</b>는 엔진 오일 압력으로 캠축을 풀리보다 몇십 도 앞당기거나 늦춘다. 밸브가 닫히는 때와 두 밸브가 함께 열리는 겹침을 조절해 회전수마다 숨을 잘 쉬게 하고 연비와 배기가스를 좋게 한다('밸브 타이밍' 그래프).</p>
    <h3>엔진을 돕는 장치들</h3>
    <ul>
      <li><b>연료 계통</b>: 연료 펌프가 보낸 휘발유가 연료 레일에 고압으로 모이고, 실린더마다의 인젝터가 흡기 행정 직전에 흡기 통로로 뿜는다.</li>
      <li><b>엔진 제어 장치(ECU)</b>: 크랭크·캠 위치 센서(톱니 바퀴의 빠진 이 두 개가 기준), 산소 센서, 노크 센서의 신호로 언제 얼마나 연료를 뿜고 언제 불꽃을 튀길지 1초에 수천 번 계산한다.</li>
      <li><b>윤활</b>: 크랭크축 앞의 오일 펌프가 오일 팬의 오일을 빨아 필터로 거른 뒤 메인 갤러리를 거쳐 베어링마다 보낸다(주황 알갱이).</li>
      <li><b>냉각</b>: 물 펌프가 냉각수를 블록 → 헤드 → 서모스탯 → 라디에이터로 돌린다(파랑 → 빨강).</li>
      <li><b>밸런스 축</b>: 직렬 4기통은 피스톤이 위·아래에서 빨라지는 정도가 달라 크랭크 두 배 빠르기의 떨림(2차 진동)이 남는다. 오일 팬 속 두 축이 서로 반대로 크랭크의 두 배로 돌며 이 떨림을 지운다.</li>
      <li><b>교류 발전기</b>: 보조 벨트로 돌며 <span class="key">전자기 유도</span>로 전기를 만들어 배터리를 충전한다.</li>
    </ul>
    <h3>시동 걸기 ('🔑 시동 끄기 / 걸기')</h3>
    <p>엔진은 스스로 돌기 시작하지 못한다. 열쇠를 돌리면 <b>시동 모터</b>의 피니언이 튀어나가 플라이휠 링 기어에 물리고 크랭크축을 1분에 200 ~ 300 바퀴로 돌린다(크랭킹). 그동안 피스톤이 공기를 빨아들이고 누르며, ECU 는 크랭크·캠 위치 센서로 실린더 위치를 알아낸 뒤 연료를 뿜고 불꽃을 튀긴다. 첫 폭발이 일어나 엔진이 스스로 돌면 피니언이 빠지고 공회전(약 750 rpm)으로 안정된다.</p>
    <h3>배기 펄스 — 실린더마다 나가는 배기</h3>
    <p>배기 밸브가 열릴 때마다 그 실린더의 배기 헤더 관 하나가 뜨겁게 번쩍이며 탄 가스 덩어리(펄스)가 모음관으로 달려간다. 1-3-4-2 순서로 크랭크 반 바퀴마다 하나씩 번갈아 나가며, 짝지은 관(1·4 / 2·3)이 서로의 펄스로 배기를 빨아내도록 돕는다.</p>
    <h3>직접 분사 (GDI)</h3>
    <p>포트 분사는 흡기 통로에 약 4 기압으로 연료를 뿜지만, 직접 분사는 캠이 돌리는 <b>고압 연료 펌프</b>로 약 200 기압까지 올려 실린더 속에 직접 뿜는다. 연료가 실린더 안에서 증발하며 공기를 식혀 노킹이 줄어 압축비를 높일 수 있고, 연료량을 더 정확히 맞출 수 있다.</p>
    <h3>배기가스 재순환 (EGR) · 블로바이 (PCV)</h3>
    <ul>
      <li><b>EGR</b>: 가볍게 달릴 때 배기가스 일부를 식혀 흡기로 되돌린다. 타지 않는 가스가 섞여 연소 온도가 낮아지므로 질소 산화물(NOx)이 줄고, 스로틀을 더 열어도 되므로 펌프 손실도 준다.</li>
      <li><b>PCV</b>: 피스톤 링 틈으로 크랭크실에 새어 든 연소 가스(블로바이)를 대기로 버리지 않고 흡기로 빨아들여 다시 태운다.</li>
      <li><b>피스톤 냉각 오일 분사</b>: 블록 아래의 노즐이 피스톤 아래쪽에 오일을 뿜어 뜨거운 피스톤 머리를 식힌다(특히 터보 엔진).</li>
    </ul>
    <h3>터보차저 ('터보차저 · 인터쿨러 달기')</h3>
    <p>버려지던 배기가스의 에너지로 터빈을 돌리고, 같은 축의 컴프레서가 공기를 눌러 실린더에 더 많이 넣는다. 공기가 많으면 연료도 더 넣을 수 있어 <b>같은 2.0 L 로 더 큰 힘</b>을 낸다. 눌린 공기는 뜨거워져 밀도가 낮아지므로 <b>인터쿨러</b>에서 식힌다. 배기가 충분해야 터빈이 빨리 돌므로, 가속 페달을 밟아도 과급이 조금 늦게 올라온다(<b>터보 랙</b>). 과급하면 압축 끝 온도·압력이 높아 노킹이 잘 일어나므로 점화를 늦춘다.</p>
    <h3>클러치와 변속기</h3>
    <p>클러치는 플라이휠과 변속기 사이의 마찰판으로, 밟으면 엔진의 회전을 끊어 기어를 바꾸거나 멈춰 설 수 있게 한다. 변속기는 기어 크기의 비로 회전을 줄여 힘(토크)을 키운다. 바퀴의 토크 = 엔진 토크 × 기어비 × 종감속비(4.06) — 1단은 힘이 세지만 느리고, 5단은 빠르지만 힘이 약하다.</p>
    <p class="note">'🎬 작동만 보기'를 누르면 이름표·기체 색·흐름 알갱이·옆 판을 감추고 엔진의 움직임만 넓게 본다(P 키, Esc 로 돌아옴).</p>`,
  build(ctx: Ctx): ModelApi {
    const { scene, M } = ctx;
    const D = GEO.deck, R = GEO.bore / 2, MD = { maxDist: 150 };
    const L0 = -2 * P - 1.6, L1 = 2 * P + 1.6;
    const swap = (poly: [number, number][]) => poly.map(([a, b]) => [b, a] as [number, number]);
    const slab = (name: string, w: number, y0: number, y1: number, bores: boolean, cut: boolean, a0 = L0, a1 = L1) => {
      const poly = bores ? slabWithBores(a0, a1, w, CZ, R, cut) : (cut ? [[a0, 0], [a0, -w], [a1, -w], [a1, 0]] as [number, number][] : [[a0, 0], [a1, 0], [a1, w], [a0, w]] as [number, number][]);
      return extrudeY(scene, name, swap(poly), y0, y1);
    };
    const pair = (name: string, w: number, y0: number, y1: number, bores: boolean, mat = M.iron, a0 = L0, a1 = L1) => {
      const b = slab(name, w, y0, y1, bores, false, a0, a1), c = slab(name + "Cut", w, y0, y1, bores, true, a0, a1);
      addShell(ctx, b, c, mat); return b;
    };
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const b = MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene); b.position.set(x, y, z); return b; };
    const cyl = (name: string, d: number, h: number, p: Vector3, axis: "x" | "y" | "z", mat = M.steel, tess = 32) => {
      const c = MeshBuilder.CreateCylinder(name, { height: h, diameter: d, tessellation: tess }, scene);
      if (axis === "x") c.rotation.z = Math.PI / 2; else if (axis === "z") c.rotation.x = Math.PI / 2;
      c.position.copyFrom(p); c.material = mat; return c;
    };
    const helpers: AbstractMesh[] = [];          // '작동만 보기'에서 감출 설명용 표시
    const intakeParts: AbstractMesh[] = [];
    const fluidParts: AbstractMesh[] = [];

    /* ── 블록 · 헤드 · 크랭크실 ── */
    const blk = pair("block", 7.4, 6, D, true);
    info(blk, "실린더 블록", "실린더 네 개를 한 덩어리로 부어 만든 블록. 실린더 사이 벽 속에 냉각수 통로가 지나간다. 크랭크축을 따라 세로로 잘라 앞쪽 반을 떼어 냈다.");
    // 헤드는 반투명: 뒤쪽(배기 쪽) 반 속의 배기 밸브 줄기 · 스프링이 비쳐 보이게
    const headGlass = M.mat("headGlass", { color: "#c9cfd4", alpha: 0.3, spec: 0.6, double: true });
    for (const hd of [pair("headC", 7.8, D, D + 1.0, true, headGlass), pair("headS", 7.8, D + 1.0, D + 5.5, false, headGlass)])
      info(hd, "실린더 헤드", "네 실린더의 연소실 지붕과 16 개의 밸브 구멍, 흡기·배기 통로가 있는 알루미늄 덩어리.");
    const gasket = box(15.6, 0.16, L1 - L0, 3.9, D - 0.02, 0); gasket.scaling.x = 0.5; gasket.material = M.mat("gasketMat", { color: "#3a3f45", metal: true });
    info(gasket, "헤드 개스킷", "블록과 헤드 사이를 막는 얇은 금속판.");
    const rib = MeshBuilder.CreateBox("rib", { width: 0.8, height: D - 7, depth: 0.9 }, scene); rib.material = M.iron;
    for (let k = -2; k <= 2; k++) rib.thinInstanceAdd(Matrix.Translation(7.8, (D + 7) / 2, k * P));
    const ccB = Mesh.MergeMeshes([box(0.7, 16, L1 - L0 + 1.2, 10, -2, 0), box(10, 16, 0.7, 5, -2, L0 - 0.3), box(10, 16, 0.7, 5, -2, L1 + 0.3)], true)!;
    const ccF = Mesh.MergeMeshes([box(0.7, 16, L1 - L0 + 1.2, -10, -2, 0), box(10, 16, 0.7, -5, -2, L0 - 0.3), box(10, 16, 0.7, -5, -2, L1 + 0.3)], true)!;
    addShell(ctx, ccB, ccF, M.iron);
    info(ccB, "크랭크실", "크랭크축이 도는 블록 아래쪽. 메인 베어링 5 개가 크랭크축을 받친다.");
    const panM = M.mat("panMat", { color: "#4a5058", metal: true });
    const panB = Mesh.MergeMeshes([box(20, 0.5, L1 - L0 + 1.2, 0, -14.2, 0), box(0.5, 4.2, L1 - L0 + 1.2, 10, -12.1, 0), box(20, 4.2, 0.5, 0, -12.1, L1 + 0.35), box(20, 4.2, 0.5, 0, -12.1, L0 - 0.35)], true)!;
    const panF = box(0.5, 4.2, L1 - L0 + 1.2, -10, -12.1, 0);
    addShell(ctx, panB, panF, panM);
    cyl("drainPlug", 1.2, 0.8, V3(4, -14.6, 12), "y", M.brass);
    const oil = MeshBuilder.CreateGround("oil", { width: 19.4, height: L1 - L0 + 0.6 }, scene); oil.position.set(0, -12.6, 0); oil.material = M.mat("oilMat", { color: "#b5761c", spec: 0.9, power: 80, alpha: 0.85 });
    info(panB, "오일 팬", "엔진 오일 약 4 L 를 담는다. 바닥의 드레인 플러그로 오일을 갈 때 뺀다.");
    const wj = MeshBuilder.CreateBox("waterJacket", { width: 0.05, height: D - 9, depth: 1.0 }, scene); wj.material = M.mat("coolant", { color: "#2e86d8", emissive: "#06182e" }); ctx.glow.addExcludedMesh(wj);
    for (const z of [...CZ.map((c) => c - R - 0.6), CZ[3] + R + 0.6]) wj.thinInstanceAdd(Matrix.Translation(-0.02, (D + 9) / 2 - 0.4, z));
    info(wj, "냉각수 통로", "실린더 사이와 둘레를 흐르는 냉각수 길.");
    const mainCap = MeshBuilder.CreateBox("mainCap", { width: 9, height: 2.4, depth: 2.2 }, scene); mainCap.material = M.forged;
    for (let k = -2; k <= 2; k++) mainCap.thinInstanceAdd(Matrix.Translation(0, -3.6, k * P));
    info(mainCap, "메인 베어링 캡", "크랭크축의 메인 저널을 블록에 붙들어 매는 받침. 5 곳에서 크랭크축을 받친다.");
    const capBolt = MeshBuilder.CreateCylinder("capBolt", { height: 3.4, diameter: 0.7 }, scene); capBolt.material = M.darkSteel;
    for (let k = -2; k <= 2; k++) for (const bx of [-3.4, 3.4]) capBolt.thinInstanceAdd(Matrix.Translation(bx, -3.4, k * P));

    /* ── 크랭크축 · 피스톤 · 로드 · 밸브 ── */
    const crank = makeCrankshaft(ctx, CZ.map((z, i) => ({ z, angle: i === 0 || i === 3 ? 0 : 180 })), { mainZ: [-2, -1, 0, 1, 2].map((k) => k * P), noseZ: L0 - 9, tailZ: L1 + 4 });
    const units = CZ.map((z, i) => {
      const pr = makePistonRod(ctx, 0, String(i + 1), z);
      const vs = [makeValve(ctx, "in", 0, z - 1.25, { k: 0.78, glow: true }), makeValve(ctx, "in", 0, z + 1.25, { k: 0.78, glow: true }), makeValve(ctx, "ex", 0, z - 1.25, { k: 0.78, glow: true }), makeValve(ctx, "ex", 0, z + 1.25, { k: 0.78, glow: true })];
      const plug = makeSparkPlug(ctx, 0, z);
      const gas = makeGas(ctx, 0, z);
      helpers.push(gas.gas, gas.flame);
      return { z, pr, vs, plug, gas, i };
    });
    const camC = [units[0].vs[0].camCenter, units[0].vs[2].camCenter];
    for (const [k, c] of camC.entries()) {
      const sh = cyl("camShaft", 2.0, L1 - L0 + 8, V3(c.x, c.y, (L0 + L1) / 2 - 4), "z", M.forged, 24);
      info(sh, k ? "배기 캠축" : "흡기 캠축", "캠 8 개가 붙은 축. 실린더마다 밸브 두 개를 함께 연다. 크랭크축의 절반 빠르기로 돈다.");
      const capM = MeshBuilder.CreateBox("camCap", { width: 3.4, height: 1.2, depth: 1.4 }, scene); capM.material = M.alu;
      for (let j = 0; j <= 4; j++) capM.thinInstanceAdd(Matrix.Translation(c.x, c.y + 1.2, L0 + 1.2 + j * ((L1 - L0 - 2.4) / 4)));
      info(capM, "캠 베어링 캡", "캠축을 헤드 위에 붙들어 맨다. 사이로 오일이 흘러 캠과 버킷을 적신다.");
    }
    const coverM = M.mat("coverMat", { color: "#b23a30", spec: 0.45, double: true });
    const cover = pair("camCover", 8.6, D + 15.8, D + 17.4, false, coverM, L0, L1);
    { const sh = ctx.shells[ctx.shells.length - 1]; const dummy = new Mesh("coverDummy", scene); dummy.isVisible = false; sh.shell.isVisible = false; ctx.shells[ctx.shells.length - 1] = { shell: dummy, cut: sh.shell, fullMat: coverM };
      ctx.shells.push({ shell: new Mesh("coverDummy2", scene), cut: sh.cut, fullMat: coverM }); }   // 잘라 보기에서는 덮개 윗판을 통째로 걷어 밸브가 보이게
    addShell(ctx, box(0.6, 10.4, L1 - L0, 8.6, D + 10.6, 0), box(0.6, 10.4, L1 - L0, -8.6, D + 10.6, 0), coverM);
    info(cover, "헤드 커버", "캠축과 16 개 밸브 기구를 덮는 덮개.");
    const capOil = cyl("oilCap", 3.2, 1.0, V3(4.5, D + 17.9, CZ[1]), "y", M.black); info(capOil, "오일 주입구", "엔진 오일을 붓는 마개.");
    const dip = pipe(scene, "dipTube", [V3(-8.6, -10, 10), V3(-9.2, 8, 10), V3(-10.2, D + 2, 10.5)], 0.25, M.steel);
    const dipH = MeshBuilder.CreateTorus("dipHandle", { diameter: 1.6, thickness: 0.35, tessellation: 24 }, scene); dipH.position.set(-10.3, D + 2.8, 10.5); dipH.rotation.x = Math.PI / 2; dipH.material = M.mat("dipMat", { color: "#ffc61a", spec: 0.4 });
    info(dip, "오일 게이지", "오일 팬까지 꽂혀 있는 막대. 빼 보면 오일이 묻은 높이로 양을 잰다.");
    info(dipH, "오일 게이지", "노란 손잡이를 당겨 오일 양을 확인한다.");

    /* ── 흡기: 서지 탱크 · 러너 · 스로틀 · 연료 레일 · 인젝터 ── */
    const ports: { inF: Flow; exF: Flow; inPath: Vector3[]; exPath: Vector3[] }[] = [];
    const sprays: Flow[] = [];
    const exPortMs: StandardMaterial[] = [];
    const portM = M.mat("portGlass", { color: "#cfe8ff", alpha: 0.22, spec: 0.8 });
    for (const u of units) {
      const s = u.vs[0].seat, e = u.vs[2].seat, z = u.z;
      const ip = makePort(ctx, "inPort", [V3(-18.5, D + 11.5, z), V3(-15.5, D + 7.6, z), V3(-11, D + 5.4, z), V3(-7.6, D + 4.0, z), V3(-4.6, D + 3.1, z), V3(s.x - 0.1, s.y + 1.2, z), V3(s.x + 0.1, s.y - 0.4, z)], 1.25, portM, { color: "#7fd8ff", count: 26 });
      const exMi = M.mat("exGlass" + u.i, { color: "#e8c8b0", alpha: 0.26, spec: 0.8, unique: true }); exPortMs.push(exMi);
      const ep = makePort(ctx, "exPort", [V3(e.x + 0.1, e.y - 0.4, z), V3(e.x - 0.1, e.y + 1.2, z), V3(4.6, D + 3.0, z), V3(7.6, D + 3.6, z), V3(10.4, D + 2.6, z)], 1.2, exMi, { color: "#ff9a4a", count: 22 });
      intakeParts.push(ip.mesh); helpers.push(ip.flow.mesh, ep.flow.mesh);
      ports.push({ inF: ip.flow, exF: ep.flow, inPath: ip.path, exPath: ep.path });
      const a = V3(-12.6, D + 8.4, z), b = V3(-9.6, D + 5.6, z), dir = b.subtract(a), len = dir.length();
      const inj = MeshBuilder.CreateCylinder("injector", { height: len, diameterTop: 1.2, diameterBottom: 0.6, tessellation: 16 }, scene);
      inj.position.copyFrom(a.add(b).scale(0.5)); inj.rotationQuaternion = Quaternion.FromUnitVectorsToRef(new Vector3(0, -1, 0), dir.normalize(), new Quaternion()); inj.material = M.mat("injMat", { color: "#2f3d4a", spec: 0.4 });
      info(inj, "인젝터 (연료 분사기)", "ECU 의 전기 신호로 1000 분의 몇 초 동안 열려 휘발유를 안개처럼 흡기 통로에 뿜는다. 뿜는 시간이 연료량이다.");
      intakeParts.push(inj);
      const spray = new Flow(scene, "fuelSpray", [V3(-9.4, D + 5.3, z), V3(-6.4, D + 3.6, z)], { count: 22, size: 0.17, color: "#ffe08a", spread: 0.8 });
      sprays.push(spray); helpers.push(spray.mesh);
    }
    const plenumM = M.mat("plenumMat", { color: "#5b6672", alpha: 0.3, spec: 0.6 });
    const plenum = MeshBuilder.CreateCapsule("plenum", { radius: 3.2, height: L1 - L0 + 2, orientation: new Vector3(0, 0, 1), tessellation: 24 }, scene); plenum.position.set(-19.5, D + 13, 0); plenum.material = plenumM; plenum.metadata = { noShadow: true, noOcclude: true };
    const tbody = cyl("throttleBody", 4.6, 4, V3(-19.5, D + 13, L0 - 2.4), "z", M.alu);
    const tPlate = cyl("throttlePlate", 4.0, 0.15, V3(-19.5, D + 13, L0 - 4.2), "y", M.brass);
    const tMotor = box(3, 3, 2.6, -16.5, D + 13, L0 - 2.4); tMotor.material = M.black;
    const intakeDuct = pipe(scene, "airDuct", spline([V3(-19.5, D + 13, L0 - 4.4), V3(-19.5, D + 13, L0 - 12), V3(-24, D + 16, L0 - 18)], 8), 2.4, M.mat("ductMat", { color: "#2a2f35", spec: 0.2 }));
    const map = box(1.4, 1.0, 1.6, -19.5, D + 16.6, CZ[2]); map.material = M.black;
    info(plenum, "흡기 다기관 (서지 탱크)", "스로틀을 지난 공기를 모았다가 네 러너로 고르게 나눠 준다. 러너 길이가 공기의 맥동을 이용해 흡입을 돕는다.");
    info(tbody, "전자식 스로틀 바디", "가속 페달 센서의 신호로 ECU 가 모터를 돌려 스로틀 밸브를 연다(드라이브 바이 와이어).");
    info(intakeDuct, "흡기 덕트", "공기 거르개에서 온 공기가 스로틀로 들어가는 관. 공기 유량 센서가 들어오는 공기의 양을 잰다.");
    info(map, "흡기압 센서 (MAP)", "서지 탱크 속 압력을 재어 ECU 가 공기량을 계산한다.");
    intakeParts.push(plenum, tbody, tPlate, tMotor, map);
    const rail = cyl("fuelRail", 1.6, L1 - L0 + 2, V3(-12.6, D + 8.6, 0), "z", M.mat("railMat", { color: "#c9cfd4", metal: true }));
    const fuelLine = pipe(scene, "fuelLine", spline([V3(-12.6, D + 8.6, L1 + 1), V3(-13, D + 6, L1 + 4), V3(-15, -6, L1 + 8)], 8), 0.35, M.mat("fuelLineMat", { color: "#3f6b2e", spec: 0.3 }));
    const reg = cyl("fuelReg", 1.6, 1.8, V3(-12.6, D + 10.0, L1 + 0.4), "y", M.brass);
    info(rail, "연료 레일", "연료 펌프가 보낸 휘발유를 약 3 ~ 4 기압으로 모아 두고 인젝터 넷에 나눠 준다.");
    info(fuelLine, "연료 관", "연료 탱크 속 연료 펌프에서 온 휘발유가 지난다.");
    info(reg, "연료 압력 조절기", "연료 레일의 압력을 일정하게 유지한다.");
    intakeParts.push(rail, fuelLine, reg);
    const railFlow = new Flow(scene, "railFlow", [V3(-12.6, D + 8.6, L1 + 0.6), V3(-12.6, D + 8.6, L0)], { count: 26, size: 0.3, color: "#ffe08a", spread: 0.4 });
    helpers.push(railFlow.mesh); intakeParts.push(railFlow.mesh);

    /* ── 배기: 4-2-1 헤더 · 열 차단판 · 산소 센서 · 촉매 ── */
    const hdrM = M.mat("headerMat", { color: "#8c7a6a", metal: true, unique: true });
    const mergeA = V3(16.2, D - 10.5, -3.2), mergeB = V3(16.2, D - 10.5, 3.2), coll = V3(15.6, D - 14, 0);
    const runnerMs: StandardMaterial[] = [], runnerFlows: Flow[] = [];
    units.forEach((u) => {
      const m = u.i === 0 || u.i === 3 ? mergeA : mergeB;
      const rp = spline([V3(10.4, D + 2.6, u.z), V3(13.4, D + 0.6, u.z), V3(15.4, D - 4, u.z * 0.75), V3(16, D - 8, m.z + (u.z - m.z) * 0.25), m], 10);
      const rm = M.mat("runnerMat" + u.i, { color: "#8c7a6a", metal: true, unique: true }); runnerMs.push(rm);
      const hp = pipe(scene, "header", rp, 1.05, rm, false);
      const rf = new Flow(scene, "pulse" + u.i, [...rp, coll, V3(15.6, D - 21, 0)], { count: 34, size: 0.5, color: "#ffb070", spread: 0.7 }); runnerFlows.push(rf);
      info(hp, "배기 헤더 (4-2-1)", "실린더마다의 배기관. 1·4 번과 2·3 번을 먼저 짝지어 합친 뒤 하나로 모은다 — 점화 간격이 고른 짝끼리 묶어 배기가 서로 방해하지 않고 오히려 빨아내게 한다.");
    });
    for (const m of [mergeA, mergeB]) pipe(scene, "header2", spline([m, V3(16, D - 12.4, m.z * 0.5), coll], 8), 1.25, hdrM, false);
    const cat = cyl("catalyst", 5, 7, V3(15.6, D - 24.5, 0), "y", M.mat("catMat", { color: "#9aa3ab", metal: true }));
    pipe(scene, "exDown", spline([V3(15.6, D - 28, 0), V3(15.6, D - 30, 0), V3(17.5, D - 31, 8), V3(17.5, D - 31, 48)], 8), 1.3, M.darkSteel);
    const shield = MeshBuilder.CreateCylinder("heatShield", { height: L1 - L0 - 2, diameter: 16, arc: 0.28, tessellation: 40, sideOrientation: Mesh.DOUBLESIDE }, scene);
    shield.rotation.x = Math.PI / 2; shield.rotation.z = -0.2; shield.position.set(9.5, D - 2, 0); shield.material = M.mat("shieldMat", { color: "#d8dde2", metal: true, alpha: 0.45 }); shield.metadata = { noShadow: true, noOcclude: true };
    const o2a = cyl("o2a", 1.0, 2.4, V3(17.6, D - 13.2, 0), "x", M.mat("o2Mat", { color: "#c9a227", metal: true })), o2b = cyl("o2b", 1.0, 2.4, V3(18.2, D - 29.5, 0), "x", M.mat("o2Mat", {}));
    info(cat, "삼원 촉매", "백금·팔라듐·로듐이 일산화 탄소·탄화수소는 산화시키고 질소 산화물은 환원시킨다. 연료와 공기가 이론 비율(14.7 : 1)일 때 가장 잘 일한다.");
    info(shield, "열 차단판", "수백 도로 달아오르는 배기 헤더의 열이 다른 부품에 닿지 않게 가린다.");
    info(o2a, "산소 센서 (촉매 앞)", "배기가스 속 산소가 많은지 적은지 재어 ECU 가 연료량을 이론 공연비로 맞춘다.");
    info(o2b, "산소 센서 (촉매 뒤)", "촉매가 제대로 일하는지 감시한다.");

    /* ── 앞쪽: 타이밍 벨트 · VVT 위상기 · 물 펌프 · 오일 펌프 · 보조 벨트 ── */
    const zT = L0 - 4.2, zA = L0 - 7.6;
    const crankPul = cyl("crankPulley", 4.6, 1.6, V3(0, 0, zT), "z"); crankPul.parent = crank.node;
    const accPul = cyl("accPulley", 11, 1.8, V3(0, 0, zA), "z", M.mat("dampMat", { color: "#3b4148", metal: true }), 48); accPul.parent = crank.node;
    const rib2 = MeshBuilder.CreateTorus("dampRib", { diameter: 11, thickness: 0.6, tessellation: 48 }, scene); rib2.rotation.x = Math.PI / 2; rib2.position.z = zA - 0.4; rib2.parent = crank.node; rib2.material = M.rubber;
    info(accPul, "크랭크 풀리 (진동 댐퍼)", "보조 벨트로 발전기·에어컨 압축기를 돌린다. 고무가 든 댐퍼가 크랭크축의 비틀림 떨림을 줄인다.");
    const camPul: TransformNode[] = [];
    camC.forEach((c, k) => {
      const n = new TransformNode("camPulN", scene); n.position.set(c.x, c.y, zT);
      const pm = MeshBuilder.CreateCylinder("camPulley", { height: 1.6, diameter: 9.2, tessellation: 48 }, scene); pm.rotation.x = Math.PI / 2; pm.parent = n; pm.material = M.steel;
      const mk = MeshBuilder.CreateBox("camMark", { width: 0.4, height: 2.6, depth: 0.2 }, scene); mk.position.set(0, 3.1, -0.9); mk.parent = n; mk.material = M.red;
      if (k === 0) {
        const ph = MeshBuilder.CreateCylinder("vvtPhaser", { height: 2.2, diameter: 5.6, tessellation: 40 }, scene); ph.rotation.x = Math.PI / 2; ph.position.z = -1.8; ph.parent = n; ph.material = M.mat("vvtMat", { color: "#d4b13c", metal: true });
        const vane = MeshBuilder.CreateBox("vvtVane", { width: 0.6, height: 2.4, depth: 0.3 }, scene); vane.parent = n; vane.position.z = -3.0; vane.material = M.darkSteel;
        for (let j = 0; j < 4; j++) vane.thinInstanceAdd(Matrix.RotationZ((j * Math.PI) / 2));
        info(ph, "VVT 위상기 (가변 밸브 타이밍)", "풀리와 캠축 사이의 날개 모양 방에 엔진 오일을 넣고 빼서, 캠축을 풀리보다 최대 30° 남짓(크랭크 각) 앞당기거나 늦춘다.");
      }
      info(pm, "캠 풀리", "크랭크 풀리보다 두 배 커서 절반 빠르기로 돈다.");
      camPul.push(n);
    });
    const wpC = V3(-6.5, 9, zT);
    const wp = cyl("wpPulley", 4.8, 1.6, wpC, "z");
    const wpBody = cyl("wpBody", 6.4, 2.2, V3(wpC.x, wpC.y, L0 - 1.8), "z", M.alu);
    info(wp, "물 펌프", "타이밍 벨트로 돌며 냉각수를 블록·헤드·라디에이터로 돌린다.");
    info(wpBody, "물 펌프", "속의 날개 바퀴(임펠러)가 냉각수를 밀어낸다.");
    const tens = cyl("tensioner", 3.2, 1.6, V3(6.5, 16, zT), "z", M.mat("tensMat", { color: "#e8ecef", spec: 0.4 }));
    info(tens, "텐셔너", "벨트를 알맞게 팽팽하게 당긴다.");
    const tPath = beltLoop([{ c: V3(0, 0, zT), r: 2.5 }, { c: wpC, r: 2.6 }, { c: V3(camC[0].x, camC[0].y, zT), r: 4.8 }, { c: V3(camC[1].x, camC[1].y, zT), r: 4.8 }, { c: V3(6.5, 16, zT), r: 1.8 }]);
    const tBelt = pipe(scene, "timingBelt", tPath, 0.4, M.mat("beltMat", { color: "#1f2328", spec: 0.2 }), false);
    info(tBelt, "타이밍 벨트", "크랭크축 한 바퀴에 캠축 반 바퀴 — 피스톤 위치와 밸브 여닫는 때를 맞춘다.");
    const tTeeth = new Flow(scene, "beltTeeth", tPath, { count: 110, size: 0.42, color: "#ffd23f", spread: 0 });
    const opump = cyl("oilPump", 10, 1.6, V3(0, -1, L0 - 1.6), "z", M.alu);
    info(opump, "오일 펌프", "크랭크축 앞끝이 직접 돌리는 펌프(로터 두 개가 맞물려 돈다). 오일 팬의 오일을 빨아 3 ~ 5 기압으로 엔진 곳곳에 보낸다.");
    const altC = V3(-11, 2, zA);
    const alt = new TransformNode("alternator", scene); alt.position.copyFrom(altC);
    const altBody = cyl("altBody", 9, 7, V3(altC.x, altC.y, zA + 4.2), "z", M.alu, 40);
    const altFin = MeshBuilder.CreateBox("altFin", { width: 0.3, height: 9.4, depth: 6 }, scene); altFin.material = M.alu; altFin.position.set(altC.x, altC.y, zA + 4.2);
    for (let j = 0; j < 6; j++) altFin.thinInstanceAdd(Matrix.RotationZ((j * Math.PI) / 6));
    const altPul = cyl("altPulley", 4.4, 1.8, V3(0, 0, 0), "z"); altPul.parent = alt;
    const fan = MeshBuilder.CreateBox("altFan", { width: 7, height: 0.4, depth: 0.5 }, scene); fan.parent = alt; fan.position.z = 1.4; fan.material = M.darkSteel;
    for (let k = 0; k < 6; k++) fan.thinInstanceAdd(Matrix.RotationZ((k * Math.PI) / 6));
    info(altBody, "교류 발전기 (얼터네이터)", "엔진이 벨트로 돌리는 발전기. 회전자(전자석)가 돌며 고정자 코일에 전자기 유도로 교류가 생기고, 다이오드가 직류로 바꿔 배터리를 충전한다 — 발전소 발전기의 작은 형.");
    const acPos = V3(9, -4, zA);
    const aPath = beltLoop([{ c: V3(0, 0, zA), r: 5.6 }, { c: altC, r: 2.3 }, { c: acPos, r: 3.4 }, { c: V3(1, 9.5, zA), r: 1.6 }]);
    const aBelt = pipe(scene, "accBelt", aPath, 0.35, M.mat("beltMat", {}), false);
    info(aBelt, "보조 벨트 (V 리브 벨트)", "크랭크 풀리에서 발전기·에어컨 압축기를 돌린다.");
    const aTeeth = new Flow(scene, "accRibs", aPath, { count: 80, size: 0.3, color: "#9aa3ab", spread: 0 });
    const acC = cyl("acComp", 6.8, 8, V3(acPos.x, acPos.y, zA + 4.6), "z", M.alu);
    cyl("acPulley", 6.8, 1.8, acPos, "z");
    info(acC, "에어컨 압축기", "냉매 기체를 압축해 에어컨을 돌린다. 켜면 엔진이 그만큼 힘을 더 써야 한다.");
    cyl("idler", 3.2, 1.6, V3(1, 9.5, zA), "z", M.mat("tensMat", {}));

    /* ── 뒤쪽: 플라이휠 · 링 기어 · 시동 모터 · 크랭크 위치 센서 ── */
    const fwN = new TransformNode("fwN", scene); fwN.parent = crank.node;
    const fw = cyl("flywheel", 27, 1.8, V3(0, 0, L1 + 2.6), "z", M.mat("flyMat", { color: "#7b858f", metal: true }), 64); fw.parent = fwN;
    const ring = MeshBuilder.CreateBox("ringTooth", { width: 0.5, height: 0.9, depth: 1.4 }, scene); ring.parent = fwN; ring.material = M.darkSteel;
    for (let k = 0; k < 120; k++) { const a = (k / 120) * TAU; ring.thinInstanceAdd(Matrix.Compose(Vector3.One(), Quaternion.RotationAxis(new Vector3(0, 0, 1), -a), V3(13.7 * Math.sin(a), 13.7 * Math.cos(a), L1 + 2.6))); }
    const fmk = MeshBuilder.CreateBox("flyMark", { width: 1, height: 3, depth: 0.1 }, scene); fmk.position.set(0, 11, L1 + 1.6); fmk.parent = fwN; fmk.material = M.red;
    info(fw, "플라이휠", "무거운 원판이 폭발 사이사이에도 회전을 고르게 이어 준다. 둘레의 링 기어에 시동 모터가 물리고, 뒤에 클러치와 변속기가 붙는다.");
    const tone = cyl("toneWheel", 12, 0.5, V3(0, 0, L1 + 0.9), "z", M.steel, 48); tone.parent = crank.node;
    const tooth = MeshBuilder.CreateBox("toneTooth", { width: 0.45, height: 0.7, depth: 0.5 }, scene); tooth.parent = crank.node; tooth.material = M.steel;
    for (let k = 0; k < 58; k++) { const a = (k / 60) * TAU; tooth.thinInstanceAdd(Matrix.Compose(Vector3.One(), Quaternion.RotationAxis(new Vector3(0, 0, 1), -a), V3(6.3 * Math.sin(a), 6.3 * Math.cos(a), L1 + 0.9))); }
    info(tone, "크랭크 위치 센서 톱니 (60 − 2)", "60 개 자리 가운데 2 개를 뺀 톱니 바퀴. 센서가 톱니가 지날 때마다 전압 펄스를 내고, 빠진 자리로 1번 실린더 상사점을 알아낸다 — 이것으로 ECU 가 회전수와 크랭크 각을 정확히 안다.");
    const ckp = cyl("ckpSensor", 1.2, 3, V3(-8.4, -1.5, L1 + 0.9), "x", M.black);
    info(ckp, "크랭크 위치 센서", "자석과 코일(또는 홀 소자)로 된 센서. 톱니가 지날 때 자기장이 바뀌어 전압이 생긴다(전자기 유도).");
    const cmp = cyl("cmpSensor", 1.0, 2.6, V3(camC[0].x, camC[0].y + 3.2, L1 - 0.6), "y", M.black);
    info(cmp, "캠 위치 센서", "흡기 캠축 끝의 돌기를 읽어 지금이 압축 행정인지 배기 행정인지 구별한다(크랭크는 두 바퀴마다 같은 자리이므로).");
    const starter = cyl("starter", 6, 11, V3(11.6, -9.6, L1 - 4), "z", M.mat("starterMat", { color: "#2b2f35", metal: true }));
    const sol = cyl("starterSol", 3.4, 6, V3(11.6, -5.6, L1 - 3), "z", M.alu);
    const pinion = cyl("starterPinion", 2.2, 1.6, V3(11.6, -9.6, L1 + 0.4), "z", M.darkSteel);
    const pinTooth = MeshBuilder.CreateBox("pinTooth", { width: 0.4, height: 0.5, depth: 1.6 }, scene); pinTooth.parent = pinion; pinTooth.rotation.x = -Math.PI / 2; pinTooth.material = M.darkSteel;
    for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; pinTooth.thinInstanceAdd(Matrix.Translation(1.15 * Math.cos(a), 0, 1.15 * Math.sin(a))); }
    info(pinion, "피니언 (시동 모터 톱니)", "시동을 걸 때만 앞으로 튀어나가 플라이휠 링 기어에 물린다. 엔진이 스스로 돌기 시작하면 원래 자리로 빠진다.");
    info(starter, "시동 모터", "열쇠를 돌리면 배터리 전기로 도는 직류 전동기. 앞의 작은 톱니(피니언)가 튀어나가 플라이휠 링 기어를 돌려 엔진을 처음 돌려 준다.");
    info(sol, "솔레노이드", "전자석이 피니언을 밀어 링 기어에 물리고, 큰 전류를 모터에 흘린다.");

    /* ── 밸런스 축 (오일 팬 속) ── */
    const bal: TransformNode[] = [];
    for (const s of [-1, 1]) {
      const n = new TransformNode("balN", scene); n.position.set(s * 4.6, -9.2, -4);
      const sh = MeshBuilder.CreateCylinder("balShaft", { height: 26, diameter: 1.6, tessellation: 20 }, scene); sh.rotation.x = Math.PI / 2; sh.parent = n; sh.material = M.forged;
      for (const z of [-8, 8]) {
        const pts: [number, number][] = [[0, 0]]; for (let k = 0; k <= 14; k++) { const a = -1.2 + (k / 14) * 2.4; pts.push([2.4 * Math.sin(a), 2.4 * Math.cos(a)]); }
        const w = extrudeZ(scene, "balWeight", pts, z - 1.6, z + 1.6, M.mat("balMat", { color: "#6c757e", metal: true })); w.parent = n;
        info(w, "밸런스 축 추", "치우친 무게가 돌며 엔진을 흔드는 힘을 만든다. 두 축이 반대로 돌아 옆 방향 힘은 서로 지우고 위아래 힘만 남겨 2차 진동을 상쇄한다.");
      }
      info(sh, "밸런스 축", "크랭크축의 두 배 빠르기로 도는 축 두 개. 직렬 4기통에 남는 2차 진동을 없앤다.");
      bal.push(n);
    }
    const balChain = beltLoop([{ c: V3(0, 0, L0 + 0.6), r: 3.0 }, { c: V3(-4.6, -9.2, L0 + 0.6), r: 1.5 }, { c: V3(4.6, -9.2, L0 + 0.6), r: 1.5 }]);
    const bch = pipe(scene, "balChain", balChain, 0.25, M.darkSteel, false);
    info(bch, "밸런스 축 체인", "크랭크축 스프로킷(큰 것)이 밸런스 축 스프로킷(절반 크기)을 두 배 빠르게 돌린다.");

    /* ── 엔진 마운트 · ECU · 배선 · 노크 센서 ── */
    for (const [x, y, z] of [[-12.2, 6, -6], [12.4, 6, 8]] as [number, number, number][]) {
      const br = box(3.4, 1.2, 6, x - Math.sign(x) * 1.8, y, z); br.material = M.steel;
      const rb = cyl("mount", 4.4, 3.2, V3(x + Math.sign(x) * 1.6, y, z), "x", M.rubber);
      info(rb, "엔진 마운트", "엔진을 차체에 매다는 고무 받침. 엔진의 떨림이 차 안으로 전해지지 않게 흡수한다.");
    }
    const ecu = box(2.2, 9, 7, 24, D - 2, 12); ecu.material = M.mat("ecuMat", { color: "#3d4752", spec: 0.4 });
    info(ecu, "ECU (엔진 제어 장치)", "엔진의 컴퓨터. 센서 신호를 받아 인젝터·점화 코일·스로틀·VVT 를 1초에 수천 번 제어한다.");
    const harnessM = M.mat("harnessMat", { color: "#15181c", spec: 0.2 });
    const hm = pipe(scene, "harness", spline([V3(22.8, D - 2, 12), V3(14, D + 14, 13), V3(2, D + 19, 12), V3(-9, D + 13.4, L1 - 2), V3(-9, D + 13.4, L0 + 2)], 8), 0.35, harnessM);
    info(hm, "배선 묶음 (하네스)", "ECU 와 센서·인젝터·점화 코일을 잇는 전선 다발.");
    for (const u of units) { pipe(scene, "wireCoil", [V3(-9, D + 13.4, u.z), V3(-1.4, D + 12.6, u.z)], 0.15, harnessM); pipe(scene, "wireInj", [V3(-9, D + 13.4, u.z + 0.6), V3(-12, D + 9.6, u.z + 0.6)], 0.13, harnessM); }
    const knock = cyl("knockSensor", 1.6, 1.0, V3(8.0, 12, 0), "x", M.mat("knockMat", { color: "#2f6fb0", spec: 0.4 }));
    info(knock, "노크 센서", "블록에 붙은 작은 마이크(압전 소자). 노킹 때 생기는 특유의 떨림을 듣고 ECU 에 알려 점화를 늦춘다.");

    /* ── 오일 · 냉각수 흐름 ── */
    const oilPath = [V3(0, -13.4, -6), V3(0, -11, L0 + 3), V3(0, -5.2, L0 - 1.6), V3(-7.5, -2, L0 - 1.6), V3(-12, 1, 6), V3(-7, 3.6, 8), V3(-6, 3.6, L1 - 1), V3(-6, 3.6, L0 + 1)];
    const oFlow = new Flow(scene, "oilFlow", spline(oilPath, 6), { count: 90, size: 0.42, color: "#ffb02e", spread: 0.35 });
    const ofil = cyl("oilFilter", 6, 7.4, V3(-13, 1, 6), "x", M.mat("filterMat", { color: "#1f5fa8", spec: 0.5 }));
    info(ofil, "오일 필터", "오일 속 쇳가루·찌꺼기를 걸러 낸다. 오일을 갈 때 함께 간다.");
    const pick = pipe(scene, "oilPickup", spline([V3(0, -13.0, -6), V3(0, -11, L0 + 3), V3(0, -5.2, L0 - 1.6)], 8), 0.5, M.steel);
    cyl("strainer", 4, 0.6, V3(0, -13.4, -6), "y", M.steel);
    info(pick, "오일 흡입관 · 거르개", "오일 팬 바닥 가까이에서 오일을 빨아올린다.");
    const gallery = cyl("oilGallery", 1.0, L1 - L0, V3(-6, 3.6, 0), "z", M.mat("galM", { color: "#c08a3a", alpha: 0.35 }));
    gallery.metadata = { ...(gallery.metadata || {}), noShadow: true, noOcclude: true };
    info(gallery, "메인 오일 갤러리", "블록 속을 길게 뚫은 오일 길. 여기서 메인 베어링마다 가지를 쳐 오일을 보낸다.");
    const branches = [-2, -1, 0, 1, 2].map((k) => new Flow(scene, "oilBranch", [V3(-6, 3.6, k * P), V3(-2.6, -0.4, k * P), V3(0, -2.4, k * P)], { count: 6, size: 0.32, color: "#ffb02e", spread: 0.2 }));
    const coolA = [V3(wpC.x, wpC.y, L0 - 1.8), V3(-0.4, 8, L0 + 0.8), V3(-0.4, 8, L1 - 1)];
    const coolB = [V3(-0.4, 8, L1 - 1), V3(-0.4, D - 1, L1 - 1), V3(-0.4, D + 2.4, L1 - 3), V3(-0.4, D + 2.4, L0 + 1), V3(-3.5, D + 3.4, L0 - 1.6), V3(-8, D + 5, L0 - 6), V3(-9, D + 3, L0 - 16)];
    const cA = new Flow(scene, "coolA", spline(coolA, 6), { count: 50, size: 0.42, color: "#3fa8ff", spread: 0.4 });
    const cB = new Flow(scene, "coolB", spline(coolB, 6), { count: 70, size: 0.42, color: "#ff5a4a", spread: 0.4 });
    const thermo = cyl("thermostat", 3.6, 2.4, V3(-3.5, D + 3.4, L0 - 1.6), "z", M.alu);
    const hose = pipe(scene, "upperHose", spline([V3(-3.5, D + 3.4, L0 - 2.8), V3(-8, D + 5, L0 - 6), V3(-9, D + 3, L0 - 16)], 8), 1.1, M.rubber);
    info(thermo, "서모스탯", "냉각수가 차가울 땐 닫혀 엔진이 빨리 데워지고, 약 90 °C 가 넘으면 열려 뜨거운 냉각수를 라디에이터로 보낸다.");
    info(hose, "라디에이터 호스", "데워진 냉각수가 라디에이터로 가는 굵은 고무관.");
    fluidParts.push(oFlow.mesh, ...branches.map((b) => b.mesh), cA.mesh, cB.mesh, gallery);
    helpers.push(...fluidParts);

    /* ── 덧붙이: 터보 · 변속기 · 라디에이터 · 점화 순서 시계 · 베어링 · 실린더 속 알갱이 ── */
    const turbo = buildTurbo(ctx, D, L0, coll, V3(15.6, D - 21, 0), V3(-19.5, D + 13, L0 - 4.6));
    const drive = buildDrivetrain(ctx, L1);
    const radiator = buildRadiator(ctx, D, L0, V3(-9, D + 3, L0 - 16), V3(-6.5, 5.5, L0 - 1.8));
    const fdial = buildFiringDial(ctx, V3(-4, D + 14, L0 - 18), 0);
    buildBearings(ctx, units.map((u) => u.pr.rod), [-2, -1, 0, 1, 2].map((k) => k * P));
    const mols = units.map((u) => {
      // 흡기 밸브 2 개 · 배기 밸브 2 개 가운데 알갱이 반씩 (앞뒤 밸브 틈을 번갈아 지나게)
      const vi = u.vs[0], vi2 = u.vs[1], ve = u.vs[2], ve2 = u.vs[3];
      let flipI = false, flipE = false;
      const m = makeMolecules(scene, 0, u.z, 110, {
        inPath: ports[u.i].inPath, exPath: ports[u.i].exPath,
        inGap: () => { flipI = !flipI; const v = flipI || cutMode() ? vi : vi2; return v.seat.subtract(v.dir.scale(v.lift() * 0.6 + 0.35)); },
        exGap: () => { flipE = !flipE; const v = flipE || cutMode() ? ve2 : ve; return v.seat.subtract(v.dir.scale(v.lift() * 0.6 + 0.35)); },
      });
      ctx.glow.addExcludedMesh(m.mesh); return m;
    });
    helpers.push(fdial.mesh, ...mols.map((m) => m.mesh));
    ctx.label("터보차저", V3(18.4, D - 12.4, -3.5), { cls: "hot", ...MD });
    ctx.label("인터쿨러", V3(2, -13.2, L0 - 14), { cls: "cool", ...MD });
    ctx.label("클러치", V3(-6, 12.5, L1 + 5), MD);
    ctx.label("변속기 (5단)", V3(-7.5, 6, L1 + 22), { cls: "val", ...MD });
    ctx.label("라디에이터 · 냉각 팬", V3(0, 19, L0 - 30), { cls: "cool", ...MD });
    ctx.label("점화 순서 시계", V3(-4, D + 20.8, L0 - 18), { cls: "val", ...MD });

    /* ── 직접 분사(GDI) · 피스톤 냉각 오일 분사 · PCV · EGR · 계기판 ── */
    const gdiParts: AbstractMesh[] = [], gdiSprays: Flow[] = [];
    const gdiRail = cyl("gdiRail", 1.3, L1 - L0, V3(-7.6, D + 4.6, 0), "z", M.mat("gdiRailMat", { color: "#9aa3ab", metal: true })); gdiParts.push(gdiRail);
    info(gdiRail, "고압 연료 레일 (GDI)", "고압 펌프가 만든 약 200 기압의 연료를 담아 두고 실린더마다의 직접 분사 인젝터에 나눠 준다.");
    for (const u of units) {
      const a = V3(-7.0, D + 4.2, u.z), b = V3(-3.4, D + 0.9, u.z), dir = b.subtract(a);
      const gi = MeshBuilder.CreateCylinder("gdiInj", { height: dir.length(), diameterTop: 1.0, diameterBottom: 0.5, tessellation: 14 }, scene);
      gi.position.copyFrom(a.add(b).scale(0.5)); gi.rotationQuaternion = Quaternion.FromUnitVectorsToRef(new Vector3(0, -1, 0), dir.normalize(), new Quaternion()); gi.material = M.mat("gdiInjMat", { color: "#3d6e9a", spec: 0.5 });
      info(gi, "직접 분사 인젝터", "실린더 속으로 연료를 직접 뿜는다. 구멍이 여러 개인 노즐에서 아주 고운 안개가 부채꼴로 퍼진다.");
      gdiParts.push(gi);
      const sp = new Flow(scene, "gdiSpray", [V3(-3.3, D + 0.7, u.z), V3(0.8, D - 3.6, u.z)], { count: 30, size: 0.2, color: "#ffe08a", spread: 2.2 });
      gdiSprays.push(sp); gdiParts.push(sp.mesh);
    }
    const hpPump = cyl("hpPump", 3.2, 4, V3(camC[0].x, camC[0].y + 1.6, L1 + 3), "y", M.mat("hpPumpMat", { color: "#c9cfd4", metal: true }));
    const hpLine = pipe(scene, "hpLine", spline([V3(camC[0].x, camC[0].y + 3.6, L1 + 3), V3(-6, D + 8, L1 + 2), V3(-7.6, D + 4.6, L1 - 1.6)], 8), 0.22, M.steel);
    info(hpPump, "고압 연료 펌프", "흡기 캠축 끝의 세모난 캠이 플런저를 밀어 연료를 약 200 기압까지 올린다.");
    gdiParts.push(hpPump, hpLine);
    const jets = units.map((u) => new Flow(scene, "pistonJet", [V3(3.2, 6.4, u.z + 1.6), V3(1.0, 11.5, u.z + 0.6)], { count: 14, size: 0.24, color: "#ffb02e", spread: 0.5 }));
    const jetNz = MeshBuilder.CreateCylinder("jetNozzle", { height: 1.4, diameter: 0.5 }, scene); jetNz.material = M.brass;
    for (const u of units) jetNz.thinInstanceAdd(Matrix.Translation(3.2, 6.2, u.z + 1.6));
    info(jetNz, "피스톤 냉각 오일 노즐", "메인 오일 갤러리에서 갈라진 오일을 피스톤 아래쪽에 뿜어 뜨거운 피스톤 머리를 식힌다.");
    const pcv = cyl("pcvValve", 1.6, 1.8, V3(-4.5, D + 17.9, CZ[3]), "y", M.black);
    const pcvPath = spline([V3(-4.5, D + 18.8, CZ[3]), V3(-10, D + 19, CZ[3] + 2), V3(-17, D + 16.4, CZ[3])], 8);
    pipe(scene, "pcvHose", pcvPath, 0.4, M.rubber);
    const pcvF = new Flow(scene, "blowby", [V3(4, -5, 6), V3(5, 4, 8), V3(5.5, D + 10, 8.5), V3(-4.5, D + 17.6, CZ[3]), ...pcvPath], { count: 24, size: 0.32, color: "#a9b0b8", spread: 0.5 });
    info(pcv, "PCV 밸브 (블로바이 가스 환원)", "크랭크실에 새어 든 연소 가스(블로바이)를 흡기 다기관의 부압으로 빨아들여 다시 태운다. 크랭크실 압력도 알맞게 유지한다.");
    const egrV = cyl("egrValve", 2.6, 2.4, V3(-15, D + 15.8, L0 + 2), "y", M.mat("egrMat", { color: "#7f8a95", metal: true }));
    const egrPath = spline([V3(15.6, D - 13, -2.8), V3(13, D - 13, L0 - 2), V3(-6, D - 10, L0 - 6), V3(-15, D + 6, L0 - 3), V3(-15, D + 14.6, L0 + 2), V3(-18, D + 13, L0 + 4)], 8);
    const egrPipe = pipe(scene, "egrPipe", egrPath, 0.55, M.mat("egrPipeMat", { color: "#b9c0c6", metal: true }));
    const egrCooler = MeshBuilder.CreateCylinder("egrCooler", { height: 8, diameter: 2.6, tessellation: 20 }, scene); egrCooler.rotation.z = Math.PI / 2; egrCooler.position.set(4, D - 10.8, L0 - 5.4); egrCooler.material = M.alu;
    const egrF = new Flow(scene, "egrFlow", egrPath, { count: 40, size: 0.34, color: "#c9a27a", spread: 0.4 });
    info(egrV, "EGR 밸브 (배기가스 재순환)", "가볍게 달릴 때 열려 배기가스 일부를 흡기로 되돌린다. 연소 온도가 낮아져 질소 산화물(NOx)이 줄어든다.");
    info(egrCooler, "EGR 쿨러", "되돌리는 배기가스를 냉각수로 식힌다. 식을수록 더 많이 넣을 수 있다.");
    info(egrPipe, "EGR 관", "배기 모음관에서 EGR 쿨러 · EGR 밸브를 거쳐 흡기 서지 탱크로 이어진다.");
    // 계기판
    const gT = new DynamicTexture("cluster", { width: 1024, height: 400 }, scene, true);
    const gM2 = new StandardMaterial("clusterMat", scene); gM2.emissiveTexture = gT; gM2.disableLighting = true; gM2.diffuseColor = Color3.Black(); gM2.backFaceCulling = false;
    const cluster = MeshBuilder.CreatePlane("cluster", { width: 22, height: 8.6 }, scene); cluster.position.set(-32, D + 20, 0); cluster.rotation.y = Math.PI / 2; cluster.material = gM2; cluster.metadata = { noShadow: true, noOcclude: true };
    ctx.glow.addExcludedMesh(cluster);
    info(cluster, "계기판", "회전계(타코미터) · 속도계 · 과급 압력계 · 냉각수 온도계. 회전계의 빨간 구역(6500 rpm 넘게)은 엔진이 상할 수 있는 회전수다.");
    let clusterT = 0;
    const drawCluster = (rpm: number, kmh: number, boost: number, temp: number, status: string) => {
      const g = gT.getContext() as unknown as CanvasRenderingContext2D;
      g.fillStyle = "#061a2c"; g.fillRect(0, 0, 1024, 400);
      const dial = (cx: number, cy: number, r: number, v: number, vmax: number, label: string, unit: string, red: number, ticks: number[], fmt: (t: number) => string) => {
        const A = (x: number) => Math.PI * 0.75 + (x / vmax) * Math.PI * 1.5;
        g.lineWidth = 10; g.strokeStyle = "#16405f"; g.beginPath(); g.arc(cx, cy, r, A(0), A(vmax)); g.stroke();
        if (red < vmax) { g.strokeStyle = "#ff4a3a"; g.beginPath(); g.arc(cx, cy, r, A(red), A(vmax)); g.stroke(); }
        g.fillStyle = "#cfe8ff"; g.font = "bold 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
        for (const t2 of ticks) { const a = A(t2); g.fillText(fmt(t2), cx + (r - 32) * Math.cos(a), cy + (r - 32) * Math.sin(a)); }
        const a = A(Math.min(v, vmax)); g.strokeStyle = "#ffb020"; g.lineWidth = 6; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + (r - 8) * Math.cos(a), cy + (r - 8) * Math.sin(a)); g.stroke();
        g.fillStyle = "#ffb020"; g.beginPath(); g.arc(cx, cy, 10, 0, TAU); g.fill();
        g.fillStyle = "#e6f6ff"; g.font = "bold 26px sans-serif"; g.fillText(label, cx, cy + r * 0.45); g.font = "20px sans-serif"; g.fillStyle = "#9fc4e0"; g.fillText(unit, cx, cy + r * 0.45 + 28);
      };
      dial(190, 205, 160, rpm, 8000, `${Math.round(rpm)}`, "rpm", 6500, [0, 2000, 4000, 6000, 8000], (t2) => String(t2 / 1000));
      dial(560, 205, 160, kmh, 240, `${Math.round(kmh)}`, "km/h", 999, [0, 60, 120, 180, 240], String);
      const bar = (x: number, label: string, v: number, lo: number, hi: number, col: string, txt: string) => {
        g.fillStyle = "#16405f"; g.fillRect(x, 70, 44, 250); const f = clamp((v - lo) / (hi - lo), 0, 1);
        g.fillStyle = col; g.fillRect(x, 70 + 250 * (1 - f), 44, 250 * f);
        g.fillStyle = "#e6f6ff"; g.font = "bold 20px sans-serif"; g.textAlign = "center"; g.fillText(label, x + 22, 50); g.fillText(txt, x + 22, 345);
      };
      bar(820, "과급", boost, -0.8, 1.2, "#58b6ff", `${boost >= 0 ? "+" : ""}${boost.toFixed(2)}`);
      bar(920, "수온", temp, 40, 120, temp > 105 ? "#ff4a3a" : "#5dff8a", `${Math.round(temp)}°C`);
      g.fillStyle = status.includes("크랭킹") ? "#ffd23f" : status.includes("꺼짐") ? "#ff6b5a" : "#5dff8a"; g.font = "bold 26px sans-serif"; g.textAlign = "center"; g.fillText(status, 375, 385);
      gT.update();
    };
    helpers.push(...runnerFlows.map((f) => f.mesh), ...jets.map((j) => j.mesh), pcvF.mesh, egrF.mesh);

    /* ── 이름표 ── */
    ctx.label("계기판", V3(-32, D + 25, 0), { cls: "val", maxDist: 160 });
    ctx.label("EGR 밸브", V3(-15, D + 18, L0 + 2), MD);
    ctx.label("PCV 밸브", V3(-4.5, D + 20, CZ[3]), MD);
    const tGdi = ctx.label("고압 연료 펌프 (GDI)", V3(camC[0].x, camC[0].y + 4.4, L1 + 3), { cls: "val", ...MD });
    const tStart = ctx.label("", V3(11.6, -5, L1 + 2), { cls: "hot", maxDist: 160 });
    // 배기 밸브가 열릴 때: 캠이 밸브를 미는 화살표
    const exArrows = units.map((u) => { const a = makeArrow(ctx, "exPush" + u.i, "#ff7a2a", 0.32); helpers.push(...a.meshes); return a; });
    const cutMode = () => ctx.shells.length > 0 && !ctx.shells[0].cut.isVisible;
    const cylTags = units.map((u) => ctx.label(`${u.i + 1}번`, V3(-6.5, D + 15, u.z), { cls: "val", maxDist: 160 }));
    const sTags = units.map((u) => ctx.label("", V3(-R, 0.6, 0), { node: u.pr.piston, maxDist: 130 }));
    ctx.label("크랭크축", V3(-4, -4, CZ[1] + 4.8), MD);
    ctx.label("흡기 캠축", camC[0].add(V3(0, 2.4, CZ[0] - 2)), MD);
    ctx.label("배기 캠축", camC[1].add(V3(0, 2.4, CZ[3] + 2)), MD);
    ctx.label("타이밍 벨트", V3(-5, 18, zT), MD);
    ctx.label("VVT 위상기", V3(camC[0].x, camC[0].y + 3, zT - 2), { cls: "val", ...MD });
    ctx.label("교류 발전기", altC.add(V3(-3, 4, 4)), { cls: "val", ...MD });
    ctx.label("물 펌프", wpC.add(V3(0, 2.6, 0)), MD);
    ctx.label("오일 펌프", V3(-4, -4, L0 - 1.6), MD);
    ctx.label("플라이휠", V3(-10, 8, L1 + 2.6), MD);
    ctx.label("시동 모터", V3(11.6, -6.4, L1 - 6), MD);
    ctx.label("흡기 다기관", V3(-19.5, D + 16.4, CZ[2]), MD);
    ctx.label("연료 레일 · 인젝터", V3(-12.6, D + 9.6, CZ[0]), { cls: "val", ...MD });
    ctx.label("배기 헤더 (4-2-1)", V3(14.4, D - 2, CZ[3]), { cls: "hot", ...MD });
    ctx.label("삼원 촉매", V3(15.6, D - 22, 0), { cls: "hot", ...MD });
    ctx.label("점화 플러그 · 코일", V3(0, D + 10.6, CZ[3]), MD);
    ctx.label("밸런스 축", V3(-4.6, -7.4, -10), MD);
    ctx.label("오일 필터", V3(-13, 4.4, 6), MD);
    ctx.label("ECU", V3(24, D + 2.6, 12), { cls: "val", ...MD });
    ctx.label("서모스탯", V3(-3.5, D + 5, L0 - 1.6), MD);
    ctx.label("크랭크 위치 센서", V3(-8.4, 0, L1 + 0.9), MD);

    /* ── 상태 ── */
    const st = { phi: 0, cyc: null as Cycle | null, key: "", vvt: 0, pure: false, boost: 1, turboOn: false, retard: 0,
      run: "run" as "off" | "crank" | "run", spd: 1, crankT: 0, fired: 0, pin: 0, pinAng: 0, pulse: [0, 0, 0, 0], gdi: false, temp: 90, kmh: 0, egr: 0 };
    const recompute = () => {
      const rpm = ctx.num("rpm"), th = ctx.num("throttle") / 100;
      st.vvt = ctx.val("vvtOn") ? vvtOf(rpm, th) : 0;
      const bq = Math.round(st.boost * 50) / 50;
      const k = `${rpm}|${th}|${ctx.num("adv")}|${st.vvt}|${bq}`;
      if (k !== st.key || !st.cyc) {
        st.key = k; st.retard = 0;
        st.cyc = computeCycle({ rpm, throttle: th, advance: ctx.num("adv"), vvt: st.vvt, boost: bq });
        while (st.cyc.knock && st.retard < 20) { st.retard += 2; st.cyc = computeCycle({ rpm, throttle: th, advance: ctx.num("adv") - st.retard, vvt: st.vvt, boost: bq }); }
      }
      return st.cyc;
    };
    const at = (arr: Float32Array, phi: number) => { const i = Math.floor(phi), u = phi - i; return lerp(arr[i % 720], arr[(i + 1) % 720], u); };
    const tq = (cyc: Cycle, phi: number) => { const i = Math.round(wrap(phi, 720)) % 720, j = (i + 1) % 720; return (cyc.p[i] - 1) * 1e5 * ((volume(j % 360) - volume(i % 360)) * 1e-6) / rad(1); };
    let tqAvg = 0, lastKey = "";
    const calcAvg = (cyc: Cycle) => { let s = 0; for (let i = 0; i < 720; i++) for (const o of OFF) s += tq(cyc, i - o); return s / 720; };
    const len = (p: Vector3[]) => { let s = 0; for (let i = 1; i < p.length; i++) s += Vector3.Distance(p[i - 1], p[i]); return s; };
    const tLen = len(tPath), aLen = len(aPath);
    let shownIntake = true, shownFluids = true;
    const applyVis = () => {
      const intakeOn = !ctx.val("hideIntake"), fluidsOn = !!ctx.val("showFluids") && !st.pure;
      for (const m of intakeParts) m.setEnabled(intakeOn && !(st.pure && helpers.includes(m)));
      for (const m of helpers) if (!intakeParts.includes(m)) m.setEnabled(!st.pure && (!fluidParts.includes(m) || fluidsOn));
      intakeDuct.setEnabled(intakeOn && !st.turboOn);
      for (const m of gdiParts) m.setEnabled(st.gdi && !(st.pure && gdiSprays.some((g2) => g2.mesh === m)));
      tGdi.hidden = !st.gdi;
      if (st.gdi) for (const m of [rail, reg, railFlow.mesh]) m.setEnabled(false);
      shownIntake = intakeOn; shownFluids = fluidsOn;
    };
    applyVis();

    return {
      defaultCam: "side",
      graphNote: "흰 선: 네 실린더 토크의 합, 점선: 평균. 위의 행정 띠는 1번 실린더 기준이다.",
      cams: {
        side: { label: "옆 단면", target: [0, 13, 0], alpha: Math.PI, beta: 1.45, radius: 135 },
        oblique: { label: "비스듬히", target: [0, 10, 0], alpha: Math.PI + 0.65, beta: 1.15, radius: 135 },
        pistons: { label: "피스톤 · 크랭크", target: [0, 4, 0], alpha: Math.PI + 0.15, beta: 1.5, radius: 72 },
        valves: { label: "밸브 · 캠", target: [-1, D + 9, 0], alpha: Math.PI + 0.45, beta: 0.95, radius: 64 },
        exValve: { label: "배기 밸브 가까이", target: [0.5, D + 3, CZ[1]], alpha: Math.PI + 0.12, beta: 1.32, radius: 30 },
        valveAct: { label: "밸브 동작 (흡기·배기)", target: [1, D + 7, 0], alpha: Math.PI + 0.3, beta: 0.66, radius: 54 },
        front: { label: "앞 · 벨트", target: [0, 10, L0 - 5], alpha: -Math.PI / 2 - 0.45, beta: 1.32, radius: 105 },
        back: { label: "뒤 · 시동 모터", target: [2, 0, L1], alpha: Math.PI / 2 + 0.55, beta: 1.3, radius: 85 },
        bottom: { label: "아래 · 밸런스 축", target: [0, -8, 0], alpha: Math.PI + 0.5, beta: 1.95, radius: 80 },
        exhaust: { label: "배기 쪽", target: [10, 4, 0], alpha: 0.2, beta: 1.3, radius: 110 },
        turbo: { label: "터보차저", target: [17, D - 16, -3], alpha: 0.5, beta: 1.2, radius: 42 },
        drivetrain: { label: "변속기", target: [0, -2, L1 + 18], alpha: Math.PI + 0.55, beta: 1.2, radius: 70 },
        radiator: { label: "라디에이터", target: [0, 6, L0 - 22], alpha: -Math.PI / 2 - 0.6, beta: 1.2, radius: 75 },
        pulses: { label: "배기 펄스", target: [14, D - 6, 0], alpha: 0.35, beta: 1.25, radius: 52 },
        cluster: { label: "계기판", target: [-32, D + 20, 0], alpha: Math.PI, beta: 1.52, radius: 26 },
        starter: { label: "시동 모터", target: [11, -9, L1 + 1], alpha: 0.9, beta: 1.05, radius: 30 },
        dial: { label: "점화 순서", target: [-4, D + 12, L0 - 18], alpha: -Math.PI / 2, beta: 1.45, radius: 40 },
      },
      stroke: () => strokeOf(st.phi),
      setPure(on) { st.pure = on; applyVis(); tStart.hidden = on || st.run === "run"; },
      action(a) {
        if (a !== "key") return;
        if (st.run === "off") { st.run = "crank"; st.crankT = 0; st.fired = 0; }
        else { st.run = "off"; }
      },
      update(dt, dtReal) {
        // 터보: 목표 과급 압력으로 천천히(터보 랙) 다가간다
        const tOn = !!ctx.val("turbo");
        if (tOn !== st.turboOn) { st.turboOn = tOn; turbo.setOn(tOn); applyVis(); }
        const rpmN = ctx.num("rpm"), thN = ctx.num("throttle") / 100;
        const bTarget = tOn ? 1 + 0.8 * clamp((rpmN - 1400) / 2600, 0, 1) * Math.pow(thN, 1.3) : 1;
        st.boost += (bTarget - st.boost) * Math.min(1, dtReal / (bTarget > st.boost ? 1.1 : 0.5));
        const cyc = recompute();
        if (st.key !== lastKey) { lastKey = st.key; tqAvg = calcAvg(cyc); }
        const sec = cycleSeconds(ctx), k10 = 10 / sec;
        // 시동: 꺼짐 → 크랭킹(시동 모터가 느리게 돌림) → 첫 폭발 → 회전이 올라 정상 운전
        const firing = st.run === "run" || (st.run === "crank" && st.crankT > 1.2);
        if (st.run === "off") st.spd = Math.max(0, st.spd - dtReal * 0.6);
        else if (st.run === "crank") {
          st.crankT += dtReal;
          st.spd += ((st.crankT > 1.2 ? 0.55 + 0.45 * clamp((st.crankT - 1.2) / 1.2, 0, 1) : 0.22) - st.spd) * Math.min(1, dtReal * 3);
          if (st.crankT > 2.6) st.run = "run";
        } else st.spd += (1 - st.spd) * Math.min(1, dtReal * 2);
        st.pin += (((st.run === "crank" && st.crankT < 1.6) ? 1 : 0) - st.pin) * Math.min(1, dtReal * 8);
        const prevPhi = st.phi;
        st.phi = wrap(st.phi + (720 / sec) * dt * st.spd, 720);
        if (dt > 0 && firing && st.spd > 0.05) for (const u of units) if (crossed(wrap(prevPhi - OFF[u.i], 720), wrap(st.phi - OFF[u.i], 720), 368, 720)) {
          ctx.audio.fire("4t", clamp(cyc.pmax / 50, 0.2, 1) * (0.45 + 0.55 * ctx.num("throttle") / 100) * (st.run === "crank" ? 1.2 : 1), u.z / 22);
          st.fired++;
        }
        if (dt > 0 && st.spd > 0.02) for (const u of units) if (crossed(wrap(prevPhi - OFF[u.i], 720), wrap(st.phi - OFF[u.i], 720), 492, 720)) st.pulse[u.i] = 1;
        const phi = st.phi;
        crank.set(phi % 360);
        for (const u of units) {
          const ph = wrap(phi - OFF[u.i], 720), th = ph % 360;
          u.pr.set(th);
          for (const [j, v] of u.vs.entries()) v.update(j < 2 ? ph + st.vvt : ph);
          // 열린 밸브가 빛난다: 흡기 파랑 · 배기 주황 — 이름표에도 표시
          const li2 = u.vs[0].lift() / 0.95, le2 = u.vs[2].lift() / 0.9;
          for (const j of [0, 1]) u.vs[j].mat.emissiveColor.set(0.05 * li2, 0.35 * li2, 1.0 * li2);
          for (const j of [2, 3]) u.vs[j].mat.emissiveColor.set(1.0 * le2, 0.45 * le2, 0.05 * le2);
          // 배기 밸브가 열린 동안 바로 앞을 가리는 흡기 밸브를 흐리게 해 뒤의 배기 밸브가 보이게 한다
          // 잘라 보기: 실린더마다 앞쪽 흡기 밸브 하나(z+)를 잘라 내어 그 뒤의 배기 밸브가 보이게 — 흡기(왼쪽) · 배기(오른쪽)가 나란히
          const cut = cutMode();
          for (const m of u.vs[1].parts) m.setEnabled(!cut);
          u.vs[1].lobe.setEnabled(!cut);
          exPortMs[u.i].emissiveColor.set(0.95 * le2, 0.4 * le2, 0.06 * le2); exPortMs[u.i].alpha = 0.26 + 0.3 * le2;
          { const v = u.vs[3], top = v.seat.add(v.dir.scale(12.6 - v.lift())), L = 1.2 + 2.4 * le2;
            exArrows[u.i].set(top.add(v.dir.scale(L)), v.dir.scale(-L)); exArrows[u.i].node.setEnabled(!st.pure && le2 > 0.04); }
          cylTags[u.i].set(`${u.i + 1}번 · ${li2 > 0.05 && le2 > 0.05 ? "흡기·배기 함께 열림 (겹침)" : li2 > 0.05 ? `흡기 밸브 열림 ${(u.vs[0].lift() * 10).toFixed(1)} mm` : le2 > 0.05 ? `배기 밸브 열림 ${(u.vs[2].lift() * 10).toFixed(1)} mm` : "밸브 닫힘"}`);
          cylTags[u.i].el.className = "tag " + (le2 > 0.05 ? "hot" : li2 > 0.05 ? "cool" : "val");
          if (!st.pure) u.gas.set(th, ph, firing ? at(cyc.xb, ph) : 0, firing ? at(cyc.T, ph) : 330);
          if (!firing) { u.gas.flame.setEnabled(false); }
          const sp = wrap(ph - cyc.spark, 720); u.plug.set(firing && sp < 6 ? 1 - sp / 6 : 0);
          // 배기 펄스: 배기 밸브가 열리면 그 실린더의 헤더가 번쩍이고 가스 덩어리가 모음관으로 달려간다
          st.pulse[u.i] = Math.max(0, st.pulse[u.i] - dtReal * (0.9 + k10 * 0.25));
          const hot = (firing ? 1 : 0.15) * st.pulse[u.i], base = 0.3 * clamp(ctx.num("throttle") / 100 * ctx.num("rpm") / 7000, 0, 1);
          runnerMs[u.i].emissiveColor.set(base + 0.9 * hot, 0.05 + 0.35 * hot, 0.01 + 0.05 * hot);
          if (!st.pure) { runnerFlows[u.i].density = clamp(u.vs[2].lift() / 0.9 * 1.4, 0, 1); runnerFlows[u.i].update(dt, 0.06 + 0.5 * hot * Math.min(3, k10)); }
          // 직접 분사: 흡입 행정 초반에 실린더 속으로
          if (st.gdi && !st.pure) { const on = firing && ph > 40 && ph < 150; gdiSprays[u.i].density = on ? 1 : 0; gdiSprays[u.i].update(dt, 1.8); }
          if (!st.pure) { jets[u.i].density = clamp(ctx.num("rpm") / 3000, 0.3, 1); jets[u.i].update(dt, 0.6); }
          if (!st.pure) {
            const li = u.vs[0].lift() / 0.95, le = u.vs[2].lift() / 0.9, pv = Math.abs(volume((ph + 1) % 360) - volume(ph % 360));
            ports[u.i].inF.density = clamp(li * 1.3, 0, 1); ports[u.i].inF.update(dt, 0.02 + 0.5 * li * pv * k10);
            ports[u.i].exF.density = clamp(le * 1.3, 0, 1); ports[u.i].exF.update(dt, 0.02 + 0.5 * le * pv * k10 + (ph > 480 && ph < 560 ? 0.3 * k10 : 0));
            const inj = !st.gdi && firing && ph > 600 && ph < 690; sprays[u.i].density = inj ? 1 : 0; sprays[u.i].update(dt, 1.6 * Math.max(1, k10 / 3));
          }
          sTags[u.i].set(STROKE_NAMES[strokeOf(ph)]);
          sTags[u.i].el.className = "tag " + ["cool", "", "hot", ""][strokeOf(ph)];
        }
        camPul[0].rotation.z = -rad(phi + st.vvt) / 2; camPul[1].rotation.z = -rad(phi) / 2;
        alt.rotation.z = -rad(phi) * 2.5;
        bal[0].rotation.z = -rad(phi) * 2; bal[1].rotation.z = rad(phi) * 2;
        const crankW = (4 * Math.PI) / sec, load = clamp(thN * (rpmN / 6000) * st.boost, 0, 1.3);
        tTeeth.update(dt, -crankW * 2.5 / tLen); aTeeth.update(dt, -crankW * 5.6 / aLen);
        tPlate.rotation.x = (ctx.num("throttle") / 100) * (Math.PI / 2 - 0.12);
        hdrM.emissiveColor.set(0.35 * (ctx.num("throttle") / 100) * (ctx.num("rpm") / 7000) + 0.02, 0.06 * (ctx.num("throttle") / 100), 0.01);
        if (!st.pure && shownFluids) {
          const rf = clamp(ctx.num("rpm") / 3000, 0.4, 2);
          oFlow.update(dt, 0.12 * rf * Math.min(3, k10)); for (const b of branches) b.update(dt, 0.4 * rf * Math.min(3, k10));
          cA.update(dt, 0.1 * rf * Math.min(3, k10)); cB.update(dt, 0.08 * rf * Math.min(3, k10));
        }
        if (!st.pure && shownIntake) railFlow.update(dt, 0.25);
        // 시동 모터 · 분사 방식 · EGR · PCV · 계기판
        pinion.position.z = L1 + 0.4 + 1.9 * st.pin; st.pinAng += dt * (720 / sec) * st.spd * (13.7 / 1.1) * (Math.PI / 180) * st.pin; pinion.rotation.y = st.pinAng;
        tStart.hidden = st.pure || st.run === "run"; tStart.set(st.run === "off" ? (st.spd > 0.02 ? "엔진 꺼지는 중 — 연료·점화 멈춤" : "엔진 꺼짐 — '🔑 시동' 단추를 누르세요") : st.crankT < 1.2 ? "크랭킹: 시동 모터가 플라이휠을 돌림" : "첫 폭발! 엔진이 스스로 돌기 시작");
        const gdiNow = ctx.val("inj") === "gdi"; if (gdiNow !== st.gdi) { st.gdi = gdiNow; applyVis(); }
        st.egr = firing && thN < 0.65 && rpmN < 4200 ? clamp((0.65 - thN) / 0.4, 0, 1) * 0.15 : 0;
        if (!st.pure) { egrF.density = clamp(st.egr / 0.15, 0, 1); egrF.update(dt, 0.12); pcvF.density = firing ? 0.7 : 0.1; pcvF.update(dt, 0.08); }
        st.temp += ((firing ? 90 + 6 * thN * (rpmN / 7000) : 40) - st.temp) * Math.min(1, dtReal / 20);
        const g = Number(ctx.val("gear")), rpmShown = st.run === "off" ? rpmN * st.spd * (st.spd > 0.3 ? 1 : 0.3) : st.run === "crank" ? (st.crankT < 1.2 ? 250 : 250 + (750 - 250) * clamp((st.crankT - 1.2) / 1.4, 0, 1)) : rpmN;
        st.kmh = ctx.val("clutch") || st.run !== "run" ? Math.max(0, st.kmh - dtReal * 8) : (rpmN / GEARS[g - 1] / FINAL) * 2 * Math.PI * TIRE_R * 60 / 1000;
        clusterT -= dtReal;
        if (clusterT <= 0 && Vector3.Distance(scene.activeCamera!.position, cluster.position) < 200) { clusterT = 0.08; drawCluster(rpmShown, st.kmh, firing ? (st.boost - 1) - (1 - thN) * 0.7 * (st.turboOn ? 0.3 : 1) : 0, st.temp, st.run === "off" ? (st.spd > 0.02 ? "꺼지는 중" : "시동 꺼짐") : st.run === "crank" ? "크랭킹 · 시동 중" : "정상 운전"); }
        // 덧붙이 움직임
        turbo.update(dt, crankW * 6, load, clamp((st.boost - 1) / 0.8, 0, 1), !st.pure && !!ctx.val("showFluids"));
        drive.update(dt, rad(phi), crankW, !ctx.val("clutch"), Number(ctx.val("gear")));
        radiator.update(dt, 6 + 10 * clamp(rpmN / 6000, 0, 1), Math.min(3, k10), !st.pure && !!ctx.val("showFluids"));
        if (!st.pure) {
          fdial.draw(units.map((u) => wrap(phi - OFF[u.i], 720)));
          const molOn = !!ctx.val("showMol");
          units.forEach((u, i) => {
            mols[i].mesh.setEnabled(molOn);
            if (!molOn) return;
            const ph = wrap(phi - OFF[u.i], 720), xb = at(cyc.xb, ph);
            const fr = xb > 0.002 && xb < 0.999 ? Math.min(GEO.bore, 0.6 + (GEO.bore / 2) * 1.6 * Math.cbrt(xb)) : xb >= 0.999 ? 99 : 0;
            mols[i].update(dt, ph, xb, fr, Math.min(4, 9 / sec));
            (u.gas.gas.material as StandardMaterial).alpha *= 0.55;
          });
        }
        const wantI = !ctx.val("hideIntake"), wantF = !!ctx.val("showFluids") && !st.pure;
        if (wantI !== shownIntake || wantF !== shownFluids) applyVis();
      },
      readouts() {
        const cyc = recompute(), rpm = ctx.num("rpm"), phi = st.phi;
        const bmep = cyc.imep - fmep(rpm);
        const torque = Math.max(0, (bmep * 1e5 * GEO.vd * 4 * 1e-6) / (4 * Math.PI));
        const kW = (torque * rpm * 2 * Math.PI) / 60000;
        const now = OFF.map((o) => tq(cyc, phi - o));
        const firing = units.find((u) => strokeOf(wrap(phi - OFF[u.i], 720)) === 2);
        const mf = cyc.mAir / 14.7, pw = (mf / 0.0065) * 1000 + 0.6;          // 인젝터 유량 약 6.5 g/s + 열리는 지연
        const fuelLh = (mf * 4 * (rpm / 120) * 3600) / 0.745;
        return [
          ["크랭크 각", `${(phi % 360).toFixed(0)}° (사이클 ${phi.toFixed(0)}°)`],
          ["점화 순서 · 지금 폭발", `${FIRE.join("-")} · ${firing ? firing.i + 1 + "번" : "—"}`, "hot"],
          ["행정 (1 · 2 · 3 · 4번)", units.map((u) => STROKE_NAMES[strokeOf(wrap(phi - OFF[u.i], 720))].replace(" (팽창)", "")).join(" · ")],
          ["지금 순간 토크 (네 실린더 합)", `${now.reduce((a, b) => a + b, 0).toFixed(0)} N·m`],
          ["평균 토크 (마찰 뺌)", `${torque.toFixed(0)} N·m`, "good"],
          ["출력", `${kW.toFixed(0)} kW (${(kW * 1.36).toFixed(0)} 마력)`, "good"],
          ["엔진 상태", st.run === "off" ? "꺼짐" : st.run === "crank" ? `시동 중 (폭발 ${st.fired} 번)` : "정상 운전", st.run === "run" ? "good" : "warn"],
          ["연료 분사", st.gdi ? "직접 분사 — 실린더 속에 약 200 bar 로, 흡입 행정 초반" : "포트 분사 — 흡기 통로에 약 4 bar 로, 흡입 직전", "val"],
          ["EGR (배기가스 재순환)", st.egr > 0.005 ? `열림 — 흡기의 약 ${Math.round(st.egr * 100)} % 가 배기가스` : "닫힘 (높은 부하)"],
          ["흡기 캠 위상 (VVT)", st.vvt ? `${st.vvt}° 앞당김` : "기본 위치"],
          ["과급 압력 (터보)", st.turboOn ? `${(st.boost - 1).toFixed(2)} bar (터빈 약 ${Math.round((30000 + 150000 * clamp((st.boost - 1) / 0.8, 0, 1)) / 1000) * 1000} rpm)` : "자연 흡기", st.turboOn ? "val" : ""],
          ["변속 · 차 속도", ctx.val("clutch") ? "클러치 끊김 (중립과 같음)" : (() => { const g = Number(ctx.val("gear")), r = GEARS[g - 1]; return `${g}단 · ${((rpm / r / FINAL) * 2 * Math.PI * TIRE_R * 60 / 1000).toFixed(0)} km/h · 바퀴 토크 ${(torque * r * FINAL * 0.9).toFixed(0)} N·m`; })(), "good"],
          ["인젝터 분사 시간", `${pw.toFixed(1)} ms (한 번에 ${(mf * 1e6).toFixed(0)} mg)`],
          ["연료 소비", `${fuelLh.toFixed(1)} L/h`],
          ["흡기관 압력", `${cyc.pint.toFixed(2)} bar`],
          ["오일 압력 · 냉각수", `${(1 + rpm / 1600).toFixed(1)} bar · 90 °C`],
          ["캠축 · 밸런스 축 · 발전기", `${(rpm / 2).toFixed(0)} · ${(rpm * 2).toFixed(0)} · ${(rpm * 2.5).toFixed(0)} rpm`],
          ["배기량 · 압축비", `${((GEO.vd * 4) / 1000).toFixed(2)} L · ${GEO.cr} : 1`],
          ["노크 제어 (점화 늦춤)", st.retard ? `노크 센서가 감지 → ${st.retard}° 늦춤 (실제 점화 상사점 전 ${ctx.num("adv") - st.retard}°)` : "노킹 없음", st.retard ? "warn" : "good"],
        ];
      },
      draw(g, w, h) {
        const cyc = recompute(), mode = String(ctx.val("graph"));
        if (mode === "pv") { drawCycleGraph(g, w, h, cyc, st.phi, "pv"); return; }
        if (mode === "timing") { drawTimingGraph(g, w, h, st.phi, st.vvt, cyc.spark); return; }
        g.clearRect(0, 0, w, h);
        const L = 40, Rr = w - 8, T = 16, B = h - 22, X = (d: number) => L + (d / 720) * (Rr - L);
        let mx = 0; const tot: number[] = [];
        for (let i = 0; i < 720; i += 2) { let s = 0; for (const o of OFF) { const v = tq(cyc, i - o); s += v; mx = Math.max(mx, Math.abs(v)); } tot.push(s); mx = Math.max(mx, Math.abs(s)); }
        const Y = (v: number) => (T + B) / 2 - (v / (mx * 1.05)) * ((B - T) / 2);
        g.font = "11px system-ui, sans-serif";
        g.strokeStyle = "rgba(255,255,255,.2)"; g.beginPath(); g.moveTo(L, Y(0)); g.lineTo(Rr, Y(0)); g.moveTo(L, T); g.lineTo(L, B); g.stroke();
        OFF.forEach((o, k) => { g.strokeStyle = COLS[k]; g.globalAlpha = 0.75; g.lineWidth = 1.4; g.beginPath(); for (let i = 0; i <= 720; i += 2) { const v = tq(cyc, i - o); i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)); } g.stroke(); });
        g.globalAlpha = 1; g.strokeStyle = "#ffffff"; g.lineWidth = 2.4; g.beginPath(); tot.forEach((v, k) => (k ? g.lineTo(X(k * 2), Y(v)) : g.moveTo(X(0), Y(v)))); g.stroke();
        g.strokeStyle = "rgba(255,255,255,.5)"; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(L, Y(tqAvg)); g.lineTo(Rr, Y(tqAvg)); g.stroke(); g.setLineDash([]);
        g.fillStyle = "#ffe14a"; g.fillRect(X(st.phi) - 1, T, 2, B - T);
        g.fillStyle = "rgba(230,244,255,.8)"; g.textAlign = "left"; g.fillText("토크 (N·m)", L + 4, T - 3);
        g.textAlign = "right"; OFF.forEach((_, k) => { g.fillStyle = COLS[k]; g.fillText(`${k + 1}번`, Rr - 120 + k * 28, T - 3); }); g.fillStyle = "#fff"; g.fillText("합", Rr, T - 3);
        g.textAlign = "center"; g.fillStyle = "rgba(230,244,255,.7)"; for (const d of [0, 180, 360, 540, 720]) g.fillText(`${d}°`, X(d), h - 6);
      },
    };
  },
};
