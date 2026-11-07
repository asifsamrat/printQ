CREATE TABLE print_stations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    name VARCHAR(150) NOT NULL,

    description TEXT,

    address TEXT NOT NULL,

    phone VARCHAR(20),

    is_open BOOLEAN NOT NULL DEFAULT FALSE,

    created_by UUID NOT NULL REFERENCES users(id),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_print_stations_is_open
    ON print_stations(is_open);