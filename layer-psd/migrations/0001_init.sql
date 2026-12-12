CREATE TABLE IF NOT EXISTS monthly_ip_usage (
  ip TEXT NOT NULL,
  month TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (ip, month)
);
