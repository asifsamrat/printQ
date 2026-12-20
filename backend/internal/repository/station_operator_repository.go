package repository

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

type StationOperatorRepository struct {
	db *pgxpool.Pool
}

func NewStationOperatorRepository(db *pgxpool.Pool) *StationOperatorRepository {
	return &StationOperatorRepository{
		db: db,
	}
}

func (r *StationOperatorRepository) IsOperatorAssigned(
	ctx context.Context,
	stationID string,
	userID string,
) (bool, error) {
	query := `
		SELECT EXISTS (
			SELECT 1
			FROM print_stations
			WHERE id = $1
			  AND created_by = $2
		)
	`

	var assigned bool
	err := r.db.QueryRow(ctx, query, stationID, userID).Scan(&assigned)
	return assigned, err
}

func (r *StationOperatorRepository) ListAssignedStations(
	ctx context.Context,
	userID string,
) ([]model.PrintStation, error) {
	query := `
		SELECT
			ps.id,
			ps.name,
			ps.description,
			ps.address,
			ps.phone,
			ps.is_open,
			ps.bw_price_per_page,
			ps.color_price_per_page,
			ps.latitude,
			ps.longitude,
			ps.created_by,
			ps.created_at,
			ps.updated_at
		FROM print_stations ps
		WHERE ps.created_by = $1
		ORDER BY ps.name
	`

	rows, err := r.db.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	stations := make([]model.PrintStation, 0)

	for rows.Next() {
		var s model.PrintStation
		if err := rows.Scan(
			&s.ID,
			&s.Name,
			&s.Description,
			&s.Address,
			&s.Phone,
			&s.IsOpen,
			&s.BwPricePerPage,
			&s.ColorPricePerPage,
			&s.Latitude,
			&s.Longitude,
			&s.CreatedBy,
			&s.CreatedAt,
			&s.UpdatedAt,
		); err != nil {
			return nil, err
		}
		stations = append(stations, s)
	}

	return stations, nil
}
