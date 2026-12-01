/* 엔진 소리: 폭발 행정마다 '퍽' 하는 폭발음을 합성한다.
 *  느리게 돌면 한 번씩 터지는 소리, 빠르게 돌면 소리가 이어져 엔진음이 된다.
 *  잡음(연소 가스가 터져 나오는 소리) + 낮은 사인파(실린더·배기관이 울리는 '쿵') + 배기관 공명(대역 필터) */
export type EngineKind = "4t" | "2t";

export class EngineAudio {
  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private recent: number[] = [];
  enabled = false;
  volume = 0.7;

  /** 사용자가 단추를 눌렀을 때만 소리를 켤 수 있다(브라우저 규칙) */
  async enable(on: boolean) {
    this.enabled = on;
    if (on && !this.ac) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ac = new AC();
      this.comp = this.ac.createDynamicsCompressor();
      this.comp.threshold.value = -16; this.comp.knee.value = 12; this.comp.ratio.value = 5; this.comp.attack.value = 0.002; this.comp.release.value = 0.12;
      this.master = this.ac.createGain(); this.master.gain.value = this.volume;
      this.comp.connect(this.master).connect(this.ac.destination);
      const len = Math.floor(this.ac.sampleRate * 0.5), buf = this.ac.createBuffer(1, len, this.ac.sampleRate), d = buf.getChannelData(0);
      let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.92 * b + 0.08 * w; d[i] = 0.55 * w + 2.2 * b; }   // 조금 낮은 쪽이 강한 잡음
      this.noise = buf;
    }
    if (this.ac) { if (on) await this.ac.resume(); else await this.ac.suspend(); }
  }
  setVolume(v: number) { this.volume = v; if (this.master && this.ac) this.master.gain.setTargetAtTime(v, this.ac.currentTime, 0.05); }

  /** 폭발 한 번. strength 0~1 (폭발 압력·부하), pan −1(왼쪽)~1(오른쪽) */
  fire(kind: EngineKind, strength: number, pan = 0) {
    const ac = this.ac;
    if (!this.enabled || !ac || !this.noise || !this.comp || ac.state !== "running") return;
    const t = ac.currentTime;
    // 1초에 몇 번 터지는지 → 소리 길이를 줄여 겹침을 막는다
    this.recent = this.recent.filter((x) => t - x < 1); this.recent.push(t);
    const rate = this.recent.length;
    if (rate > 160) return;
    const dur = Math.max(0.035, Math.min(kind === "4t" ? 0.26 : 0.16, 0.9 / Math.max(1, rate)));
    const s = Math.max(0.15, Math.min(1, strength));
    const out = ac.createGain(); out.gain.value = 1;
    const pn = ac.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, pan));
    out.connect(pn).connect(this.comp);
    // 잡음: 대역 필터로 배기관의 울림을 흉내
    const src = ac.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = (kind === "4t" ? 150 : 420) * (0.9 + 0.3 * s); bp.Q.value = kind === "4t" ? 1.1 : 2.2;
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = kind === "4t" ? 1400 : 3200;
    const ng = ac.createGain();
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.9 * s, t + 0.003); ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(lp).connect(ng).connect(out);
    src.start(t, Math.random() * 0.2, dur + 0.02);
    // 낮은 '쿵': 음높이가 떨어지는 사인파
    const osc = ac.createOscillator(); osc.type = "sine";
    const f0 = kind === "4t" ? 85 : 160;
    osc.frequency.setValueAtTime(f0 * 1.8, t); osc.frequency.exponentialRampToValueAtTime(f0, t + dur * 0.6);
    const og = ac.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.75 * s, t + 0.004); og.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.9);
    osc.connect(og).connect(out);
    osc.start(t); osc.stop(t + dur + 0.03);
    // 2행정: 팽창실이 '링' 하고 울리는 높은 성분
    if (kind === "2t") {
      const r = ac.createOscillator(); r.type = "sawtooth"; r.frequency.value = 520 + 200 * s;
      const rf = ac.createBiquadFilter(); rf.type = "bandpass"; rf.frequency.value = 900; rf.Q.value = 4;
      const rg = ac.createGain(); rg.gain.setValueAtTime(0.0001, t); rg.gain.exponentialRampToValueAtTime(0.12 * s, t + 0.005); rg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.8);
      r.connect(rf).connect(rg).connect(out); r.start(t); r.stop(t + dur + 0.03);
    }
    src.onended = () => { out.disconnect(); };
  }

  /** 밸브가 닫힐 때 나는 작은 '딸깍' (4행정 밸브 기구) */
  tick(strength = 0.3) {
    const ac = this.ac;
    if (!this.enabled || !ac || !this.noise || !this.comp || ac.state !== "running" || this.recent.length > 40) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource(); src.buffer = this.noise;
    const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 2500;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08 * strength, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
    src.connect(hp).connect(g).connect(this.comp); src.start(t, Math.random() * 0.3, 0.03);
  }
}

/** a 에서 b 로 넘어가는 사이에 각 x(도)를 지났는가 (주기 m) */
export function crossed(a: number, b: number, x: number, m: number) {
  if (b === a) return false;
  const d = (((b - a) % m) + m) % m, k = (((x - a) % m) + m) % m;
  return k > 0 && k <= d;
}
