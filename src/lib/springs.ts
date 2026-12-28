import type { Spring } from './types';

export const SPLIT_STEP_BACK = 0.93;
export const SPLIT_GAP = 10;
export const SPLIT_DUR = 0.22;
export const { max, min, abs } = Math;

export const createSpring = (v: number, t = v): Spring => ({ v, t, vel: 0 });
export const cardScaleFor = (w: number, h: number) => min(0.62, 330 / max(1, w), 270 / max(1, h));

export const W_DEF = 8 / SPLIT_DUR;

export function stepSpring(s: Spring, dt: number, eps = 4e-4, dur = SPLIT_DUR, decay?: number): boolean {
  if (s.v === s.t && !s.vel) return false;
  const w = dur === SPLIT_DUR ? W_DEF : 8 / max(dur, 0.05), ew = eps * w, d = s.v - s.t;
  if (abs(d) < eps && abs(s.vel) < ew) return (s.v = s.t), (s.vel = 0), false;
  const b = s.vel + w * d, e = decay ?? Math.exp(-w * dt);
  s.v = s.t + e * (d + b * dt);
  s.vel = e * (s.vel - w * b * dt);
  if (abs(s.v - s.t) < eps && abs(s.vel) < ew) return (s.v = s.t), (s.vel = 0), false;
  return true;
}
