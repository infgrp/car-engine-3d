/* 오른쪽 그래프: P-V 선도(로그 압력) 또는 크랭크 각에 따른 압력 */
import { GEO, type Cycle } from "../engine/cycle";

const SCOL = ["#7fd0ff", "#9fe6a0", "#ffb347", "#c9b7a8"];

export function drawCycleGraph(g: CanvasRenderingContext2D, w: number, h: number, cyc: Cycle, phi: number, mode: string) {
  g.clearRect(0, 0, w, h);
  const L = 40, R = w - 10, T = 14, B = h - 26;
  g.font = "11px system-ui, sans-serif";
  g.strokeStyle = "rgba(255,255,255,.22)"; g.lineWidth = 1;
  g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(R, B); g.stroke();
  const pMin = 0.15, pMax = 100;
  const Yp = mode === "pv"
    ? (p: number) => B - ((Math.log10(Math.max(pMin, p)) - Math.log10(pMin)) / (Math.log10(pMax) - Math.log10(pMin))) * (B - T)
    : (p: number) => B - (Math.min(p, 80) / 80) * (B - T);
  const vMin = GEO.vc * 0.9, vMax = (GEO.vc + GEO.vd) * 1.03;
  const X = mode === "pv" ? (i: number) => L + ((cyc.V[i] - vMin) / (vMax - vMin)) * (R - L) : (i: number) => L + (i / 720) * (R - L);
  // 눈금
  g.fillStyle = "rgba(230,244,255,.7)"; g.textAlign = "right";
  const ticks = mode === "pv" ? [0.2, 1, 5, 20, 80] : [0, 20, 40, 60, 80];
  for (const t of ticks) { const y = Yp(t); g.fillText(String(t), L - 4, y + 4); g.strokeStyle = "rgba(255,255,255,.07)"; g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); }
  g.textAlign = "left"; g.fillText("압력 (bar)", L + 4, T + 2);
  g.textAlign = "center";
  if (mode === "pv") {
    g.fillText("부피 →  (상사점 V꜀ … 하사점)", (L + R) / 2, h - 8);
    const x1 = L + ((1.01 * (GEO.vc) - vMin) / (vMax - vMin)) * (R - L);
    g.fillStyle = "rgba(255,255,255,.4)"; g.fillText("상사점", x1 + 16, B + 12);
  } else {
    for (const [d, t] of [[0, "0"], [180, "180"], [360, "360"], [540, "540"], [720, "720°"]] as [number, string][]) g.fillText(t, L + (d / 720) * (R - L), h - 8);
  }
  // 곡선 (행정마다 색)
  g.lineWidth = 2.2;
  for (let s = 0; s < 4; s++) {
    g.strokeStyle = SCOL[s]; g.beginPath();
    for (let i = s * 180; i <= s * 180 + 180; i++) { const k = i % 720, x = X(k), y = Yp(cyc.p[k]); i === s * 180 ? g.moveTo(x, y) : g.lineTo(x, y); }
    g.stroke();
  }
  // 점화 표시
  const si = Math.round(cyc.spark) % 720;
  g.fillStyle = "#bfe6ff"; g.beginPath(); g.arc(X(si), Yp(cyc.p[si]), 3.5, 0, Math.PI * 2); g.fill();
  g.fillText("점화", X(si) + (mode === "pv" ? 20 : 0), Yp(cyc.p[si]) - 8);
  // 지금
  const i = Math.floor(phi) % 720;
  g.fillStyle = "#ffe14a"; g.strokeStyle = "#000"; g.lineWidth = 1.5;
  g.beginPath(); g.arc(X(i), Yp(cyc.p[i]), 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
  g.textAlign = "right"; g.fillStyle = "rgba(230,244,255,.8)";
  g.fillText(`일 ${cyc.W.toFixed(0)} J · 효율 ${(cyc.eta * 100).toFixed(0)} %`, R, T + 2);
}
