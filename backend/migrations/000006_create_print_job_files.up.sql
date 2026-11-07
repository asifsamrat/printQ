CREATE TABLE print_job_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    print_job_id UUID NOT NULL
        REFERENCES print_jobs(id)
        ON DELETE CASCADE,

    original_filename VARCHAR(255) NOT NULL,

    stored_filename VARCHAR(255) NOT NULL,

    storage_path TEXT NOT NULL,

    mime_type VARCHAR(100) NOT NULL,

    file_size BIGINT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_print_job_files_job
    ON print_job_files(print_job_id);