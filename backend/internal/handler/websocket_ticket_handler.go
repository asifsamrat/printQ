package handler

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/service"
)

type WebSocketTicketHandler struct {
	service *service.WebSocketTicketService
}

func NewWebSocketTicketHandler(service *service.WebSocketTicketService) *WebSocketTicketHandler {
	return &WebSocketTicketHandler{service: service}
}

func (h *WebSocketTicketHandler) CreateTicket(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	ticket, err := h.service.CreateTicket(c.Request.Context(), userID)
	if err != nil {
		respondInternalError(c, "failed to create websocket ticket", err)
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"ticket":     ticket,
		"expires_in": 60,
	})
}
