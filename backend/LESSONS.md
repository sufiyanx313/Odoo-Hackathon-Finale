# W5 regular lessons

Use the gateway at http://localhost:4000 with an active learner, office, or
owner bearer token. Learners can use their own enrollment. Office and owner
can schedule for any active enrollment. The API derives the learner and
duration from the enrollment.

- GET /api/v1/availability?enrollment_id=12&date=YYYY-MM-DD returns available
  15-minute starts within school hours (Asia/Kolkata). Each start includes
  ends_at and instructor/vehicle options. An exhausted enrollment returns
  an empty list. Availability can change before the booking is submitted.
- GET /api/v1/enrollments/12/balance returns included, completed,
  late_cancelled, reserved, remaining, and bookable under data.
- POST /api/v1/slots accepts:

      {
        "kind": "lesson",
        "enrollment_id": 12,
        "instructor_id": 2,
        "vehicle_id": 7,
        "starts_at": "YYYY-MM-DDT07:00:00+05:30"
      }

  A 201 response returns data.slot and data.balance. By default, lessons
  start at the school. For a course with home pickup, add pickup_type
  "home" and pickup_address. An address alone also selects home pickup.

Display bookable as the number of lessons the learner can still reserve.
Remaining includes upcoming reservations until they are completed or
consume a credit through a late cancellation. Refresh availability and
balance after 409 SLOT_CONFLICT or LESSON_QUOTA_FULL.

Verified on disposable PostgreSQL 16 with the handover schema and
firstgear_app through the gateway. Car and scooter trials and W4 passed.
W5 checks covered schedule and instructor preferences, learner ownership,
home pickup, duration, balance, a concurrent slot collision, and two
requests for the final credit. Live Neon verification is pending.

## W6 move and cancel

- PATCH /api/v1/slots/:id accepts starts_at with an explicit timezone offset.
  instructor_id and vehicle_id are optional. At least one of these three
  fields is required. Omitted fields keep their previous values. The original
  lesson must be at least three hours away, and the new start must be in the
  future. A successful move keeps the slot ID and returns data.slot and
  data.balance. Handle 409 MOVE_CUTOFF and SLOT_CONFLICT.
- Add slot_id to GET /api/v1/availability along with enrollment_id and date
  when moving a lesson. The current slot is excluded from the overlap check.
  This remains available when the current booking already holds the last credit.
- POST /api/v1/slots/:id/cancel takes no body. A successful response returns
  data.slot.late, data.slot.cancelled_at, and data.balance. Warn learners
  that cancelling under three hours uses one lesson credit. At three hours
  or more the reservation is released without using a lesson. A started
  lesson returns 409 LESSON_STARTED. Retrying a cancellation returns the
  stored cancellation time and current balance.
- Office and owner can manage booked regular lessons. Learners can manage
  their own. Both operations use the database clock and record audit context.
  School incident handling uses its separate workflow.

Local PostgreSQL 16 gateway checks passed for a move preserving the slot ID,
collision rollback, ownership, reschedule lookup at full quota, free
cancellation at 181 minutes, move rejection and a charged cancellation at
179 minutes, rejection after start and repeat cancellation without another
audit entry. W3, W4 and W5 regression checks passed in the same run.

## W7 instructor lesson completion

Use an instructor bearer token. GET /api/v1/slots?date=YYYY-MM-DD
lists that instructor's booked and completed teaching slots for the
given Asia/Kolkata date. For a booked lesson that has ended, submit
POST /api/v1/slots/:id/complete.

    {
      "taught_minutes": 40,
      "remarks": "Practised hill starts",
      "skill_notes": [
        { "skill": "Hill start", "score": 4, "notes": "Good control" }
      ],
      "driving_log": {
        "started_at": "YYYY-MM-DDT07:03:00+05:30",
        "ended_at": "YYYY-MM-DDT07:34:00+05:30"
      }
    }

Supply the actual driving interval for a vehicle slot. Leave driving_log
out for a session without a vehicle. The interval must be within the slot
and no longer than the time taught. Scores are integers from 1 through 5
and a skill can appear once per submission. The 200 response contains
data.slot, data.skill_notes, data.driving_log, and data.balance. Use the
returned balance to refresh the learner's progress. Trial balance is null.

Completion, skill notes, and driving history commit together. A repeated
completion returns 409. A driving log clash returns 409 DRIVING_LOG_CONFLICT.
A different instructor receives 404 for that slot.

Verified through the gateway on disposable PostgreSQL 16 with the handover
schema. Checks covered the assigned instructor, time and input validation,
completion after vehicle deactivation, concurrent submit, driving log
rollback, balance, audit, timeline, and a classroom session. W3 through W6
passed in the same run. Live Neon verification is pending.

## W8 learner progress

GET /api/v1/learners/:id/progress returns data.learner_id, data.full_name,
data.lessons, data.course_balances, and data.readiness. Use the learner ID.
The caller needs an owner, office, instructor, own-learner, or linked
parent bearer token. An unrelated learner or parent receives 403.
A linked parent can view progress regardless of pays_fees.

- lessons includes completed teaching sessions, most recent first, with
  instructor name, taught minutes, remarks, and skill notes (skill, score,
  notes). Sessions remain grouped by slot.
- course_balances includes course and enrollment status with included,
  completed, late_cancelled, reserved, remaining, and bookable counts.
- readiness is null until a graded quiz attempt exists, then returns the
  latest graded attempt_id, correct, total and ready.
- An empty history returns empty lesson and balance arrays. The response
  contains no contact details, invoice data or quiz answer keys.

Verified through the gateway on local PostgreSQL 16. Checks covered
office, owner, instructor, learner, and parent access, a non-paying
linked parent, forbidden access, W7 notes, lesson balance, empty history,
and a newer quiz result superseding an older one. Live Neon verification
is pending.

## W9 practice quiz and readiness

Use a learner bearer token at the gateway.

1. GET /api/v1/quizzes/next returns data.quiz_token, data.threshold,
   and data.questions. Each question includes id, topic, prompt, image_key,
   and options. The quiz token expires after 30 minutes.
2. POST /api/v1/attempts sends the quiz_token and one answer per issued question:

       {
         "quiz_token": "<token from the question response>",
         "answers": [{ "question_id": 123, "selected_index": 0 }]
       }

   Use zero-based option indexes and submit the complete question set. The
   201 response contains data.attempt_id, learner_id, taken_at, threshold,
   correct, total, and ready. A same-answer retry within token validity
   returns the original result with 200. Changed answers for a submitted
   quiz return 409. To try again, request a new quiz.

The backend defaults to 10 questions and an 80 percent threshold. Configure
QUIZ_QUESTION_COUNT and QUIZ_PASS_THRESHOLD with integers from 1 through
100. The response may contain fewer questions if the bank is smaller.
An empty bank returns 404 NO_QUESTIONS. M3 supplies the live question bank.
W8 readiness uses the latest graded attempt.

Verified on disposable PostgreSQL 16 through the gateway. Tests covered
learner role and quiz ownership, no answer-key data, incomplete and
duplicate answers, invalid options and rollback, concurrent retry,
exact 79 and 80 percent results, and W8 readiness. Earlier W3 through W8
checks passed in the same run. Live Neon verification is pending.

## W10 licence tracking

Use an office or owner bearer token at the gateway. GET /api/v1/licence-cases
lists the board. Use ?stage=ll_issued to filter. GET /api/v1/licence-cases/alerts
lists unclosed learner licences expiring in 30 days or less, including expired
cases. Render expiry_status as expiring_soon, expired, or null.

PATCH /api/v1/licence-cases/:id accepts one stage and its fields:

- From documents to ll_applied: application_ref.
- From ll_applied to ll_test: ll_test_at as a timestamp with explicit timezone.
- From ll_test to ll_issued: ll_number and ll_issued as YYYY-MM-DD.
- From passed to dl_issued: dl_number.

An update to the same stage can correct that stage's fields. Invalid
transitions return 409. W11 owns test_booked, failed, and passed.

eligible_on is 30 days after issue, and expires_on is six calendar months
after issue. Dates are returned as YYYY-MM-DD. The first eligible date is
included and the expiry date is excluded. A passed or issued case disappears
from the expiry alerts. This endpoint supplies in-app alerts. Scheduled
delivery is W17.

Verified on disposable PostgreSQL 16 through the gateway. Tests covered
staff access, audit, invalid transitions and dates, eligibility, 30 versus
31 day alerts, expiry day, and closing a passed case. W3 through W9 also
passed. Live Neon verification is pending.

## W11 RTO tests and results

Use the gateway.

- Office/owner POST /api/v1/tests with enrollment_id, vehicle_id,
  optional instructor_id, starts_at and ends_at with explicit timezone offsets.
  201 returns data.test, data.stage, outstanding, due_on, and payment_warning.
  An unpaid balance raises a warning. The database enforces the licence window,
  previous supervised practice in the same vehicle and one open RTO test.
- Office/owner POST /api/v1/tests/:id/result with {"result":"pass"} or
  {"result":"fail"} after the scheduled end. The response includes test,
  attempt_no, stage, extra_lesson_eligible, extra_price, and review.
  Failure permits a retest. Pass creates a pending review with the active
  car refresher offer when available. The database queues the result message.
- GET /api/v1/tests?enrollment_id=12 shows the licence stage, eligibility dates,
  test history, and review status. Office and owner can read all; learners
  and linked parents can read their own case. This endpoint omits balances.
- The learner can POST /api/v1/reviews with enrollment_id, stars (1–5) and
  optional feedback. One review can be submitted per invitation.

Handle 422 LL_WINDOW and PRACTICE_VEHICLE, and 409 TEST_ALREADY_BOOKED,
SLOT_CONFLICT, ALREADY_PASSED, or RESULT_UNAVAILABLE.

Verified through the gateway on disposable PostgreSQL 16. W11 checks
covered LL +29/+30 and expiry, practice vehicle, concurrent booking,
payment warning, fail/retest/pass, history, review, notifications and
audit. A forced review error rolled back the pass result and notification.
W3 through W10 passed in the same run. Live Neon verification is pending.

## Frontend integration fixes

### GST-inclusive enrollment invoices

New course invoices take the listed course price as GST-inclusive under
the A2 demo policy. COURSE_GST_PCT defaults to 18. The invoice uses its
database-generated tax. An explicit paise adjustment line keeps the
inclusive price exact when the generated tax rounds across a paisa.
Government fees remain separate. Use bill.school, government, tax, total,
paid and outstanding from the enrollment response. For Car + Licence at
10500.00 with a 500.00 sample government fee, the total is 11000.00.
Existing invoices retain their recorded totals.

### Find learners for a signed-in parent

After parent login, use the returned bearer token with
GET /api/v1/learners/linked. The response is
{"data":[{"learner_id":12,"full_name":"Demo Learner","relation":"parent"}]}.
The server looks up links for the authenticated parent. An account with
no links receives an empty list. Select a learner ID from this list for
GET /api/v1/learners/:id/progress or for the learner's available navigation.

Both changes passed gateway checks on disposable PostgreSQL 16, including
car and scooter totals, parent isolation and W8 navigation. Live Neon
verification is pending.
