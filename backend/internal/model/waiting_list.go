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

	// Enriched fields from PrintJob, User, and Files
	SerialNumber *int           `json:"serial_number,omitempty"`
	Copies       int            `json:"copies,omitempty"`
	ColorMode    ColorMode      `json:"color_mode,omitempty"`
	PaperSize    PaperSize      `json:"paper_size,omitempty"`
	DoubleSided  bool           `json:"double_sided,omitempty"`
	Message      *string        `json:"message,omitempty"`
	JobStatus    PrintJobStatus `json:"job_status,omitempty"`
	UserName     *string        `json:"user_name,omitempty"`
	UserEmail    *string        `json:"user_email,omitempty"`
	FileName     *string        `json:"file_name,omitempty"`
	FileNames    []string       `json:"file_names,omitempty"`
	Files        []PrintJobFile `json:"files,omitempty"`
}

