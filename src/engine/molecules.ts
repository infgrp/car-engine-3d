/* 실린더 속 알갱이: 공기(산소·질소)와 연료가 들어와 소용돌이(텀블)치며 눌리고, 불꽃이 지나가면 CO₂·H₂O 로 바뀌어 나간다
 *  ports 를 주면 '가스 교환'을 그대로 보인다:
 *   흡입 — 피스톤이 내려가며 늘어난 부피만큼 알갱이가 흡기 통로 → 열린 흡기 밸브 틈 → 실린더로 들어온다
 *   배기 — 배기 밸브가 열리는 순간 압력 차로 절반 가까이 확 빠져나가고(블로다운), 나머지는 올라오는 피스톤이 밀어낸다.
 *          몇 개는 빠지지 못하고 남는다(잔류 가스) */
import { Color3, MeshBuilder, StandardMaterial, Vector3, type Scene } from "@babylonjs/core";
import { TAU, clamp, lerp, wrap } from "../core/util";
import { GEO, VALVE, crownY, volume } from "./cycle";

const C = (h: string) => Color3.FromHexString(h);
const AIR = C("#2f8cff"), FUEL = C("#ffc400"), CO2 = C("#6f7882"), H2O = C("#f2fbff"), HOT = C("#ff6a10");

export interface ExchangePorts {
  inPath: Vector3[];            // 바깥 → 흡기 밸브 (실린더 쪽 끝)
  exPath: Vector3[];            // 배기 밸브 → 바깥
  inGap: () => Vector3;         // 열린 흡기 밸브 틈 (실린더 안쪽)
  exGap: () => Vector3;
}

/** 경로 위 비율 u(0~1) 의 점 */
function pathAt(path: Vector3[], cum: number[], u: number, out: Vector3) {
  const d = clamp(u, 0, 1) * cum[cum.length - 1];
  let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
  const t = (d - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
  return Vector3.LerpToRef(path[i - 1], path[i], t, out);
}
const cumOf = (p: Vector3[]) => { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Vector3.Distance(p[i - 1], p[i])); return c; };

export function makeMolecules(scene: Scene, x = 0, z = 0, n = 240, ports?: ExchangePorts) {
  const mesh = MeshBuilder.CreateSphere("molecule", { diameter: 0.34, segments: 6 }, scene);
  const m = new StandardMaterial("moleculeMat", scene);
  m.disableLighting = true; m.diffuseColor = Color3.Black(); m.emissiveColor = Color3.White();
  mesh.material = m; mesh.isPickable = false; mesh.alwaysSelectAsActiveMesh = true; mesh.metadata = { noShadow: true, noOcclude: true };
  const R = GEO.bore / 2 - 0.35, roof = GEO.deck + 0.9;
  const buf = new Float32Array(16 * n), col = new Float32Array(4 * n);
  const P = [...Array(n).keys()].map((i) => ({
    r: Math.sqrt(Math.random()) * 0.95, a: Math.random() * TAU, z: Math.random() * 2 - 1,
    fuel: i % 5 === 0,                 // 혼합기 속 연료 알갱이 (보기 쉽게 실제 1 : 14.7 보다 많이)
    water: Math.random() < 0.53,        // 탄 뒤: H₂O 가 CO₂ 보다 조금 많다 (C₈H₁₈ → 8 CO₂ + 9 H₂O)
    seed: Math.random(), tIn: 0, tOut: 0, residual: false,
  }));
  for (let i = 0; i < n; i++) { buf[i * 16 + 15] = 1; col[i * 4 + 3] = 1; }
  mesh.thinInstanceSetBuffer("matrix", buf, 16, false);
  mesh.thinInstanceSetBuffer("color", col, 4, false);

  // 가스 교환 시각표: 들어오는 때(부피가 늘어난 비율) · 나가는 때(블로다운 + 밀어냄)
  const vc = GEO.vc, vmax = GEO.vc + GEO.vd, EVO = VALVE.ex.open;
  const inFrac = (phi: number) => clamp((volume(Math.min(phi, 180)) - vc) / (vmax - vc), 0, 1);
  const outFrac = (phi: number) => phi < EVO ? 0 : phi < 540 ? 0.45 * Math.sin(((phi - EVO) / (540 - EVO)) * Math.PI / 2) : 0.45 + 0.55 * (1 - (volume(phi % 360) - vc) / (vmax - vc));
  const inv = (f: (p: number) => number, target: number, a: number, b: number) => { for (let p = a; p <= b; p += 0.5) if (f(p) >= target) return p; return b; };
  P.forEach((q, i) => {
    const s = (i + 0.5) / n;                                    // 들어오는 순서 (고르게)
    q.tIn = inv(inFrac, 0.02 + 0.96 * s, 0, 200);
    q.residual = q.seed > 0.94;
    q.tOut = inv(outFrac, Math.min(0.995, q.seed / 0.94), EVO, 720);
  });
  const cumIn = ports ? cumOf(ports.inPath) : [], cumEx = ports ? cumOf(ports.exPath) : [];
  const TR_IN = 34, TR_OUT = 42;
  const tmp = new Vector3(), cyl = new Vector3();

  return {
    mesh,
    /** phi: 사이클 각, xb: 탄 비율, flameR: 불꽃 반지름(cm), rate: 텀블 빠르기 배율 */
    update(dt: number, phi: number, xb: number, flameR: number, rate: number) {
      const th = phi % 360, bot = crownY(th), h = Math.max(0.3, roof - bot);
      const st = Math.floor(wrap(phi, 720) / 180);
      const w = (st <= 1 ? 1.6 : 0.8) * rate;
      const fresh = clamp(wrap(phi + 10, 720) / 200, 0, 1), gone = phi >= 500 ? clamp((phi - 500) / 200, 0, 1) : 0;
      for (let i = 0; i < P.length; i++) {
        const q = P[i], o = i * 16, c = i * 4;
        q.a += w * dt * (0.7 + 0.6 * q.seed);
        cyl.set(x + R * q.r * Math.cos(q.a), clamp(bot + h * (0.5 + 0.46 * q.r * Math.sin(q.a)), bot + 0.15, roof - 0.1),
          z + R * q.z * Math.sqrt(Math.max(0, 1 - (q.r * Math.cos(q.a)) ** 2)) * 0.95);
        const dPlug = Math.hypot(cyl.x - x, roof - cyl.y, cyl.z - z);
        let sc = 1, burnt: boolean, heat = 0;
        const pos = tmp;
        if (ports) {
          // 어디에 있나: 들어오는 중 · 실린더 안 · 나가는 중 · 밖(안 보임)
          const dIn = wrap(q.tIn - phi, 720), dOut = wrap(phi - q.tOut, 720);
          const inside = q.residual || wrap(phi - q.tIn, 720) <= wrap(q.tOut - q.tIn, 720);
          const burning = phi >= 330 && phi < 500 && ((xb > 0.002 && dPlug < flameR) || xb > 0.985);
          if (!q.residual && dIn < TR_IN && dIn > 0) {                                    // 흡기 통로 → 밸브 틈 → 실린더
            const u = 1 - dIn / TR_IN;
            if (u < 0.75) pathAt(ports.inPath, cumIn, u / 0.75, pos); else Vector3.LerpToRef(ports.inGap(), cyl, (u - 0.75) / 0.25, pos);
            burnt = false;
          } else if (!q.residual && dOut < TR_OUT && !inside) {                          // 실린더 → 밸브 틈 → 배기 통로
            const u = dOut / TR_OUT;
            if (u < 0.25) Vector3.LerpToRef(cyl, ports.exGap(), u / 0.25, pos); else pathAt(ports.exPath, cumEx, (u - 0.25) / 0.75, pos);
            burnt = true; heat = 0.25 * (1 - u);
          } else if (inside) {
            pos.copyFrom(cyl);
            burnt = q.residual ? true : (phi >= 500 || burning);
            if (burnt && phi >= 330 && phi < 560) heat = clamp(1 - (phi - 380) / 160, 0.15, 1);
          } else { pos.copyFrom(cyl); sc = 0; burnt = false; }
        } else {
          // 경로 없이: 흡기 쪽부터 차오르고 배기 쪽부터 사라진다
          pos.copyFrom(cyl);
          const sideIn = (cyl.x - x + R) / (2 * R);
          if (st === 0) burnt = !(sideIn < fresh * 1.3 - q.seed * 0.3);
          else if (st === 3) burnt = true;
          else burnt = (xb > 0.002 && dPlug < flameR) || xb > 0.985;
          if (burnt && (st === 1 || st === 2)) heat = clamp(1 - (phi - 380) / 160, 0.15, 1); else if (burnt) heat = 0.05;
          if ((st === 3 && sideIn > 1 - gone * 1.2 + q.seed * 0.2) || (st === 0 && burnt)) sc = 0;
        }
        const k = burnt ? Color3.Lerp(q.water ? H2O : CO2, HOT, heat) : q.fuel ? FUEL : AIR;
        if (q.fuel && !burnt) sc *= 0.8;
        buf[o] = buf[o + 5] = buf[o + 10] = sc;
        buf[o + 12] = pos.x; buf[o + 13] = pos.y; buf[o + 14] = pos.z;
        col[c] = k.r; col[c + 1] = k.g; col[c + 2] = k.b;
      }
      mesh.thinInstanceBufferUpdated("matrix"); mesh.thinInstanceBufferUpdated("color");
      void lerp;
    },
  };
}
