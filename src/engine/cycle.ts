/* 4행정 가솔린 기관 한 실린더의 운동과 열역학 (단위: cm, bar, K, J)
 *  φ (사이클 각, 0 ~ 720°): 0° = 흡입 시작 상사점, 180° 하사점, 360° 압축 상사점(점화 근처), 540° 하사점
 *  크랭크 각 θ = φ mod 360 (두 번 돌 때 한 사이클)
 */
import { clamp, wrap } from "../core/util";

export const GEO = {
  bore: 8.6, stroke: 8.6, rod: 14.3, cr: 10.5,
  compH: 3.0,          // 피스톤 핀에서 피스톤 머리까지
  get r() { return this.stroke / 2; },
  get area() { return (Math.PI / 4) * this.bore ** 2; },             // cm²
  get vd() { return this.area * this.stroke; },                       // 배기량 cm³
  get vc() { return this.vd / (this.cr - 1); },                       // 연소실 cm³
  get deck() { return this.r + this.rod + this.compH + 0.1; },        // 상사점에서 피스톤 머리 + 틈
};

/** 크랭크 각 θ(도)에서 피스톤 핀 높이 (크랭크 중심 기준) */
export function pinY(thetaDeg: number) {
  const t = (thetaDeg * Math.PI) / 180, r = GEO.r, l = GEO.rod;
  return r * Math.cos(t) + Math.sqrt(l * l - r * r * Math.sin(t) ** 2);
}
export const crownY = (thetaDeg: number) => pinY(thetaDeg) + GEO.compH;
/** 실린더 부피 cm³ */
export const volume = (thetaDeg: number) => GEO.vc + GEO.area * (GEO.r + GEO.rod - pinY(thetaDeg));

/** 밸브 열림 시기 (사이클 각). 흡입: 상사점 전 8° 열림 ~ 하사점 후 48° 닫힘. 배기: 하사점 전 48° ~ 상사점 후 8° */
export const VALVE = {
  in: { open: 712, dur: 236, lift: 0.95 },
  ex: { open: 492, dur: 236, lift: 0.9 },
};
export function valveLift(phi: number, v: { open: number; dur: number; lift: number }) {
  const d = wrap(phi - v.open, 720);
  if (d > v.dur) return 0;
  return v.lift * Math.sin((Math.PI * d) / v.dur) ** 2;
}
export const valvePeak = (v: { open: number; dur: number }) => wrap(v.open + v.dur / 2, 720);

export interface CycleParams { throttle: number; advance: number; rpm: number; vvt?: number; boost?: number; afr?: number }
export interface Cycle {
  p: Float32Array; V: Float32Array; T: Float32Array; xb: Float32Array;
  W: number; Q: number; eta: number; imep: number; pmax: number; phiPmax: number;
  spark: number; burn0: number; burnDur: number; knock: boolean; pint: number; mAir: number; ivc: number; afr: number; misfire: boolean;
}

/** 한 사이클(1° 간격)을 계산한다 */
export function computeCycle(o: CycleParams): Cycle {
  const N = 720, p = new Float32Array(N), V = new Float32Array(N), T = new Float32Array(N), xb = new Float32Array(N);
  const boost = o.boost ?? 1;
  const pint = (0.22 + 0.78 * clamp(o.throttle, 0, 1)) * boost;   // 흡기 다기관 압력 (bar) — 터보는 대기압보다 높게
  const pex = 1.08 + 0.12 * clamp(o.rpm / 6500, 0, 1) + 0.55 * (boost - 1);   // 터빈이 막아 배기 압력도 오른다
  const IVC = Math.round(wrap(VALVE.in.open + VALVE.in.dur - (o.vvt ?? 0), 720)), EVO = VALVE.ex.open;   // VVT: 흡기 캠을 앞당기면 흡기 밸브가 일찍 닫힌다
  const spark = 360 - o.advance;
  const afr = o.afr ?? 14.7, misfire = afr > 19.5;
  const burnDur = (42 + 16 * clamp((o.rpm - 1000) / 5000, 0, 1) + 14 * (1 - clamp(o.throttle, 0, 1))) * (afr > 14.7 ? 1 + 0.16 * (afr - 14.7) : 1 + 0.04 * (14.7 - afr)); // 연소 기간 (°) — 묽으면 느리게 탄다
  const burn0 = spark + 7;                                    // 점화 지연
  for (let i = 0; i < N; i++) V[i] = volume(i % 360);
  // 흡입한 공기·연료 → 연소열 Q (J)
  // 연료의 열 · 실제로 타는 몫(진하면 산소가 모자라 일부가 못 탐) · 벽 열손실
  const Tin = 320, mAir = (pint * 1e5 * V[IVC] * 1e-6) / (287 * Tin), Qfuel = (mAir / afr) * 44e6, Q = misfire ? 0 : (mAir / Math.max(afr, 14.7)) * 44e6 * 0.92 * 0.82 * (afr < 12.5 ? 1.03 : 1);
  const wiebe = (phi: number) => (phi <= burn0 ? 0 : 1 - Math.exp(-5 * ((phi - burn0) / burnDur) ** 3));
  // 흡입 (0 ~ IVC): 배기압에서 흡기압으로
  for (let i = 0; i <= IVC; i++) { p[i] = i < 20 ? pex + (pint - pex) * (i / 20) : pint; T[i] = Tin + 300 * Math.max(0, 1 - i / 40); }
  // 압축 → 연소 → 팽창 (IVC ~ EVO): 폴리트로프 변화 + 연소열
  let pp = pint, prevX = 0;
  for (let i = IVC; i <= EVO; i++) {
    if (i > IVC) {
      const n = i < 360 ? 1.32 : 1.27;
      const x = wiebe(i);
      pp = pp * (V[i - 1] / V[i]) ** n + (0.3 * Q * (x - prevX)) / (V[i] * 1e-6) / 1e5;
      prevX = x;
    }
    p[i] = pp; xb[i] = wiebe(i);
    T[i] = Tin * (pp * V[i]) / (pint * V[IVC]);
  }
  // 배기 블로다운 → 배기 행정
  const pEvo = p[EVO], tEvo = T[EVO];
  for (let i = EVO + 1; i < N; i++) {
    const k = Math.exp(-(i - EVO) / 14);
    p[i] = pex + (pEvo - pex) * k; xb[i] = 1;
    T[i] = 900 + (tEvo - 900) * k - 150 * ((i - EVO) / (N - EVO));
  }
  for (let i = 0; i < IVC; i++) xb[i] = 0;
  // 일 W = ∮ p dV  (bar·cm³ → J : ×0.1)
  let W = 0, pmax = 0, phiPmax = 0;
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    W += 0.5 * (p[i] + p[j]) * (V[j] - V[i]) * 0.1;
    if (p[i] > pmax) { pmax = p[i]; phiPmax = i; }
  }
  const imep = W / (GEO.vd * 0.1);   // bar
  const knock = !misfire && o.advance > 18 + 22 * (1 - clamp(o.throttle, 0, 1)) + 10 * clamp((o.rpm - 1500) / 5000, 0, 1) - 12 * (boost - 1) + 3 * (14.7 - afr) && pmax > 40;
  return { p, V, T, xb: misfire ? xb.fill(0) : xb, W, Q: Qfuel, eta: W / Qfuel, imep, pmax, phiPmax, spark, burn0, burnDur, knock, pint, mAir, ivc: IVC, afr, misfire };
}

/** 마찰 평균 유효 압력 (bar) — 회전이 빠를수록 크다 */
export const fmep = (rpm: number) => 0.97 + 0.15 * (rpm / 1000) + 0.05 * (rpm / 1000) ** 2;

export const strokeOf = (phi: number) => Math.floor(wrap(phi, 720) / 180);
export const STROKE_NAMES = ["흡입", "압축", "폭발 (팽창)", "배기"];
