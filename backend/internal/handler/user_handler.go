package handler

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/service"
)

type UserHandler struct {
	userRepo    *repository.UserRepository
	authService *service.AuthService
}

func NewUserHandler(userRepo *repository.UserRepository, authService *service.AuthService) *UserHandler {
	return &UserHandler{
		userRepo:    userRepo,
		authService: authService,
	}
}

type SwitchModeRequest struct {
	Role model.UserRole `json:"role" binding:"required"`
}

type UpdateSettingsRequest struct {
	Name            string `json:"name" binding:"required"`
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

func (h *UserHandler) UpdateSettings(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	var req UpdateSettingsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "name is required"})
		return
	}

	authResp, err := h.authService.UpdateSettings(c.Request.Context(), userID, req.Name, req.CurrentPassword, req.NewPassword)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, authResp)
}

func (h *UserHandler) SwitchMode(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	var req SwitchModeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid role requested"})
		return
	}

	authResp, err := h.authService.SwitchRole(c.Request.Context(), userID, req.Role)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, authResp)
}

func (h *UserHandler) Me(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	user, err := h.userRepo.FindByID(c.Request.Context(), userID)
	if err != nil {
		if errors.Is(err, repository.ErrUserNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
			return
		}
		respondInternalError(c, "failed to fetch user", err)
		return
	}

	c.JSON(http.StatusOK, user)
}
