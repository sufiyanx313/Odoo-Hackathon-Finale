const pool = require('../db/db.cjs');

const delays = [1, 5, 15];
const pollMs = 30_000;
const dueMs = 3_600_000;

async function transaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function claim(db) {
  const { rows } = await db.query(`
    WITH batch AS (
      SELECT id FROM public.notifications
      WHERE status='pending' AND send_at<=clock_timestamp()
      ORDER BY send_at,id LIMIT 20 FOR UPDATE SKIP LOCKED
    )
    UPDATE public.notifications n SET status='sending'
    FROM batch WHERE n.id=batch.id RETURNING n.id,n.slot_id`);
  return rows;
}

const messageQuery = `
  SELECT n.id,n.kind,n.slot_id,n.event_key,n.recipient_id,n.destination,COALESCE(n.retries,0) AS retries,
         s.status AS slot_status,s.vehicle_id,s.result,
         (s.ends_at>clock_timestamp()) AS slot_current,
         l.user_id AS learner_user_id,l.phone AS learner_phone,
         u.active AS recipient_active,u.role AS recipient_role,
         EXISTS(SELECT 1 FROM public.notifications newer WHERE newer.slot_id=n.slot_id
           AND newer.id>n.id AND newer.kind='lesson') AS newer_reminder,
         EXISTS(SELECT 1 FROM public.due_tasks d WHERE d.due_on IS NOT NULL
           AND starts_with(n.event_key,concat_ws(':',d.task,d.ref,d.due_on,n.recipient_id)||':')) AS due_current,
         EXISTS(SELECT 1 FROM public.vehicle_events e
           WHERE e.id::text=split_part(n.event_key,':',2) AND e.kind='breakdown'
             AND e.vehicle_id=s.vehicle_id AND e.resolved_at IS NULL) AS delay_current
  FROM public.notifications n
  LEFT JOIN public.slots s ON s.id=n.slot_id
  LEFT JOIN public.learners l ON l.id=s.learner_id
  LEFT JOIN public.users u ON u.id=COALESCE(n.recipient_id,l.user_id)
  WHERE n.id=$1 AND n.status='sending' FOR UPDATE OF n`;

function target(message) {
  if (message.kind === 'due' && (!message.due_current ||
      !['office', 'owner'].includes(message.recipient_role))) return null;

  if (message.slot_id !== null) {
    if (message.kind === 'result') {
      if (message.slot_status !== 'completed' || !message.result) return null;
    } else if (message.kind === 'change' && message.event_key.startsWith('delay:')) {
      if (!message.delay_current || !message.slot_current) return null;
    } else if (['lesson', 'change'].includes(message.kind)) {
      if (message.slot_status !== 'booked' || !message.slot_current || message.newer_reminder) return null;
    }
    if (message.recipient_id !== null && message.recipient_id !== message.learner_user_id) return null;
    if (message.recipient_id === null && message.destination !== message.learner_phone) return null;
    if (message.learner_user_id === null && message.destination) return { recipientId: null };
    return message.recipient_active ? { recipientId: message.learner_user_id } : null;
  }

  return message.recipient_id !== null && message.recipient_active ?
    { recipientId: message.recipient_id } : null;
}

async function publishInApp(client, id, recipientId) {
  await client.query(`
    UPDATE public.notifications
    SET status='sent', sent_at=clock_timestamp(),recipient_id=$2
    WHERE id=$1 AND status='sending'`, [id, recipientId]);
}

async function deliverClaim(db, job, publish) {
  await transaction(db, async client => {
    // Booking changes lock the slot before touching its notifications.
    if (job.slot_id !== null) await client.query('SELECT id FROM public.slots WHERE id=$1 FOR SHARE', [job.slot_id]);
    const { rows: [message] } = await client.query(messageQuery, [job.id]);
    if (!message) return;
    const delivery = target(message);
    if (!delivery) {
      await client.query("UPDATE public.notifications SET status='cancelled' WHERE id=$1", [job.id]);
      return;
    }

    await client.query('SAVEPOINT inbox_delivery');
    try {
      await publish(client, job.id, delivery.recipientId);
      await client.query('RELEASE SAVEPOINT inbox_delivery');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT inbox_delivery');
      const delay = delays[message.retries];
      await client.query(`
        UPDATE public.notifications
        SET retries=$2, status=$3, send_at=CASE WHEN $4::int IS NULL THEN send_at
          ELSE clock_timestamp()+make_interval(mins=>$4) END
        WHERE id=$1`, [job.id, Math.min(message.retries + 1, delays.length),
        delay === undefined ? 'failed' : 'pending', delay ?? null]);
      console.warn('In-app delivery attempt failed:', error.code || error.name || 'DELIVERY_ERROR');
    }
  });
}

function createNotifier(db = pool, publish = publishInApp) {
  let nextDue = 0;
  const interrupted = new Set();

  async function recover() {
    await db.query("UPDATE public.notifications SET status='pending' WHERE status='sending'");
  }

  async function runOnce() {
    if (Date.now() >= nextDue) {
      try {
        await db.query('SELECT public.queue_due()');
        nextDue = Date.now() + dueMs;
      } catch (error) {
        console.warn('Due notifications could not be queued:', error.code || error.name);
      }
    }
    if (interrupted.size) {
      await db.query("UPDATE public.notifications SET status='pending' WHERE status='sending' AND id=ANY($1::int[])", [[...interrupted]]);
      interrupted.clear();
    }
    for (const job of await claim(db)) {
      try {
        await deliverClaim(db, job, publish);
      } catch (error) {
        interrupted.add(job.id);
        console.warn('Notification job interrupted:', error.code || error.name);
      }
    }
  }

  return { recover, runOnce };
}

function startNotifier() {
  if (process.env.RUN_WORKER !== 'true') return;
  const notifier = createNotifier();
  let recovered = false;

  async function tick() {
    try {
      if (!recovered) {
        await notifier.recover();
        recovered = true;
      }
      await notifier.runOnce();
    } catch (error) {
      console.warn('Notification worker stopped this cycle:', error.code || error.name);
    } finally {
      setTimeout(tick, pollMs).unref();
    }
  }

  void tick();
}

module.exports = { createNotifier, startNotifier, publishInApp };
