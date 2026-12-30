import { describe, expect, it } from 'vitest';
import type { SeasonData } from '@bvac/core';
import { applyImport, importRegistrations, matchRequest, parseCsvRecords, parseDateTime, parseDays, suggestMapping, toCsv, type MatchCandidate } from '../../src';
import { emptyCopy, sample } from '../helpers';

/** Import a hand-written report the way the Import page does: parse, guess the columns, import. */
function load(headers: string[], rows: string[][], into: SeasonData = emptyCopy(sample())) {
  const csv = parseCsvRecords(toCsv([headers, ...rows]));
  const result = importRegistrations(csv.rows, suggestMapping(csv.headers), into);
  return { result, data: applyImport(into, result) };
}
const D3 = '1st and 2nd grade';
const BASE = ['First Name', 'Last Name', 'DOB', 'Grade', 'Email'];
const names = (d: SeasonData) => d.players.map((p) => p.firstName).sort();
const text = (r: { issues: { message: string }[] }) => r.issues.map((f) => f.message).join('\n');

describe('audit: children lost or merged', () => {
  it('keeps both siblings when the export identifies rows by order number', () => {
    const h = [...BASE, 'Order Number'];
    const rows = [['Ann', 'Poe', '03/01/2019', D3, 'poe@example.com', '5001'], ['Bob', 'Poe', '04/02/2018', D3, 'poe@example.com', '5001']];
    const first = load(h, rows);
    expect(names(first.data)).toEqual(['Ann', 'Bob']);
    expect(first.result.created).toBe(2);
    // Importing the same file again still changes nothing.
    const again = load(h, rows, first.data);
    expect([again.result.created, again.result.updated]).toEqual([0, 0]);
  });

  it('keeps both twins on one order number', () => {
    const { data } = load([...BASE, 'Order Number'], [['Ann', 'Poe', '03/01/2019', D3, 'poe@example.com', '5001'], ['Bob', 'Poe', '03/01/2019', D3, 'poe@example.com', '5001']]);
    expect(names(data)).toEqual(['Ann', 'Bob']);
  });

  it("doesn't swallow the rows after a stray inch mark", () => {
    const csv = parseCsvRecords('First Name,Notes\r\nAnn,He is 4\'2" tall\r\nBob,\r\nCal,\r\n');
    expect(csv.rows.map((r) => r['First Name'])).toEqual(['Ann', 'Bob', 'Cal']);
  });

  it("doesn't make unrelated families siblings because both typed a placeholder email", () => {
    for (const email of ['n/a', 'none', 'none@none.com']) {
      const { data } = load(BASE, [['Ann', 'Poe', '03/01/2019', D3, email], ['Bob', 'Roe', '04/02/2018', D3, email]]);
      expect(new Set(data.players.map((p) => p.householdId)).size, email).toBe(2);
    }
  });

  it('points out one child registered twice under a nickname', () => {
    const { result } = load(BASE, [['Jacob', 'Poe', '03/01/2019', D3, 'poe@example.com'], ['Jake', 'Poe', '03/01/2019', D3, 'poe@example.com']]);
    expect(text(result)).toMatch(/may be the same child/);
  });
});

describe('audit: cancelled registrations', () => {
  const h = [...BASE, 'Registration ID', 'Registration Status'];
  const row = (id: string, status: string) => ['Ann', 'Poe', '03/01/2019', D3, 'poe@example.com', id, status];

  it.each(['Cancelled', 'Canceled', 'Refunded', 'Withdrawn', 'Voided'])('a "%s" registration takes no seat', (status) => {
    const { data } = load(h, [row('A', status)]);
    expect(data.registrations.filter((r) => r.status === 'active')).toEqual([]);
  });

  it('withdraws a child who cancels after the first import', () => {
    const first = load(h, [row('A', 'Complete')]);
    expect(first.data.registrations[0]!.status).toBe('active');
    const { data, result } = load(h, [row('A', 'Cancelled')], first.data);
    expect(data.registrations[0]!.status).toBe('withdrawn');
    expect(text(result)).toMatch(/withdrawn/);
  });

  it.each([['old row first', ['A', 'Cancelled'], ['B', 'Complete']], ['old row last', ['B', 'Complete'], ['A', 'Cancelled']]] as const)(
    'cancel then re-register keeps the new registration active (%s)',
    (_name, a, b) => {
      const { data } = load(h, [row(a[0], a[1]), row(b[0], b[1])]);
      expect(data.registrations.map((r) => [r.externalId, r.status])).toEqual([['B', 'active']]);
    },
  );

  it('a new registration brings back a child withdrawn earlier', () => {
    const first = load(h, [row('A', 'Cancelled')]);
    const { data } = load(h, [row('B', 'Complete')], first.data);
    expect(data.registrations.map((r) => r.status)).toEqual(['active']);
  });

  it('asks about a status that may mean unpaid', () => {
    const { data, result } = load(h, [row('A', 'Payment pending')]);
    expect(data.registrations[0]!.status).toBe('active');
    expect(text(result)).toMatch(/status "Payment pending"/);
  });
});

describe('audit: dates decide priority, so they must be read right', () => {
  it('converts other time zones to BVAC time before choosing early or regular', () => {
    const season = sample().season;
    // 8pm Central on the last early day is already the next day in UTC.
    const next = new Date(`${season.windows.early.end}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const utc = `${next.toISOString().slice(0, 10)}T02:00:00Z`;
    expect(parseDateTime(utc)).toBe(`${season.windows.early.end}T20:00:00-06:00`);
    const { data } = load([...BASE, 'Registration Date'], [['Ann', 'Poe', '03/01/2019', D3, '', utc]]);
    expect(data.registrations[0]!.window).toBe('early');
  });

  it.each(['2027-01-05T19:42:00', '01/05/2027 7:42 PM CST', '01/05/2027 7:42 PM (Central)', '1/5/2027, 7:42 PM'])('keeps the time in "%s"', (v) => {
    expect(parseDateTime(v)).toBe('2027-01-05T19:42:00-06:00');
  });
});

describe('audit: family answers', () => {
  it.each(['Mon/Wed', 'Monday and Wednesday', 'Mon & Wed', 'Mon Wed'])('reads "%s" as two days', (v) => {
    expect(parseDays(v)).toEqual({ days: ['mon', 'wed'], unknown: [] });
  });

  describe('"is any team on your days OK?"', () => {
    const h = [...BASE, '1st choice team', 'If your team choices are full, is any team on your days OK?'];
    const row = (team: string, answer: string) => [['Ann', 'Poe', '03/01/2019', D3, '', team, answer]];
    const accepts = (d: SeasonData) => d.registrations[0]!.acceptAnyFittingTeam;

    it.each([
      ['Option C', 'Yes, any team, on our days if possible', true],
      ['Option C', 'No, waitlist us for the teams we picked', false],
      ['Option C', '', false],
      ['', 'No, waitlist us for the teams we picked', true],
    ] as const)('team "%s", answer "%s" -> %s', (team, answer, expected) => {
      expect(accepts(load(h, row(team, answer)).data)).toBe(expected);
    });

    it('follows the family when they change their answer, and warns when it is unreadable', () => {
      const first = load(h, row('Option C', 'Yes'));
      expect(accepts(load(h, row('Option C', 'No'), first.data).data)).toBe(false);
      expect(text(load(h, row('Option C', 'perhaps')).result)).toMatch(/"any team OK" answer "perhaps" not recognized/);
    });

    it('keeps the earlier answer when a later file leaves the question out', () => {
      const first = load(h, row('Option C', 'Yes'));
      const { data } = load([...BASE, '1st choice team'], [['Ann', 'Poe', '03/01/2019', D3, '', 'Option C']], first.data);
      expect(accepts(data)).toBe(true);
    });
  });

  it('warns when the team option a family picked now practices on another day', () => {
    const data = sample();
    const team = data.teams.find((t) => t.divisionId === 'div_d3' && t.label === 'Option C')!;
    const day = data.practiceSlots.find((s) => s.id === team.practiceSlotId)!.window.day;
    const other = day === 'fri' ? 'Mon' : 'Fri';
    const { result } = load([...BASE, '1st choice team'], [['Ann', 'Poe', '03/01/2019', D3, '', `Option C · ${other} 5:30–6:30pm · Field 3`]]);
    expect(text(result)).toMatch(/now practices/);
  });

  it('a coach whose name contains "same" is not read as "same coach as last season"', () => {
    const { data, result } = load([...BASE, 'Coach request'], [['Ann', 'Poe', '03/01/2019', D3, '', 'Coach Samek']]);
    expect(data.registrations[0]!.coachRequest).toBeUndefined();
    expect(text(result)).toMatch(/Coach Samek/);
  });

  it('finds a coach by last name, the way families see them ("Coach Reyes")', () => {
    const into = emptyCopy(sample());
    const heads = into.coachAssignments.filter((c) => c.role === 'head' && into.teams.find((t) => t.id === c.teamId)!.divisionId === 'div_d3').map((c) => into.people.find((p) => p.id === c.personId)!);
    const coach = heads.find((p) => heads.filter((x) => x.lastName === p.lastName).length === 1)!;
    const { data } = load([...BASE, 'Coach request'], [['Ann', 'Poe', '03/01/2019', D3, '', `Coach ${coach.lastName}`]], into);
    expect(data.registrations[0]!.coachRequest).toEqual({ coachPersonId: coach.id });
  });
});

describe('audit: friend matching', () => {
  const kid = (id: string, firstName: string, lastName: string): MatchCandidate => ({ player: { id, firstName, lastName, householdId: `h_${id}` }, divisionId: 'D3' });
  it.each([['Emma Brown', 'Ella', 'Brown'], ['Mia Cole', 'Nia', 'Cole'], ['Ava Lee', 'Eva', 'Lee'], ['Max Ross', 'Mac', 'Ross']])('"%s" is not quietly matched to %s %s', (typed, first, last) => {
    const r = matchRequest(typed, 'friend', { pool: [kid('x', first, last)], requesterId: 'me', requesterHouseholdId: 'h', divisionId: 'D3' });
    expect(r.status).toBe('unmatched');
  });

  it('tells the admin when a name was matched by spelling', () => {
    const h = [...BASE, 'Player request 1', 'Sibling or friend? (1)'];
    const { result } = load(h, [['Ann', 'Poe', '03/01/2019', D3, '', 'Axel Richardsn', 'Friend'], ['Axel', 'Richardson', '03/02/2019', D3, '', '', '']]);
    expect(text(result)).toMatch(/Axel Richardsn.*Axel Richardson/);
  });
});
