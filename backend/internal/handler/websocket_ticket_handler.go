package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/service"
)

type WebSocketTicketHandler struct {
	service *service.WebSocketTicketService
}

func NewWebSocketTicketHandler(
	service *service.WebSocketTicketService,
) *WebSocketTicketHandler {
	return &WebSocketTicketHandler{
		service: service,
	}
}

func (h *WebSocketTicketHandler) CreateTicket(c *gin.Context) {
	userIDValue, exists := c.Get("user_id")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "unauthorized",
		})
		return
	}

	userID, ok := userIDValue.(string)
	if !ok || userID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "invalid user identity",
		})
		return
	}

	ticket, err := h.service.CreateTicket(
		c.Request.Context(),
		userID,
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "failed to create websocket ticket",
		})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"ticket":     ticket,
		"expires_in": 60,
	})
}

