package repository

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

var (
	ErrWaitingListNotFound = errors.New("waiting list entry not found")
	ErrNoWaitingEntry      = errors.New("no waiting list entry available")
)

type WaitingListRepository struct {
	db *pgxpool.Pool
}

func NewWaitingListRepository(db *pgxpool.Pool) *WaitingListRepository {
	return &WaitingListRepository{
		db: db,
	}
}

func (r *WaitingListRepository) GetByStation(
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
			w.completed_at
		FROM waiting_list w
		INNER JOIN print_jobs p
			ON p.id = w.print_job_id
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
		if err := rows.Scan(
			&entry.ID,
			&entry.PrintJobID,
			&entry.WaitingNumber,
			&entry.Status,
			&entry.CreatedAt,
			&entry.CalledAt,
			&entry.CompletedAt,
		); err != nil {
			return nil, err
		}
		entries = append(entries, entry)
	}

	return entries, nil
}

func (r *WaitingListRepository) FindByID(
	ctx context.Context,
	id string,
) (*model.WaitingListEntry, error) {
	query := `
		SELECT
			id,
			print_job_id,
			waiting_number,
			status,
			created_at,
			called_at,
			completed_at
		FROM waiting_list
		WHERE id = $1
	`

	var entry model.WaitingListEntry
	err := r.db.QueryRow(ctx, query, id).Scan(
		&entry.ID,
		&entry.PrintJobID,
		&entry.WaitingNumber,
		&entry.Status,
		&entry.CreatedAt,
		&entry.CalledAt,
		&entry.CompletedAt,
	)

	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrWaitingListNotFound
	}
	if err != nil {
		return nil, err
	}

	return &entry, nil
}

