package websocket

import (
	"sync"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

type Hub struct {
	clients    map[*Client]bool
	userIndex  map[string]map[*Client]bool
	stationMap map[string]map[*Client]bool

	Broadcast  chan *model.WebSocketMessage
	Register   chan *Client
	Unregister chan *Client

	mu sync.RWMutex
}

func NewHub() *Hub {
	return &Hub{
		clients:    make(map[*Client]bool),
		userIndex:  make(map[string]map[*Client]bool),
		stationMap: make(map[string]map[*Client]bool),
		Broadcast:  make(chan *model.WebSocketMessage),
		Register:   make(chan *Client),
		Unregister: make(chan *Client),
	}
}

func (h *Hub) Run() {
	for {
		select {
		case client := <-h.Register:
			h.mu.Lock()
			h.clients[client] = true

			if client.UserID != "" {
				if h.userIndex[client.UserID] == nil {
					h.userIndex[client.UserID] = make(map[*Client]bool)
				}
				h.userIndex[client.UserID][client] = true
			}

			if client.StationID != "" {
				if h.stationMap[client.StationID] == nil {
					h.stationMap[client.StationID] = make(map[*Client]bool)
				}
				h.stationMap[client.StationID][client] = true
			}
			h.mu.Unlock()

		case client := <-h.Unregister:
			h.mu.Lock()
			if _, ok := h.clients[client]; ok {
				delete(h.clients, client)
				close(client.Send)

				if client.UserID != "" && h.userIndex[client.UserID] != nil {
					delete(h.userIndex[client.UserID], client)
					if len(h.userIndex[client.UserID]) == 0 {
						delete(h.userIndex, client.UserID)
					}
				}

				if client.StationID != "" && h.stationMap[client.StationID] != nil {
					delete(h.stationMap[client.StationID], client)
					if len(h.stationMap[client.StationID]) == 0 {
						delete(h.stationMap, client.StationID)
					}
				}
			}
			h.mu.Unlock()

		case message := <-h.Broadcast:
			h.mu.RLock()
			if message.UserID != "" {
				if userClients, ok := h.userIndex[message.UserID]; ok {
					for client := range userClients {
						_ = client.SendJSON(message)
					}
				}
			} else if message.StationID != "" {
				if stationClients, ok := h.stationMap[message.StationID]; ok {
					for client := range stationClients {
						_ = client.SendJSON(message)
					}
				}
			} else {
				for client := range h.clients {
					_ = client.SendJSON(message)
				}
			}
			h.mu.RUnlock()
		}
	}
}

func (h *Hub) SendToUser(userID string, msg *model.WebSocketMessage) {
	msg.UserID = userID
	h.Broadcast <- msg
}

func (h *Hub) SendToStation(stationID string, msg *model.WebSocketMessage) {
	msg.StationID = stationID
	h.Broadcast <- msg
}

// BroadcastAll sends an event to every connected WebSocket client (customers and stations).
func (h *Hub) BroadcastAll(msg *model.WebSocketMessage) {
	msg.UserID = ""
	msg.StationID = ""
	h.Broadcast <- msg
}

