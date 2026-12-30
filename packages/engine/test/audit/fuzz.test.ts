import { describe, expect, it } from 'vitest';
import { fitsAvailability, indexSeason, type PlacementRunInput } from '@bvac/core';
import { Rng } from '@bvac/seed';
import { placeDivision } from '../../src';
import { blockingPairs, emptyAssignment } from '../../src/assign';
import { buildContext } from '../../src/context';
import { lockedTeamOf } from '../../src/preferences';
import { buildUnits } from '../../src/units';
import { DAYS, DIV, tiny, type KidSpec, type TeamSpec } from './helpers';

/** Hundreds of small random divisions, each checked against the rules families are told. */
function randomDivision(seed: number) {
  const rng = new Rng(seed);
  const int = (n: number) => Math.floor(rng.next() * n);
  const teams: TeamSpec[] = Array.from({ length: 2 + int(4) }, (_, i) => ({ id: `T${i}`, day: DAYS[int(5)]! }));
  const max = 2 + int(5);
  const n = Math.max(3, int(teams.length * max * 1.3));
  const kids: KidSpec[] = [];
  for (let i = 0; i < n; i++) {
    const choices = rng.shuffle(teams.map((t) => t.id).filter(() => rng.chance(0.5)));
    const sibling = i > 0 && rng.next() < 0.2;
    kids.push({
      id: `k${i}`,
      hh: sibling ? (kids[i - 1]!.hh ?? `hh_k${i - 1}`) : `hh_k${i}`,
      choices,
      any: rng.next() < 0.6,
      days: DAYS.filter(() => rng.next() < 0.7),
      required: rng.next() < 0.3,
      window: rng.next() < 0.5 ? 'early' : rng.next() < 0.8 ? 'regular' : 'late',
      requests: i > 0 && rng.next() < 0.4 ? [{ type: 'friend', to: `k${int(i)}` }] : [],
    });
  }
  if (int(3) === 0) teams[0]!.protect = ['k0'];
  return tiny(teams, kids, { min: 1, preferred: Math.max(1, max - 1), max });
}

describe('audit: random divisions', () => {
  it('never breaks a cap, a required day, or priority', () => {
    for (let seed = 1; seed <= 600; seed++) {
      const data = randomDivision(seed);
      const index = indexSeason(data);
      for (const method of ['priorityFirst', 'maxSatisfaction'] as const) {
        const input: PlacementRunInput = { data, divisionId: DIV, round: 2, fixed: [], settingsOverride: { placementMethod: method } };
        const result = placeDivision(input);
        expect(result.placements.length).toBe(data.registrations.length);
        const ctx = buildContext(input);
        const load = new Map<string, number>();
        for (const p of result.placements) {
          if (!p.teamId) continue;
          load.set(p.teamId, (load.get(p.teamId) ?? 0) + 1);
          const r = index.registration.get(p.registrationId)!;
          if (r.availabilityRequired && !p.locked) expect(fitsAvailability(ctx.window.get(p.teamId)!, r.availability), `seed ${seed}`).toBe(true);
        }
        for (const v of load.values()) expect(v, `seed ${seed}`).toBeLessThanOrEqual(ctx.settings.teamSize.max);
        if (method === 'maxSatisfaction') continue;
        const locked = new Map<string, number>();
        for (const r of ctx.registrations) {
          const t = lockedTeamOf(ctx, r.id);
          if (t) locked.set(t, (locked.get(t) ?? 0) + 1);
        }
        const units = buildUnits(ctx, ctx.mainPool);
        const a = emptyAssignment(ctx, locked);
        const at = new Map(result.placements.map((p) => [p.registrationId, p.teamId]));
        for (const u of units) {
          const t = at.get(u.regs[0]!.id) ?? null;
          a.team.set(u.key, t);
          if (t) a.load.set(t, a.load.get(t)! + u.size);
        }
        for (const r of ctx.latePool) {
          const t = at.get(r.id);
          if (t) a.load.set(t, a.load.get(t)! + 1);
        }
        expect(blockingPairs(ctx, units, a), `seed ${seed}`).toEqual([]);
      }
    }
  });
});
