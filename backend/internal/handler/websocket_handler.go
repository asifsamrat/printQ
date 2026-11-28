package handler

import (
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"

	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/service"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

type WebSocketHandler struct {
	hub          *ws.Hub
	operatorRepo *repository.StationOperatorRepository
	ticketSvc    *service.WebSocketTicketService
}

func NewWebSocketHandler(
	hub *ws.Hub,
	operatorRepo *repository.StationOperatorRepository,
	ticketSvc *service.WebSocketTicketService,
) *WebSocketHandler {
	return &WebSocketHandler{
		hub:          hub,
		operatorRepo: operatorRepo,
		ticketSvc:    ticketSvc,
	}
}

func (h *WebSocketHandler) HandleConnection(c *gin.Context) {
	ticket := c.Query("ticket")
	if ticket == "" {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "missing websocket ticket",
		})
		return
	}

	userID, role, err := h.ticketSvc.ConsumeTicket(c.Request.Context(), ticket)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "invalid or expired websocket ticket",
		})
		return
	}

	stationID := c.Query("station_id")

	if stationID != "" {
		if _, parseErr := uuid.Parse(stationID); parseErr != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid station_id"})
			return
		}
		assigned, err := h.operatorRepo.IsOperatorAssigned(
			c.Request.Context(),
			stationID,
			userID,
		)
		if err != nil || !assigned {
			c.JSON(http.StatusForbidden, gin.H{
				"error": "user not authorized for this station",
			})
			return
		}
	}

	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		log.Printf("failed to upgrade websocket connection: %v", err)
		return
	}

	client := &ws.Client{
		Hub:       h.hub,
		Conn:      conn,
		Send:      make(chan []byte, 256),
		UserID:    userID,
		Role:      role,
		StationID: stationID,
	}

	h.hub.Register <- client

	go client.WritePump()
	go client.ReadPump()
}

