CREATE TABLE waiting_list (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    print_job_id UUID NOT NULL
        REFERENCES print_jobs(id)
        ON DELETE CASCADE,

    waiting_number INTEGER NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'WAITING',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    called_at TIMESTAMPTZ,

    completed_at TIMESTAMPTZ,

    CONSTRAINT waiting_list_status_check
        CHECK (
            status IN (
                'WAITING',
                'CALLED',
                'COMPLETED',
                'CANCELLED'
            )
        ),

    UNIQUE(print_job_id)
);

CREATE INDEX idx_waiting_list_job
    ON waiting_list(print_job_id);

CREATE INDEX idx_waiting_list_status
    ON waiting_list(status);