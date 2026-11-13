package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

var ErrStationNotFound = errors.New("print station not found")

type StationRepository struct {
	db *pgxpool.Pool
}

func NewStationRepository(db *pgxpool.Pool) *StationRepository {
	return &StationRepository{
		db: db,
	}
}

func (r *StationRepository) Create(
	ctx context.Context,
	station *model.PrintStation,
) error {

	query := `
		INSERT INTO print_stations (
			name,
			description,
			address,
			phone,
			created_by
		)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING
			id,
			is_open,
			created_at,
			updated_at
	`

	tx, err := r.db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin create station tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	err = tx.QueryRow(
		ctx,
		query,
		station.Name,
		station.Description,
		station.Address,
		station.Phone,
		station.CreatedBy,
	).Scan(
		&station.ID,
		&station.IsOpen,
		&station.CreatedAt,
		&station.UpdatedAt,
	)

	if err != nil {
		return fmt.Errorf("create print station: %w", err)
	}

	// Initialize queue counters for new station
	_, err = tx.Exec(
		ctx,
		`INSERT INTO station_queue_counters (station_id, last_serial_number)
		 VALUES ($1, 0)
		 ON CONFLICT (station_id) DO NOTHING`,
		station.ID,
	)
	if err != nil {
		return fmt.Errorf("init station queue counter: %w", err)
	}

	_, err = tx.Exec(
		ctx,
		`INSERT INTO station_waiting_counters (station_id, last_waiting_number)
		 VALUES ($1, 0)
		 ON CONFLICT (station_id) DO NOTHING`,
		station.ID,
	)
	if err != nil {
		return fmt.Errorf("init station waiting counter: %w", err)
	}

	return tx.Commit(ctx)
}

func (r *StationRepository) FindByID(
	ctx context.Context,
	id string,
) (*model.PrintStation, error) {

	query := `
		SELECT
			ps.id,
			ps.name,
			ps.description,
			ps.address,
			ps.phone,
			ps.is_open,
			ps.created_by,
			u.email AS owner_email,
			u.name AS owner_name,
			ps.created_at,
			ps.updated_at
		FROM print_stations ps
		LEFT JOIN users u ON u.id = ps.created_by
		WHERE ps.id = $1
	`

	var station model.PrintStation

	err := r.db.QueryRow(ctx, query, id).Scan(
		&station.ID,
		&station.Name,
		&station.Description,
		&station.Address,
		&station.Phone,
		&station.IsOpen,
		&station.CreatedBy,
		&station.OwnerEmail,
		&station.OwnerName,
		&station.CreatedAt,
		&station.UpdatedAt,
	)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrStationNotFound
		}

		return nil, fmt.Errorf("find print station: %w", err)
	}

	return &station, nil
}

func (r *StationRepository) FindAll(
	ctx context.Context,
) ([]model.PrintStation, error) {

	query := `
		SELECT
			ps.id,
			ps.name,
			ps.description,
			ps.address,
			ps.phone,
			ps.is_open,
			ps.created_by,
			u.email AS owner_email,
			u.name AS owner_name,
			ps.created_at,
			ps.updated_at
		FROM print_stations ps
		LEFT JOIN users u ON u.id = ps.created_by
		ORDER BY ps.created_at DESC
	`

	rows, err := r.db.Query(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("find print stations: %w", err)
	}

	defer rows.Close()

	var stations []model.PrintStation

	for rows.Next() {
		var station model.PrintStation

		err := rows.Scan(
			&station.ID,
			&station.Name,
			&station.Description,
			&station.Address,
			&station.Phone,
			&station.IsOpen,
			&station.CreatedBy,
			&station.OwnerEmail,
			&station.OwnerName,
			&station.CreatedAt,
			&station.UpdatedAt,
		)

		if err != nil {
			return nil, fmt.Errorf("scan print station: %w", err)
		}

		stations = append(stations, station)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate print stations: %w", err)
	}

	return stations, nil
}

func (r *StationRepository) Update(
	ctx context.Context,
	station *model.PrintStation,
) error {

	query := `
		UPDATE print_stations
		SET
			name = $1,
			description = $2,
			address = $3,
			phone = $4,
			is_open = $5,
			updated_at = NOW()
		WHERE id = $6
		RETURNING updated_at
	`

	err := r.db.QueryRow(
		ctx,
		query,
		station.Name,
		station.Description,
		station.Address,
		station.Phone,
		station.IsOpen,
		station.ID,
	).Scan(&station.UpdatedAt)

	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrStationNotFound
		}

		return fmt.Errorf("update print station: %w", err)
	}

	return nil
}