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
