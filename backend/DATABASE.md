# PrintQ Database Architecture

PrintQ uses a single centralized PostgreSQL schema defined in [schema.sql](file:///c:/Users/HP/Desktop/printQ/backend/internal/database/schema.sql) and applied automatically on startup by `database.EnsureSchema` in [postgres.go](file:///c:/Users/HP/Desktop/printQ/backend/internal/database/postgres.go).

## Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ print_stations : "owns (created_by)"
    users ||--o{ print_jobs : "submits (optional for guests)"
    users ||--o{ notifications : "receives"
    users ||--o{ websocket_tickets : "authenticates WS"
    print_stations ||--o{ print_jobs : "queues"
    print_jobs ||--|{ print_job_files : "contains"
    print_jobs ||--o| waiting_list : "held in"

    users {
        uuid id PK
        varchar name
        varchar email UK
        varchar phone UK
        text password_hash
        varchar role "CUSTOMER | OPERATOR"
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    print_stations {
        uuid id PK
        varchar name
        text description
        text address
        varchar phone
        boolean is_open
        int last_serial_number
        int last_waiting_number
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    print_jobs {
        uuid id PK
        uuid user_id FK "NULL = guest"
        uuid station_id FK
        int serial_number
        varchar status "QUEUED | CALLED | PRINTING | COMPLETED | OWNER_ABSENT | CANCELLED | FAILED"
        int copies
        varchar color_mode "BLACK_WHITE | COLOR"
        varchar paper_size "A4 | A3 | A5 | LETTER | LEGAL"
        boolean double_sided
        int total_pages
        timestamptz created_at
        timestamptz called_at
        timestamptz started_at
        timestamptz completed_at
        timestamptz updated_at
    }

    print_job_files {
        uuid id PK
        uuid print_job_id FK
        varchar original_filename
        varchar stored_filename
        text storage_path
        varchar mime_type
        bigint file_size
        timestamptz created_at
    }

    waiting_list {
        uuid id PK
        uuid print_job_id FK,UK
        int waiting_number
        varchar status "WAITING | CALLED | COMPLETED | CANCELLED"
        timestamptz created_at
        timestamptz called_at
        timestamptz completed_at
    }

    notifications {
        uuid id PK
        uuid user_id FK
        varchar type
        varchar title
        text message
        jsonb data
        boolean is_read
        timestamptz created_at
    }

    websocket_tickets {
        uuid id PK
        uuid user_id FK
        char token_hash UK
        timestamptz expires_at
        timestamptz created_at
    }
```

## Table Reference

| Table | Purpose | Key Rules & Cascades |
| :--- | :--- | :--- |
| `users` | Accounts for every user (`CUSTOMER` or `OPERATOR` active mode) | Only 2 roles allowed via `users_role_check`; any user can switch between Customer and Printing Station modes |
| `print_stations` | Printing station profile, online status (`is_open`), and atomic queue counters | `created_by` references `users(id) ON DELETE CASCADE`; holds `last_serial_number` and `last_waiting_number` |
| `print_jobs` | Print requests queued at a station | `(station_id, serial_number)` is unique; `user_id` is nullable (`ON DELETE SET NULL`) so guest uploads work seamlessly |
| `print_job_files` | Uploaded PDFs/docs/images attached to a job | `print_job_id` references `print_jobs(id) ON DELETE CASCADE` |
| `waiting_list` | Hold list when a customer is absent (`OWNER_ABSENT`) | One row max per `print_job_id` (`UNIQUE`, `ON DELETE CASCADE`) |
| `notifications` | User alerts (called, waiting, completed) | `user_id` references `users(id) ON DELETE CASCADE` |
| `websocket_tickets` | Short-lived single-use SHA-256 tokens for WebSocket connections | Consumed atomically via `DELETE ... RETURNING` in `WebSocketTicketRepository.Consume` |

## How Queue & Waiting Counters Work

1. **New Job / Resend (`serial_number`)**:
   - Inside a database transaction, `print_stations` is locked (`FOR UPDATE OF ps`).
   - `next_serial = GREATEST(last_serial_number, MAX(serial_number)) + 1` is computed atomically and written back to `print_stations.last_serial_number`.
   - Active queue order uses live position among `'QUEUED'`, `'CALLED'`, and `'PRINTING'` rows ordered by `serial_number`.
2. **Mark Customer Absent (`waiting_number`)**:
   - Locks `print_stations` (`FOR UPDATE`), increments `last_waiting_number`, sets `print_jobs.status = 'OWNER_ABSENT'`, and upserts into `waiting_list` (`status = 'WAITING'`).
3. **Completion & Resend Cleanup**:
   - Marking **Done** updates `print_jobs.status = 'COMPLETED'`, records `completed_at`, and closes any matching `waiting_list` row.
   - **Resending** a job allocates a fresh serial number cleanly, copies file links into the new queued job, and deletes the prior `print_jobs` row (`waiting_list` and `print_job_files` cascade cleanly).
