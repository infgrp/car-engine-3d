/* 밸브 타이밍 그래프: 크랭크 각에 따른 흡기·배기 밸브 양정, 겹침, 점화 */
import { VALVE, valveLift } from "../engine/cycle";

export function drawTimingGraph(g: CanvasRenderingContext2D, w: number, h: number, phi: number, vvt: number, spark: number) {
  g.clearRect(0, 0, w, h);
  const L = 36, R = w - 8, T = 18, B = h - 24, X = (d: number) => L + (d / 720) * (R - L), Y = (mm: number) => B - (mm / 10.5) * (B - T);
  g.font = "11px system-ui, sans-serif";
  const bands = ["#7fd0ff", "#9fe6a0", "#ffb347", "#c9b7a8"];
  for (let s = 0; s < 4; s++) { g.fillStyle = bands[s]; g.globalAlpha = 0.1; g.fillRect(X(s * 180), T, X(180) - X(0), B - T); }
  g.globalAlpha = 1;
  g.strokeStyle = "rgba(255,255,255,.25)"; g.beginPath(); g.moveTo(L, T); g.lineTo(L, B); g.lineTo(R, B); g.stroke();
  const curve = (sh: number, v: typeof VALVE.in, col: string) => {
    g.strokeStyle = col; g.lineWidth = 2.4; g.beginPath();
    for (let d = 0; d <= 720; d += 2) { const y = Y(valveLift(d + sh, v) * 10); d ? g.lineTo(X(d), y) : g.moveTo(X(d), y); }
    g.stroke();
  };
  // 겹침 (두 밸브가 함께 열린 때)
  g.fillStyle = "rgba(255,255,255,.18)";
  for (let d = 0; d <= 720; d += 2) if (valveLift(d + vvt, VALVE.in) > 0.02 && valveLift(d, VALVE.ex) > 0.02) g.fillRect(X(d) - 1, T, 2, B - T);
  if (vvt > 0.5) { g.setLineDash([4, 4]); curve(0, VALVE.in, "rgba(127,208,255,.5)"); g.setLineDash([]); }
  curve(vvt, VALVE.in, "#58b6ff");
  curve(0, VALVE.ex, "#ff8a5a");
  g.fillStyle = "#bfe6ff"; g.fillRect(X(spark) - 1, T, 2, B - T);
  g.fillStyle = "#ffe14a"; g.fillRect(X(phi) - 1.5, T, 3, B - T);
  g.fillStyle = "rgba(230,244,255,.8)"; g.textAlign = "left"; g.fillText("밸브 양정 (mm)", L + 2, T - 5);
  g.textAlign = "right"; g.fillStyle = "#58b6ff"; g.fillText("흡기", R - 74, T - 5); g.fillStyle = "#ff8a5a"; g.fillText("배기", R - 44, T - 5); g.fillStyle = "#bfe6ff"; g.fillText("점화", R, T - 5);
  g.textAlign = "center"; g.fillStyle = "rgba(230,244,255,.7)";
  ["흡입", "압축", "폭발", "배기"].forEach((t, s) => g.fillText(t, X(s * 180 + 90), B + 13));
  for (const d of [0, 360, 720]) g.fillText("상사점", X(d) + (d === 720 ? -14 : d === 0 ? 14 : 0), h - 2);
  g.textAlign = "right"; g.fillStyle = "rgba(230,244,255,.7)";
  for (const mm of [0, 5, 10]) g.fillText(String(mm), L - 4, Y(mm) + 4);
}
