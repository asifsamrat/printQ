package websocket

import (
	"sync"
	"time"

	"github.com/asifsamrat/printQ/backend/internal/model"
)

// stationOfflineGrace is how long a station stays "online" after its last operator dashboard
// disconnects, so a page reload or a brief network drop does not flash it as closed.
var stationOfflineGrace = 15 * time.Second

type Hub struct {
	clients    map[*Client]bool
	userIndex  map[string]map[*Client]bool
	stationMap map[string]map[*Client]bool

	// stationOnline marks stations whose operator dashboard is connected (or was, within the
	// grace period). onStationPresence is told whenever a station goes online or offline.
	stationOnline     map[string]bool
	onStationPresence func(stationID string, online bool)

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

		stationOnline: make(map[string]bool),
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
				if !h.stationOnline[client.StationID] {
					h.stationOnline[client.StationID] = true
					h.notifyStationPresence(client.StationID, true)
				}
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
						h.scheduleStationOffline(client.StationID)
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

// SetStationPresenceHandler sets the function told when a station's operator dashboard comes
// online or goes offline. Call it before Run.
func (h *Hub) SetStationPresenceHandler(fn func(stationID string, online bool)) {
	h.mu.Lock()
	h.onStationPresence = fn
	h.mu.Unlock()
}

// IsStationOnline reports whether the station's operator dashboard is connected right now
// (or reconnected within the grace period).
func (h *Hub) IsStationOnline(stationID string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.stationOnline[stationID]
}

// notifyStationPresence runs the presence handler outside the hub loop: the handler may
// broadcast, which the loop itself must receive. Callers hold h.mu.
func (h *Hub) notifyStationPresence(stationID string, online bool) {
	if fn := h.onStationPresence; fn != nil {
		go fn(stationID, online)
	}
}

// scheduleStationOffline marks the station offline once the grace period passes with no
// dashboard reconnecting. Callers hold h.mu.
func (h *Hub) scheduleStationOffline(stationID string) {
	time.AfterFunc(stationOfflineGrace, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if len(h.stationMap[stationID]) == 0 && h.stationOnline[stationID] {
			delete(h.stationOnline, stationID)
			h.notifyStationPresence(stationID, false)
		}
	})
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

