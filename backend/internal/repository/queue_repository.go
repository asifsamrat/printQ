package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

var (
	ErrNoQueuedJob      = errors.New("no queued job available")
	ErrNoWaitingEntry   = errors.New("no waiting list entry available")
	ErrInvalidJobStatus = errors.New("invalid job status")
	ErrJobNotFound      = errors.New("print job not found")
)

type QueueRepository struct {
	db *pgxpool.Pool
}

func NewQueueRepository(db *pgxpool.Pool) *QueueRepository {
	return &QueueRepository{
		db: db,
	}
}

// nextStationSerialTx atomically allocates the station's next serial number for today. A new
// day first renumbers the waiting customers from 1, so numbers restart every day. The new job
// must be inserted with serial_date = the station's serial_date (see stationSerialDateSQL).
func nextStationSerialTx(ctx context.Context, tx pgx.Tx, stationID string) (int, error) {
	if _, err := rolloverStationDayTx(ctx, tx, stationID); err != nil {
		return 0, err
	}

	var lastSerial int
	err := tx.QueryRow(
		ctx,
		`
		SELECT GREATEST(
			ps.last_serial_number,
			COALESCE((
				SELECT MAX(pj.serial_number)
				FROM print_jobs pj
				WHERE pj.station_id = ps.id
				  AND pj.serial_date = ps.serial_date
			), 0)
		)
		FROM print_stations ps
		WHERE ps.id = $1
		FOR UPDATE OF ps
		`,
		stationID,
	).Scan(&lastSerial)
	if err != nil {
		return 0, err
	}

	nextSerial := lastSerial + 1

	_, err = tx.Exec(
		ctx,
		`
		UPDATE print_stations
		SET last_serial_number = $1,
		    updated_at = NOW()
		WHERE id = $2
		`,
		nextSerial,
		stationID,
	)
	if err != nil {
		return 0, err
	}

	return nextSerial, nil
}

func (r *QueueRepository) CreateQueuedJobWithFiles(
	ctx context.Context,
	job *model.PrintJob,
	files []*model.PrintJobFile,
) error {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	nextSerial, err := nextStationSerialTx(ctx, tx, job.StationID)
	if err != nil {
		return err
	}

	job.SerialNumber = &nextSerial

	var guestName *string
	if job.UserID == nil && job.UserName != nil && *job.UserName != "" {
		guestName = job.UserName
	}

	err = tx.QueryRow(
		ctx,
		`
		INSERT INTO print_jobs (
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			is_urgent,
			guest_name,
			total_pages,
			message,
			serial_date
		)
		VALUES (
			$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
			`+stationSerialDateSQL+`
		)
		RETURNING
			id,
			created_at,
			updated_at
		`,
		job.UserID,
		job.StationID,
		job.SerialNumber,
		job.Status,
		job.Copies,
		job.ColorMode,
		job.PaperSize,
		job.DoubleSided,
		job.IsUrgent,
		guestName,
		job.TotalPages,
		job.Message,
	).Scan(
		&job.ID,
		&job.CreatedAt,
		&job.UpdatedAt,
	)
	if err != nil {
		return err
	}

	var insertedFiles []model.PrintJobFile
	for _, file := range files {
		err = tx.QueryRow(
			ctx,
			`
			INSERT INTO print_job_files (
				print_job_id,
				original_filename,
				stored_filename,
				storage_path,
				mime_type,
				file_size
			)
			VALUES (
				$1, $2, $3, $4, $5, $6
			)
			RETURNING
				id,
				created_at
			`,
			job.ID,
			file.OriginalName,
			file.StoredFilename,
			file.StoragePath,
			file.MimeType,
			file.FileSize,
		).Scan(
			&file.ID,
			&file.CreatedAt,
		)
		if err != nil {
			return err
		}
		file.PrintJobID = job.ID
		insertedFiles = append(insertedFiles, *file)
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}

	if len(insertedFiles) > 0 {
		job.FileName = &insertedFiles[0].OriginalName
		job.Files = insertedFiles
	}
	return nil
}

func (r *QueueRepository) GetQueue(
	ctx context.Context,
	stationID string,
) ([]model.PrintJob, error) {
	query := `
		SELECT
			p.id,
			p.user_id,
			COALESCE(u.name, p.guest_name) AS user_name,
			u.email AS user_email,
			p.station_id,
			p.serial_number,
			p.status,
			p.copies,
			p.color_mode,
			p.paper_size,
			p.double_sided,
			p.is_urgent,
			p.total_pages,
			p.message,
			p.created_at,
			p.called_at,
			p.started_at,
			p.completed_at,
			p.updated_at,
			f.original_filename,
			f.file_names,
			COALESCE(f.files_json, '[]'::json)
		FROM print_jobs p
		LEFT JOIN users u ON u.id = p.user_id
		LEFT JOIN LATERAL (
			SELECT 
				MIN(original_filename) AS original_filename,
				COALESCE(array_agg(original_filename ORDER BY created_at ASC), ARRAY[]::text[]) AS file_names,
				json_agg(
					json_build_object(
						'id', id,
						'print_job_id', print_job_id,
						'original_filename', original_filename,
						'stored_filename', stored_filename,
						'file_size', file_size,
						'mime_type', mime_type,
						'created_at', created_at
					) ORDER BY created_at ASC
				) AS files_json
			FROM print_job_files
			WHERE print_job_id = p.id
		) f ON true
		WHERE p.station_id = $1
		  AND p.status IN ('QUEUED', 'CALLED', 'PRINTING')
		  -- A customer still on the waiting list is shown there only, never in both lists.
		  AND NOT EXISTS (
			SELECT 1 FROM waiting_list w
			WHERE w.print_job_id = p.id AND w.status = 'WAITING'
		  )
		ORDER BY p.serial_number ASC
	`

	rows, err := r.db.Query(ctx, query, stationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	jobs := make([]model.PrintJob, 0)
	for rows.Next() {
		var job model.PrintJob
		var fileNames []string
		var filesJSON []byte
		if err := rows.Scan(
			&job.ID,
			&job.UserID,
			&job.UserName,
			&job.UserEmail,
			&job.StationID,
			&job.SerialNumber,
			&job.Status,
			&job.Copies,
			&job.ColorMode,
			&job.PaperSize,
			&job.DoubleSided,
			&job.IsUrgent,
			&job.TotalPages,
			&job.Message,
			&job.CreatedAt,
			&job.CalledAt,
			&job.StartedAt,
			&job.CompletedAt,
			&job.UpdatedAt,
			&job.FileName,
			&fileNames,
			&filesJSON,
		); err != nil {
			return nil, err
		}
		job.FileNames = fileNames
		if len(filesJSON) > 0 {
			_ = json.Unmarshal(filesJSON, &job.Files)
		}
		jobs = append(jobs, job)
	}

	return jobs, nil
}

func (r *QueueRepository) CallNext(
	ctx context.Context,
	stationID string,
) (*model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var job model.PrintJob

	err = tx.QueryRow(
		ctx,
		`
		SELECT
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
		FROM print_jobs
		WHERE station_id = $1
		  AND status = 'QUEUED'
		ORDER BY serial_number ASC
		LIMIT 1
		FOR UPDATE SKIP LOCKED
		`,
		stationID,
	).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNoQueuedJob
		}
		return nil, err
	}

	err = tx.QueryRow(
		ctx,
		`
		UPDATE print_jobs
		SET
			status = 'CALLED',
			called_at = NOW(),
			updated_at = NOW()
		WHERE id = $1
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
		`,
		job.ID,
	).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)

	if err != nil {
		return nil, err
	}

	if job.UserID != nil {
		err = insertNotificationTx(
			ctx,
			tx,
			*job.UserID,
			"JOB_CALLED",
			"Your print job has been called",
			"Please proceed to the printing station.",
			map[string]any{
				"print_job_id":  job.ID,
				"serial_number": job.SerialNumber,
				"station_id":    job.StationID,
			},
		)
		if err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &job, nil
}

func (r *QueueRepository) StartPrinting(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var job model.PrintJob

	// A customer can have several files, so printing one of them must not move the job anywhere:
	// a queued job becomes PRINTING (it stays in the current queue) and a job on the waiting list
	// keeps its OWNER_ABSENT status and its waiting entry. Only CompleteJob ("Done") finishes it.
	query := `
		UPDATE print_jobs
		SET
			status = CASE WHEN status = 'OWNER_ABSENT' THEN status ELSE 'PRINTING' END,
			started_at = COALESCE(started_at, NOW()),
			updated_at = NOW()
		WHERE id = $1
		  AND status IN ('QUEUED', 'CALLED', 'PRINTING', 'OWNER_ABSENT')
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
	`

	err = tx.QueryRow(ctx, query, jobID).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidJobStatus
		}
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &job, nil
}

// CancelJob lets the station operator drop a job from its active queue or waiting list.
func (r *QueueRepository) CancelJob(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var job model.PrintJob
	err = tx.QueryRow(
		ctx,
		`
		UPDATE print_jobs
		SET
			status = 'CANCELLED',
			updated_at = NOW()
		WHERE id = $1
		  AND status IN ('QUEUED', 'CALLED', 'PRINTING', 'OWNER_ABSENT')
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status
		`,
		jobID,
	).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidJobStatus
		}
		return nil, err
	}

	if _, err := tx.Exec(
		ctx,
		`
		UPDATE waiting_list
		SET status = 'CANCELLED'
		WHERE print_job_id = $1
		  AND status IN ('WAITING', 'CALLED')
		`,
		job.ID,
	); err != nil {
		return nil, err
	}

	if job.UserID != nil {
		if err := insertNotificationTx(
			ctx,
			tx,
			*job.UserID,
			"JOB_CANCELLED",
			"Print job removed",
			"The printing station removed your print job from its queue.",
			map[string]any{
				"print_job_id":  job.ID,
				"station_id":    job.StationID,
				"serial_number": job.SerialNumber,
			},
		); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &job, nil
}

func (r *QueueRepository) CompleteJob(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var job model.PrintJob

	query := `
		UPDATE print_jobs
		SET
			status = 'COMPLETED',
			completed_at = NOW(),
			updated_at = NOW()
		WHERE id = $1
		  AND status IN ('QUEUED', 'CALLED', 'PRINTING', 'OWNER_ABSENT')
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
	`

	err = tx.QueryRow(ctx, query, jobID).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrInvalidJobStatus
		}
		return nil, err
	}

	// Update waiting list entry if present
	_, _ = tx.Exec(
		ctx,
		`
		UPDATE waiting_list
		SET
			status = 'COMPLETED',
			completed_at = NOW()
		WHERE print_job_id = $1
		`,
		job.ID,
	)

	if job.UserID != nil {
		err = insertNotificationTx(
			ctx,
			tx,
			*job.UserID,
			"JOB_COMPLETED",
			"Your print job is ready",
			"Your document has finished printing.",
			map[string]any{
				"print_job_id": job.ID,
				"station_id":   job.StationID,
			},
		)
		if err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &job, nil
}

func (r *QueueRepository) MarkOwnerAbsentAndCreateWaiting(
	ctx context.Context,
	jobID string,
) (*model.WaitingListEntry, *model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var job model.PrintJob

	// Start a new day first (renumbering from 1) so the waiting number below is today's.
	// The station row is locked before the job row, in the same order as job creation.
	var stationID string
	if err := tx.QueryRow(ctx, `SELECT station_id FROM print_jobs WHERE id = $1`, jobID).Scan(&stationID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrInvalidJobStatus
		}
		return nil, nil, err
	}
	if _, err := rolloverStationDayTx(ctx, tx, stationID); err != nil {
		return nil, nil, err
	}

	err = tx.QueryRow(
		ctx,
		`
		UPDATE print_jobs
		SET
			status = 'OWNER_ABSENT',
			updated_at = NOW()
		WHERE id = $1
		  AND status IN ('QUEUED', 'CALLED', 'PRINTING')
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
		`,
		jobID,
	).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrInvalidJobStatus
		}
		return nil, nil, err
	}

	var lastWaiting int
	err = tx.QueryRow(
		ctx,
		`
		SELECT last_waiting_number
		FROM print_stations
		WHERE id = $1
		FOR UPDATE
		`,
		job.StationID,
	).Scan(&lastWaiting)
	if err != nil {
		return nil, nil, err
	}

	nextWaiting := lastWaiting + 1

	_, err = tx.Exec(
		ctx,
		`
		UPDATE print_stations
		SET last_waiting_number = $1,
		    updated_at = NOW()
		WHERE id = $2
		`,
		nextWaiting,
		job.StationID,
	)
	if err != nil {
		return nil, nil, err
	}

	var entry model.WaitingListEntry
	err = tx.QueryRow(
		ctx,
		`
		INSERT INTO waiting_list (
			print_job_id,
			waiting_number,
			status
		)
		VALUES ($1, $2, 'WAITING')
		ON CONFLICT (print_job_id) DO UPDATE
		SET
			waiting_number = EXCLUDED.waiting_number,
			status = 'WAITING',
			created_at = NOW(),
			called_at = NULL,
			completed_at = NULL
		RETURNING
			id,
			print_job_id,
			waiting_number,
			status,
			created_at,
			called_at,
			completed_at
		`,
		job.ID,
		nextWaiting,
	).Scan(
		&entry.ID,
		&entry.PrintJobID,
		&entry.WaitingNumber,
		&entry.Status,
		&entry.CreatedAt,
		&entry.CalledAt,
		&entry.CompletedAt,
	)
	if err != nil {
		return nil, nil, err
	}

	if job.UserID != nil {
		err = insertNotificationTx(
			ctx,
			tx,
			*job.UserID,
			"CUSTOMER_ABSENT",
			"You were marked absent",
			"You were not present when called. You have been placed in the waiting list.",
			map[string]any{
				"print_job_id":   job.ID,
				"station_id":     job.StationID,
				"waiting_number": entry.WaitingNumber,
			},
		)
		if err != nil {
			return nil, nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, nil, err
	}

	return &entry, &job, nil
}

func (r *QueueRepository) CallNextWaiting(
	ctx context.Context,
	stationID string,
) (*model.PrintJob, *model.WaitingListEntry, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var (
		job   model.PrintJob
		entry model.WaitingListEntry
	)

	err = tx.QueryRow(
		ctx,
		`
		SELECT
			w.id,
			w.print_job_id,
			w.waiting_number,
			w.status,
			w.created_at,
			w.called_at,
			w.completed_at
		FROM waiting_list w
		INNER JOIN print_jobs p
			ON p.id = w.print_job_id
		WHERE p.station_id = $1
		  AND w.status = 'WAITING'
		ORDER BY w.waiting_number ASC
		LIMIT 1
		FOR UPDATE OF w
		`,
		stationID,
	).Scan(
		&entry.ID,
		&entry.PrintJobID,
		&entry.WaitingNumber,
		&entry.Status,
		&entry.CreatedAt,
		&entry.CalledAt,
		&entry.CompletedAt,
	)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrNoWaitingEntry
		}
		return nil, nil, err
	}

	err = tx.QueryRow(
		ctx,
		`
		UPDATE waiting_list
		SET
			status = 'CALLED',
			called_at = NOW()
		WHERE id = $1
		RETURNING
			id,
			print_job_id,
			waiting_number,
			status,
			created_at,
			called_at,
			completed_at
		`,
		entry.ID,
	).Scan(
		&entry.ID,
		&entry.PrintJobID,
		&entry.WaitingNumber,
		&entry.Status,
		&entry.CreatedAt,
		&entry.CalledAt,
		&entry.CompletedAt,
	)
	if err != nil {
		return nil, nil, err
	}

	err = tx.QueryRow(
		ctx,
		`
		UPDATE print_jobs
		SET
			status = 'CALLED',
			called_at = NOW(),
			updated_at = NOW()
		WHERE id = $1
		  AND status = 'OWNER_ABSENT'
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
		`,
		entry.PrintJobID,
	).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)
	if err != nil {
		return nil, nil, err
	}

	if job.UserID != nil {
		err = insertNotificationTx(
			ctx,
			tx,
			*job.UserID,
			"WAITING_CALLED",
			"Your waiting turn has been called",
			"Please proceed to the printing station.",
			map[string]any{
				"print_job_id":   job.ID,
				"station_id":     job.StationID,
				"waiting_number": entry.WaitingNumber,
			},
		)
		if err != nil {
			return nil, nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, nil, err
	}

	return &job, &entry, nil
}

func (r *QueueRepository) GetWaitingList(
	ctx context.Context,
	stationID string,
) ([]model.WaitingListEntry, error) {
	query := `
		SELECT
			w.id,
			w.print_job_id,
			w.waiting_number,
			w.status,
			w.created_at,
			w.called_at,
			w.completed_at,
			p.serial_number,
			p.copies,
			p.color_mode,
			p.paper_size,
			p.double_sided,
			p.message,
			p.status,
			COALESCE(u.name, p.guest_name),
			u.email,
			f.original_filename,
			f.file_names,
			COALESCE(f.files_json, '[]'::json)
		FROM waiting_list w
		INNER JOIN print_jobs p
			ON p.id = w.print_job_id
		LEFT JOIN users u
			ON u.id = p.user_id
		LEFT JOIN LATERAL (
			SELECT 
				MIN(original_filename) AS original_filename,
				COALESCE(array_agg(original_filename ORDER BY created_at ASC), ARRAY[]::text[]) AS file_names,
				json_agg(
					json_build_object(
						'id', id,
						'print_job_id', print_job_id,
						'original_filename', original_filename,
						'stored_filename', stored_filename,
						'file_size', file_size,
						'mime_type', mime_type,
						'created_at', created_at
					) ORDER BY created_at ASC
				) AS files_json
			FROM print_job_files
			WHERE print_job_id = p.id
		) f ON true
		WHERE p.station_id = $1
		  AND w.status = 'WAITING'
		ORDER BY w.waiting_number ASC
	`

	rows, err := r.db.Query(ctx, query, stationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := make([]model.WaitingListEntry, 0)
	for rows.Next() {
		var entry model.WaitingListEntry
		var fileNames []string
		var filesJSON []byte
		if err := rows.Scan(
			&entry.ID,
			&entry.PrintJobID,
			&entry.WaitingNumber,
			&entry.Status,
			&entry.CreatedAt,
			&entry.CalledAt,
			&entry.CompletedAt,
			&entry.SerialNumber,
			&entry.Copies,
			&entry.ColorMode,
			&entry.PaperSize,
			&entry.DoubleSided,
			&entry.Message,
			&entry.JobStatus,
			&entry.UserName,
			&entry.UserEmail,
			&entry.FileName,
			&fileNames,
			&filesJSON,
		); err != nil {
			return nil, err
		}
		entry.FileNames = fileNames
		if len(filesJSON) > 0 {
			_ = json.Unmarshal(filesJSON, &entry.Files)
		}
		entries = append(entries, entry)
	}

	return entries, nil
}

func (r *QueueRepository) RemoveWaitingEntry(
	ctx context.Context,
	waitingID string,
) (*model.WaitingListEntry, *model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var entry model.WaitingListEntry
	var job model.PrintJob

	err = tx.QueryRow(
		ctx,
		`
		UPDATE waiting_list
		SET
			status = 'CANCELLED'
		WHERE (id = $1 OR print_job_id = $1)
		  AND status = 'WAITING'
		RETURNING
			id,
			print_job_id,
			waiting_number,
			status,
			created_at,
			called_at,
			completed_at
		`,
		waitingID,
	).Scan(
		&entry.ID,
		&entry.PrintJobID,
		&entry.WaitingNumber,
		&entry.Status,
		&entry.CreatedAt,
		&entry.CalledAt,
		&entry.CompletedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrInvalidJobStatus
		}
		return nil, nil, err
	}

	err = tx.QueryRow(
		ctx,
		`
		UPDATE print_jobs
		SET
			status = 'CANCELLED',
			updated_at = NOW()
		WHERE id = $1
		RETURNING
			id,
			user_id,
			station_id,
			serial_number,
			status
		`,
		entry.PrintJobID,
	).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
	)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, err
	}

	if job.UserID != nil {
		// A failed insert aborts the transaction, so the error must not be ignored.
		if err := insertNotificationTx(
			ctx,
			tx,
			*job.UserID,
			"JOB_CANCELLED",
			"Print job removed",
			"Your print job has been removed from the waiting list.",
			map[string]any{
				"print_job_id":   job.ID,
				"station_id":     job.StationID,
				"waiting_number": entry.WaitingNumber,
			},
		); err != nil {
			return nil, nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, nil, err
	}

	return &entry, &job, nil
}

const trackingSelectBase = `
	SELECT
		p.id,
		p.station_id,
		s.name AS station_name,
		so.email AS station_email,
		s.is_open AS station_is_open,
		f.original_filename,
		f.file_names,
		f.files_json,
		p.serial_number,
		w.waiting_number,
		p.status,
		p.copies,
		p.color_mode,
		p.paper_size,
		p.double_sided,
		p.is_urgent,
		p.total_pages,
		p.message,
		p.created_at,
		p.called_at,
		p.started_at,
		p.completed_at,
		CASE
			WHEN p.status IN ('QUEUED', 'CALLED', 'PRINTING') THEN (
				SELECT COUNT(*)
				FROM print_jobs q
				WHERE q.station_id = p.station_id
				  AND q.status IN ('QUEUED', 'CALLED', 'PRINTING')
				  AND q.serial_number < p.serial_number
			) + 1
			ELSE NULL
		END AS queue_position,
		(
			SELECT COALESCE(MAX(c.serial_number), 0)
			FROM print_jobs c
			WHERE c.station_id = p.station_id
			  AND c.status = 'COMPLETED'
			  AND c.serial_date = s.serial_date
		) AS last_finished_serial,
		s.last_serial_number AS total_station_serial,
		(
			SELECT COUNT(*)
			FROM print_jobs qcount
			WHERE qcount.station_id = p.station_id
			  AND qcount.status IN ('QUEUED', 'CALLED', 'PRINTING')
		) AS queue_count
	FROM print_jobs p
	JOIN print_stations s ON s.id = p.station_id
	LEFT JOIN users so ON so.id = s.created_by
	LEFT JOIN waiting_list w ON w.print_job_id = p.id
	LEFT JOIN LATERAL (
		SELECT
			MIN(original_filename) AS original_filename,
			COALESCE(array_agg(original_filename ORDER BY created_at ASC), ARRAY[]::text[]) AS file_names,
			COALESCE(
				json_agg(
					json_build_object(
						'id', id,
						'original_filename', original_filename,
						'file_size', file_size,
						'mime_type', mime_type
					) ORDER BY created_at ASC
				),
				'[]'::json
			) AS files_json
		FROM print_job_files
		WHERE print_job_id = p.id
	) f ON true
`

func (r *QueueRepository) GetTrackingByID(
	ctx context.Context,
	jobID string,
	userID string,
) (*model.PrintJobTrackingResponse, error) {
	query := trackingSelectBase + `WHERE p.id = $1 AND (p.user_id = $2 OR p.user_id IS NULL)`
	return scanTrackingRow(r.db.QueryRow(ctx, query, jobID, userID))
}

func (r *QueueRepository) GetUserJobs(
	ctx context.Context,
	userID string,
	limit int,
	offset int,
) ([]model.PrintJobTrackingResponse, error) {
	query := trackingSelectBase + `WHERE p.user_id = $1 ORDER BY p.created_at DESC LIMIT $2 OFFSET $3`
	rows, err := r.db.Query(ctx, query, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	jobs := make([]model.PrintJobTrackingResponse, 0)
	for rows.Next() {
		job, err := scanTrackingRow(rows)
		if err != nil {
			return nil, err
		}
		jobs = append(jobs, *job)
	}

	return jobs, rows.Err()
}

func (r *QueueRepository) GetTrackingByIDPublic(
	ctx context.Context,
	jobID string,
) (*model.PrintJobTrackingResponse, error) {
	query := trackingSelectBase + `WHERE p.id = $1`
	return scanTrackingRow(r.db.QueryRow(ctx, query, jobID))
}

func (r *QueueRepository) ClaimGuestJobs(
	ctx context.Context,
	userID string,
	jobIDs []string,
) error {
	if len(jobIDs) == 0 {
		return nil
	}

	query := `
		UPDATE print_jobs
		SET user_id = $1,
		    updated_at = NOW()
		WHERE id = ANY($2)
		  AND user_id IS NULL
	`
	_, err := r.db.Exec(ctx, query, userID, jobIDs)
	return err
}

func (r *QueueRepository) DeleteJob(
	ctx context.Context,
	jobID string,
	userID string,
) error {
	var query string
	var args []any
	if userID != "" {
		// A signed-in user may also remove guest jobs they sent before logging in
		// (same rule as resend / add-files).
		query = `DELETE FROM print_jobs WHERE id = $1 AND (user_id = $2 OR user_id IS NULL)`
		args = []any{jobID, userID}
	} else {
		query = `DELETE FROM print_jobs WHERE id = $1 AND user_id IS NULL`
		args = []any{jobID}
	}

	cmdTag, err := r.db.Exec(ctx, query, args...)
	if err != nil {
		return err
	}
	if cmdTag.RowsAffected() == 0 {
		return ErrJobNotFound
	}
	return nil
}

func (r *QueueRepository) GetJobByID(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	query := `
		SELECT
			id,
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			total_pages,
			created_at,
			called_at,
			started_at,
			completed_at,
			updated_at
		FROM print_jobs
		WHERE id = $1
	`
	var job model.PrintJob
	err := r.db.QueryRow(ctx, query, jobID).Scan(
		&job.ID,
		&job.UserID,
		&job.StationID,
		&job.SerialNumber,
		&job.Status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.TotalPages,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&job.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &job, nil
}

func scanTrackingRow(row pgx.Row) (*model.PrintJobTrackingResponse, error) {
	var job model.PrintJobTrackingResponse
	var originalFilename *string
	var fileNames []string
	var filesJSON []byte
	var status string
	var totalPages pgtype.Int4
	var queuePosition pgtype.Int8
	var lastFinishedSerial pgtype.Int4
	var totalStationSerial pgtype.Int4
	var queueCount pgtype.Int8

	err := row.Scan(
		&job.ID,
		&job.StationID,
		&job.StationName,
		&job.StationEmail,
		&job.StationIsOpen,
		&originalFilename,
		&fileNames,
		&filesJSON,
		&job.SerialNumber,
		&job.WaitingNumber,
		&status,
		&job.Copies,
		&job.ColorMode,
		&job.PaperSize,
		&job.DoubleSided,
		&job.IsUrgent,
		&totalPages,
		&job.Message,
		&job.CreatedAt,
		&job.CalledAt,
		&job.StartedAt,
		&job.CompletedAt,
		&queuePosition,
		&lastFinishedSerial,
		&totalStationSerial,
		&queueCount,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrJobNotFound
	}
	if err != nil {
		return nil, err
	}

	job.FileName = originalFilename
	job.FileNames = fileNames
	if len(filesJSON) > 0 {
		_ = json.Unmarshal(filesJSON, &job.Files)
	}
	job.Status = model.PrintJobStatus(status)

	if totalPages.Valid {
		val := int(totalPages.Int32)
		job.TotalPages = &val
	}

	if queuePosition.Valid {
		pos := int(queuePosition.Int64)
		job.QueuePosition = &pos
	}

	if lastFinishedSerial.Valid {
		lastVal := int(lastFinishedSerial.Int32)
		job.LastFinishedSerial = &lastVal
	}

	if totalStationSerial.Valid {
		totVal := int(totalStationSerial.Int32)
		job.TotalStationSerial = &totVal
	}

	if queueCount.Valid {
		qcVal := int(queueCount.Int64)
		job.QueueCount = &qcVal
	}

	return &job, nil
}

func (r *QueueRepository) GetJobFileByID(
	ctx context.Context,
	fileID string,
) (*model.PrintJobFile, error) {
	// First check direct match in print_job_files
	query := `
		SELECT
			id,
			print_job_id,
			original_filename,
			stored_filename,
			storage_path,
			mime_type,
			file_size,
			created_at
		FROM print_job_files
		WHERE id::text = $1
		   OR stored_filename = $1
		   OR split_part(stored_filename, '.', 1) = $1
		LIMIT 1
	`
	var file model.PrintJobFile
	err := r.db.QueryRow(ctx, query, fileID).Scan(
		&file.ID,
		&file.PrintJobID,
		&file.OriginalName,
		&file.StoredFilename,
		&file.StoragePath,
		&file.MimeType,
		&file.FileSize,
		&file.CreatedAt,
	)
	if err == nil {
		return &file, nil
	}

	return nil, ErrJobNotFound
}

// GetStoragePathsForJob returns stored file paths attached to a print job.
func (r *QueueRepository) GetStoragePathsForJob(
	ctx context.Context,
	jobID string,
) ([]string, error) {
	rows, err := r.db.Query(
		ctx,
		`SELECT storage_path FROM print_job_files WHERE print_job_id = $1`,
		jobID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var paths []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		if p != "" {
			paths = append(paths, p)
		}
	}
	return paths, nil
}

// CountFilesByStoragePath counts how many print_job_files rows still reference a disk path.
func (r *QueueRepository) CountFilesByStoragePath(
	ctx context.Context,
	storagePath string,
) (int, error) {
	var count int
	err := r.db.QueryRow(
		ctx,
		`SELECT COUNT(*) FROM print_job_files WHERE storage_path = $1`,
		storagePath,
	).Scan(&count)
	return count, err
}

// GetStationIDForWaiting resolves the owning station ID for either a waiting entry ID or print job ID.
func (r *QueueRepository) GetStationIDForWaiting(
	ctx context.Context,
	waitingID string,
) (string, error) {
	var stationID string
	err := r.db.QueryRow(
		ctx,
		`
		SELECT pj.station_id
		FROM waiting_list w
		JOIN print_jobs pj ON pj.id = w.print_job_id
		WHERE w.id = $1 OR w.print_job_id = $1
		LIMIT 1
		`,
		waitingID,
	).Scan(&stationID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrNoWaitingEntry
		}
		return "", err
	}
	return stationID, nil
}

func (r *QueueRepository) GetStationSummary(ctx context.Context, stationID string) (*model.StationSummaryResponse, error) {
	query := `
		SELECT
			COUNT(*) FILTER (WHERE status = 'COMPLETED') AS total_printed,
			COUNT(*) FILTER (WHERE status IN ('CANCELLED', 'FAILED')) AS total_rejected,
			COUNT(*) FILTER (WHERE status = 'COMPLETED' AND completed_at >= CURRENT_DATE) AS today_printed,
			COUNT(*) FILTER (WHERE status = 'COMPLETED' AND completed_at >= NOW() - INTERVAL '7 days') AS week_printed,
			COUNT(*) FILTER (WHERE status = 'COMPLETED' AND completed_at >= NOW() - INTERVAL '30 days') AS month_printed,
			COUNT(*) FILTER (WHERE status IN ('QUEUED', 'CALLED', 'PRINTING')) AS queue_count,
			COALESCE((
				SELECT COUNT(*) 
				FROM waiting_list w 
				JOIN print_jobs pj ON pj.id = w.print_job_id 
				WHERE pj.station_id = $1 AND w.status = 'WAITING'
			), 0) AS waiting_count
		FROM print_jobs
		WHERE station_id = $1
	`

	var summary model.StationSummaryResponse
	err := r.db.QueryRow(ctx, query, stationID).Scan(
		&summary.TotalPrinted,
		&summary.TotalRejected,
		&summary.TodayPrinted,
		&summary.WeekPrinted,
		&summary.MonthPrinted,
		&summary.QueueCount,
		&summary.WaitingCount,
	)
	if err != nil {
		return nil, err
	}

	return &summary, nil
}

func insertNotificationTx(
	ctx context.Context,
	tx pgx.Tx,
	userID string,
	notificationType string,
	title string,
	message string,
	data any,
) error {
	payload, err := json.Marshal(data)
	if err != nil {
		return err
	}

	_, err = tx.Exec(
		ctx,
		`
		INSERT INTO notifications (
			user_id,
			type,
			title,
			message,
			data
		)
		VALUES ($1, $2, $3, $4, $5)
		`,
		userID,
		notificationType,
		title,
		message,
		payload,
	)

	return err
}

func (r *QueueRepository) ResendJob(
	ctx context.Context,
	jobID string,
	userID string,
) (*model.PrintJob, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// Fetch original job
	var origJob model.PrintJob
	var origUserID *string
	var origGuestName *string
	queryOrig := `
		SELECT
			id,
			user_id,
			station_id,
			copies,
			color_mode,
			paper_size,
			double_sided,
			is_urgent,
			guest_name,
			total_pages,
			message
		FROM print_jobs
		WHERE id = $1
		FOR UPDATE
	`
	err = tx.QueryRow(ctx, queryOrig, jobID).Scan(
		&origJob.ID,
		&origUserID,
		&origJob.StationID,
		&origJob.Copies,
		&origJob.ColorMode,
		&origJob.PaperSize,
		&origJob.DoubleSided,
		&origJob.IsUrgent,
		&origGuestName,
		&origJob.TotalPages,
		&origJob.Message,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrJobNotFound
		}
		return nil, err
	}

	// Enforce ownership when original job belongs to an authenticated user
	if origUserID != nil && *origUserID != userID {
		return nil, ErrJobNotFound
	}

	// Fetch existing files
	queryFiles := `
		SELECT
			original_filename,
			stored_filename,
			storage_path,
			mime_type,
			file_size
		FROM print_job_files
		WHERE print_job_id = $1
		ORDER BY created_at ASC
	`
	rows, err := tx.Query(ctx, queryFiles, jobID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var files []model.PrintJobFile
	for rows.Next() {
		var f model.PrintJobFile
		if err := rows.Scan(
			&f.OriginalName,
			&f.StoredFilename,
			&f.StoragePath,
			&f.MimeType,
			&f.FileSize,
		); err != nil {
			return nil, err
		}
		files = append(files, f)
	}
	rows.Close()

	// Assign effective user
	effectiveUserID := origUserID
	if userID != "" {
		effectiveUserID = &userID
	}

	// Atomically allocate next serial number for this station
	nextSerial, err := nextStationSerialTx(ctx, tx, origJob.StationID)
	if err != nil {
		return nil, err
	}

	newJob := model.PrintJob{
		UserID:       effectiveUserID,
		StationID:    origJob.StationID,
		SerialNumber: &nextSerial,
		Status:       model.StatusQueued,
		Copies:       origJob.Copies,
		ColorMode:    origJob.ColorMode,
		PaperSize:    origJob.PaperSize,
		DoubleSided:  origJob.DoubleSided,
		IsUrgent:     origJob.IsUrgent,
		TotalPages:   origJob.TotalPages,
		Message:      origJob.Message,
	}

	// Keep the guest display name only while the job stays anonymous.
	var guestName *string
	if newJob.UserID == nil {
		guestName = origGuestName
		newJob.UserName = origGuestName
	}

	err = tx.QueryRow(
		ctx,
		`
		INSERT INTO print_jobs (
			user_id,
			station_id,
			serial_number,
			status,
			copies,
			color_mode,
			paper_size,
			double_sided,
			is_urgent,
			guest_name,
			total_pages,
			message,
			serial_date
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, `+stationSerialDateSQL+`)
		RETURNING id, created_at, updated_at
		`,
		newJob.UserID,
		newJob.StationID,
		newJob.SerialNumber,
		newJob.Status,
		newJob.Copies,
		newJob.ColorMode,
		newJob.PaperSize,
		newJob.DoubleSided,
		newJob.IsUrgent,
		guestName,
		newJob.TotalPages,
		newJob.Message,
	).Scan(
		&newJob.ID,
		&newJob.CreatedAt,
		&newJob.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	var insertedFiles []model.PrintJobFile
	for _, f := range files {
		var fileID string
		err = tx.QueryRow(
			ctx,
			`
			INSERT INTO print_job_files (
				print_job_id,
				original_filename,
				stored_filename,
				storage_path,
				mime_type,
				file_size
			)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id
			`,
			newJob.ID,
			f.OriginalName,
			f.StoredFilename,
			f.StoragePath,
			f.MimeType,
			f.FileSize,
		).Scan(&fileID)
		if err != nil {
			return nil, err
		}
		f.ID = fileID
		f.PrintJobID = newJob.ID
		insertedFiles = append(insertedFiles, f)
	}

	if len(insertedFiles) > 0 {
		newJob.FileName = &insertedFiles[0].OriginalName
		newJob.Files = insertedFiles
	}

	// Delete the previous job so it is completely removed from queue/waiting/history (files cascade)
	if _, err := tx.Exec(
		ctx,
		`DELETE FROM print_jobs WHERE id = $1`,
		origJob.ID,
	); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return &newJob, nil
}

func (r *QueueRepository) CountJobFiles(ctx context.Context, jobID string) (int, error) {
	var count int
	err := r.db.QueryRow(
		ctx,
		`SELECT COUNT(*) FROM print_job_files WHERE print_job_id = $1`,
		jobID,
	).Scan(&count)
	return count, err
}

func (r *QueueRepository) AddJobFiles(
	ctx context.Context,
	jobID string,
	files []*model.PrintJobFile,
) ([]model.PrintJobFile, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	var insertedFiles []model.PrintJobFile
	for _, file := range files {
		err = tx.QueryRow(
			ctx,
			`
			INSERT INTO print_job_files (
				print_job_id,
				original_filename,
				stored_filename,
				storage_path,
				mime_type,
				file_size
			)
			VALUES (
				$1, $2, $3, $4, $5, $6
			)
			RETURNING
				id,
				created_at
			`,
			jobID,
			file.OriginalName,
			file.StoredFilename,
			file.StoragePath,
			file.MimeType,
			file.FileSize,
		).Scan(
			&file.ID,
			&file.CreatedAt,
		)
		if err != nil {
			return nil, err
		}
		file.PrintJobID = jobID
		insertedFiles = append(insertedFiles, *file)
	}

	_, err = tx.Exec(
		ctx,
		`UPDATE print_jobs SET updated_at = NOW() WHERE id = $1`,
		jobID,
	)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	return insertedFiles, nil
}
