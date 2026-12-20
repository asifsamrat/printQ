package service

import (
	"context"
	"errors"
	"strings"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

var ErrStationForbidden = errors.New("you are not authorized to manage this station")

type StationService struct {
	repo         *repository.StationRepository
	operatorRepo *repository.StationOperatorRepository
	hub          *ws.Hub
}

func NewStationService(
	repo *repository.StationRepository,
	operatorRepo *repository.StationOperatorRepository,
	hub *ws.Hub,
) *StationService {
	return &StationService{
		repo:         repo,
		operatorRepo: operatorRepo,
		hub:          hub,
	}
}

// stationOpenForCustomers is what customers see as "open": the operator has the station
// switched on AND its operator dashboard is online (connected live). A station whose operator
// closed the dashboard or lost connection shows as closed.
func stationOpenForCustomers(hub *ws.Hub, stationID string, isOpen bool) bool {
	return isOpen && hub != nil && hub.IsStationOnline(stationID)
}

func broadcastStationUpdated(hub *ws.Hub, station *model.PrintStation) {
	if hub == nil || station == nil {
		return
	}
	hub.BroadcastAll(&model.WebSocketMessage{
		Type: model.EventStationUpdated,
		Data: map[string]any{
			"station_id": station.ID,
			"is_open":    stationOpenForCustomers(hub, station.ID, station.IsOpen),
			"is_online":  hub.IsStationOnline(station.ID),
			"name":       station.Name,
		},
	})
}

// StationPresenceChanged tells every client that a station's operator dashboard came online
// or went offline, so station lists update their open/closed status at once.
func (s *StationService) StationPresenceChanged(stationID string, _ bool) {
	station, err := s.repo.FindByID(context.Background(), stationID)
	if err != nil {
		return
	}
	broadcastStationUpdated(s.hub, station)
}

func createUserDefaultStation(
	ctx context.Context,
	stationRepo *repository.StationRepository,
	hub *ws.Hub,
	user *model.User,
) (*model.PrintStation, error) {
	address := "Main Station"
	if user.Email != nil && strings.TrimSpace(*user.Email) != "" {
		address = strings.TrimSpace(*user.Email)
	}
	station := &model.PrintStation{
		Name:      user.Name,
		Address:   address,
		Phone:     user.Phone,
		IsOpen:    true,
		CreatedBy: user.ID,
	}
	if err := stationRepo.Create(ctx, station); err != nil {
		return nil, err
	}
	broadcastStationUpdated(hub, station)
	return station, nil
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
		IsOpen:      true,
		CreatedBy:   userID,
	}

	if err := s.repo.Create(ctx, station); err != nil {
		return nil, err
	}

	broadcastStationUpdated(s.hub, station)
	return station, nil
}

func (s *StationService) GetByID(
	ctx context.Context,
	id string,
) (*model.PrintStation, error) {

	station, err := s.repo.FindByID(ctx, id)
	if err != nil {
		return nil, err
	}
	station.IsOpen = stationOpenForCustomers(s.hub, station.ID, station.IsOpen)
	return station, nil
}

func (s *StationService) GetAll(
	ctx context.Context,
) ([]model.PrintStation, error) {

	stations, err := s.repo.FindAll(ctx)
	if err != nil {
		return nil, err
	}
	for i := range stations {
		stations[i].IsOpen = stationOpenForCustomers(s.hub, stations[i].ID, stations[i].IsOpen)
	}
	return stations, nil
}

// optionalTrimmed returns nil for blank input so the column is cleared.
func optionalTrimmed(value string) *string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func (s *StationService) Update(
	ctx context.Context,
	id string,
	userID string,
	req model.UpdatePrintStationRequest,
) (*model.PrintStation, error) {
	if s.operatorRepo != nil {
		assigned, err := s.operatorRepo.IsOperatorAssigned(ctx, id, userID)
		if err != nil || !assigned {
			return nil, ErrStationForbidden
		}
	}

	station, err := s.repo.FindByID(ctx, id)

	if err != nil {
		return nil, err
	}

	if strings.TrimSpace(req.Name) != "" {
		station.Name = strings.TrimSpace(req.Name)
	}

	if req.Description != nil {
		station.Description = optionalTrimmed(*req.Description)
	}

	if strings.TrimSpace(req.Address) != "" {
		station.Address = strings.TrimSpace(req.Address)
	}

	if req.Phone != nil {
		station.Phone = optionalTrimmed(*req.Phone)
	}

	if req.IsOpen != nil {
		station.IsOpen = *req.IsOpen
	}

	if req.BwPricePerPage != nil && *req.BwPricePerPage >= 0 {
		station.BwPricePerPage = *req.BwPricePerPage
	}

	if req.ColorPricePerPage != nil && *req.ColorPricePerPage >= 0 {
		station.ColorPricePerPage = *req.ColorPricePerPage
	}

	if req.ClearLocation {
		station.Latitude, station.Longitude = nil, nil
	} else if req.Latitude != nil || req.Longitude != nil {
		if req.Latitude == nil || req.Longitude == nil {
			return nil, errors.New("latitude and longitude must be set together")
		}
		if *req.Latitude < -90 || *req.Latitude > 90 || *req.Longitude < -180 || *req.Longitude > 180 {
			return nil, errors.New("invalid station location")
		}
		station.Latitude, station.Longitude = req.Latitude, req.Longitude
	}

	if err := s.repo.Update(ctx, station); err != nil {
		return nil, err
	}

	broadcastStationUpdated(s.hub, station)
	return station, nil
}