package handler

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/service"
)

type StationHandler struct {
	service *service.StationService
}

func NewStationHandler(service *service.StationService) *StationHandler {
	return &StationHandler{service: service}
}

func (h *StationHandler) Create(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	var req model.CreatePrintStationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request"})
		return
	}

	station, err := h.service.Create(c.Request.Context(), userID, req)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, gin.H{"station": station})
}

func (h *StationHandler) GetAll(c *gin.Context) {
	stations, err := h.service.GetAll(c.Request.Context())
	if err != nil {
		respondInternalError(c, "failed to fetch print stations", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"stations": stations})
}

func (h *StationHandler) GetByID(c *gin.Context) {
	id, ok := requireUUIDParam(c, "id", "station id")
	if !ok {
		return
	}

	station, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		if errors.Is(err, repository.ErrStationNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "print station not found"})
			return
		}
		respondInternalError(c, "failed to fetch print station", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"station": station})
}

func (h *StationHandler) Update(c *gin.Context) {
	id, ok := requireUUIDParam(c, "id", "station id")
	if !ok {
		return
	}

	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	var req model.UpdatePrintStationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request"})
		return
	}

	station, err := h.service.Update(c.Request.Context(), id, userID, req)
	if err != nil {
		if errors.Is(err, service.ErrStationForbidden) {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return
		}
		if errors.Is(err, repository.ErrStationNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
			return
		}
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"station": station})
}
