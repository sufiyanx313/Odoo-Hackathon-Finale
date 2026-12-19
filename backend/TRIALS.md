# W3: Trial Availability and Booking

Use the gateway at http://localhost:4000. Both routes require an active
office or owner bearer token. Trial bookings belong to an enquiry, have
no enrollment, and do not charge a fee.

## List available trial starts

GET /api/v1/availability?enquiry_id=41&date=YYYY-MM-DD

Use the date in Asia/Kolkata. The response is { "data": [...] }; each
entry has starts_at, ends_at and options. An option contains
instructor_id, instructor_name, vehicle_id and vehicle_label. Empty data
means no matching slots on that date. Enquiry learner preferences and
the school's hours are applied. Availability can change before booking.

## Book a trial

POST /api/v1/slots

    {
      "kind": "trial",
      "enquiry_id": 41,
      "instructor_id": 7,
      "vehicle_id": 8,
      "starts_at": "YYYY-MM-DDT07:00:00+05:30"
    }

Use the enquiry ID and pick an instructor and vehicle from an available
option. A successful response is 201 with { "data": { "slot": {...} } }.
The API derives the learner and appointment end time from the enquiry
(45 minutes for a car, 30 for a scooter). Optional pickup_address is text.

A collision returns 409 SLOT_CONFLICT; refresh availability. A lost
enquiry returns 409 ENQUIRY_LOST and an unknown one returns 404.
A past start returns 422 PAST_BOOKING. PostgreSQL enforces its operating
hours and reports 422 OUTSIDE_HOURS for a trial at 05:30 IST.

## Verification and handoffs

- Gateway/ERP fixture passed for staff authorization, date validation,
  availability, both durations, audit context, conflicts, closed hours,
  past starts and missing/lost enquiries.
- Local PostgreSQL 16 acceptance passed using the ZIP's INSTALL.sql and
  the firstgear_app role. Through the real gateway, both 45-minute car and
  30-minute scooter trials passed availability, 201 creation, 409 collision,
  422 outside school hours, W2 timeline, and audit_events linking the office
  actor and request ID. The container and demo records were disposable.
- Live acceptance: M3 confirms a future instructor shift with a compatible
  active vehicle. Office finds it through the gateway, books a trial,
  checks it appears in the learner's W2 timeline, and attempts the same
  slot again to verify the database-backed 409.
- M1 can connect a trial booking action to the routes above using the
  existing enquiry ID and selection UI.
- Redis is not involved in W3. The booking write and audit run on one
  PostgreSQL transaction, and exclusion checks protect concurrent bookings.

