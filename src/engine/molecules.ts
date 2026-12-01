/* 실린더 속 알갱이: 공기(산소·질소)와 연료가 들어와 소용돌이(텀블)치며 눌리고, 불꽃이 지나가면 CO₂·H₂O 로 바뀌어 나간다 */
import { Color3, MeshBuilder, StandardMaterial, type Scene } from "@babylonjs/core";
import { TAU, clamp, wrap } from "../core/util";
import { GEO, crownY } from "./cycle";

const C = (h: string) => Color3.FromHexString(h);
const AIR = C("#2f8cff"), FUEL = C("#ffc400"), CO2 = C("#6f7882"), H2O = C("#f2fbff"), HOT = C("#ff6a10");

export function makeMolecules(scene: Scene, x = 0, z = 0, n = 240) {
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
    seed: Math.random(),
  }));
  for (let i = 0; i < n; i++) { buf[i * 16 + 15] = 1; col[i * 4 + 3] = 1; }
  mesh.thinInstanceSetBuffer("matrix", buf, 16, false);
  mesh.thinInstanceSetBuffer("color", col, 4, false);
  return {
    mesh,
    /** phi: 사이클 각, xb: 탄 비율, flameR: 불꽃 반지름(cm), rate: 텀블 빠르기 배율 */
    update(dt: number, phi: number, xb: number, flameR: number, rate: number) {
      const th = phi % 360, bot = crownY(th), h = Math.max(0.3, roof - bot);
      const st = Math.floor(wrap(phi, 720) / 180);
      // 흡입 진행률: 흡기 밸브 쪽(−x)부터 새 혼합기로 바뀐다 / 배기 진행률: 배기 밸브 쪽(+x)부터 빠져나간다
      const fresh = clamp(wrap(phi + 10, 720) / 200, 0, 1);
      const gone = phi >= 500 ? clamp((phi - 500) / 200, 0, 1) : 0;
      const w = (st <= 1 ? 1.6 : 0.8) * rate;
      for (let i = 0; i < P.length; i++) {
        const q = P[i], o = i * 16, c = i * 4;
        q.a += w * dt * (0.7 + 0.6 * q.seed);
        const px = x + R * q.r * Math.cos(q.a), py = bot + h * (0.5 + 0.46 * q.r * Math.sin(q.a));
        const zz = z + R * q.z * Math.sqrt(Math.max(0, 1 - (q.r * Math.cos(q.a)) ** 2)) * 0.95;
        // 상태: 새 혼합기 / 탄 기체 / 빠져나감
        const sideIn = (px - x + R) / (2 * R);                       // 0 = 흡기 쪽, 1 = 배기 쪽
        const dPlug = Math.hypot(px - x, roof - py, zz - z);
        let burnt: boolean;
        if (st === 0) burnt = !(sideIn < fresh * 1.3 - q.seed * 0.3);
        else if (st === 3) burnt = true;
        else burnt = (xb > 0.002 && dPlug < flameR) || xb > 0.985;
        const leaving = st === 3 && sideIn > 1 - gone * 1.2 + q.seed * 0.2;
        let k: Color3;
        if (burnt) {
          const heat = st === 1 || st === 2 ? clamp(1 - (phi - 380) / 160, 0.15, 1) : 0.05;
          k = Color3.Lerp(q.water ? H2O : CO2, HOT, heat);
        } else k = q.fuel ? FUEL : AIR;
        const sc = leaving || (st === 0 && burnt) ? 0 : q.fuel && !burnt ? 0.8 : 1;   // 흡입 때는 새 혼합기만 차오른다
        buf[o] = buf[o + 5] = buf[o + 10] = sc;
        buf[o + 12] = px; buf[o + 13] = clamp(py, bot + 0.15, roof - 0.1); buf[o + 14] = zz;
        col[c] = k.r; col[c + 1] = k.g; col[c + 2] = k.b;
      }
      mesh.thinInstanceBufferUpdated("matrix"); mesh.thinInstanceBufferUpdated("color");
    },
  };
}
