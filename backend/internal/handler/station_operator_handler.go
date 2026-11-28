package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/service"
)

type StationOperatorHandler struct {
	service *service.StationOperatorService
}

func NewStationOperatorHandler(service *service.StationOperatorService) *StationOperatorHandler {
	return &StationOperatorHandler{service: service}
}

func (h *StationOperatorHandler) GetAssignedStations(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	stations, err := h.service.GetAssignedStations(c.Request.Context(), userID)
	if err != nil {
		respondInternalError(c, "failed to fetch assigned stations", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"stations": stations})
}
