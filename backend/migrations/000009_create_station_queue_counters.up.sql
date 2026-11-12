CREATE TABLE station_queue_counters (
    station_id UUID PRIMARY KEY
        REFERENCES print_stations(id)
        ON DELETE CASCADE,

    last_serial_number INTEGER NOT NULL DEFAULT 0,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

