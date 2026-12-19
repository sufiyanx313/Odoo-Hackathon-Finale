# Database contract | M3 to M2

Use pg with explicit offset timestamps, Asia/Kolkata days and half-open ranges. Preserve numeric precision. Authenticate and authorize in Express. Database context trusts the backend, never a browser ID. Do not expose raw database responses. Keep request keys opaque, reasons short and redacted, digests server-generated from canonical inputs and results minimal. Never put raw requests, addresses or credentials in JSON history.

## Query parameters in order
- available(start,end,vehicleType,womanRequired,learnerId), book(kind,learnerId,enrollmentId,enquiryId,instructorId,vehicleId,start,end,address). Validate future times, pickup and active enrollment. Lock enrollment first. Set pickup_type to school or home separately in the same transaction. Unknown disables approval. Home requires verified address and pickup_verified_for set to the specific replacement after staff review. Recheck travel facts on schedule changes.
- move(slot,learner,start,end,instructor,vehicle), cancel(slot,learner), complete(slot,instructor,minutes,remarks), progress(learner). Write driving_log and skill_notes with completion. Zero rows means conflict or access failure.
- payment(invoice,amount,method,key,staff) calls take_payment and returns payment_id. Use its built-in replay. dues() takes no args. billed, receipts, payroll, fleet, conversion, firstPass take (fromInclusive,toExclusive). Keep receipts separate from school base revenue.
- replace_car(slot) returns vehicle ID or null. Unresolved breakdown insert already attempts replacement. queue_due() returns count for office alerts. slot_notice creates immediate short-lead or previous-day reminders and change notices. Do not duplicate them. claim() leases 25 rows, recovers leases after five minutes. Commit before delivery. Recheck slot relevance, use provider deduplication by event_key, finish(id,lease) only after success. Set failed or pending with retry limits on provider errors. inbox(authenticatedUser) maps delivered notices via the learner and slot. System sends use a new request context per transaction.
- search(phoneOrPrefix), timeline(learner), rto(enrollment), stranded(). auditHistory(beforeEventId,decisionId,actorId,entityType,action,from,to,entityId) accepts null filters. Owner only.
- transaction.cjs exports operation(pool,x,write) for scoped retries. x has actor, key, reason, scope, digest. write(client) returns a JSON-safe object. Use separate keys per mutation. No network calls inside retries. replay(actor,scope,key), save(actor,scope,key,digest,result), context(actor,key,reason).
- decide(pool,x,recompute) takes actor, key, reason, digest, slot, dest, choice (approve or decline), rules, version and preview. Digest must cover every normalized decision input. Use globally unique keys. recompute(client,source,dest) calls M1 on fresh data and returns rules, preview (stable string fingerprint), allowed, before and after (redacted metrics). Compare rule and preview versions even if the SQL day fingerprint matches. Use one consistent snapshot for read-only previews. Do not use client costs. source(slot) returns locked lesson facts when used after the adapter lock. bionShiftSnapshot(PuneDate) returns net available and booked minutes, percentage, stranded count and rate in paise per shift. bionCandidates(slot) returns individual capability flags, not ranking. Provide any additional shift intervals to M1 from shifts and slots. findBionDecision(key) returns stored outcome plus audit IDs. recordBionDecision(slot,dest,choice,reason,before,after,rules,version,digest) returns ID. Deferred constraint checks the move at COMMIT. Publish only after commit.
- Set transaction context for all writes including workers. Audit is automatic and field-allowlisted. Actor and request come from trusted server settings. System side effects retain initiating ID. The app role cannot mutate audit or directly insert decisions. Enforce owner access to reads in Express. Separate failed access logs. Validate override reasons in routes.
- Map 23P01 and 23505 to 409, stale or changed retry input to 409, 23514/23503/P0001 to 422 where appropriate, 42501 to 403. Retry 40001/40P01 with limits. Require a full rollback after errors.

## SQL exceptions
- STALE_SCENARIO
- already passed
- append only
- bill already paid in part or full
- cannot move and cancel
- decision and slot mismatch
- driver log mismatch
- extra not eligible
- immutable slot
- instructor not available
- invalid choice
- invalid retest
- invalid vehicle
- key reused
- lesson quota full
- licence holder required
- no theory
- outside LL window
- outside school hours
- overpayment
- simulator quota full
- use practice vehicle
- vehicle unavailable
- wrong bill slot
- wrong duration

## Columns
An asterisk means non-null without a default. Triggers supply payout amount. Conditional checks still apply. See migrations for accepted values.

### answers

attempt_id integer*, question_id integer*, selected_index integer*

### attempts

id integer, learner_id integer*, taken_at timestamp with time zone, threshold integer*

### audit_events

id bigint, decision_id bigint, actor_id integer, actor_role text*, entity_type text*, entity_id bigint*, action text*, old_values jsonb, new_values jsonb, request_id text*, reason text, rule_version text, created_at timestamp with time zone

### bills

id integer, enrollment_id integer, bill_no text, issued_at timestamp with time zone, due_on date, school numeric, government numeric, tax numeric, total numeric, paid numeric, outstanding numeric

### bion_decisions

id bigint, slot_id integer*, old_instructor_id integer*, new_instructor_id integer*, decided_by integer*, decision text*, reason text*, before_metrics jsonb*, after_metrics jsonb*, rule_version text*, snapshot_version text*, request_key text*, response_data jsonb*, created_at timestamp with time zone

### course_balance

enrollment_id integer, learner_id integer, included integer, completed bigint, late_cancelled bigint, reserved bigint, remaining bigint, bookable bigint

### courses

id integer, name text*, vehicle_type text*, price numeric*, included integer*, minutes integer*, extra_price numeric, simulators integer, theory text, pickup boolean, rto_support boolean, active boolean

### documents

id integer, learner_id integer*, kind text*, storage_key text*, verified_by integer, uploaded_at timestamp with time zone

### driving_log

id integer, vehicle_id integer*, slot_id integer, learner_id integer, staff_id integer, started_at timestamp with time zone*, ended_at timestamp with time zone*

### due_tasks

task text, ref integer, due_on date

### enquiries

id integer, learner_id integer*, course_id integer, vehicle_type text*, source text*, contact_name text, contact_phone text, notes text, follow_up_at timestamp with time zone, lost_at timestamp with time zone, created_at timestamp with time zone

### enrollments

id integer, learner_id integer*, course_id integer*, enquiry_id integer, signed_form_key text, signed_at timestamp with time zone, status text, joined_at timestamp with time zone

### fine_trace

event_id integer, vehicle_id integer, occurred_at timestamp with time zone, slot_id integer, learner_id integer, staff_id integer

### guardians

learner_id integer*, user_id integer*, relation text, pays_fees boolean

### instructor_dues

slot_id integer, instructor_id integer, starts_at timestamp with time zone, taught_minutes integer, pay_rate numeric, payable numeric, paid_at timestamp with time zone, payment_ref text

### instructor_payouts

slot_id integer*, paid_at timestamp with time zone, amount numeric*, payment_ref text*, paid_by integer*

### instructors

id integer, user_id integer*, gender text, qualification text*, hourly_rate numeric*

### invoice_items

id integer, invoice_id integer*, slot_id integer, category text*, description text*, base numeric*, gst_pct numeric*, gst numeric

### invoices

id integer, enrollment_id integer*, bill_no text*, issued_at timestamp with time zone, due_on date

### learner_inbox

id integer, user_id integer, kind text, body text, sent_at timestamp with time zone, slot_id integer

### learners

id integer, user_id integer, full_name text*, phone text*, dob date, address text, pickup_address text, preferred_time time without time zone, wants_woman boolean, licence_type text, licence_ref text, created_at timestamp with time zone

### licence_cases

id integer, enrollment_id integer*, stage text*, application_ref text, ll_number text, ll_test_at timestamp with time zone, ll_issued date, eligible_on date, expires_on date, dl_number text

### licence_tracker

id integer, enrollment_id integer, stage text, application_ref text, ll_number text, ll_test_at timestamp with time zone, ll_issued date, eligible_on date, expires_on date, dl_number text, learner_id integer, days_left integer, next_test timestamp with time zone

### notifications

id integer, event_key text*, recipient_id integer, destination text, slot_id integer, kind text*, body text*, send_at timestamp with time zone*, status text, sent_at timestamp with time zone, retries integer, claimed_at timestamp with time zone

### operation_results

actor_id integer*, scope text*, request_key text*, input_digest text*, result jsonb*, created_at timestamp with time zone

### payments

id integer, invoice_id integer*, amount numeric*, method text*, request_key text*, paid_at timestamp with time zone, received_by integer

### questions

id integer, topic text*, prompt text*, image_key text, options jsonb*, correct_index integer*

### quiz_scores

id integer, learner_id integer, taken_at timestamp with time zone, threshold integer, total bigint, correct bigint, ready boolean

### readiness

learner_id integer, attempt_id integer, correct bigint, total bigint, ready boolean

### reviews

enrollment_id integer*, offered_course_id integer, stars integer, feedback text, submitted_at timestamp with time zone

### rto_attempts

slot_id integer, enrollment_id integer, learner_id integer, vehicle_id integer, starts_at timestamp with time zone, result text, attempt_no bigint

### schema_migrations

version text*, applied_at timestamp with time zone

### session_counts

enrollment_id integer, theory text, simulators integer, theory_done bigint, simulator_done bigint, simulator_bookable bigint

### shifts

id integer, instructor_id integer*, starts_at timestamp with time zone*, ends_at timestamp with time zone*

### skill_notes

slot_id integer*, skill text*, score integer*, notes text

### slots

id integer, kind text*, learner_id integer, enrollment_id integer, enquiry_id integer, instructor_id integer, vehicle_id integer, starts_at timestamp with time zone*, ends_at timestamp with time zone*, pickup_address text, status text, cancelled_at timestamp with time zone, late boolean, taught_minutes integer, pay_rate numeric, result text, remarks text, pickup_type text, pickup_verified_for integer, pickup_checked_at timestamp with time zone

### stranded

id integer, kind text, learner_id integer, enrollment_id integer, enquiry_id integer, instructor_id integer, vehicle_id integer, starts_at timestamp with time zone, ends_at timestamp with time zone, pickup_address text, status text, cancelled_at timestamp with time zone, late boolean, taught_minutes integer, pay_rate numeric, result text, remarks text

### unbilled_lessons

slot_id integer, enrollment_id integer, kind text, price numeric

### users

id integer, full_name text*, phone text*, email text, password_hash text, role text*, active boolean, created_at timestamp with time zone

### vehicle_events

id integer, vehicle_id integer*, kind text*, occurred_at timestamp with time zone, due_on date, amount numeric, odometer integer, litres numeric, file_key text, details text, resolved_at timestamp with time zone, assigned_to integer

### vehicles

id integer, plate text*, label text*, vehicle_type text*, dual_control boolean, active boolean, manager_id integer

## View examples
Run these on sample data. Empty results are normal without matching events.

```sql
SELECT * FROM bills LIMIT 1;
SELECT * FROM course_balance LIMIT 1;
SELECT * FROM due_tasks LIMIT 1;
SELECT * FROM fine_trace LIMIT 1;
SELECT * FROM instructor_dues LIMIT 1;
SELECT * FROM learner_inbox LIMIT 1;
SELECT * FROM licence_tracker LIMIT 1;
SELECT * FROM quiz_scores LIMIT 1;
SELECT * FROM readiness LIMIT 1;
SELECT * FROM rto_attempts LIMIT 1;
SELECT * FROM session_counts LIMIT 1;
SELECT * FROM stranded LIMIT 1;
SELECT * FROM unbilled_lessons LIMIT 1;
```
