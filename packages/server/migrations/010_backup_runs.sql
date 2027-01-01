-- Written by deploy/backup.sh after a backup has been checked. When the newest row gets old, the doctor, the metrics and an email say so.
CREATE TABLE backup_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, bytes bigint NOT NULL, encrypted boolean NOT NULL, restored boolean NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backup_runs_newest ON backup_runs (finished_at DESC);
