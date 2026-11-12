package service

import (
	"context"
	"errors"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
)

type NotificationService struct {
	repo *repository.NotificationRepository
}

func NewNotificationService(
	repo *repository.NotificationRepository,
) *NotificationService {
	return &NotificationService{repo: repo}
}

func (s *NotificationService) GetMyNotifications(
	ctx context.Context,
	userID string,
	limit int,
	offset int,
) ([]model.Notification, error) {
	if limit < 1 || limit > 100 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	return s.repo.GetByUserID(ctx, userID, limit, offset)
}

func (s *NotificationService) MarkAsRead(
	ctx context.Context,
	notificationID string,
	userID string,
) error {
	if notificationID == "" {
		return errors.New("notification id is required")
	}
	return s.repo.MarkAsRead(ctx, notificationID, userID)
}

func (s *NotificationService) MarkAllAsRead(
	ctx context.Context,
	userID string,
) error {
	return s.repo.MarkAllAsRead(ctx, userID)
}

func (s *NotificationService) CountUnread(
	ctx context.Context,
	userID string,
) (int, error) {
	return s.repo.CountUnread(ctx, userID)
}

