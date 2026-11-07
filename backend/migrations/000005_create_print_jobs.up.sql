CREATE TABLE print_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES users(id),

    station_id UUID NOT NULL
        REFERENCES print_stations(id),

    serial_number INTEGER NOT NULL,

    status VARCHAR(30) NOT NULL DEFAULT 'QUEUED',

    copies INTEGER NOT NULL DEFAULT 1,

    color_mode VARCHAR(20) NOT NULL DEFAULT 'BLACK_WHITE',

    paper_size VARCHAR(10) NOT NULL DEFAULT 'A4',

    double_sided BOOLEAN NOT NULL DEFAULT FALSE,

    total_pages INTEGER,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    called_at TIMESTAMPTZ,

    started_at TIMESTAMPTZ,

    completed_at TIMESTAMPTZ,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT print_jobs_status_check
        CHECK (
            status IN (
                'QUEUED',
                'CALLED',
                'PRINTING',
                'COMPLETED',
                'OWNER_ABSENT',
                'CANCELLED',
                'FAILED'
            )
        ),

    CONSTRAINT print_jobs_copies_check
        CHECK (copies > 0),

    CONSTRAINT print_jobs_color_check
        CHECK (
            color_mode IN (
                'BLACK_WHITE',
                'COLOR'
            )
        ),

    CONSTRAINT print_jobs_paper_check
        CHECK (
            paper_size IN (
                'A4',
                'A3',
                'A5',
                'LETTER',
                'LEGAL'
            )
        ),

    UNIQUE(station_id, serial_number)
);

CREATE INDEX idx_print_jobs_station_status
    ON print_jobs(station_id, status);

CREATE INDEX idx_print_jobs_user
    ON print_jobs(user_id);

CREATE INDEX idx_print_jobs_created_at
    ON print_jobs(created_at);