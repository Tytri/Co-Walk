CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY,
  district TEXT NOT NULL,
  node_ids TEXT NOT NULL,
  hour_bucket TEXT NOT NULL,
  pre_screen_tags TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  uploader_token TEXT,
  created_at TEXT NOT NULL,
  verified_at TEXT
);

CREATE TABLE IF NOT EXISTS verifications (
  route_id TEXT NOT NULL,
  verifier_token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (route_id, verifier_token)
);

CREATE TABLE IF NOT EXISTS expiry_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route_id TEXT NOT NULL,
  reporter_token TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_routes_status ON routes(status, district);
CREATE INDEX IF NOT EXISTS idx_verifications_route ON verifications(route_id);
CREATE INDEX IF NOT EXISTS idx_expiry_route ON expiry_reports(route_id);
