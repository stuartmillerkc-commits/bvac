import { describe, expect, it } from 'vitest';
import { indexSeason, type Placement, type SeasonData } from '@bvac/core';
import { placeDivision } from '../../src';
import { buildContext } from '../../src/context';
import { buildUnits } from '../../src/units';
import { DIV, tiny } from './helpers';

const place = (data: SeasonData, fixed: Placement[] = []) => placeDivision({ data, divisionId: DIV, round: 2, fixed });
const teamOf = (r: ReturnType<typeof place>, kid: string) => r.placements.find((p) => p.registrationId === `reg_${kid}`)!.teamId;
const SIZE = { min: 1, preferred: 3, max: 4 };
const lock = (kid: string, teamId: string): Placement => ({
  registrationId: `reg_${kid}`, teamId, round: 1, state: 'published', locked: true, choiceRankMet: null, reasons: [{ code: 'adminLocked', text: 'Locked' }],
});

describe('audit: siblings', () => {
  it('a late-registered sibling joins the sibling who is already placed when that team has room', () => {
    const r = place(tiny(
      [{ id: 'A', day: 'mon' }, { id: 'B', day: 'tue' }],
      [{ id: 'Ann', hh: 'h1', choices: ['B'] }, { id: 'Bob', hh: 'h1', window: 'late', any: true }],
      SIZE,
    ));
    expect(teamOf(r, 'Ann')).toBe('B');
    expect(teamOf(r, 'Bob')).toBe('B');
  });

  it('two late siblings are kept together as well', () => {
    const r = place(tiny(
      [{ id: 'A', day: 'mon' }, { id: 'B', day: 'tue' }],
      [{ id: 'Ann', hh: 'h1', choices: ['B'] }, { id: 'Bob', hh: 'h1', window: 'late' }, { id: 'Cal', hh: 'h1', window: 'late' }],
      SIZE,
    ));
    expect([teamOf(r, 'Bob'), teamOf(r, 'Cal')]).toEqual(['B', 'B']);
  });

  it('a friend swap never moves one of a sibling pair to a team that child ranked lower', () => {
    // Ann ranked A over B; her brother Bob left his choices blank. Gus and Hal don't mind either team.
    const r = place(tiny(
      [{ id: 'A', day: 'mon' }, { id: 'B', day: 'tue' }],
      [
        { id: 'Ann', hh: 'h1', choices: ['A', 'B'], requests: [{ type: 'friend', to: 'Fay' }] },
        { id: 'Bob', hh: 'h1' },
        { id: 'Gus', hh: 'h2' },
        { id: 'Hal', hh: 'h2' },
        { id: 'Fay', choices: ['B'] },
      ],
      { min: 1, preferred: 3, max: 3 },
    ));
    expect([teamOf(r, 'Ann'), teamOf(r, 'Bob')]).toEqual(['A', 'A']);
  });

  it('gives the published "+20, sibling already on this team" points when a family opted out of being kept together', () => {
    const data = tiny([{ id: 'A', day: 'mon', protect: ['Ann'] }], [{ id: 'Ann', hh: 'h1' }, { id: 'Bob', hh: 'h1', choices: ['A'], optOut: true }], SIZE);
    const ctx = buildContext({ data, divisionId: DIV, round: 2, fixed: [] });
    const bob = buildUnits(ctx, ctx.mainPool)[0]!;
    expect(bob.priority.get('A')!.reasons.map((x) => x.text)).toContain('Sibling already on this team');
    // Points only: opting out still means the team isn't pushed to the top of his list.
    expect(bob.options[0]!.tier).toBe(1);
  });
});

describe('audit: teams that go away', () => {
  it("doesn't blame a family's days when the team they picked was cancelled", () => {
    const r = place(tiny([{ id: 'A', day: 'mon', cancelled: true }, { id: 'B', day: 'tue' }], [{ id: 'Ann', choices: ['A'] }], SIZE));
    const flag = r.flags.find((f) => f.registrationId === 'reg_Ann')!;
    expect(flag.message).not.toMatch(/required days/);
    expect(flag.message).toMatch(/no longer offered/);
  });

  it('flags a locked child whose team was cancelled', () => {
    const r = place(tiny([{ id: 'A', day: 'mon', cancelled: true }, { id: 'B', day: 'tue' }], [{ id: 'Ann', choices: ['B'] }], SIZE), [lock('Ann', 'A')]);
    expect(r.placements[0]).toEqual(lock('Ann', 'A')); // fixed placements are never changed
    expect(r.flags.some((f) => f.registrationId === 'reg_Ann' && f.severity === 'critical')).toBe(true);
  });

  it('flags a locked child whose division changed after the lock', () => {
    const data = tiny([{ id: 'A', day: 'mon' }, { id: 'X', day: 'tue', divisionId: 'div_other' }], [{ id: 'Ann' }], SIZE);
    const r = place(data, [lock('Ann', 'X')]);
    expect(indexSeason(data).team.get('X')!.divisionId).not.toBe(DIV);
    expect(r.flags.some((f) => f.registrationId === 'reg_Ann' && f.severity === 'critical')).toBe(true);
  });
});
