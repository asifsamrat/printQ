package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

var ErrNotificationNotFound = errors.New("notification not found")

type NotificationRepository struct {
	db *pgxpool.Pool
}

func NewNotificationRepository(db *pgxpool.Pool) *NotificationRepository {
	return &NotificationRepository{db: db}
}

func (r *NotificationRepository) Create(
	ctx context.Context,
	notification *model.Notification,
) error {
	query := `
		INSERT INTO notifications (
			user_id,
			type,
			title,
			message,
			data
		)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id, is_read, created_at
	`

	if notification.Data == nil {
		notification.Data = json.RawMessage(`{}`)
	}

	return r.db.QueryRow(
		ctx,
		query,
		notification.UserID,
		notification.Type,
		notification.Title,
		notification.Message,
		notification.Data,
	).Scan(
		&notification.ID,
		&notification.IsRead,
		&notification.CreatedAt,
	)
}

func (r *NotificationRepository) GetByUserID(
	ctx context.Context,
	userID string,
	limit int,
	offset int,
) ([]model.Notification, error) {
	query := `
		SELECT
			id,
			user_id,
			type,
			title,
			message,
			data,
			is_read,
			created_at
		FROM notifications
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3
	`

	rows, err := r.db.Query(ctx, query, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	notifications := make([]model.Notification, 0)
	for rows.Next() {
		var n model.Notification
		if err := rows.Scan(
			&n.ID,
			&n.UserID,
			&n.Type,
			&n.Title,
			&n.Message,
			&n.Data,
			&n.IsRead,
			&n.CreatedAt,
		); err != nil {
			return nil, err
		}
		notifications = append(notifications, n)
	}

	return notifications, nil
}

func (r *NotificationRepository) MarkAsRead(
	ctx context.Context,
	notificationID string,
	userID string,
) error {
	query := `
		UPDATE notifications
		SET is_read = TRUE
		WHERE id = $1
		  AND user_id = $2
	`

	result, err := r.db.Exec(ctx, query, notificationID, userID)
	if err != nil {
		return err
	}

	if result.RowsAffected() == 0 {
		return ErrNotificationNotFound
	}

	return nil
}

func (r *NotificationRepository) MarkAllAsRead(
	ctx context.Context,
	userID string,
) error {
	query := `
		UPDATE notifications
		SET is_read = TRUE
		WHERE user_id = $1
		  AND is_read = FALSE
	`

	_, err := r.db.Exec(ctx, query, userID)
	return err
}

func (r *NotificationRepository) CountUnread(
	ctx context.Context,
	userID string,
) (int, error) {
	query := `
		SELECT COUNT(*)
		FROM notifications
		WHERE user_id = $1
		  AND is_read = FALSE
	`

	var count int
	err := r.db.QueryRow(ctx, query, userID).Scan(&count)
	return count, err
}
