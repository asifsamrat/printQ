package repository

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrInvalidWebSocketTicket = errors.New("invalid or expired websocket ticket")

type WebSocketTicketRepository struct {
	db *pgxpool.Pool
}

func NewWebSocketTicketRepository(
	db *pgxpool.Pool,
) *WebSocketTicketRepository {
	return &WebSocketTicketRepository{
		db: db,
	}
}

func (r *WebSocketTicketRepository) Create(
	ctx context.Context,
	userID string,
	tokenHash string,
	expiresAt time.Time,
) error {
	// Opportunistically purge expired tickets so the table stays bounded.
	_, _ = r.db.Exec(ctx, `DELETE FROM websocket_tickets WHERE expires_at <= NOW()`)

	query := `
		INSERT INTO websocket_tickets (
			user_id,
			token_hash,
			expires_at
		)
		VALUES ($1, $2, $3)
	`

	_, err := r.db.Exec(
		ctx,
		query,
		userID,
		tokenHash,
		expiresAt,
	)

	return err
}

func (r *WebSocketTicketRepository) Consume(
	ctx context.Context,
	tokenHash string,
) (string, string, error) {
	query := `
		WITH consumed AS (
			DELETE FROM websocket_tickets
			WHERE token_hash = $1
			  AND expires_at > NOW()
			RETURNING user_id
		)
		SELECT
			u.id::text,
			u.role
		FROM consumed c
		JOIN users u ON u.id = c.user_id
		WHERE u.is_active = TRUE
	`

	var userID string
	var role string

	err := r.db.QueryRow(
		ctx,
		query,
		tokenHash,
	).Scan(&userID, &role)

	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", ErrInvalidWebSocketTicket
	}

	if err != nil {
		return "", "", err
	}

	return userID, role, nil
}

