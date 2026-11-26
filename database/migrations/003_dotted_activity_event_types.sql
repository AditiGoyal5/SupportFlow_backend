BEGIN;

ALTER TABLE activity_logs
  DROP CONSTRAINT activity_logs_event_type_check;

UPDATE activity_logs
SET event_type = CASE event_type
  WHEN 'ticket_created' THEN 'ticket.created'
  WHEN 'ticket_updated' THEN 'ticket.updated'
  WHEN 'status_changed' THEN 'ticket.status_changed'
  WHEN 'ticket_resolved' THEN 'ticket.resolved'
  WHEN 'comment_added' THEN 'comment.added'
  ELSE event_type
END;

ALTER TABLE activity_logs
  ADD CONSTRAINT activity_logs_event_type_check
  CHECK (
    event_type IN (
      'ticket.created',
      'ticket.updated',
      'ticket.status_changed',
      'ticket.resolved',
      'comment.added'
    )
  );

COMMIT;
