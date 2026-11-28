package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/service"
)

type StationOperatorHandler struct {
	service *service.StationOperatorService
}

func NewStationOperatorHandler(
	service *service.StationOperatorService,
) *StationOperatorHandler {
	return &StationOperatorHandler{
		service: service,
	}
}

func (h *StationOperatorHandler) GetAssignedStations(c *gin.Context) {
	userIDValue, exists := c.Get("user_id")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	userID, ok := userIDValue.(string)
	if !ok || userID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid user identity"})
		return
	}

	stations, err := h.service.GetAssignedStations(c.Request.Context(), userID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch assigned stations"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"stations": stations,
	})
}

