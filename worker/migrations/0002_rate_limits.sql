CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT NOT NULL,
  hour_bucket TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, hour_bucket)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_expiry_unique ON expiry_reports(route_id, reporter_token);
