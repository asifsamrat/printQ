CREATE TABLE print_station_operators (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    station_id UUID NOT NULL
        REFERENCES print_stations(id)
        ON DELETE CASCADE,

    user_id UUID NOT NULL
        REFERENCES users(id)
        ON DELETE CASCADE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE(station_id, user_id)
);

CREATE INDEX idx_station_operators_station
    ON print_station_operators(station_id);

CREATE INDEX idx_station_operators_user
    ON print_station_operators(user_id);