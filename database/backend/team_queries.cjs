// Reference bindings for M2. All writes use one client per transaction.
module.exports={
 context:"SELECT set_config('fg.actor',$1,true),set_config('fg.request',$2,true),set_config('fg.reason',$3,true)",
 bionShiftSnapshot:"SELECT * FROM bion_load($1::date) ORDER BY lo,trainer",
 bionCandidates:"SELECT * FROM bion_candidates($1) ORDER BY candidate",
 source:"SELECT id,kind,status,instructor_id,learner_id,enrollment_id,vehicle_id,starts_at::text,ends_at::text,pickup_type,bion_version(id) version FROM slots WHERE id=$1",
 findBionDecision:`SELECT d.id,d.decided_by,d.response_data,array_agg(a.id ORDER BY a.id) audit_ids FROM bion_decisions d JOIN audit_events a ON a.decision_id=d.id WHERE d.request_key=$1 GROUP BY d.id`,
 recordBionDecision:"SELECT record_bion($1,$2,$3,$4,$5,$6,$7,$8,$9) id",
 auditHistory:`SELECT * FROM audit_events WHERE ($1::bigint IS NULL OR id<$1) AND ($2::bigint IS NULL OR decision_id=$2)
 AND ($3::int IS NULL OR actor_id=$3) AND ($4::text IS NULL OR entity_type=$4) AND ($5::text IS NULL OR action=$5)
 AND ($6::timestamptz IS NULL OR created_at>=$6) AND ($7::timestamptz IS NULL OR created_at<$7)
 AND ($8::bigint IS NULL OR entity_id=$8) ORDER BY id DESC LIMIT 50`,
 replay:"SELECT input_digest,result FROM operation_results WHERE actor_id=$1 AND scope=$2 AND request_key=$3",
 save:"INSERT INTO operation_results(actor_id,scope,request_key,input_digest,result) VALUES($1,$2,$3,$4,$5)",
 claim:`WITH batch AS (SELECT id FROM notifications WHERE (status='pending' AND send_at<=now()) OR
 (status='sending' AND coalesce(claimed_at,'-infinity')<now()-interval '5 minutes') ORDER BY send_at,id LIMIT 25 FOR UPDATE SKIP LOCKED)
 UPDATE notifications n SET status='sending',claimed_at=clock_timestamp() FROM batch WHERE n.id=batch.id RETURNING n.*,n.claimed_at::text lease`,
 finish:"UPDATE notifications SET status='sent',sent_at=now() WHERE id=$1 AND status='sending' AND claimed_at=$2 RETURNING id",
 inbox:"SELECT * FROM learner_inbox WHERE user_id=$1 ORDER BY sent_at DESC LIMIT 50",
 search:"SELECT id,full_name FROM learners WHERE phone=$1 OR lower(full_name) LIKE lower($1)||'%' ORDER BY id LIMIT 50",
 timeline:"SELECT id,kind,status,starts_at FROM slots WHERE learner_id=$1 ORDER BY starts_at DESC",
 rto:"SELECT * FROM rto_attempts WHERE enrollment_id=$1 ORDER BY attempt_no",
 stranded:"SELECT * FROM stranded ORDER BY starts_at"
};
