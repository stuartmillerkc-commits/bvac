import {
  defaultDivisionSettings,
  type DivisionSettings,
  type PlayerRequest,
  type Registration,
  type SeasonData,
  type Weekday,
} from '@bvac/core';
import { generateSeason } from '@bvac/seed';

export const DIV = 'div_t';
export const DAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export interface KidSpec {
  id: string;
  hh?: string;
  choices?: string[];
  any?: boolean;
  days?: Weekday[];
  required?: boolean;
  window?: Registration['window'];
  at?: string;
  requests?: { type: PlayerRequest['type']; to: string; status?: PlayerRequest['matchStatus'] }[];
  optOut?: boolean;
  divisionId?: string;
}
export interface TeamSpec {
  id: string;
  day: Weekday;
  coach?: string;
  protect?: string[];
  cancelled?: boolean;
  divisionId?: string;
}

/** A tiny one-division season, so each audit case is readable on its own. */
export function tiny(teams: TeamSpec[], kids: KidSpec[], size: DivisionSettings['teamSize'], patch: Partial<DivisionSettings> = {}): SeasonData {
  const base = generateSeason();
  const division = { ...base.divisions[1]!, id: DIV, settings: defaultDivisionSettings(size, patch) };
  const fieldId = base.fields[0]!.id;
  return {
    ...base,
    divisions: [division, ...base.divisions.filter((d) => d.id !== base.divisions[1]!.id)],
    practiceSlots: teams.map((t) => ({ id: `slot_${t.id}`, divisionId: t.divisionId ?? DIV, fieldId, window: { day: t.day, start: 1050, end: 1110 }, teamCapacity: 1 })),
    gameSlots: [],
    gameTracks: [],
    games: [],
    teams: teams.map((t) => ({ id: t.id, divisionId: t.divisionId ?? DIV, label: t.id, practiceSlotId: `slot_${t.id}`, status: t.cancelled ? 'cancelled' : 'open' })),
    people: teams.map((t) => ({ id: t.coach ?? `coach_${t.id}`, firstName: 'Coach', lastName: t.id, email: '' })),
    coachAssignments: teams.map((t) => ({ id: `ca_${t.id}`, personId: t.coach ?? `coach_${t.id}`, teamId: t.id, role: 'head', protectedPlayerIds: (t.protect ?? []).map((k) => `plr_${k}`) })),
    coachAvailability: [],
    households: [...new Set(kids.map((k) => k.hh ?? `hh_${k.id}`))].map((id) => ({ id, guardianIds: [] })),
    players: kids.map((k) => ({ id: `plr_${k.id}`, householdId: k.hh ?? `hh_${k.id}`, firstName: k.id, lastName: 'Test', birthdate: '2019-01-01', gender: 'M', grade: 1 })),
    playerHistory: [],
    registrations: kids.map((k, i) => ({
      id: `reg_${k.id}`,
      seasonId: base.season.id,
      playerId: `plr_${k.id}`,
      divisionId: k.divisionId ?? DIV,
      window: k.window ?? 'early',
      submittedAt: k.at ?? `2027-01-05T10:${String(i).padStart(2, '0')}:00-06:00`,
      source: 'demo',
      status: 'active',
      availability: (k.days ?? DAYS).map((day) => ({ day, start: 0, end: 1440 })),
      availabilityRequired: k.required ?? false,
      choices: (k.choices ?? []).map((teamId, j) => ({ teamId, rank: j + 1 })),
      acceptAnyFittingTeam: k.any ?? false,
      requests: (k.requests ?? []).map((q, j) => ({ id: `req_${k.id}_${j}`, type: q.type, targetName: q.to, targetPlayerId: `plr_${q.to}`, matchStatus: q.status ?? 'matched' })),
      factorRanking: [],
      siblingsTogetherOptOut: k.optOut ?? false,
      volunteer: [],
    })),
  };
}
