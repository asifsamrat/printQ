package service

import (
	"context"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

type StationOperatorService struct {
	stationRepo  *repository.StationRepository
	userRepo     *repository.UserRepository
	operatorRepo *repository.StationOperatorRepository
	hub          *ws.Hub
}

func NewStationOperatorService(
	stationRepo *repository.StationRepository,
	userRepo *repository.UserRepository,
	operatorRepo *repository.StationOperatorRepository,
	hub *ws.Hub,
) *StationOperatorService {
	return &StationOperatorService{
		stationRepo:  stationRepo,
		userRepo:     userRepo,
		operatorRepo: operatorRepo,
		hub:          hub,
	}
}

func (s *StationOperatorService) GetAssignedStations(
	ctx context.Context,
	userID string,
) ([]model.PrintStation, error) {
	stations, err := s.operatorRepo.ListAssignedStations(ctx, userID)
	if err != nil {
		return nil, err
	}

	// If no station exists yet for this user, auto-create one using their user profile
	if len(stations) == 0 {
		user, err := s.userRepo.FindByID(ctx, userID)
		if err == nil && user != nil {
			if newStation, err := createUserDefaultStation(ctx, s.stationRepo, s.hub, user); err == nil {
				return []model.PrintStation{*newStation}, nil
			}
		}
	}

	return stations, nil
}

