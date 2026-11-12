package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"time"

	"github.com/asifsamrat/printQ/backend/internal/repository"
)

const webSocketTicketTTL = 60 * time.Second

type WebSocketTicketService struct {
	repo *repository.WebSocketTicketRepository
}

func NewWebSocketTicketService(
	repo *repository.WebSocketTicketRepository,
) *WebSocketTicketService {
	return &WebSocketTicketService{
		repo: repo,
	}
}

func (s *WebSocketTicketService) CreateTicket(
	ctx context.Context,
	userID string,
) (string, error) {
	randomBytes := make([]byte, 32)
	if _, err := rand.Read(randomBytes); err != nil {
		return "", err
	}

	ticket := base64.RawURLEncoding.EncodeToString(randomBytes)
	hash := sha256.Sum256([]byte(ticket))
	tokenHash := hex.EncodeToString(hash[:])
	expiresAt := time.Now().UTC().Add(webSocketTicketTTL)

	if err := s.repo.Create(
		ctx,
		userID,
		tokenHash,
		expiresAt,
	); err != nil {
		return "", err
	}

	return ticket, nil
}

func (s *WebSocketTicketService) ConsumeTicket(
	ctx context.Context,
	ticket string,
) (string, string, error) {
	if len(ticket) < 40 || len(ticket) > 128 {
		return "", "", errors.New("invalid ticket format")
	}

	hash := sha256.Sum256([]byte(ticket))
	tokenHash := hex.EncodeToString(hash[:])

	return s.repo.Consume(ctx, tokenHash)
}

