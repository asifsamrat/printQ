-- ============================================================================
-- PrintQ Canonical Database Schema
-- ============================================================================
-- Single centralized definition of every table, constraint, index, and
-- relationship in PrintQ. Executed idempotently on server startup by
-- database.EnsureSchema().
--
-- Core Flow:
--   users (CUSTOMER | OPERATOR)
--     ├── owns ────────▶ print_stations (last_serial_number, last_waiting_number)
--     │                     └── queues ──▶ print_jobs (nullable user_id for guests)
--     │                                       ├── 1:N ─▶ print_job_files
--     │                                       └── 0:1 ─▶ waiting_list
--     ├── receives ────▶ notifications
--     └── auths WS ────▶ websocket_tickets (single-use short-lived tokens)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. USERS
-- Stores registered accounts. Any user can operate in Customer mode or
-- Printing Station (OPERATOR) mode and switch freely between the two.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(255) UNIQUE,
    phone         VARCHAR(20)  UNIQUE,
    password_hash TEXT         NOT NULL,
    role          VARCHAR(20)  NOT NULL DEFAULT 'CUSTOMER',
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT users_role_check
        CHECK (role IN ('CUSTOMER', 'OPERATOR'))
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

COMMENT ON TABLE  users IS 'Registered user accounts supporting dual Customer and Printing Station modes.';
COMMENT ON COLUMN users.role IS 'Active UI mode: CUSTOMER (sending jobs) or OPERATOR (managing own printing station).';

-- ----------------------------------------------------------------------------
-- 2. PRINT STATIONS
-- Printing desks owned by a user (created_by). Tracks online/open availability
-- plus monotonic serial and waiting counters directly per station row.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS print_stations (
    id                  UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name                VARCHAR(150) NOT NULL,
    description         TEXT,
    address             TEXT         NOT NULL,
    phone               VARCHAR(20),
    is_open             BOOLEAN      NOT NULL DEFAULT TRUE,
    bw_price_per_page   NUMERIC(10,2) NOT NULL DEFAULT 0,
    color_price_per_page NUMERIC(10,2) NOT NULL DEFAULT 0,
    last_serial_number  INTEGER      NOT NULL DEFAULT 0,
    last_waiting_number INTEGER      NOT NULL DEFAULT 0,
    created_by          UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT print_stations_serial_counter_check  CHECK (last_serial_number  >= 0),
    CONSTRAINT print_stations_waiting_counter_check CHECK (last_waiting_number >= 0)
);

CREATE INDEX IF NOT EXISTS idx_print_stations_is_open ON print_stations(is_open);
CREATE INDEX IF NOT EXISTS idx_print_stations_owner   ON print_stations(created_by);
ALTER TABLE print_stations ALTER COLUMN is_open SET DEFAULT TRUE;
ALTER TABLE print_stations ADD COLUMN IF NOT EXISTS bw_price_per_page NUMERIC(10,2) NOT NULL DEFAULT 0;
ALTER TABLE print_stations ADD COLUMN IF NOT EXISTS color_price_per_page NUMERIC(10,2) NOT NULL DEFAULT 0;
-- The day the serial/waiting counters belong to. On a new day the counters restart at 1 and
-- every customer still in the queue or on the waiting list is renumbered from 1 (NULL = never
-- rolled over, so the first rollover renumbers the existing queue).
ALTER TABLE print_stations ADD COLUMN IF NOT EXISTS serial_date DATE;
-- Where the station is, set by its operator; customers see the distance and a map. NULL = unset.
ALTER TABLE print_stations ADD COLUMN IF NOT EXISTS latitude  DOUBLE PRECISION;
ALTER TABLE print_stations ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

COMMENT ON TABLE  print_stations IS 'Printing stations owned by users; includes open/offline toggle and atomic queue counters.';
COMMENT ON COLUMN print_stations.last_serial_number  IS 'Daily counter (see serial_date) locked FOR UPDATE when assigning new print job serial numbers.';
COMMENT ON COLUMN print_stations.last_waiting_number IS 'Monotonic counter locked FOR UPDATE when placing absent customers on hold.';

-- ----------------------------------------------------------------------------
-- 3. PRINT JOBS
-- Queued print requests sent to a station by registered users or guests
-- (user_id IS NULL). serial_number is the station's daily queue number (see serial_date).
--
-- Status lifecycle:
--   QUEUED ──▶ CALLED ──▶ PRINTING ──▶ COMPLETED
--     │          │            │
--     └──────────┴────────────┴──▶ OWNER_ABSENT (waiting_list) / CANCELLED / FAILED
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS print_jobs (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       UUID        REFERENCES users(id) ON DELETE SET NULL,
    station_id    UUID        NOT NULL REFERENCES print_stations(id) ON DELETE CASCADE,
    serial_number INTEGER     NOT NULL,
    status        VARCHAR(30) NOT NULL DEFAULT 'QUEUED',
    copies        INTEGER     NOT NULL DEFAULT 1,
    color_mode    VARCHAR(20) NOT NULL DEFAULT 'BLACK_WHITE',
    paper_size    VARCHAR(10) NOT NULL DEFAULT 'A4',
    double_sided  BOOLEAN     NOT NULL DEFAULT FALSE,
    is_urgent     BOOLEAN     NOT NULL DEFAULT FALSE,
    guest_name    VARCHAR(100),
    total_pages   INTEGER,
    message       TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    called_at     TIMESTAMPTZ,
    started_at    TIMESTAMPTZ,
    completed_at  TIMESTAMPTZ,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT print_jobs_status_check CHECK (
        status IN ('QUEUED', 'CALLED', 'PRINTING', 'COMPLETED', 'OWNER_ABSENT', 'CANCELLED', 'FAILED')
    ),
    CONSTRAINT print_jobs_copies_check CHECK (copies > 0),
    CONSTRAINT print_jobs_color_check  CHECK (color_mode IN ('BLACK_WHITE', 'COLOR')),
    CONSTRAINT print_jobs_paper_check  CHECK (paper_size IN ('A4', 'A3', 'A5', 'LETTER', 'LEGAL'))
);

CREATE INDEX IF NOT EXISTS idx_print_jobs_station_status ON print_jobs(station_id, status);
CREATE INDEX IF NOT EXISTS idx_print_jobs_user           ON print_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_print_jobs_created_at     ON print_jobs(created_at);
ALTER TABLE print_jobs ADD COLUMN IF NOT EXISTS message TEXT;
ALTER TABLE print_jobs ADD COLUMN IF NOT EXISTS is_urgent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE print_jobs ADD COLUMN IF NOT EXISTS guest_name VARCHAR(100);
-- Serial numbers restart every day, so they are unique per station and day, not forever.
-- Allocation is serialized by locking the station row, so no unique index is needed.
ALTER TABLE print_jobs ADD COLUMN IF NOT EXISTS serial_date DATE;
ALTER TABLE print_jobs DROP CONSTRAINT IF EXISTS print_jobs_station_serial_key;
CREATE INDEX IF NOT EXISTS idx_print_jobs_station_day_serial ON print_jobs(station_id, serial_date, serial_number);

COMMENT ON TABLE  print_jobs IS 'Print requests ordered by per-station serial_number; NULL user_id supports guest uploads.';

-- ----------------------------------------------------------------------------
-- 4. PRINT JOB FILES
-- Uploaded document metadata (PDF, DOCX, images) belonging to a print job.
-- Automatically deleted via ON DELETE CASCADE when a print job is removed.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS print_job_files (
    id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    print_job_id      UUID         NOT NULL REFERENCES print_jobs(id) ON DELETE CASCADE,
    original_filename VARCHAR(255) NOT NULL,
    stored_filename   VARCHAR(255) NOT NULL,
    storage_path      TEXT         NOT NULL,
    mime_type         VARCHAR(100) NOT NULL,
    file_size         BIGINT       NOT NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_print_job_files_job ON print_job_files(print_job_id);

COMMENT ON TABLE print_job_files IS 'Uploaded files attached to a print job (1:N).';

-- ----------------------------------------------------------------------------
-- 5. WAITING LIST
-- Holds absent customers moved out of the active queue so later jobs can
-- continue printing while preserving waiting priority.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS waiting_list (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    print_job_id   UUID        NOT NULL UNIQUE REFERENCES print_jobs(id) ON DELETE CASCADE,
    waiting_number INTEGER     NOT NULL,
    status         VARCHAR(20) NOT NULL DEFAULT 'WAITING',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    called_at      TIMESTAMPTZ,
    completed_at   TIMESTAMPTZ,

    CONSTRAINT waiting_list_status_check
        CHECK (status IN ('WAITING', 'CALLED', 'COMPLETED', 'CANCELLED'))
);

CREATE INDEX IF NOT EXISTS idx_waiting_list_status ON waiting_list(status);

-- Repair: an older StartPrinting moved a waiting customer's job back into the active queue
-- while its waiting entry stayed WAITING, so the same customer (same serial) showed in both
-- the queue and the waiting list. Such a job belongs on the waiting list until "Done".
UPDATE print_jobs p
SET status = 'OWNER_ABSENT',
    updated_at = NOW()
FROM waiting_list w
WHERE w.print_job_id = p.id
  AND w.status = 'WAITING'
  AND p.status IN ('QUEUED', 'CALLED', 'PRINTING');

COMMENT ON TABLE waiting_list IS 'On-hold customers marked OWNER_ABSENT (1:1 per print job).';

-- ----------------------------------------------------------------------------
-- 6. NOTIFICATIONS
-- In-app status alerts delivered to registered users with optional JSON metadata.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type       VARCHAR(50)  NOT NULL,
    title      VARCHAR(255) NOT NULL,
    message    TEXT         NOT NULL,
    data       JSONB,
    is_read    BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread       ON notifications(user_id, is_read);

COMMENT ON TABLE notifications IS 'Per-user notification log for queue calls and completion updates.';

-- ----------------------------------------------------------------------------
-- 7. WEBSOCKET TICKETS
-- Single-use SHA-256 hashed short-lived tokens exchanged when opening a live
-- WebSocket stream, preventing long-lived JWTs from appearing in query strings.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS websocket_tickets (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash CHAR(64)    NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_websocket_tickets_expires_at ON websocket_tickets(expires_at);

COMMENT ON TABLE websocket_tickets IS 'Single-use short-lived WebSocket authentication tickets.';
