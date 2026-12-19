-- FirstGear | run once in a fresh PostgreSQL database
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE users(
 id serial PRIMARY KEY, full_name text NOT NULL, phone text NOT NULL UNIQUE,
 email text, password_hash text, role text NOT NULL CHECK(role IN ('owner','office','instructor','learner','parent','fleet')),
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX users_email ON users(lower(email));
CREATE TABLE learners(
 id serial PRIMARY KEY, user_id int UNIQUE REFERENCES users, full_name text NOT NULL, phone text NOT NULL,
 dob date, address text, pickup_address text, preferred_time time, wants_woman boolean DEFAULT false,
 licence_type text NOT NULL DEFAULT 'none' CHECK(licence_type IN ('none','learner','permanent')), licence_ref text,
 created_at timestamptz DEFAULT now());
CREATE INDEX learner_phone ON learners(phone);
CREATE INDEX learner_name ON learners(lower(full_name) text_pattern_ops);
CREATE TABLE guardians(
 learner_id int REFERENCES learners, user_id int REFERENCES users, relation text, pays_fees boolean DEFAULT false,
 PRIMARY KEY(learner_id,user_id));
CREATE TABLE courses(
 id serial PRIMARY KEY, name text UNIQUE NOT NULL, vehicle_type text NOT NULL CHECK(vehicle_type IN ('car','scooter')),
 price numeric(12,2) NOT NULL CHECK(price>=0), included int NOT NULL CHECK(included>=0),
 minutes int NOT NULL CHECK(minutes>0), extra_price numeric(12,2) CHECK(extra_price>0),
 simulators int DEFAULT 0, theory text, pickup boolean DEFAULT false, rto_support boolean DEFAULT false, active boolean DEFAULT true);
CREATE TABLE enquiries(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, course_id int REFERENCES courses,
 vehicle_type text NOT NULL CHECK(vehicle_type IN ('car','scooter')), source text NOT NULL CHECK(source IN ('call','walk_in','whatsapp')),
 contact_name text, contact_phone text, notes text, follow_up_at timestamptz, lost_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,learner_id));
CREATE INDEX followups ON enquiries(follow_up_at) WHERE lost_at IS NULL;
CREATE TABLE documents(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, kind text NOT NULL,
 storage_key text UNIQUE NOT NULL, verified_by int REFERENCES users, uploaded_at timestamptz DEFAULT now());
CREATE TABLE enrollments(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, course_id int NOT NULL REFERENCES courses,
 enquiry_id int UNIQUE, signed_form_key text, signed_at timestamptz,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','cancelled')),
 joined_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,learner_id),
 FOREIGN KEY(enquiry_id,learner_id) REFERENCES enquiries(id,learner_id),
 CHECK((signed_at IS NULL)=(signed_form_key IS NULL)));
CREATE INDEX learner_history ON enrollments(learner_id,joined_at);
CREATE TABLE instructors(
 id serial PRIMARY KEY, user_id int NOT NULL UNIQUE REFERENCES users, gender text,
 qualification text NOT NULL CHECK(qualification IN ('car','scooter','both')),
 hourly_rate numeric(10,2) NOT NULL CHECK(hourly_rate>=0));
CREATE TABLE shifts(
 id serial PRIMARY KEY, instructor_id int NOT NULL REFERENCES instructors, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 CHECK(ends_at>starts_at), EXCLUDE USING gist(instructor_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&));
CREATE TABLE vehicles(
 id serial PRIMARY KEY, plate text UNIQUE NOT NULL, label text UNIQUE NOT NULL,
 vehicle_type text NOT NULL CHECK(vehicle_type IN ('car','scooter')), dual_control boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true, manager_id int REFERENCES users);
CREATE TABLE licence_cases(
 id serial PRIMARY KEY, enrollment_id int UNIQUE NOT NULL REFERENCES enrollments,
 stage text NOT NULL CHECK(stage IN ('documents','ll_applied','ll_test','ll_issued','test_booked','failed','passed','dl_issued')),
 application_ref text, ll_number text, ll_test_at timestamptz, ll_issued date,
 eligible_on date GENERATED ALWAYS AS (ll_issued+30) STORED,
 expires_on date GENERATED ALWAYS AS ((ll_issued+interval '6 months')::date) STORED, dl_number text);
CREATE TABLE slots(
 id serial PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('trial','lesson','extra','refresher','theory','simulator','rto','leave','garage')),
 learner_id int REFERENCES learners, enrollment_id int, enquiry_id int,
 instructor_id int REFERENCES instructors, vehicle_id int REFERENCES vehicles,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, pickup_address text,
 status text NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','completed','cancelled')),
 cancelled_at timestamptz, late boolean GENERATED ALWAYS AS (cancelled_at IS NOT NULL AND starts_at-cancelled_at<interval '3 hours') STORED,
 taught_minutes int CHECK(taught_minutes>=0), pay_rate numeric(10,2) CHECK(pay_rate>=0),
 result text CHECK(result IN ('pass','fail')), remarks text,
 FOREIGN KEY(enrollment_id,learner_id) REFERENCES enrollments(id,learner_id),
 FOREIGN KEY(enquiry_id,learner_id) REFERENCES enquiries(id,learner_id),
 CHECK(ends_at>starts_at), CHECK((status='cancelled')=(cancelled_at IS NOT NULL)),
 CHECK((kind='rto' AND status='completed')=(result IS NOT NULL)),
 CHECK((kind='garage' AND vehicle_id IS NOT NULL AND instructor_id IS NULL AND learner_id IS NULL) OR
 (kind='leave' AND instructor_id IS NOT NULL AND vehicle_id IS NULL AND learner_id IS NULL) OR
 (kind NOT IN ('leave','garage') AND learner_id IS NOT NULL AND (instructor_id IS NOT NULL OR kind='rto')
 AND (vehicle_id IS NOT NULL OR kind IN ('theory','simulator'))
 AND ((kind='trial' AND enquiry_id IS NOT NULL) OR (kind<>'trial' AND enrollment_id IS NOT NULL)))),
 CHECK((kind IN ('leave','garage','trial'))=(enrollment_id IS NULL)),
 CHECK((kind='trial')=(enquiry_id IS NOT NULL)),
 CHECK(status<>'completed' OR kind IN ('garage','leave','rto') OR
 (taught_minutes IS NOT NULL AND pay_rate IS NOT NULL AND taught_minutes*interval '1 minute'<=ends_at-starts_at)),
 EXCLUDE USING gist(vehicle_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status<>'cancelled'),
 EXCLUDE USING gist(instructor_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status<>'cancelled'),
 EXCLUDE USING gist(learner_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(status<>'cancelled'));
CREATE INDEX course_slots ON slots(enrollment_id,kind,status);
CREATE INDEX upcoming ON slots(starts_at) WHERE status='booked';
CREATE UNIQUE INDEX one_test ON slots(enrollment_id) WHERE kind='rto' AND status='booked';
CREATE TABLE skill_notes(
 slot_id int REFERENCES slots, skill text, score int NOT NULL CHECK(score BETWEEN 1 AND 5), notes text,
 PRIMARY KEY(slot_id,skill));
CREATE TABLE questions(
 id serial PRIMARY KEY, topic text NOT NULL, prompt text NOT NULL, image_key text, options jsonb NOT NULL,
 correct_index int NOT NULL, CHECK(jsonb_typeof(options)='array' AND correct_index>=0 AND correct_index<jsonb_array_length(options)));
CREATE TABLE attempts(
 id serial PRIMARY KEY, learner_id int NOT NULL REFERENCES learners, taken_at timestamptz DEFAULT now(),
 threshold int NOT NULL CHECK(threshold BETWEEN 1 AND 100));
CREATE TABLE answers(
 attempt_id int REFERENCES attempts, question_id int REFERENCES questions, selected_index int NOT NULL,
 PRIMARY KEY(attempt_id,question_id));
CREATE TABLE vehicle_events(
 id serial PRIMARY KEY, vehicle_id int NOT NULL REFERENCES vehicles, kind text NOT NULL CHECK(kind IN ('fuel','service','breakdown','insurance','puc','registration','repair','fine','other')),
 occurred_at timestamptz NOT NULL DEFAULT now(), due_on date, amount numeric(12,2) NOT NULL DEFAULT 0 CHECK(amount>=0),
 odometer int, litres numeric(8,2), file_key text, details text, resolved_at timestamptz, assigned_to int REFERENCES users);
CREATE INDEX vehicle_due ON vehicle_events(due_on) WHERE resolved_at IS NULL;
CREATE INDEX fleet_history ON vehicle_events(vehicle_id,occurred_at);
CREATE TABLE driving_log(
 id serial PRIMARY KEY, vehicle_id int NOT NULL REFERENCES vehicles, slot_id int REFERENCES slots,
 learner_id int REFERENCES learners, staff_id int REFERENCES users, started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,
 CHECK(num_nonnulls(learner_id,staff_id)=1 AND ended_at>started_at),
 EXCLUDE USING gist(vehicle_id WITH =,tstzrange(started_at,ended_at,'[)') WITH &&));
CREATE TABLE invoices(
 id serial PRIMARY KEY, enrollment_id int NOT NULL REFERENCES enrollments, bill_no text UNIQUE NOT NULL,
 issued_at timestamptz NOT NULL DEFAULT now(), due_on date, UNIQUE(id,enrollment_id));
CREATE TABLE invoice_items(
 id serial PRIMARY KEY, invoice_id int NOT NULL REFERENCES invoices, slot_id int UNIQUE REFERENCES slots,
 category text NOT NULL CHECK(category IN ('course','extra','refresher','licence','government')),
 description text NOT NULL, base numeric(12,2) NOT NULL CHECK(base>=0), gst_pct numeric(5,2) NOT NULL CHECK(gst_pct BETWEEN 0 AND 100),
 gst numeric(12,2) GENERATED ALWAYS AS (round(base*gst_pct/100,2)) STORED);
CREATE TABLE payments(
 id serial PRIMARY KEY, invoice_id int NOT NULL REFERENCES invoices, amount numeric(12,2) NOT NULL CHECK(amount>0),
 method text NOT NULL CHECK(method IN ('cash','card','upi')), request_key text NOT NULL UNIQUE,
 paid_at timestamptz NOT NULL DEFAULT now(), received_by int REFERENCES users);
CREATE INDEX payments_bill ON payments(invoice_id);
CREATE INDEX payments_time ON payments(paid_at);
CREATE INDEX bill_lines ON invoice_items(invoice_id);
CREATE TABLE notifications(
 id serial PRIMARY KEY, event_key text NOT NULL UNIQUE, recipient_id int REFERENCES users, destination text,
 slot_id int REFERENCES slots, kind text NOT NULL, body text NOT NULL, send_at timestamptz NOT NULL,
 status text DEFAULT 'pending' NOT NULL CHECK(status IN ('pending','sending','sent','failed','cancelled')),
 sent_at timestamptz, retries int DEFAULT 0, CHECK(num_nonnulls(recipient_id,destination)>0));
CREATE INDEX pending_messages ON notifications(send_at) WHERE status='pending';
CREATE TABLE reviews(
 enrollment_id int PRIMARY KEY REFERENCES enrollments, offered_course_id int REFERENCES courses,
 stars int CHECK(stars BETWEEN 1 AND 5), feedback text, submitted_at timestamptz);
COMMIT;
