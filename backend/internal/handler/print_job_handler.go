package handler

import (
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/service"
)

type PrintJobHandler struct {
	service *service.PrintJobService
}

func NewPrintJobHandler(
	service *service.PrintJobService,
) *PrintJobHandler {
	return &PrintJobHandler{
		service: service,
	}
}

func extractAuthenticatedUserID(c *gin.Context) (string, bool) {
	val, exists := c.Get("user_id")
	if !exists {
		return "", false
	}
	uid, ok := val.(string)
	return uid, ok && uid != ""
}

func (h *PrintJobHandler) authorizeStation(c *gin.Context, stationID string) bool {
	userID, ok := extractAuthenticatedUserID(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return false
	}
	if err := h.service.EnsureStationAccess(c.Request.Context(), stationID, userID); err != nil {
		c.JSON(http.StatusForbidden, gin.H{"error": err.Error()})
		return false
	}
	return true
}

func (h *PrintJobHandler) authorizeJob(c *gin.Context, jobID string) bool {
	userID, ok := extractAuthenticatedUserID(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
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
	userID, ok := extractAuthenticatedUserID(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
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
	var userID *string
	if userIDValue, exists := c.Get("user_id"); exists {
		if uid, ok := userIDValue.(string); ok && uid != "" {
			userID = &uid
		}
	}

	copies, err := strconv.Atoi(c.PostForm("copies"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "copies must be a valid number",
		})
		return
	}

	totalPages := 0
	if value := c.PostForm("total_pages"); value != "" {
		totalPages, err = strconv.Atoi(value)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "total_pages must be a valid number",
			})
			return
		}
	}

	doubleSided := c.PostForm("double_sided") == "true"

	req := &model.CreatePrintJobRequest{
		StationID:   c.PostForm("station_id"),
		Copies:      copies,
		ColorMode:   model.ColorMode(c.PostForm("color_mode")),
		PaperSize:   model.PaperSize(c.PostForm("paper_size")),
		DoubleSided: doubleSided,
		TotalPages:  totalPages,
	}

	if req.StationID == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "station_id is required",
		})
		return
	}

	form, err := c.MultipartForm()
	var fileHeaders []*multipart.FileHeader
	if err == nil && form != nil {
		if files, exists := form.File["files"]; exists && len(files) > 0 {
			fileHeaders = files
		} else if files, exists := form.File["file"]; exists && len(files) > 0 {
			fileHeaders = files
		}
	}

	if len(fileHeaders) == 0 {
		singleFile, singleErr := c.FormFile("file")
		if singleErr != nil {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "at least one file is required",
			})
			return
		}
		fileHeaders = append(fileHeaders, singleFile)
	}

	job, err := h.service.CreateJobWithFiles(
		c.Request.Context(),
		userID,
		req,
		fileHeaders,
	)

	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"message": "print job created successfully",
		"job":     job,
	})
}

func (h *PrintJobHandler) GetQueue(c *gin.Context) {
	stationID := c.Param("id")
	if stationID == "" {
		stationID = c.Param("stationId")
	}
	if !h.authorizeStation(c, stationID) {
		return
	}

	jobs, err := h.service.GetStationQueue(
		c.Request.Context(),
		stationID,
	)

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"jobs": jobs,
	})
}

func (h *PrintJobHandler) CallNext(c *gin.Context) {
	stationID := c.Param("id")
	if stationID == "" {
		stationID = c.Param("stationId")
	}
	if !h.authorizeStation(c, stationID) {
		return
	}

	job, err := h.service.CallNext(
		c.Request.Context(),
		stationID,
	)

	if err != nil {
		if errors.Is(err, repository.ErrNoQueuedJob) {
			c.JSON(http.StatusNotFound, gin.H{
				"error": "no queued job available",
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "next job called successfully",
		"job":     job,
	})
}

func (h *PrintJobHandler) StartPrinting(c *gin.Context) {
	jobID := c.Param("id")
	if !h.authorizeJob(c, jobID) {
		return
	}

	job, err := h.service.StartPrinting(
		c.Request.Context(),
		jobID,
	)

	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "job is not in active queue status",
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "printing started",
		"job":     job,
	})
}

func (h *PrintJobHandler) Complete(c *gin.Context) {
	jobID := c.Param("id")
	if !h.authorizeJob(c, jobID) {
		return
	}

	job, err := h.service.CompleteJob(
		c.Request.Context(),
		jobID,
	)

	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "job cannot be completed from its current status",
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "print job completed",
		"job":     job,
	})
}

func (h *PrintJobHandler) OwnerAbsent(c *gin.Context) {
	jobID := c.Param("id")
	if !h.authorizeJob(c, jobID) {
		return
	}

	entry, err := h.service.MarkOwnerAbsent(
		c.Request.Context(),
		jobID,
	)

	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "job is not in active queue status",
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":      "customer marked absent",
		"waiting_list": entry,
	})
}

func (h *PrintJobHandler) CallNextWaiting(c *gin.Context) {
	stationID := c.Param("id")
	if stationID == "" {
		stationID = c.Param("stationId")
	}
	if !h.authorizeStation(c, stationID) {
		return
	}

	job, entry, err := h.service.CallNextWaiting(
		c.Request.Context(),
		stationID,
	)

	if err != nil {
		if errors.Is(err, repository.ErrNoWaitingEntry) {
			c.JSON(http.StatusNotFound, gin.H{
				"error": "no waiting customer available",
			})
			return
		}

		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":      "waiting customer called successfully",
		"job":          job,
		"waiting_list": entry,
	})
}

func (h *PrintJobHandler) GetWaitingList(c *gin.Context) {
	stationID := c.Param("id")
	if stationID == "" {
		stationID = c.Param("stationId")
	}
	if !h.authorizeStation(c, stationID) {
		return
	}

	entries, err := h.service.GetWaitingList(
		c.Request.Context(),
		stationID,
	)

	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"waiting_list": entries,
	})
}

func (h *PrintJobHandler) RemoveWaiting(c *gin.Context) {
	waitingID := c.Param("id")
	if waitingID == "" {
		c.JSON(http.StatusBadRequest, gin.H{
			"error": "waiting id is required",
		})
		return
	}
	if !h.authorizeWaiting(c, waitingID) {
		return
	}

	entry, job, err := h.service.RemoveWaitingEntry(c.Request.Context(), waitingID)
	if err != nil {
		if errors.Is(err, repository.ErrInvalidJobStatus) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error": "entry is not in waiting status",
			})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":      "waiting entry removed successfully",
		"waiting_list": entry,
		"job":          job,
	})
}

func (h *PrintJobHandler) GetTracking(c *gin.Context) {
	var userID string
	if userIDValue, exists := c.Get("user_id"); exists {
		if uid, ok := userIDValue.(string); ok {
			userID = uid
		}
	}

	jobID := c.Param("id")

	job, err := h.service.GetTracking(c.Request.Context(), jobID, userID)
	if err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "print job not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch tracking details"})
		return
	}

	c.JSON(http.StatusOK, job)
}

type ClaimJobsRequest struct {
	JobIDs []string `json:"job_ids" binding:"required"`
}

func (h *PrintJobHandler) Claim(c *gin.Context) {
	userIDValue, exists := c.Get("user_id")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	userID, ok := userIDValue.(string)
	if !ok || userID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid user identity"})
		return
	}

	var req ClaimJobsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body, job_ids array required"})
		return
	}

	if err := h.service.ClaimJobs(c.Request.Context(), userID, req.JobIDs); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to claim jobs"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "jobs claimed successfully",
		"claimed": len(req.JobIDs),
	})
}

func (h *PrintJobHandler) GetMyJobs(c *gin.Context) {
	userIDValue, exists := c.Get("user_id")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	userID, ok := userIDValue.(string)
	if !ok || userID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid user identity"})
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
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch user print jobs"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"jobs": jobs,
	})
}

func (h *PrintJobHandler) Resend(c *gin.Context) {
	jobID := c.Param("id")
	if jobID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "job id is required"})
		return
	}

	var userID string
	if userIDValue, exists := c.Get("user_id"); exists {
		if uid, ok := userIDValue.(string); ok {
			userID = uid
		}
	}

	newJob, err := h.service.ResendJob(c.Request.Context(), jobID, userID)
	if err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "job not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": fmt.Sprintf("failed to resend job: %v", err)})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "job resent successfully",
		"job":     newJob,
	})
}

func (h *PrintJobHandler) Delete(c *gin.Context) {
	jobID := c.Param("id")
	if jobID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "job id is required"})
		return
	}

	var userID string
	if userIDValue, exists := c.Get("user_id"); exists {
		if uid, ok := userIDValue.(string); ok {
			userID = uid
		}
	}

	err := h.service.DeleteJob(c.Request.Context(), jobID, userID)
	if err != nil {
		if errors.Is(err, repository.ErrJobNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "job not found or unauthorized"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete job"})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "job deleted successfully",
	})
}

func (h *PrintJobHandler) GetSummary(c *gin.Context) {
	stationID := c.Param("id")
	if stationID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "station id is required"})
		return
	}
	if !h.authorizeStation(c, stationID) {
		return
	}

	summary, err := h.service.GetStationSummary(c.Request.Context(), stationID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to get station summary"})
		return
	}

	c.JSON(http.StatusOK, summary)
}

func (h *PrintJobHandler) DownloadFile(c *gin.Context) {
	fileID := c.Param("fileId")
	if fileID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "file id is required"})
		return
	}

	file, err := h.service.GetJobFile(c.Request.Context(), fileID)
	if err != nil {
		fmt.Printf("[DownloadFile] GetJobFile error for fileID '%s': %v\n", fileID, err)
		c.JSON(http.StatusNotFound, gin.H{"error": fmt.Sprintf("file not found: %v", err)})
		return
	}

	// Verify file exists on disk
	filePath := file.StoragePath
	if _, err := os.Stat(filePath); err != nil {
		// Fallback check against backend/storage/uploads relative directory
		fallbackPath := filepath.Join("storage", "uploads", filepath.Base(file.StoredFilename))
		if _, err2 := os.Stat(fallbackPath); err2 == nil {
			filePath = fallbackPath
		} else {
			c.JSON(http.StatusNotFound, gin.H{"error": "file not found on disk"})
			return
		}
	}

	// Serve the file directly with appropriate headers
	if file.MimeType != "" {
		c.Header("Content-Type", file.MimeType)
	} else {
		ext := strings.ToLower(filepath.Ext(file.OriginalName))
		switch ext {
		case ".pdf":
			c.Header("Content-Type", "application/pdf")
		case ".jpg", ".jpeg":
			c.Header("Content-Type", "image/jpeg")
		case ".png":
			c.Header("Content-Type", "image/png")
		}
	}
	safeFilename := strings.NewReplacer("\"", "", "\r", "", "\n", "").Replace(filepath.Base(file.OriginalName))
	c.Header("Content-Disposition", "inline; filename=\""+safeFilename+"\"")
	c.File(filePath)
}


