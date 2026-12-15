package handler

import (
	"errors"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/service"
)

const maxCreateBodyBytes = 100 << 20 // 100 MB max multipart request body

type PrintJobHandler struct {
	service *service.PrintJobService
}

func NewPrintJobHandler(service *service.PrintJobService) *PrintJobHandler {
	return &PrintJobHandler{service: service}
}

func (h *PrintJobHandler) authorizeStation(c *gin.Context, stationID string) bool {
	userID, ok := requireUserID(c)
	if !ok {
		return false
	}
	if err := h.service.EnsureStationAccess(c.Request.Context(), stationID, userID); err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
		return false
	}
	return true
}

func (h *PrintJobHandler) authorizeJob(c *gin.Context, jobID string) bool {
	userID, ok := requireUserID(c)
	if !ok {
		return false
	}
	if err := h.service.EnsureJobStationAccess(c.Request.Context(), jobID, userID); err != nil {
		if errors.Is(err, service.ErrStationForbidden) {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return false
		}
		c.JSON(http.StatusNotFound, gin.H{"error": "print job not found"})
		return false
	}
	return true
}

func (h *PrintJobHandler) authorizeWaiting(c *gin.Context, waitingID string) bool {
	userID, ok := requireUserID(c)
	if !ok {
		return false
	}
	if err := h.service.EnsureWaitingStationAccess(c.Request.Context(), waitingID, userID); err != nil {
		if errors.Is(err, service.ErrStationForbidden) {
			c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
			return false
		}
		c.JSON(http.StatusNotFound, gin.H{"error": "waiting entry not found"})
		return false
	}
	return true
}

func (h *PrintJobHandler) Create(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxCreateBodyBytes)

	var userID *string
	if uid := optionalUserID(c); uid != "" {
		userID = &uid
	}

	copies, err := strconv.Atoi(c.PostForm("copies"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "copies must be a valid number"})
		return
	}

	totalPages := 0
	if value := c.PostForm("total_pages"); value != "" {
		totalPages, err = strconv.Atoi(value)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "total_pages must be a valid number"})
			return
		}
	}

	req := &model.CreatePrintJobRequest{
		StationID:   c.PostForm("station_id"),
		Copies:      copies,
		ColorMode:   model.ColorMode(c.PostForm("color_mode")),
		PaperSize:   model.PaperSize(c.PostForm("paper_size")),
		DoubleSided: c.PostForm("double_sided") == "true",
		IsUrgent:    c.PostForm("is_urgent") == "true",
		GuestName:   strings.TrimSpace(c.PostForm("guest_name")),
		TotalPages:  totalPages,
		Message:     strings.TrimSpace(c.PostForm("message")),
	}

	if req.StationID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "station_id is required"})
		return
	}

	form, formErr := c.MultipartForm()
	if formErr != nil {
		var maxErr *http.MaxBytesError
		if errors.As(formErr, &maxErr) {
			c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "uploaded files exceed the maximum allowed request size"})
			return
		}
	}

	var fileHeaders []*multipart.FileHeader
	if formErr == nil && form != nil {
		if files, exists := form.File["files"]; exists && len(files) > 0 {
			fileHeaders = files
		} else if files, exists := form.File["file"]; exists && len(files) > 0 {
			fileHeaders = files
		}
	}

	if len(fileHeaders) == 0 {
		singleFile, singleErr := c.FormFile("file")
		if singleErr != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "at least one file is required"})
			return
		}
		fileHeaders = append(fileHeaders, singleFile)
	}

	job, err := h.service.CreateJobWithFiles(c.Request.Context(), userID, req, fileHeaders)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"message": "print job created successfully",
		"job":     job,
	})
}

func (h *PrintJobHandler) GetQueue(c *gin.Context) {
	stationID, ok := requireUUIDParam(c, "id", "station id")
	if !ok || !h.authorizeStation(c, stationID) {
		return
	}

	jobs, err := h.service.GetStationQueue(c.Request.Context(), stationID)
	if err != nil {
		if errors.Is(err, repository.ErrStationNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "print station not found"})
			return
		}
		respondInternalError(c, "failed to load station queue", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"jobs": jobs})
}

func (h *PrintJobHandler) CallNext(c *gin.Context) {
	stationID, ok := requireUUIDParam(c, "id", "station id")
	if !ok || !h.authorizeStation(c, stationID) {
		return
	}

	job, err := h.service.CallNext(c.Request.Context(), stationID)
	if err != nil {
		if errors.Is(err, repository.ErrNoQueuedJob) {
			c.JSON(http.StatusNotFound, gin.H{"error": "no queued job available"})
			return
		}
		respondInternalError(c, "failed to call next job", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "next job called successfully",
		"job":     job,
	})
}

func (h *PrintJobHandler) StartPrinting(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok || !h.authorizeJob(c, jobID) {
		return
	}

	job, err := h.service.StartPrinting(c.Request.Context(), jobID)
	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "job is not in active queue status"})
			return
		}
		respondInternalError(c, "failed to start printing job", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "printing started",
		"job":     job,
	})
}

func (h *PrintJobHandler) Complete(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok || !h.authorizeJob(c, jobID) {
		return
	}

	job, err := h.service.CompleteJob(c.Request.Context(), jobID)
	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "job cannot be completed from its current status"})
			return
		}
		respondInternalError(c, "failed to complete print job", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "print job completed",
		"job":     job,
	})
}

// Cancel lets the station operator remove a job from its queue or waiting list.
func (h *PrintJobHandler) Cancel(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok || !h.authorizeJob(c, jobID) {
		return
	}

	job, err := h.service.CancelJob(c.Request.Context(), jobID)
	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "job is no longer active in the queue"})
			return
		}
		respondInternalError(c, "failed to cancel print job", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "print job cancelled",
		"job":     job,
	})
}

func (h *PrintJobHandler) OwnerAbsent(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok || !h.authorizeJob(c, jobID) {
		return
	}

	entry, err := h.service.MarkOwnerAbsent(c.Request.Context(), jobID)
	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "job is not in active queue status"})
			return
		}
		respondInternalError(c, "failed to mark customer absent", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":      "customer marked absent",
		"waiting_list": entry,
	})
}

func (h *PrintJobHandler) CallNextWaiting(c *gin.Context) {
	stationID, ok := requireUUIDParam(c, "id", "station id")
	if !ok || !h.authorizeStation(c, stationID) {
		return
	}

	job, entry, err := h.service.CallNextWaiting(c.Request.Context(), stationID)
	if err != nil {
		if errors.Is(err, repository.ErrNoWaitingEntry) {
			c.JSON(http.StatusNotFound, gin.H{"error": "no waiting customer available"})
			return
		}
		respondInternalError(c, "failed to call waiting customer", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":      "waiting customer called successfully",
		"job":          job,
		"waiting_list": entry,
	})
}

func (h *PrintJobHandler) GetWaitingList(c *gin.Context) {
	stationID, ok := requireUUIDParam(c, "id", "station id")
	if !ok || !h.authorizeStation(c, stationID) {
		return
	}

	entries, err := h.service.GetWaitingList(c.Request.Context(), stationID)
	if err != nil {
		respondInternalError(c, "failed to load waiting list", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"waiting_list": entries})
}

func (h *PrintJobHandler) RemoveWaiting(c *gin.Context) {
	waitingID, ok := requireUUIDParam(c, "id", "waiting id")
	if !ok || !h.authorizeWaiting(c, waitingID) {
		return
	}

	entry, job, err := h.service.RemoveWaitingEntry(c.Request.Context(), waitingID)
	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "entry is not in waiting status"})
			return
		}
		respondInternalError(c, "failed to remove waiting entry", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":      "waiting entry removed successfully",
		"waiting_list": entry,
		"job":          job,
	})
}

func (h *PrintJobHandler) GetTracking(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok {
		return
	}

	job, err := h.service.GetTracking(c.Request.Context(), jobID, optionalUserID(c))
	if err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "print job not found"})
			return
		}
		respondInternalError(c, "failed to fetch tracking details", err)
		return
	}

	c.JSON(http.StatusOK, job)
}

type ClaimJobsRequest struct {
	JobIDs []string `json:"job_ids" binding:"required"`
}

func (h *PrintJobHandler) Claim(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	var req ClaimJobsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body, job_ids array required"})
		return
	}

	if err := h.service.ClaimJobs(c.Request.Context(), userID, req.JobIDs); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "jobs claimed successfully",
		"claimed": len(req.JobIDs),
	})
}

func (h *PrintJobHandler) GetMyJobs(c *gin.Context) {
	userID, ok := requireUserID(c)
	if !ok {
		return
	}

	limit := 20
	if l := c.Query("limit"); l != "" {
		if parsed, err := strconv.Atoi(l); err == nil && parsed > 0 && parsed <= 100 {
			limit = parsed
		}
	}

	offset := 0
	if o := c.Query("offset"); o != "" {
		if parsed, err := strconv.Atoi(o); err == nil && parsed >= 0 {
			offset = parsed
		}
	}

	jobs, err := h.service.GetMyJobs(c.Request.Context(), userID, limit, offset)
	if err != nil {
		respondInternalError(c, "failed to fetch user print jobs", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"jobs": jobs})
}

func (h *PrintJobHandler) AddFiles(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok {
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxCreateBodyBytes)

	form, err := c.MultipartForm()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "failed to parse multipart upload"})
		return
	}

	fileHeaders := form.File["files"]
	if len(fileHeaders) == 0 {
		if single := form.File["file"]; len(single) > 0 {
			fileHeaders = single
		}
	}

	if len(fileHeaders) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "no files selected"})
		return
	}

	inserted, job, err := h.service.AddFilesToJob(c.Request.Context(), jobID, optionalUserID(c), fileHeaders)
	if err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "job not found"})
			return
		}
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "files added to queue successfully",
		"job":     job,
		"files":   inserted,
	})
}

func (h *PrintJobHandler) Resend(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok {
		return
	}

	newJob, err := h.service.ResendJob(c.Request.Context(), jobID, optionalUserID(c))
	if err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "job not found"})
			return
		}
		respondInternalError(c, "failed to resend job", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "job resent successfully",
		"job":     newJob,
	})
}

func (h *PrintJobHandler) Delete(c *gin.Context) {
	jobID, ok := requireUUIDParam(c, "id", "job id")
	if !ok {
		return
	}

	if err := h.service.DeleteJob(c.Request.Context(), jobID, optionalUserID(c)); err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "job not found or unauthorized"})
			return
		}
		respondInternalError(c, "failed to delete job", err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "job deleted successfully"})
}

func (h *PrintJobHandler) GetSummary(c *gin.Context) {
	stationID, ok := requireUUIDParam(c, "id", "station id")
	if !ok || !h.authorizeStation(c, stationID) {
		return
	}

	summary, err := h.service.GetStationSummary(c.Request.Context(), stationID)
	if err != nil {
		respondInternalError(c, "failed to get station summary", err)
		return
	}

	c.JSON(http.StatusOK, summary)
}

func (h *PrintJobHandler) DownloadFile(c *gin.Context) {
	fileID := c.Param("fileId")
	if fileID == "" || strings.ContainsAny(fileID, "/\\") || strings.Contains(fileID, "..") {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid file id"})
		return
	}

	file, filePath, err := h.service.ResolveDownloadFile(c.Request.Context(), fileID)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "file not found"})
		return
	}

	// Determine canonical safe content-type & whether inline preview is safe (no HTML/SVG/scripts).
	ext := strings.ToLower(filepath.Ext(file.OriginalName))
	contentType := "application/octet-stream"
	inlineSafe := false
	switch ext {
	case ".pdf":
		contentType = "application/pdf"
		inlineSafe = true
	case ".jpg", ".jpeg":
		contentType = "image/jpeg"
		inlineSafe = true
	case ".png":
		contentType = "image/png"
		inlineSafe = true
	case ".doc":
		contentType = "application/msword"
	case ".docx":
		contentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	}

	safeFilename := strings.NewReplacer("\"", "", "\r", "", "\n", "").Replace(filepath.Base(file.OriginalName))
	disposition := "attachment"
	if inlineSafe {
		disposition = "inline"
	}

	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Type", contentType)
	c.Header("Content-Disposition", disposition+`; filename="`+safeFilename+`"`)
	c.File(filePath)
}
