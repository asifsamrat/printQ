package service

import (
	"context"
	"errors"
	"strings"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
)

type StationService struct {
	repo *repository.StationRepository
}

func NewStationService(
	repo *repository.StationRepository,
) *StationService {
	return &StationService{
		repo: repo,
	}
}

func (s *StationService) Create(
	ctx context.Context,
	userID string,
	req model.CreatePrintStationRequest,
) (*model.PrintStation, error) {

	name := strings.TrimSpace(req.Name)
	address := strings.TrimSpace(req.Address)

	if name == "" {
		return nil, errors.New("station name is required")
	}

	if address == "" {
		return nil, errors.New("station address is required")
	}

	var description *string

	if strings.TrimSpace(req.Description) != "" {
		value := strings.TrimSpace(req.Description)
		description = &value
	}

	var phone *string

	if strings.TrimSpace(req.Phone) != "" {
		value := strings.TrimSpace(req.Phone)
		phone = &value
	}

	station := &model.PrintStation{
		Name:        name,
		Description: description,
		Address:     address,
		Phone:       phone,
		CreatedBy:   userID,
	}

	if err := s.repo.Create(ctx, station); err != nil {
		return nil, err
	}

	return station, nil
}

func (s *StationService) GetByID(
	ctx context.Context,
	id string,
) (*model.PrintStation, error) {

	return s.repo.FindByID(ctx, id)
}

func (s *StationService) GetAll(
	ctx context.Context,
) ([]model.PrintStation, error) {

	return s.repo.FindAll(ctx)
}

func (s *StationService) Update(
	ctx context.Context,
	id string,
	req model.UpdatePrintStationRequest,
) (*model.PrintStation, error) {

	station, err := s.repo.FindByID(ctx, id)

	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Name) != "" {
		station.Name = strings.TrimSpace(req.Name)
	}

	if req.Description != "" {
		value := strings.TrimSpace(req.Description)
		station.Description = &value
	}

	if strings.TrimSpace(req.Address) != "" {
		station.Address = strings.TrimSpace(req.Address)
	}

	if req.Phone != "" {
		value := strings.TrimSpace(req.Phone)
		station.Phone = &value
	}

	if req.IsOpen != nil {
		station.IsOpen = *req.IsOpen
	}

	if err := s.repo.Update(ctx, station); err != nil {
		return nil, err
	}

	return station, nil
}