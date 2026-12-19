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
