package model

type WebSocketEventType string

const (
	EventJobCalled         WebSocketEventType = "JOB_CALLED"
	EventJobPrinting       WebSocketEventType = "JOB_PRINTING"
	EventJobCompleted      WebSocketEventType = "JOB_COMPLETED"
	EventCustomerAbsent    WebSocketEventType = "CUSTOMER_ABSENT"
	EventWaitingCalled     WebSocketEventType = "WAITING_CALLED"
	EventQueueUpdated      WebSocketEventType = "QUEUE_UPDATED"
	EventWaitingListUpdate WebSocketEventType = "WAITING_LIST_UPDATED"
	EventStationUpdated    WebSocketEventType = "STATION_UPDATED"
)

type WebSocketMessage struct {
	Type      WebSocketEventType `json:"type"`
	StationID string             `json:"station_id,omitempty"`
	UserID    string             `json:"user_id,omitempty"`
	Data      any                `json:"data"`
}

