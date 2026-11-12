package model

import "time"

type PrintJobTrackingResponse struct {
	ID            string         `json:"id"`
	StationID     string         `json:"station_id"`
	StationName   string         `json:"station_name"`
	FileName      *string        `json:"file_name,omitempty"`
	SerialNumber  *int           `json:"serial_number,omitempty"`
	WaitingNumber *int           `json:"waiting_number,omitempty"`
	Status        PrintJobStatus `json:"status"`
	QueuePosition *int           `json:"queue_position,omitempty"`
	LastFinishedSerial *int      `json:"last_finished_serial,omitempty"`

	Copies      int       `json:"copies"`
	ColorMode   ColorMode `json:"color_mode"`
	PaperSize   PaperSize `json:"paper_size"`
	DoubleSided bool      `json:"double_sided"`
	TotalPages  *int      `json:"total_pages,omitempty"`

	CreatedAt   time.Time  `json:"created_at"`
	CalledAt    *time.Time `json:"called_at,omitempty"`
	StartedAt   *time.Time `json:"started_at,omitempty"`
	CompletedAt *time.Time `json:"completed_at,omitempty"`
}

