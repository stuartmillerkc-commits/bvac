# Audit: placement engine and SportsEngine import

2026-12-29. Covers `packages/engine` and `packages/se-bridge`. Findings are ranked by how bad each would look in front of the BVAC board. Every one was proved by a failing test in `test/audit/` before it was fixed.

**Result:** the core placement method is sound. Across 600 random divisions it never broke a team cap, a family's required days, or priority order. The problems were in the import and in unusual cases. All 14 below are fixed, and the demo's rosters are unchanged.

## Fixed

| # | What went wrong | Now |
| --- | --- | --- |
| 1 | **A sibling disappeared.** If the export's id column was an order number, two children on one order became one child. | Children who share a number are told apart by name and birthdate. |
| 2 | **Cancelled and refunded children got seats.** The status column was ignored. | They're withdrawn. Unclear statuses such as "Payment pending" stay registered with a warning. |
| 3 | **One stray inch mark (4'2") swallowed every row after it.** | A quote mark only counts at the start of a field. |
| 4 | **Unrelated families became siblings** when both typed "n/a" or "none@none.com" as an email, and were then kept on one team. | Placeholder emails don't link families. |
| 5 | **Early families could count as regular.** Times in UTC weren't converted, and some formats lost the time of day. | All times are converted to BVAC time. |
| 6 | **Friend requests matched the wrong child:** "Emma Brown" matched Ella Brown, "Mia Cole" matched Nia Cole. | Short names need a closer match, and every spelling match is listed for the admin. |
| 7 | **A late sibling was split up** even when their sibling's team had room. | The late sibling follows. |
| 8 | **A friend swap could move a child to a team they ranked lower** when a sibling had left their choices blank. | Each sibling's own ranking is checked. |
| 9 | **A locked child vanished from the boards** if their team was cancelled or their division changed. | Critical flag. The lock itself isn't changed. |
| 10 | **A cancelled team was blamed on the family:** "no team fits the family's required days". | The real reason is shown. |
| 11 | **"Mon/Wed" or "Monday and Wednesday" read as no days,** so the family was treated as free any weekday. | Read as two days. |
| 12 | **A team option that has since moved to another night was accepted silently.** | Accepted with a warning. |
| 13 | **The published +20 sibling points were missing** for families who opted out of being kept together. | Points apply. |
| 14 | **Coach requests:** "Coach Samek" read as "same coach as last season", and "Coach Reyes" matched nobody. | Both read correctly. |

Also new: a warning when one child seems to be registered twice under a nickname (Jacob and Jake, same last name and birthdate).

## Needs a decision (not changed)

1. **Should a family who picks two full teams be waitlisted while other teams that fit have open seats?** That happens today, because naming any team turns off "any team is fine", and the SportsEngine form doesn't ask. In the sample season imported from CSV, 21 of 63 waitlisted children had an open team on their days. *Recommended:* add the question "If both are full, is any team on your days OK?" to the form.
2. **Should one family be able to claim another's child as a sibling?** A typed sibling request that matches by name binds both children to one team, even if the other family never agreed. In a test, one child lost their first choice this way. The build plan asks for this behaviour. *Recommended:* between households, require both families to ask, or an admin to confirm.

## Not covered

- A real SportsEngine export. Nobody on the project has seen one, so its column names and status wording are still guesses.
- The schedule builder, and the web pages beyond their existing tests.

## For developers

- Contract change: `registrationStatus` was added to `IMPORT_FIELDS` in `packages/core/src/contracts.ts`.
- `parseDateTime` now always returns BVAC's offset, because windows and first-come order compare the strings directly.
- Privacy: no code in the packages or the web app sends family data anywhere. Everything stays in the browser.
