import { expect, it } from 'vitest';
import { RUN_SPEED, TICK_RATE, WALK_SPEED } from '../src/sim/constants';
import { legs } from '../src/render/heroAnimation';
import { BODY, hipFor, RUN, step, WALK } from '../src/render/pose';
import { M } from '../src/render/units';

const gaits = [['run', RUN, RUN_SPEED], ['walk', WALK, WALK_SPEED]] as const;

it.each(gaits)('%s: a foot on the ground stays exactly where it is', (_, g) => {
  for (let d = 0; d < 5; d += 0.01)
    for (const offset of [0, 0.5]) {
      const a = step(d, offset, g), b = step(d + 0.01, offset, g);
      if (a.down && b.down && b.along < a.along) expect(d + 0.01 + b.along).toBeCloseTo(d + a.along, 9);
    }
});

it.each(gaits)('%s: the legs reach every foot position, at a natural rhythm', (_, g, speed) => {
  for (let d = 0; d < 5; d += 0.01) {
    const feet = legs(d, g, 0.06);
    const hip = hipFor(feet, 0.77);
    expect(hip).toBeGreaterThan(0.66);
    feet.forEach((f, i) => {
      const side = i ? -1 : 1;
      expect(Math.hypot(f[0] - side * BODY.hipWide, f[1] - hip, f[2])).toBeLessThan(BODY.thigh + BODY.shin);
    });
  }
  const steps = (speed * TICK_RATE * M * 2) / g.length;
  expect(steps).toBeGreaterThan(1.6);
  expect(steps).toBeLessThan(3.4);
});
