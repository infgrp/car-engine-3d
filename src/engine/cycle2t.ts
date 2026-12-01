/* 2행정 가솔린 기관 (크랭크실 소기 · 피스톤 포트 · 리드 밸브) 한 사이클 = 크랭크 한 바퀴
 *  θ (0 ~ 360°): 0° = 상사점(점화 근처), 180° = 하사점
 *  피스톤이 실린더 벽의 구멍(포트)을 열고 닫는다: 배기 포트 EPO 95° ~ EPC 265°, 소기(트랜스퍼) 포트 TPO 118° ~ TPC 242°
 *  크랭크실: 피스톤이 올라가면 부피가 커져 압력이 낮아지고 리드 밸브로 새 혼합기를 빨아들인다 → 내려가면 눌러서 소기 포트로 밀어 올린다 */
import { clamp, wrap } from "../core/util";
import { GEO, pinY, volume } from "./cycle";

export const PORT = { epo: 95, epc: 265, tpo: 118, tpc: 242 };
export const CR2 = 8.0;                         // 배기 포트가 닫힌 뒤부터의 압축비 (유효 압축비)
const VCC_MIN = GEO.vd / 0.42;                   // 크랭크실 최소 부피 → 1차 압축비 약 1.42

export const ccVolume = (th: number) => VCC_MIN + GEO.area * (pinY(th) - pinY(180));
export const exOpen = (th: number, epo = PORT.epo) => { const t = wrap(th, 360); return t > epo && t < 360 - epo; };
export const trOpen = (th: number) => { const t = wrap(th, 360); return t > PORT.tpo && t < PORT.tpc; };
/** 포트가 열린 정도 0 ~ 1 (피스톤 머리가 포트 위 가장자리에서 얼마나 내려갔나) */
export function portOpen(th: number, open: number) {
  const t = wrap(th, 360); if (t <= open || t >= 360 - open) return 0;
  const yTop = pinY(open), yB = pinY(180), y = pinY(t);
  return clamp((yTop - y) / (yTop - yB), 0, 1);
}

export interface Cycle2 {
  p: Float32Array; pcc: Float32Array; T: Float32Array; xb: Float32Array; reed: Float32Array;
  W: number; eta: number; imep: number; pmax: number; phiPmax: number; spark: number; trapped: number; shortCircuit: number; knock: boolean; mAir: number;
  epo: number; epc: number; tuned: number; tune: number; waveDeg: number;
}

/** 팽창실 공명: 배기 포트가 열릴 때 나간 압력파가 관 끝 원뿔에서 되돌아오는 데 걸리는 크랭크 각(°) */
export const SOUND = 520;                       // 뜨거운 배기가스 속 소리 빠르기 (m/s)
export const PIPE_L = 0.86;                     // 포트에서 되돌림 원뿔까지 (m)
export const waveDegAt = (rpm: number, L = PIPE_L) => 6 * rpm * (2 * L / SOUND);
export const tunedRpm = (epo: number, L = PIPE_L) => ((360 - 2 * epo) * SOUND) / (6 * 2 * L);

export function computeCycle2(o: { throttle: number; advance: number; rpm: number; epo?: number }): Cycle2 {
  const EPO = Math.round(o.epo ?? PORT.epo), EPC = 360 - EPO;
  const N = 360, p = new Float32Array(N), pcc = new Float32Array(N), T = new Float32Array(N), xb = new Float32Array(N), reed = new Float32Array(N);
  const th = clamp(o.throttle, 0.05, 1);
  // 크랭크실 압력 (bar): 리드 밸브가 열린 동안 흡기 압력, 닫힌 뒤 단열 압축 · 팽창, 소기 포트가 열리면 실린더로 빠짐
  const pin = 0.45 + 0.5 * th;
  let pc = pin;
  for (let k = 0; k < 2 * N; k++) {                // 두 바퀴 돌려 안정
    const i = k % N, j = (i + N - 1) % N;
    if (k > 0) {
      pc = pc * Math.pow(ccVolume(j) / ccVolume(i), 1.3);
      if (trOpen(i)) pc = 1.05 + (pc - 1.05) * Math.exp(-portOpen(i, PORT.tpo) * 0.35);
      if (pc < pin) { reed[i] = clamp((pin - pc) * 8, 0, 1); pc = pc + (pin - pc) * 0.55; } else reed[i] = 0;
    }
    if (k >= N) pcc[i] = pc;
  }
  // 실린더: 배기 포트가 닫힌 때(EPC)부터 압축 → 연소 → 팽창 → 배기 포트가 열림(EPO)
  const vAt = (t: number) => vol2(t);
  // 팽창실이 맞는 회전수에서는 되돌아온 파동이 빠져나가던 혼합기를 되밀어 가둔 양이 늘어난다(파워 밴드)
  const tuned = tunedRpm(EPO), tune = Math.exp(-(((o.rpm - tuned) / 1900) ** 2));
  const low = clamp((8000 - o.rpm) / 5000, 0, 1), high = clamp((o.rpm - 6000) / 4000, 0, 1);
  const portEff = 1 + 0.008 * (EPO - 95) * low - 0.014 * (EPO - 95) * high;        // 파워 밸브: 낮은 회전에선 배기 포트를 낮춰(늦게 열어) 유리
  const trapped = clamp((0.5 + 0.22 * th - 0.04 * Math.abs(o.rpm - 6000) / 4000) * (1 + 0.32 * tune) * portEff, 0.3, 0.9);   // 가둔 새 혼합기 비율
  const shortCircuit = clamp((0.34 - 0.12 * trapped) * (1 - 0.45 * tune), 0.08, 0.32);                                      // 배기 포트로 그냥 빠져나간 몫
  const pTrap = 1.04;
  const Tin = 330, mAir = (pTrap * 1e5 * vAt(EPC) * 1e-6) / (287 * Tin) * trapped * 1.25;
  const Qfuel = (mAir / 13.5) * 44e6, Q = Qfuel * 0.9 * 0.8;
  const spark = wrap(-o.advance, 360);
  const burn0 = spark + 6, dur = 40 + 10 * (1 - th);
  const wiebe = (t: number) => (t <= burn0 ? 0 : 1 - Math.exp(-5 * ((t - burn0) / dur) ** 3));
  let pp = pTrap, prevX = 0;
  for (let k = EPC; k <= EPO + 360; k++) {
    const i = k % N, a = k, j = (k - 1);
    if (k > EPC) {
      const n = k < 360 ? 1.32 : 1.27, x = wiebe(a);
      pp = pp * Math.pow(vAt(j) / vAt(a), n) + (0.3 * Q * (x - prevX)) / (vAt(a) * 1e-6) / 1e5;
      prevX = x;
    }
    p[i] = pp; xb[i] = wiebe(a); T[i] = Tin * (pp * vAt(a)) / (pTrap * vAt(EPC));
  }
  const pE = p[EPO], tE = T[EPO];
  for (let i = EPO + 1; i < EPC; i++) {
    const kk = Math.exp(-(i - EPO) / 9);
    const scav = trOpen(i) ? Math.max(1.05, pcc[i] * 0.95) : 1.06;
    p[i] = scav + (pE - scav) * kk; xb[i] = trOpen(i) ? clamp(1 - (i - PORT.tpo) / 90, 0, 1) : 1;
    T[i] = 330 + (tE - 330) * (trOpen(i) ? clamp(1 - (i - PORT.tpo) / 80, 0.15, 1) : 1) * (0.6 + 0.4 * kk);
  }
  let W = 0, pmax = 0, phiPmax = 0;
  for (let i = 0; i < N; i++) { const j = (i + 1) % N; W += 0.5 * (p[i] + p[j]) * (vol2(j) - vol2(i)) * 0.1; if (p[i] > pmax) { pmax = p[i]; phiPmax = i; } }
  const imep = W / (GEO.vd * 0.1);
  const knock = o.advance > 26 + 10 * (1 - th) && pmax > 40;
  return { p, pcc, T, xb, reed, W, eta: W / (Qfuel / (1 - shortCircuit)), imep, pmax, phiPmax, spark, trapped, shortCircuit, knock, mAir, epo: EPO, epc: EPC, tuned, tune, waveDeg: waveDegAt(o.rpm) };
}

/** 2행정 실린더 부피: 연소실을 키워 유효 압축비 CR2 (배기 포트가 닫힌 뒤 기준) */
const VC2 = (() => { const vEpc = volume(PORT.epc) - GEO.vc; return vEpc / (CR2 - 1); })();
export const vol2 = (t: number) => VC2 + (volume(wrap(t, 360)) - GEO.vc);
export const VC2_CM3 = VC2;

/** 회전수에 따른 출력 곡선 (kW, N·m) — 파워 밸브 위치를 회전수마다 정하는 함수 epoAt 를 받는다 */
export function powerCurve(throttle: number, advance: number, epoAt: (rpm: number) => number, fmepAt: (rpm: number) => number) {
  const out: { rpm: number; kW: number; Nm: number }[] = [];
  for (let rpm = 2000; rpm <= 11000; rpm += 500) {
    const c = computeCycle2({ throttle, advance, rpm, epo: epoAt(rpm) });
    const Nm = Math.max(0, ((c.imep - fmepAt(rpm) * 0.8) * 1e5 * GEO.vd * 1e-6) / (2 * Math.PI));
    out.push({ rpm, Nm, kW: (Nm * rpm * 2 * Math.PI) / 60000 });
  }
  return out;
}
