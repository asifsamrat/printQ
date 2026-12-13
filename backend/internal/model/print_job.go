package model

import "time"

type PrintJobStatus string

const (
	StatusQueued      PrintJobStatus = "QUEUED"
	StatusCalled      PrintJobStatus = "CALLED"
	StatusPrinting    PrintJobStatus = "PRINTING"
	StatusCompleted   PrintJobStatus = "COMPLETED"
	StatusOwnerAbsent PrintJobStatus = "OWNER_ABSENT"
	StatusCancelled   PrintJobStatus = "CANCELLED"
	StatusFailed      PrintJobStatus = "FAILED"
)

type ColorMode string

const (
	ColorBlackWhite ColorMode = "BLACK_WHITE"
	ColorColor      ColorMode = "COLOR"
)

type PaperSize string

const (
	PaperA4     PaperSize = "A4"
	PaperA3     PaperSize = "A3"
	PaperA5     PaperSize = "A5"
	PaperLetter PaperSize = "LETTER"
	PaperLegal  PaperSize = "LEGAL"
)

type PrintJob struct {
	ID           string         `json:"id"`
	UserID       *string        `json:"user_id,omitempty"`
	UserName     *string        `json:"user_name,omitempty"`
	UserEmail    *string        `json:"user_email,omitempty"`
	StationID    string         `json:"station_id"`
	SerialNumber *int           `json:"serial_number,omitempty"`
	Status       PrintJobStatus `json:"status"`
	FileName     *string        `json:"file_name,omitempty"`
	FileNames    []string       `json:"file_names,omitempty"`
	Files        []PrintJobFile `json:"files,omitempty"`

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
	UpdatedAt   time.Time  `json:"updated_at"`
}

type PrintJobFile struct {
	ID             string    `json:"id"`
	PrintJobID     string    `json:"print_job_id"`
	OriginalName   string    `json:"original_filename"`
	StoredFilename string    `json:"stored_filename"`
	StoragePath    string    `json:"storage_path"`
	MimeType       string    `json:"mime_type"`
	FileSize       int64     `json:"file_size"`
	CreatedAt      time.Time `json:"created_at"`
}

type CreatePrintJobRequest struct {
	StationID   string    `form:"station_id" binding:"required"`
	Copies      int       `form:"copies" binding:"required,min=1,max=1000"`
	ColorMode   ColorMode `form:"color_mode" binding:"required"`
	PaperSize   PaperSize `form:"paper_size" binding:"required"`
	DoubleSided bool      `form:"double_sided"`
	IsUrgent    bool      `form:"is_urgent"`
	GuestName   string    `form:"guest_name"`
	TotalPages  int       `form:"total_pages"`
	Message     string    `form:"message"`
}

type StationSummaryResponse struct {
	TotalPrinted  int `json:"total_printed"`
	TotalRejected int `json:"total_rejected"`
	TodayPrinted  int `json:"today_printed"`
	WeekPrinted   int `json:"week_printed"`
	MonthPrinted  int `json:"month_printed"`
	QueueCount    int `json:"queue_count"`
	WaitingCount  int `json:"waiting_count"`
}

