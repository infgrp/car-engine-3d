/* 4행정 원리의 그래프 더: 피스톤 위치·속도, 연료 에너지가 가는 곳 */
import { GEO, fmep, pinY, type Cycle } from "../engine/cycle";

/** 상사점에서 피스톤이 내려온 거리(mm)와 실제 회전수에서의 속도(m/s). 점선: 같은 행정의 순수 사인 운동 */
export function drawPistonGraph(g: CanvasRenderingContext2D, w: number, h: number, phi: number, rpm: number) {
  g.clearRect(0, 0, w, h);
  const L = 38, R = w - 38, T = 18, B = h - 22, X = (d: number) => L + (d / 360) * (R - L);
  const top = GEO.r + GEO.rod;
  const pos = (d: number) => (top - pinY(d)) * 10;                    // mm
  const w0 = (rpm / 60) * 2 * Math.PI;                                  // rad/s
  const vel = (d: number) => ((pos(d + 0.5) - pos(d - 0.5)) / 1000) * (180 / Math.PI) * w0; // m/s
  let vmax = 0; for (let d = 0; d < 360; d += 2) vmax = Math.max(vmax, Math.abs(vel(d)));
  const Yp = (mm: number) => T + (mm / (GEO.stroke * 10)) * (B - T);
  const Yv = (v: number) => (T + B) / 2 - (v / (vmax * 1.1)) * ((B - T) / 2);
  g.font = "11px system-ui, sans-serif";
  g.strokeStyle = "rgba(255,255,255,.2)"; g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(R, B); g.moveTo(L, Yv(0)); g.lineTo(R, Yv(0)); g.stroke();
  g.setLineDash([4, 4]); g.strokeStyle = "rgba(127,220,255,.5)"; g.beginPath();
  for (let d = 0; d <= 360; d += 3) { const y = Yp(GEO.r * 10 * (1 - Math.cos((d * Math.PI) / 180))); d ? g.lineTo(X(d), y) : g.moveTo(X(d), y); } g.stroke(); g.setLineDash([]);
  g.strokeStyle = "#7fdcff"; g.lineWidth = 2.4; g.beginPath(); for (let d = 0; d <= 360; d += 2) { const y = Yp(pos(d)); d ? g.lineTo(X(d), y) : g.moveTo(X(d), y); } g.stroke();
  g.strokeStyle = "#ffb347"; g.beginPath(); for (let d = 0; d <= 360; d += 2) { const y = Yv(vel(d)); d ? g.lineTo(X(d), y) : g.moveTo(X(d), y); } g.stroke();
  const th = phi % 360;
  g.fillStyle = "#ffe14a"; g.fillRect(X(th) - 1, T, 2, B - T);
  g.beginPath(); g.arc(X(th), Yp(pos(th)), 5, 0, 2 * Math.PI); g.fill();
  g.fillStyle = "#7fdcff"; g.textAlign = "left"; g.fillText("피스톤 위치 (상사점에서 mm, 아래로)", L + 2, T - 5);
  g.fillStyle = "#ffb347"; g.textAlign = "right"; g.fillText(`속도 (m/s, 최대 ${vmax.toFixed(1)})`, R, T - 5);
  g.fillStyle = "rgba(230,244,255,.7)"; g.textAlign = "center";
  for (const [d, t] of [[0, "상사점"], [90, "90°"], [180, "하사점"], [270, "270°"], [360, "상사점"]] as [number, string][]) g.fillText(t, X(d), h - 6);
  g.textAlign = "right"; g.fillText(String(GEO.stroke * 10), L - 4, B + 4); g.fillText("0", L - 4, T + 8);
}

/** 연료의 열 100 % 가 어디로 가는가 */
export function energyShares(cyc: Cycle, rpm: number) {
  const fric = Math.min(cyc.eta, (fmep(rpm) / Math.max(0.1, cyc.imep)) * cyc.eta);   // 마찰로 잃는 몫
  const work = Math.max(0, cyc.eta - fric);
  const unburnt = 0.08, cooling = 0.92 * 0.18;
  const exhaust = Math.max(0, 1 - work - fric - unburnt - cooling);
  return { work, fric, cooling, exhaust, unburnt };
}
export function drawEnergyGraph(g: CanvasRenderingContext2D, w: number, h: number, cyc: Cycle, rpm: number) {
  g.clearRect(0, 0, w, h);
  const s = energyShares(cyc, rpm);
  const rows: [string, number, string][] = [["축을 돌리는 일 (쓸모 있는 일)", s.work, "#5dff8a"], ["배기가스로 나가는 열", s.exhaust, "#ff8a5a"], ["냉각수로 버리는 열", s.cooling, "#58b6ff"], ["마찰 (피스톤·베어링·밸브)", s.fric, "#ffd23f"], ["타지 않은 연료 · 기타", s.unburnt, "#c9b7a8"]];
  g.font = "12px system-ui, sans-serif"; g.textAlign = "left";
  g.fillStyle = "rgba(230,244,255,.85)"; g.fillText("연료의 열 100 % 는 어디로 갈까?", 8, 16);
  const L = 8, R = w - 52, rowH = (h - 30) / rows.length;
  rows.forEach(([t, v, c], k) => {
    const y = 26 + k * rowH;
    g.fillStyle = "rgba(255,255,255,.08)"; g.fillRect(L, y + 14, R - L, rowH - 20);
    g.fillStyle = c; g.fillRect(L, y + 14, (R - L) * v, rowH - 20);
    g.fillStyle = "rgba(230,244,255,.9)"; g.fillText(t, L, y + 11);
    g.textAlign = "right"; g.fillText(`${(v * 100).toFixed(0)} %`, w - 6, y + rowH - 8); g.textAlign = "left";
  });
}
