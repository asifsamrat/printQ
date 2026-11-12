package handler

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/repository"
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

type AssignOperatorRequest struct {
	UserID string `json:"user_id" binding:"required"`
}

func (h *StationOperatorHandler) AddOperator(c *gin.Context) {
	stationID := c.Param("id")

	var req AssignOperatorRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": err.Error(),
		})
		return
	}

	err := h.service.AssignOperator(
		c.Request.Context(),
		stationID,
		req.UserID,
	)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "operator assigned to station successfully",
	})
}

func (h *StationOperatorHandler) ListOperators(c *gin.Context) {
	stationID := c.Param("id")

	operators, err := h.service.ListOperators(
		c.Request.Context(),
		stationID,
	)

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"operators": operators,
	})
}

func (h *StationOperatorHandler) RemoveOperator(c *gin.Context) {
	stationID := c.Param("id")
	userID := c.Param("userId")

	err := h.service.RemoveOperator(
		c.Request.Context(),
		stationID,
		userID,
	)

	if err != nil {
		if errors.Is(err, repository.ErrStationOperatorNotFound) {
			c.JSON(http.StatusNotFound, gin.H{
				"error": "operator is not assigned to this station",
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "failed to remove operator",
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "operator removed from station successfully",
	})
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

