import type { Spring } from './types';

export const SPLIT_STEP_BACK = 0.93;
export const SPLIT_GAP = 10;
export const SPLIT_DUR = 0.24;
export const { max, min, abs } = Math;

export const createSpring = (v: number, t = v): Spring => ({ v, t, vel: 0 });
export const cardScaleFor = (w: number, h: number) => min(0.62, 330 / max(1, w), 270 / max(1, h));

export function stepSpring(s: Spring, dt: number, eps = 4e-4, dur = SPLIT_DUR): boolean {
  const w = 8 / max(dur, 0.05);
  const done = () => abs(s.t - s.v) < eps && abs(s.vel) < eps * w && ((s.v = s.t), (s.vel = 0), true);
  if (done()) return false;
  const d0 = s.v - s.t, b = s.vel + w * d0, e = Math.exp(-w * dt);
  s.v = s.t + e * (d0 + b * dt);
  s.vel = e * (s.vel - w * b * dt);
  return !done();
}
