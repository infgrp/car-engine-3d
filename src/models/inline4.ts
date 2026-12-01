/* 직렬 4기통 DOHC 16밸브 엔진 — 크랭크축을 따라 세로로 잘라 본 모형
 *  엔진 좌표: 크랭크축 = z 축(실린더 1 이 −z 앞쪽), 흡기 = −x 쪽, 배기 = +x 쪽. 잘라 낸 쪽 = x < 0 (카메라 쪽) */
import { Matrix, Mesh, MeshBuilder, TransformNode, Vector3 } from "@babylonjs/core";
import { addShell, extrudeY, info, pipe, slabWithBores } from "../core/geom";
import type { Ctx, Model, ModelApi } from "../core/types";
import { V3, clamp, lerp, rad, wrap } from "../core/util";
import { GEO, STROKE_NAMES, computeCycle, fmep, strokeOf, volume, type Cycle } from "../engine/cycle";
import { Flow, makeCrankshaft, makeGas, makePistonRod, makePort, makeSparkPlug, makeValve } from "../engine/parts";
import { beltLoop } from "./single";
import { drawCycleGraph } from "./graph";

const P = 9.6;                                 // 실린더 간격
const CZ = [-1.5 * P, -0.5 * P, 0.5 * P, 1.5 * P];
const FIRE = [1, 3, 4, 2];                     // 점화 순서
const OFF = [0, 540, 180, 360];                // 실린더 1~4 의 사이클 위상 지연 (1-3-4-2)
const COLS = ["#ff6b5a", "#ffd23f", "#5dff8a", "#58b6ff"];

export const inline4: Model = {
  id: "inline4",
  name: "직렬 4기통 DOHC 16밸브 엔진",
  short: "직렬 4기통",
  icon: "⚙",
  sub: "실린더 넷이 한 줄로 서서 1-3-4-2 순서로 번갈아 폭발한다. 크랭크축이 반 바퀴 돌 때마다 한 번씩 폭발해 회전이 고르다",
  chain: ["연료의 화학 에너지", "4개 실린더의 폭발", "크랭크축의 회전", "변속기 · 바퀴 / 발전기"],
  controls: [
    { id: "rpm", label: "엔진 회전수", min: 800, max: 6500, step: 100, value: 2500, unit: " rpm" },
    { id: "throttle", label: "가속 페달 (스로틀 열림)", min: 10, max: 100, step: 1, value: 70, unit: " %" },
    { id: "adv", label: "점화 시기 (상사점 전)", min: 0, max: 45, step: 1, value: 22, unit: "°" },
    { id: "cycleSec", label: "한 사이클을 보는 시간", min: 3, max: 24, step: 1, value: 10, unit: " 초" },
    { id: "graph", type: "select", label: "그래프", value: "torque", options: [["torque", "실린더마다의 토크와 합"], ["pv", "1번 실린더 P-V 선도"]] },
    { id: "hideIntake", type: "check", label: "흡기 다기관 숨기기 (안쪽이 잘 보이게)", value: false },
  ],
  explain: `
    <h3>왜 실린더가 여럿일까?</h3>
    <p>실린더 하나는 크랭크축 두 바퀴(720°)에 한 번만 폭발해 힘이 들쭉날쭉하다. 실린더 넷을 180° 씩 어긋나게 폭발시키면 <b>반 바퀴마다 한 번</b> 폭발이 일어나 회전이 훨씬 고르고, 같은 크기에서 더 큰 힘을 낸다.</p>
    <h3>점화 순서 1-3-4-2</h3>
    <p>1·4 번 크랭크 핀은 같은 쪽, 2·3 번은 반대쪽에 있다. 그래서 1·4 번 피스톤이 함께 오르내리고 2·3 번이 반대로 움직인다. 같이 움직이는 짝 가운데 하나는 압축, 하나는 배기 행정이라 폭발은 1 → 3 → 4 → 2 순서로 이어진다. 바깥쪽과 안쪽이 번갈아 폭발해 크랭크축이 고르게 힘을 받는다.</p>
    <h3>DOHC 16밸브</h3>
    <p>흡기 캠축과 배기 캠축이 따로 있고(Double OverHead Camshaft), 실린더마다 흡기 밸브 2 개 · 배기 밸브 2 개가 있다. 작은 밸브 여러 개가 큰 밸브 하나보다 통로가 넓고 가벼워 빨리 여닫을 수 있어, 높은 회전에서도 숨을 잘 쉰다.</p>
    <h3>엔진에 달린 발전기</h3>
    <p>크랭크 풀리가 고무 벨트로 <b>교류 발전기(얼터네이터)</b>를 돌린다. 발전소의 발전기처럼 <span class="key">전자기 유도</span>로 전기를 만들어 배터리를 충전하고 점화 장치·전조등에 전기를 준다.</p>
    <p class="note">토크 그래프: 실린더마다 폭발 행정에서 크게 (+), 압축 행정에서 조금 (−) 토크를 낸다. 넷을 더한 흰 선이 한 실린더보다 훨씬 고르다.</p>`,
  build(ctx: Ctx): ModelApi {
    const { scene, M } = ctx;
    const D = GEO.deck, R = GEO.bore / 2, MD = { maxDist: 150 };
    const L0 = -2 * P - 1.6, L1 = 2 * P + 1.6;     // 블록 앞뒤 끝 (z)
    // (a: 크랭크축 방향, b: 깊이) 다각형 → (x = b, z = a)
    const swap = (poly: [number, number][]) => poly.map(([a, b]) => [b, a] as [number, number]);
    const slab = (name: string, w: number, y0: number, y1: number, bores: boolean, cut: boolean, a0 = L0, a1 = L1) => {
      const poly = bores ? slabWithBores(a0, a1, w, CZ, R, cut) : (cut ? [[a0, 0], [a0, -w], [a1, -w], [a1, 0]] as [number, number][] : [[a0, 0], [a1, 0], [a1, w], [a0, w]] as [number, number][]);
      return extrudeY(scene, name, swap(poly), y0, y1);
    };
    const pair = (name: string, w: number, y0: number, y1: number, bores: boolean, mat = M.iron, a0 = L0, a1 = L1) => {
      const b = slab(name, w, y0, y1, bores, false, a0, a1), c = slab(name + "Cut", w, y0, y1, bores, true, a0, a1);
      addShell(ctx, b, c, mat); return b;
    };
    const blk = pair("block", 7.4, 6, D, true);
    info(blk, "실린더 블록", "실린더 네 개를 한 덩어리로 부어 만든 블록. 실린더 사이 벽 속에 냉각수 통로가 지나간다. 크랭크축을 따라 세로로 잘라 앞쪽 반을 떼어 냈다.");
    for (const hd of [pair("headC", 7.8, D, D + 1.0, true, M.alu), pair("headS", 7.8, D + 1.0, D + 5.5, false, M.alu)])
      info(hd, "실린더 헤드", "네 실린더의 연소실 지붕과 16 개의 밸브 구멍, 흡기·배기 통로가 있는 알루미늄 덩어리.");
    // 크랭크실: 속이 보이게 벽만
    const ccB = Mesh.MergeMeshes([box(0.7, 16, L1 - L0 + 1.2, 10, -2, 0), box(10, 16, 0.7, 5, -2, L0 - 0.3), box(10, 16, 0.7, 5, -2, L1 + 0.3)], true)!;
    const ccF = Mesh.MergeMeshes([box(0.7, 16, L1 - L0 + 1.2, -10, -2, 0), box(10, 16, 0.7, -5, -2, L0 - 0.3), box(10, 16, 0.7, -5, -2, L1 + 0.3)], true)!;
    addShell(ctx, ccB, ccF, M.iron);
    info(ccB, "크랭크실", "크랭크축이 도는 블록 아래쪽. 메인 베어링 5 개가 크랭크축을 받친다.");
    const pan = Mesh.MergeMeshes([box(18, 0.5, L1 - L0, 0, -13.5, 0), box(0.5, 3.5, L1 - L0, 9, -11.8, 0)], true)!; pan.material = M.mat("panMat", { color: "#4a5058", metal: true });
    const oil = MeshBuilder.CreateGround("oil", { width: 17.4, height: L1 - L0 - 0.6 }, scene); oil.position.set(0, -12, 0); oil.material = M.mat("oilMat", { color: "#b5761c", spec: 0.9, power: 80, alpha: 0.85 });
    info(pan, "오일 팬", "엔진 오일 약 4 L 를 담는다.");
    // 냉각수 통로 (단면)
    const wj = MeshBuilder.CreateBox("waterJacket", { width: 0.05, height: D - 9, depth: 1.0 }, scene); wj.material = M.mat("coolant", { color: "#2e86d8", emissive: "#06182e" }); ctx.glow.addExcludedMesh(wj);
    for (const z of [...CZ.map((c) => c - R - 0.6), CZ[3] + R + 0.6]) wj.thinInstanceAdd(Matrix.Translation(-0.02, (D + 9) / 2 - 0.4, z));
    info(wj, "냉각수 통로", "실린더 사이와 둘레를 흐르는 냉각수 길. 물 펌프가 냉각수를 돌려 라디에이터로 보낸다.");
    // 메인 베어링 캡
    const mainCap = MeshBuilder.CreateBox("mainCap", { width: 9, height: 2.4, depth: 2.2 }, scene); mainCap.material = M.forged;
    for (let k = -2; k <= 2; k++) mainCap.thinInstanceAdd(Matrix.Translation(0, -3.6, k * P));
    info(mainCap, "메인 베어링 캡", "크랭크축의 메인 저널을 블록에 붙들어 매는 받침. 5 곳에서 크랭크축을 받친다.");
    // ── 크랭크축 · 피스톤 · 로드 ──
    const crank = makeCrankshaft(ctx, CZ.map((z, i) => ({ z, angle: i === 0 || i === 3 ? 0 : 180 })), { mainZ: [-2, -1, 0, 1, 2].map((k) => k * P), noseZ: L0 - 9, tailZ: L1 + 4 });
    const units = CZ.map((z, i) => {
      const pr = makePistonRod(ctx, 0, String(i + 1), z);
      const vs = [makeValve(ctx, "in", 0, z - 1.25, { k: 0.78 }), makeValve(ctx, "in", 0, z + 1.25, { k: 0.78 }), makeValve(ctx, "ex", 0, z - 1.25, { k: 0.78 }), makeValve(ctx, "ex", 0, z + 1.25, { k: 0.78 })];
      const plug = makeSparkPlug(ctx, 0, z);
      const gas = makeGas(ctx, 0, z);
      return { z, pr, vs, plug, gas, i };
    });
    // 캠축 (흡기 · 배기)
    const camC = [units[0].vs[0].camCenter, units[0].vs[2].camCenter];
    for (const [k, c] of camC.entries()) {
      const sh = MeshBuilder.CreateCylinder("camShaft", { height: L1 - L0 + 8, diameter: 2.0, tessellation: 24 }, scene); sh.rotation.x = Math.PI / 2; sh.position.set(c.x, c.y, (L0 + L1) / 2 - 4); sh.material = M.forged;
      info(sh, k ? "배기 캠축" : "흡기 캠축", "캠 8 개가 붙은 축. 실린더마다 밸브 두 개를 함께 연다. 크랭크축의 절반 빠르기로 돈다.");
      const capM = MeshBuilder.CreateBox("camCap", { width: 3.4, height: 1.2, depth: 1.4 }, scene); capM.material = M.alu;
      for (let j = 0; j <= 4; j++) capM.thinInstanceAdd(Matrix.Translation(c.x, c.y + 1.2, L0 + 1.2 + j * ((L1 - L0 - 2.4) / 4)));
    }
    const cover = pair("camCover", 8.6, D + 15.8, D + 17.4, false, M.mat("coverMat", { color: "#b23a30", spec: 0.45, double: true }), L0, L1);
    const covB = Mesh.MergeMeshes([box(0.6, 10.4, L1 - L0, 8.6, D + 10.6, 0)], true)!;
    const covF = Mesh.MergeMeshes([box(0.6, 10.4, L1 - L0, -8.6, D + 10.6, 0)], true)!;
    addShell(ctx, covB, covF, M.mat("coverMat", {}));
    info(cover, "헤드 커버", "캠축과 16 개 밸브 기구를 덮는 덮개.");
    // ── 흡기 다기관 · 스로틀 · 배기 다기관 ──
    const intake: Mesh[] = [];
    const ports: { inF: Flow; exF: Flow }[] = [];
    const portM = M.mat("portGlass", { color: "#cfe8ff", alpha: 0.22, spec: 0.8 }), exM = M.mat("exGlass", { color: "#e8c8b0", alpha: 0.24, spec: 0.8 });
    for (const u of units) {
      const s = u.vs[0].seat, e = u.vs[2].seat, z = u.z;
      const ip = makePort(ctx, "inPort", [V3(-18.5, D + 11.5, z), V3(-15.5, D + 7.6, z), V3(-11, D + 5.4, z), V3(-7.6, D + 4.0, z), V3(-4.6, D + 3.1, z), V3(s.x - 0.1, s.y + 1.2, z), V3(s.x + 0.1, s.y - 0.4, z)], 1.25, portM, { color: "#7fd8ff", count: 26 });
      const ep = makePort(ctx, "exPort", [V3(e.x + 0.1, e.y - 0.4, z), V3(e.x - 0.1, e.y + 1.2, z), V3(4.6, D + 3.0, z), V3(7.6, D + 3.6, z), V3(11.5, D + 2.0, z), V3(14, D - 4, z * 0.6), V3(15, D - 10, 0)], 1.2, exM, { color: "#c9a27a", count: 26 });
      intake.push(ip.mesh, ip.flow.mesh);
      ports.push({ inF: ip.flow, exF: ep.flow });
    }
    const plenum = MeshBuilder.CreateCapsule("plenum", { radius: 3.2, height: L1 - L0 + 2, orientation: new Vector3(0, 0, 1), tessellation: 24 }, scene); plenum.position.set(-19.5, D + 13, 0); plenum.material = M.mat("plenumMat", { color: "#5b6672", alpha: 0.3, spec: 0.6 }); plenum.metadata = { noShadow: true, noOcclude: true };
    const tbody = MeshBuilder.CreateCylinder("throttleBody", { height: 4, diameter: 4.6, tessellation: 32 }, scene); tbody.rotation.x = Math.PI / 2; tbody.position.set(-19.5, D + 13, L0 - 2.4); tbody.material = M.alu;
    const tPlate = MeshBuilder.CreateCylinder("throttlePlate", { height: 0.15, diameter: 4.0, tessellation: 32 }, scene); tPlate.position.set(-19.5, D + 13, L0 - 4.6); tPlate.material = M.brass;
    info(plenum, "흡기 다기관 (서지 탱크)", "스로틀을 지난 공기를 모았다가 네 실린더에 고르게 나눠 주는 통.");
    info(tbody, "스로틀 바디", "가속 페달에 따라 열리는 스로틀 밸브가 들어 있다. 들어가는 공기량이 엔진의 힘을 정한다.");
    intake.push(plenum, tbody, tPlate);
    const coll = MeshBuilder.CreateCylinder("catalyst", { height: 7, diameter: 5, tessellation: 32 }, scene); coll.position.set(15, D - 14, 0); coll.material = M.mat("catMat", { color: "#9aa3ab", metal: true });
    pipe(scene, "exDown", [V3(15, D - 17.5, 0), V3(15, D - 22, 0), V3(15, D - 24, 8)], 1.4, M.darkSteel);
    info(coll, "촉매 변환기", "네 실린더의 배기가 모인 뒤 지나는 정화 장치.");
    // ── 타이밍 벨트 (앞) · 보조 벨트 · 발전기 · 물 펌프 · 플라이휠 ──
    const zT = L0 - 4.2, zA = L0 - 7.2;
    const crankPul = MeshBuilder.CreateCylinder("crankPulley", { height: 1.6, diameter: 4.6, tessellation: 40 }, scene); crankPul.rotation.x = Math.PI / 2; crankPul.position.z = zT; crankPul.parent = crank.node; crankPul.material = M.steel;
    const accPul = MeshBuilder.CreateCylinder("accPulley", { height: 1.8, diameter: 11, tessellation: 48 }, scene); accPul.rotation.x = Math.PI / 2; accPul.position.z = zA; accPul.parent = crank.node; accPul.material = M.mat("dampMat", { color: "#3b4148", metal: true });
    info(accPul, "크랭크 풀리 (진동 댐퍼)", "보조 벨트로 발전기·물 펌프·에어컨 압축기를 돌린다. 고무가 든 댐퍼가 크랭크축의 비틀림 떨림을 줄인다.");
    const camPul: TransformNode[] = [];
    for (const c of camC) {
      const n = new TransformNode("camPulN", scene); n.position.set(c.x, c.y, zT);
      const pm = MeshBuilder.CreateCylinder("camPulley", { height: 1.6, diameter: 9.2, tessellation: 48 }, scene); pm.rotation.x = Math.PI / 2; pm.parent = n; pm.material = M.steel;
      const mk = MeshBuilder.CreateBox("camMark", { width: 0.4, height: 2.6, depth: 0.2 }, scene); mk.position.set(0, 3.1, -0.9); mk.parent = n; mk.material = M.red;
      info(pm, "캠 풀리", "크랭크 풀리보다 두 배 커서 절반 빠르기로 돈다.");
      camPul.push(n);
    }
    const wpC = V3(-6.5, 9, zT);
    const wp = MeshBuilder.CreateCylinder("wpPulley", { height: 1.6, diameter: 4.8, tessellation: 40 }, scene); wp.rotation.x = Math.PI / 2; wp.position.copyFrom(wpC); wp.material = M.steel;
    info(wp, "물 펌프", "타이밍 벨트로 돌며 냉각수를 블록·헤드·라디에이터로 돌린다.");
    const tens = MeshBuilder.CreateCylinder("tensioner", { height: 1.6, diameter: 3.2, tessellation: 32 }, scene); tens.rotation.x = Math.PI / 2; tens.position.set(6.5, 16, zT); tens.material = M.mat("tensMat", { color: "#e8ecef", spec: 0.4 });
    info(tens, "텐셔너", "벨트를 알맞게 팽팽하게 당겨 미끄러지거나 톱니가 건너뛰지 않게 한다.");
    const tPath = beltLoop([{ c: V3(0, 0, zT), r: 2.5 }, { c: wpC, r: 2.6 }, { c: V3(camC[0].x, camC[0].y, zT), r: 4.8 }, { c: V3(camC[1].x, camC[1].y, zT), r: 4.8 }, { c: V3(6.5, 16, zT), r: 1.8 }]);
    const tBelt = pipe(scene, "timingBelt", tPath, 0.4, M.mat("beltMat", { color: "#1f2328", spec: 0.2 }), false);
    info(tBelt, "타이밍 벨트", "크랭크축 한 바퀴에 캠축 반 바퀴 — 피스톤 위치와 밸브 여닫는 때를 맞춘다.");
    const tTeeth = new Flow(scene, "beltTeeth", tPath, { count: 110, size: 0.42, color: "#ffd23f", spread: 0 });
    const altC = V3(-11, 2, zA);
    const alt = new TransformNode("alternator", scene); alt.position.copyFrom(altC);
    const altBody = MeshBuilder.CreateCylinder("altBody", { height: 7, diameter: 9, tessellation: 40 }, scene); altBody.rotation.x = Math.PI / 2; altBody.position.set(altC.x, altC.y, zA + 4.2); altBody.material = M.alu;
    const altPul = MeshBuilder.CreateCylinder("altPulley", { height: 1.8, diameter: 4.4, tessellation: 32 }, scene); altPul.rotation.x = Math.PI / 2; altPul.parent = alt; altPul.material = M.steel;
    const fan = MeshBuilder.CreateBox("altFan", { width: 7, height: 0.4, depth: 0.5 }, scene); fan.parent = alt; fan.position.z = 1.4; fan.material = M.darkSteel;
    for (let k = 0; k < 6; k++) fan.thinInstanceAdd(Matrix.RotationZ((k * Math.PI) / 6));
    info(altBody, "교류 발전기 (얼터네이터)", "엔진이 벨트로 돌리는 발전기. 회전자(전자석)가 돌며 고정자 코일에 전자기 유도로 교류가 생기고, 다이오드가 직류로 바꿔 배터리를 충전한다 — 발전소 발전기의 작은 형.");
    const aPath = beltLoop([{ c: V3(0, 0, zA), r: 5.6 }, { c: altC, r: 2.3 }, { c: V3(9, -4, zA), r: 3.4 }]);
    const aBelt = pipe(scene, "accBelt", aPath, 0.35, M.mat("beltMat", {}), false);
    info(aBelt, "보조 벨트 (V 리브 벨트)", "크랭크 풀리에서 발전기·에어컨 압축기 등을 돌리는 벨트.");
    const acC = MeshBuilder.CreateCylinder("acComp", { height: 8, diameter: 6.8, tessellation: 32 }, scene); acC.rotation.x = Math.PI / 2; acC.position.set(9, -4, zA + 4.6); acC.material = M.alu;
    info(acC, "에어컨 압축기", "냉매 기체를 압축해 에어컨을 돌린다. 켜면 엔진이 그만큼 힘을 더 써야 한다.");
    const acPul = MeshBuilder.CreateCylinder("acPulley", { height: 1.8, diameter: 6.8, tessellation: 32 }, scene); acPul.rotation.x = Math.PI / 2; acPul.position.set(9, -4, zA); acPul.material = M.steel;
    const fw = MeshBuilder.CreateCylinder("flywheel", { height: 1.8, diameter: 27, tessellation: 64 }, scene); fw.rotation.x = Math.PI / 2; fw.position.z = L1 + 2.6; fw.parent = crank.node; fw.material = M.mat("flyMat", { color: "#7b858f", metal: true });
    const fmk = MeshBuilder.CreateBox("flyMark", { width: 1, height: 3, depth: 0.1 }, scene); fmk.position.set(0, 11, L1 + 1.6); fmk.parent = crank.node; fmk.material = M.red;
    info(fw, "플라이휠", "무거운 원판이 폭발 사이사이에도 회전을 고르게 이어 준다. 뒤에 클러치와 변속기가 붙는다.");
    // ── 이름표 ──
    for (const u of units) ctx.label(`${u.i + 1}번`, V3(-1, D + 2.2, u.z), { cls: "val", maxDist: 140 });
    const sTags = units.map((u) => ctx.label("", V3(-R, 0.6, 0), { node: u.pr.piston, maxDist: 130 }));
    ctx.label("크랭크축", V3(-4, -4, CZ[1] + 4.8), MD);
    ctx.label("흡기 캠축", camC[0].add(V3(0, 2.4, CZ[0] - 2)), MD);
    ctx.label("배기 캠축", camC[1].add(V3(0, 2.4, CZ[3] + 2)), MD);
    ctx.label("타이밍 벨트", V3(-5, 18, zT), MD);
    ctx.label("교류 발전기", altC.add(V3(-3, 4, 4)), { cls: "val", ...MD });
    ctx.label("물 펌프", wpC.add(V3(0, 2.6, 0)), MD);
    ctx.label("플라이휠", V3(-10, 8, L1 + 2.6), MD);
    ctx.label("흡기 다기관", V3(-19.5, D + 16.4, CZ[2]), MD);
    ctx.label("배기 다기관 · 촉매", V3(15, D - 10, 0), { cls: "hot", ...MD });
    ctx.label("점화 플러그 · 코일", V3(0, D + 10.6, CZ[3]), MD);

    const st = { phi: 0, cyc: null as Cycle | null, key: "" };
    const recompute = () => {
      const k = `${ctx.num("rpm")}|${ctx.num("throttle")}|${ctx.num("adv")}`;
      if (k !== st.key || !st.cyc) { st.key = k; st.cyc = computeCycle({ rpm: ctx.num("rpm"), throttle: ctx.num("throttle") / 100, advance: ctx.num("adv") }); }
      return st.cyc;
    };
    const at = (arr: Float32Array, phi: number) => { const i = Math.floor(phi), u = phi - i; return lerp(arr[i % 720], arr[(i + 1) % 720], u); };
    // 실린더 하나의 순간 토크 (N·m): (p − 1 bar) × dV/dθ
    const tq = (cyc: Cycle, phi: number) => { const i = Math.round(wrap(phi, 720)) % 720, j = (i + 1) % 720; return (cyc.p[i] - 1) * 1e5 * ((volume(j % 360) - volume(i % 360)) * 1e-6) / rad(1); };
    let tqAvg = 0;
    const calcAvg = (cyc: Cycle) => { let s = 0; for (let i = 0; i < 720; i++) for (const o of OFF) s += tq(cyc, i - o); return s / 720; };
    let lastKey = "";
    let tTeethLen = 0; for (let i = 1; i < tPath.length; i++) tTeethLen += Vector3.Distance(tPath[i - 1], tPath[i]);

    return {
      defaultCam: "side",
      graphNote: "흰 선: 네 실린더 토크의 합, 점선: 평균. 위의 행정 띠는 1번 실린더 기준이다.",
      cams: {
        side: { label: "옆에서 (세로 단면)", target: [0, 12, 0], alpha: Math.PI, beta: 1.45, radius: 125 },
        oblique: { label: "비스듬히", target: [0, 12, 0], alpha: Math.PI + 0.65, beta: 1.15, radius: 130 },
        pistons: { label: "피스톤 · 크랭크", target: [0, 6, 0], alpha: Math.PI + 0.15, beta: 1.5, radius: 72 },
        valves: { label: "밸브 16 개 · 캠", target: [-1, D + 9, 0], alpha: Math.PI + 0.45, beta: 0.95, radius: 64 },
        front: { label: "앞 (벨트 · 발전기)", target: [0, 10, L0 - 5], alpha: -Math.PI / 2 - 0.45, beta: 1.32, radius: 105 },
        back: { label: "뒤 (플라이휠)", target: [0, 6, L1], alpha: Math.PI / 2 + 0.4, beta: 1.3, radius: 80 },
      },
      stroke: () => strokeOf(st.phi),
      update(dt) {
        const cyc = recompute();
        if (st.key !== lastKey) { lastKey = st.key; tqAvg = calcAvg(cyc); }
        const sec = ctx.num("cycleSec");
        st.phi = wrap(st.phi + (720 / sec) * dt, 720);
        const phi = st.phi;
        crank.set(phi % 360);
        for (const u of units) {
          const ph = wrap(phi - OFF[u.i], 720), th = ph % 360;
          u.pr.set(th);
          for (const v of u.vs) v.update(ph);
          u.gas.set(th, ph, at(cyc.xb, ph), at(cyc.T, ph));
          const sp = wrap(ph - cyc.spark, 720); u.plug.set(sp < 5 ? 1 - sp / 5 : 0);
          const li = u.vs[0].lift() / 0.95, le = u.vs[2].lift() / 0.9, pv = Math.abs(volume((ph + 1) % 360) - volume(ph % 360));
          ports[u.i].inF.density = clamp(li * 1.3, 0, 1); ports[u.i].inF.update(dt, 0.02 + 0.5 * li * pv * (10 / sec));
          ports[u.i].exF.density = clamp(le * 1.3, 0, 1); ports[u.i].exF.update(dt, 0.02 + 0.5 * le * pv * (10 / sec) + (ph > 480 && ph < 560 ? 0.3 * (10 / sec) : 0));
          sTags[u.i].set(STROKE_NAMES[strokeOf(ph)]);
          sTags[u.i].el.className = "tag " + ["cool", "", "hot", ""][strokeOf(ph)];
        }
        for (const n of camPul) n.rotation.z = -rad(phi) / 2;
        alt.rotation.z = -rad(phi) * 2.5;
        tTeeth.update(dt, -((4 * Math.PI) / sec) * 2.5 / tTeethLen);
        tPlate.rotation.x = Math.PI / 2 - (ctx.num("throttle") / 100) * (Math.PI / 2 - 0.15);
        const hide = !!ctx.val("hideIntake");
        for (const m of intake) m.setEnabled(!hide);
      },
      readouts() {
        const cyc = recompute(), rpm = ctx.num("rpm"), phi = st.phi;
        const bmep = cyc.imep - fmep(rpm);
        const torque = Math.max(0, (bmep * 1e5 * GEO.vd * 4 * 1e-6) / (4 * Math.PI));
        const kW = (torque * rpm * 2 * Math.PI) / 60000;
        const now = OFF.map((o) => tq(cyc, phi - o));
        const firing = units.find((u) => strokeOf(wrap(phi - OFF[u.i], 720)) === 2);
        return [
          ["크랭크 각", `${(phi % 360).toFixed(0)}° (사이클 ${phi.toFixed(0)}°)`],
          ["점화 순서", FIRE.join(" - ")],
          ["지금 폭발 행정", firing ? `${firing.i + 1}번 실린더` : "—", "hot"],
          ["행정 (1 · 2 · 3 · 4번)", units.map((u) => STROKE_NAMES[strokeOf(wrap(phi - OFF[u.i], 720))].replace(" (팽창)", "")).join(" · ")],
          ["지금 순간 토크 (네 실린더 합)", `${now.reduce((a, b) => a + b, 0).toFixed(0)} N·m`],
          ["평균 토크 (마찰 뺌)", `${torque.toFixed(0)} N·m`, "good"],
          ["출력", `${kW.toFixed(0)} kW (${(kW * 1.36).toFixed(0)} 마력)`, "good"],
          ["배기량", `${((GEO.vd * 4) / 1000).toFixed(2)} L (실린더당 ${GEO.vd.toFixed(0)} cm³)`],
          ["압축비 · 보어 × 행정", `${GEO.cr} : 1 · ${GEO.bore * 10} × ${GEO.stroke * 10} mm`],
          ["캠축 회전수", `${(rpm / 2).toFixed(0)} rpm (크랭크의 절반)`],
          ["발전기 회전수 (풀리비 2.5)", `${(rpm * 2.5).toFixed(0)} rpm`],
          ["노킹", cyc.knock ? "위험" : "없음", cyc.knock ? "bad" : "good"],
        ];
      },
      draw(g, w, h) {
        const cyc = recompute();
        if (String(ctx.val("graph")) === "pv") { drawCycleGraph(g, w, h, cyc, st.phi, "pv"); return; }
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

    function box(w: number, h: number, d: number, x: number, y: number, z: number) {
      const b = MeshBuilder.CreateBox("b", { width: w, height: h, depth: d }, scene); b.position.set(x, y, z); return b;
    }
  },
};
