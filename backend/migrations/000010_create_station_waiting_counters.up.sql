CREATE TABLE station_waiting_counters (
    station_id UUID PRIMARY KEY
        REFERENCES print_stations(id)
        ON DELETE CASCADE,

    last_waiting_number INTEGER NOT NULL DEFAULT 0,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

