package model

import "time"

type WaitingListStatus string

const (
	WaitingStatusWaiting   WaitingListStatus = "WAITING"
	WaitingStatusCalled    WaitingListStatus = "CALLED"
	WaitingStatusCompleted WaitingListStatus = "COMPLETED"
	WaitingStatusCancelled WaitingListStatus = "CANCELLED"
)

type WaitingListEntry struct {
	ID            string            `json:"id"`
	PrintJobID    string            `json:"print_job_id"`
	WaitingNumber int               `json:"waiting_number"`
	Status        WaitingListStatus `json:"status"`
	CreatedAt     time.Time         `json:"created_at"`
	CalledAt      *time.Time        `json:"called_at,omitempty"`
	CompletedAt   *time.Time        `json:"completed_at,omitempty"`
}

