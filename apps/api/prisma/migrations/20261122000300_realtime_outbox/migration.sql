-- Outbox transactionnelle des evenements temps reel (Socket.IO).
CREATE TABLE realtime_outbox (
  id BIGSERIAL PRIMARY KEY,
  room TEXT NOT NULL,
  event TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);
CREATE INDEX realtime_outbox_pending_idx ON realtime_outbox (id) WHERE published_at IS NULL;
CREATE INDEX realtime_outbox_published_at_id_idx ON realtime_outbox (published_at, id);
