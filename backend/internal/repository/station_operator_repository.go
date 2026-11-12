package repository

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

var ErrStationOperatorNotFound = errors.New("station operator not found")

type StationOperatorRepository struct {
	db *pgxpool.Pool
}

func NewStationOperatorRepository(db *pgxpool.Pool) *StationOperatorRepository {
	return &StationOperatorRepository{
		db: db,
	}
}

func (r *StationOperatorRepository) AddOperator(
	ctx context.Context,
	stationID string,
	userID string,
) error {
	query := `
		INSERT INTO print_station_operators
			(station_id, user_id)
		VALUES
			($1, $2)
	`

	_, err := r.db.Exec(ctx, query, stationID, userID)
	return err
}

func (r *StationOperatorRepository) RemoveOperator(
	ctx context.Context,
	stationID string,
	userID string,
) error {
	query := `
		DELETE FROM print_station_operators
		WHERE station_id = $1
		  AND user_id = $2
	`

	result, err := r.db.Exec(ctx, query, stationID, userID)
	if err != nil {
		return err
	}

	if result.RowsAffected() == 0 {
		return ErrStationOperatorNotFound
	}

	return nil
}

func (r *StationOperatorRepository) ListOperators(
	ctx context.Context,
	stationID string,
) ([]model.User, error) {
	query := `
		SELECT
			u.id,
			u.name,
			u.email,
			u.phone,
			u.role,
			u.is_active,
			u.created_at,
			u.updated_at
		FROM users u
		INNER JOIN print_station_operators pso
			ON pso.user_id = u.id
		WHERE pso.station_id = $1
		ORDER BY u.name
	`

	rows, err := r.db.Query(ctx, query, stationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	operators := make([]model.User, 0)

	for rows.Next() {
		var user model.User

		err := rows.Scan(
			&user.ID,
			&user.Name,
			&user.Email,
			&user.Phone,
			&user.Role,
			&user.IsActive,
			&user.CreatedAt,
			&user.UpdatedAt,
		)
		if err != nil {
			return nil, err
		}

		operators = append(operators, user)
	}

	return operators, nil
}

func (r *StationOperatorRepository) IsOperatorAssigned(
	ctx context.Context,
	stationID string,
	userID string,
) (bool, error) {
	query := `
		SELECT EXISTS (
			SELECT 1
			FROM print_station_operators
			WHERE station_id = $1
			  AND user_id = $2
			UNION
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
		SELECT DISTINCT
			ps.id,
			ps.name,
			ps.description,
			ps.address,
			ps.phone,
			ps.is_open,
			ps.created_by,
			ps.created_at,
			ps.updated_at
		FROM print_stations ps
		LEFT JOIN print_station_operators pso
			ON pso.station_id = ps.id AND pso.user_id = $1
		WHERE ps.created_by = $1 OR pso.user_id = $1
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
