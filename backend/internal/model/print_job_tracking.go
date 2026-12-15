package model

import "time"

type PrintJobTrackingFile struct {
	ID               string `json:"id"`
	OriginalFilename string `json:"original_filename"`
	FileSize         int64  `json:"file_size"`
	MimeType         string `json:"mime_type"`
}

type PrintJobTrackingResponse struct {
	ID            string                 `json:"id"`
	StationID     string                 `json:"station_id"`
	StationName   string                 `json:"station_name"`
	StationEmail  *string                `json:"station_email,omitempty"`
	StationIsOpen bool                   `json:"station_is_open"`
	FileName      *string                `json:"file_name,omitempty"`
	FileNames     []string               `json:"file_names,omitempty"`
	Files         []PrintJobTrackingFile `json:"files,omitempty"`
	SerialNumber  *int                   `json:"serial_number,omitempty"`
	WaitingNumber *int           `json:"waiting_number,omitempty"`
	Status        PrintJobStatus `json:"status"`
	QueuePosition      *int `json:"queue_position,omitempty"`
	QueueCount         *int `json:"queue_count,omitempty"`
	LastFinishedSerial *int `json:"last_finished_serial,omitempty"`
	TotalStationSerial *int `json:"total_station_serial,omitempty"`

	Copies      int       `json:"copies"`
	ColorMode   ColorMode `json:"color_mode"`
	PaperSize   PaperSize `json:"paper_size"`
	DoubleSided bool      `json:"double_sided"`
	IsUrgent    bool      `json:"is_urgent"`
	TotalPages  *int      `json:"total_pages,omitempty"`
	Message     *string   `json:"message,omitempty"`

	CreatedAt   time.Time  `json:"created_at"`
	CalledAt    *time.Time `json:"called_at,omitempty"`
	StartedAt   *time.Time `json:"started_at,omitempty"`
	CompletedAt *time.Time `json:"completed_at,omitempty"`
}

