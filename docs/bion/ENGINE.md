# BION · load-v1

M1's CommonJS entry point is `backend/src/bion-engine/index.cjs`. No network, storage, clock or packages are required. Run from the repository root with Node 24.

```sh
node --test backend/test/bion-engine/engine.test.cjs
node backend/test/bion-engine/export.cjs
```

The second command regenerates [the internal contract example](./example.json) and the fictional UI fixtures. The example includes the complete input, analysis, ranked and rejected alternatives, selection and forecast. These are proposed internal shapes awaiting M2/M3 review. They are not wire responses.

## Trusted input

M2 must validate and normalize the snapshot before calling the module. Use unique positive integer IDs and a single comparable instructor group for one vehicle type and local shift. Include all reservations affecting instructors, learners and cars, including bookings with instructors outside the comparison group. Provide only pseudonyms. No names, phones, addresses or documents.

- `date` is YYYY-MM-DD in Asia/Kolkata. `now` is the server timestamp. Use ISO timestamps with offsets. All intervals, including `window`, are half-open pairs at minute precision. Use one school day. `snapshotVersion` must cover all facts, eligibility and rates.
- Each instructor has id, boolean active and woman flags, qualified vehicle types, integer hourly ratePaise or null, and arrays of shifts, leave and blocks. Supply empty arrays when verified empty. Shift minutes are clipped to the window and 06:00–20:00 IST. Overlaps are counted once.
- Provide each booking once with stable id, instructorId, learnerId, vehicleId, vehicleType, start, end, status, teaching and kind. Booked teaching minutes measure demand regardless of transfer eligibility. Non-teaching reservations can still block a transfer. Completed teaching requires whole records with integer taughtMinutes. Use completed windows for actual utilization. Cancelled and displaced rows do not reserve resources.
- For a transferable road slot provide explicit incident, continuity, wantsWoman and vehicleAvailable flags. At candidates[instructorId], eligible means all other ERP checks passed for this exact transfer, pickup means verified travel feasibility. Absent pickup requires review. Preserve the original booking and pickup. Never treat the preview as permission to write.
- Optional exceptions contain verified stranded and unbilled counts, potentialPaise and fleet entries with vehicleId, breakdowns and loggedCostPaise. Potential collections are not realized income.

## Outputs and policy

`analyze(snapshot)` returns net capacity, booked minutes, IDs, load and separate completed utilization. Null means unavailable. `recommend(snapshot)` returns ranked candidates and blocked reasons (code, explanation, review and affected IDs). `simulate(snapshot, {slotId,toId})` reevaluates eligibility and returns the selected forecast or canApply false.

At 85% load or above, consider road lessons at least 180 minutes away. Preserve the entire booking except for the assigned instructor. Reject leave, unavailable resources, conflicts, missing clearance, violated preferences, replacement load at or above 85% and absolute gap improvement below 15 points. Rank by exact gap reduction, then lower incremental teaching cost when all rates are known, then numeric slot and replacement IDs. Percentages are rounded only for display. Round pair and lesson estimates independently to nearest paise, halves up. Delta is the difference of displayed pair estimates. A missing rate yields null and RATE_UNAVAILABLE.

In the example, slot 55 starts at 08:15 after B's third booking. Both qualify. Earlier slots conflict. Moving 45 minutes keeps 450 teaching minutes across 10 lessons and reduces the gap from 50 to 25 points. Estimated pair cost falls from ₹1,710 to ₹1,680. Actual payroll and revenue are unaffected by preview.

## Integration boundary

M2 must authorize owners, translate paise to decimal INR strings, lock and recheck the current snapshot, enforce scheduling constraints, idempotency and stale-preview rejection, and store decisions atomically. Keep previews read-only. For B4 preserve rule and snapshot versions, evidence timestamp, slot and instructor IDs, reason code, before/after estimates and warnings. Link the actual change, decision, actor, owner reason and request ID via M2/M3's redacted history. The browser demo is temporary and never contacts ERP.
