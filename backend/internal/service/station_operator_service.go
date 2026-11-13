package service

import (
	"context"
	"errors"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
)

type StationOperatorService struct {
	stationRepo  *repository.StationRepository
	userRepo     *repository.UserRepository
	operatorRepo *repository.StationOperatorRepository
}

func NewStationOperatorService(
	stationRepo *repository.StationRepository,
	userRepo *repository.UserRepository,
	operatorRepo *repository.StationOperatorRepository,
) *StationOperatorService {
	return &StationOperatorService{
		stationRepo:  stationRepo,
		userRepo:     userRepo,
		operatorRepo: operatorRepo,
	}
}

func (s *StationOperatorService) AssignOperator(
	ctx context.Context,
	stationID string,
	userID string,
) error {
	_, err := s.stationRepo.FindByID(ctx, stationID)
	if err != nil {
		return err
	}

	user, err := s.userRepo.FindByID(ctx, userID)
	if err != nil {
		return err
	}

	if user.Role != model.RoleOperator {
		return errors.New("user is not an operator")
	}

	return s.operatorRepo.AddOperator(ctx, stationID, userID)
}

func (s *StationOperatorService) RemoveOperator(
	ctx context.Context,
	stationID string,
	userID string,
) error {
	return s.operatorRepo.RemoveOperator(ctx, stationID, userID)
}

func (s *StationOperatorService) ListOperators(
	ctx context.Context,
	stationID string,
) ([]model.User, error) {
	_, err := s.stationRepo.FindByID(ctx, stationID)
	if err != nil {
		return nil, err
	}

	return s.operatorRepo.ListOperators(ctx, stationID)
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
			addr := "Main Station"
			if user.Email != nil && *user.Email != "" {
				addr = *user.Email
			}
			newStation := &model.PrintStation{
				Name:      user.Name,
				Address:   addr,
				Phone:     user.Phone,
				IsOpen:    true,
				CreatedBy: user.ID,
			}
			if err := s.stationRepo.Create(ctx, newStation); err == nil {
				return []model.PrintStation{*newStation}, nil
			}
		}
	}

	return stations, nil
}

