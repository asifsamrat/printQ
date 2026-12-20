package service

import (
	"context"
	"errors"
	"log"
	"mime/multipart"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

const maxFilesPerJob = 20

type PrintJobService struct {
	queueRepo    *repository.QueueRepository
	stationRepo  *repository.StationRepository
	operatorRepo *repository.StationOperatorRepository
	storage      *FileStorageService
	hub          *ws.Hub
}

func NewPrintJobService(
	queueRepo *repository.QueueRepository,
	stationRepo *repository.StationRepository,
	operatorRepo *repository.StationOperatorRepository,
	storage *FileStorageService,
	hub *ws.Hub,
) *PrintJobService {
	return &PrintJobService{
		queueRepo:    queueRepo,
		stationRepo:  stationRepo,
		operatorRepo: operatorRepo,
		storage:      storage,
		hub:          hub,
	}
}

func (s *PrintJobService) EnsureStationAccess(
	ctx context.Context,
	stationID string,
	userID string,
) error {
	if s.operatorRepo == nil {
		return nil
	}
	assigned, err := s.operatorRepo.IsOperatorAssigned(ctx, stationID, userID)
	if err != nil || !assigned {
		return ErrStationForbidden
	}
	return nil
}

func (s *PrintJobService) EnsureJobStationAccess(
	ctx context.Context,
	jobID string,
	userID string,
) error {
	job, err := s.queueRepo.GetJobByID(ctx, jobID)
	if err != nil {
		return err
	}
	return s.EnsureStationAccess(ctx, job.StationID, userID)
}

func (s *PrintJobService) EnsureWaitingStationAccess(
	ctx context.Context,
	waitingID string,
	userID string,
) error {
	stationID, err := s.queueRepo.GetStationIDForWaiting(ctx, waitingID)
	if err != nil {
		return err
	}
	return s.EnsureStationAccess(ctx, stationID, userID)
}

func (s *PrintJobService) broadcastQueueChange(
	stationID string,
	jobID string,
	serialNumber *int,
	status any,
) {
	if s.hub == nil {
		return
	}
	s.hub.BroadcastAll(&model.WebSocketMessage{
		Type: model.EventQueueUpdated,
		Data: map[string]any{
			"station_id":    stationID,
			"job_id":        jobID,
			"serial_number": serialNumber,
			"status":        status,
		},
	})
}

func (s *PrintJobService) broadcastWaitingChange(
	stationID string,
	jobID string,
	waitingNumber *int,
	status any,
) {
	if s.hub == nil {
		return
	}
	s.hub.BroadcastAll(&model.WebSocketMessage{
		Type: model.EventWaitingListUpdate,
		Data: map[string]any{
			"station_id":     stationID,
			"job_id":         jobID,
			"waiting_number": waitingNumber,
			"status":         status,
		},
	})
}

// RunDailyRollover restarts serial numbers from 1 when a new day begins: every station whose
// day is over has its queue and waiting list renumbered, and the change is broadcast so the
// operator dashboard and customers' pages pick up the new numbers. It checks at startup and
// then every minute until ctx is done. (Allocating a number also rolls over on its own, so
// numbers are right even between two checks.)
func (s *PrintJobService) RunDailyRollover(ctx context.Context) {
	check := func() {
		stationIDs, err := s.queueRepo.RolloverStaleStations(ctx)
		if err != nil {
			log.Printf("daily serial rollover: %v", err)
		}
		for _, stationID := range stationIDs {
			s.broadcastQueueChange(stationID, "", nil, "RENUMBERED")
			s.broadcastWaitingChange(stationID, "", nil, "RENUMBERED")
		}
	}

	check()
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			check()
		}
	}
}

func (s *PrintJobService) sendUserEvent(
	userID *string,
	eventType model.WebSocketEventType,
	data map[string]any,
) {
	if s.hub == nil || userID == nil || *userID == "" {
		return
	}
	s.hub.SendToUser(*userID, &model.WebSocketMessage{
		Type:   eventType,
		UserID: *userID,
		Data:   data,
	})
}

func validatePrintJobOptions(req *model.CreatePrintJobRequest) error {
	switch req.ColorMode {
	case model.ColorBlackWhite, model.ColorColor:
	default:
		return errors.New("invalid color_mode")
	}

	switch req.PaperSize {
	case model.PaperA4, model.PaperA3, model.PaperA5, model.PaperLetter, model.PaperLegal:
	default:
		return errors.New("invalid paper_size")
	}

	if req.Copies < 1 || req.Copies > 1000 {
		return errors.New("copies must be between 1 and 1000")
	}
	if req.TotalPages < 0 {
		return errors.New("total_pages cannot be negative")
	}
	return nil
}

func (s *PrintJobService) CreateJobWithFiles(
	ctx context.Context,
	userID *string,
	req *model.CreatePrintJobRequest,
	fileHeaders []*multipart.FileHeader,
) (*model.PrintJob, error) {
	if len(fileHeaders) == 0 {
		return nil, errors.New("no files provided")
	}
	if len(fileHeaders) > maxFilesPerJob {
		return nil, errors.New("too many files in a single print job")
	}
	if err := validatePrintJobOptions(req); err != nil {
		return nil, err
	}

	if _, err := s.stationRepo.FindByID(ctx, req.StationID); err != nil {
		return nil, errors.New("print station not found")
	}

	var files []*model.PrintJobFile
	var savedPaths []string
	for _, fh := range fileHeaders {
		storedName, fullPath, canonicalMIME, err := s.storage.SaveUploadedFile(fh)
		if err != nil {
			s.storage.RemoveFiles(savedPaths)
			return nil, err
		}
		savedPaths = append(savedPaths, fullPath)

		files = append(files, &model.PrintJobFile{
			OriginalName:   cleanUploadName(fh.Filename),
			StoredFilename: storedName,
			StoragePath:    fullPath,
			MimeType:       canonicalMIME,
			FileSize:       fh.Size,
		})
	}

	job := &model.PrintJob{
		UserID:      userID,
		StationID:   req.StationID,
		Status:      model.StatusQueued,
		Copies:      req.Copies,
		ColorMode:   req.ColorMode,
		PaperSize:   req.PaperSize,
		DoubleSided: req.DoubleSided,
		IsUrgent:    req.IsUrgent,
	}

	if userID == nil {
		gName := strings.TrimSpace(req.GuestName)
		if gName == "" {
			gName = "Guest-" + strings.ToUpper(uuid.NewString()[:4])
		}
		job.UserName = &gName
	}

	if req.TotalPages > 0 {
		totalPages := req.TotalPages
		job.TotalPages = &totalPages
	}
	if req.Message != "" {
		msg := req.Message
		job.Message = &msg
	}

	if err := s.queueRepo.CreateQueuedJobWithFiles(ctx, job, files); err != nil {
		s.storage.RemoveFiles(savedPaths)
		return nil, err
	}

	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)

	return job, nil
}

func (s *PrintJobService) GetStationQueue(
	ctx context.Context,
	stationID string,
) ([]model.PrintJob, error) {
	_, err := s.stationRepo.FindByID(ctx, stationID)
	if err != nil {
		return nil, err
	}
	return s.queueRepo.GetQueue(ctx, stationID)
}

func (s *PrintJobService) CallNext(
	ctx context.Context,
	stationID string,
) (*model.PrintJob, error) {
	job, err := s.queueRepo.CallNext(ctx, stationID)
	if err != nil {
		return nil, err
	}

	s.sendUserEvent(job.UserID, model.EventJobCalled, map[string]any{
		"job_id":        job.ID,
		"serial_number": job.SerialNumber,
		"station_id":    job.StationID,
	})
	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	return job, nil
}

func (s *PrintJobService) StartPrinting(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	job, err := s.queueRepo.StartPrinting(ctx, jobID)
	if err != nil {
		return nil, err
	}

	s.sendUserEvent(job.UserID, model.EventJobPrinting, map[string]any{
		"job_id":        job.ID,
		"serial_number": job.SerialNumber,
		"station_id":    job.StationID,
	})
	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	s.broadcastWaitingChange(job.StationID, job.ID, nil, job.Status)
	return job, nil
}

func (s *PrintJobService) CancelJob(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	job, err := s.queueRepo.CancelJob(ctx, jobID)
	if err != nil {
		return nil, err
	}

	s.sendUserEvent(job.UserID, model.EventQueueUpdated, map[string]any{
		"station_id": job.StationID,
		"job_id":     job.ID,
		"status":     model.StatusCancelled,
	})
	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	s.broadcastWaitingChange(job.StationID, job.ID, nil, job.Status)
	return job, nil
}

func (s *PrintJobService) CompleteJob(
	ctx context.Context,
	jobID string,
) (*model.PrintJob, error) {
	job, err := s.queueRepo.CompleteJob(ctx, jobID)
	if err != nil {
		return nil, err
	}

	s.sendUserEvent(job.UserID, model.EventJobCompleted, map[string]any{
		"job_id":        job.ID,
		"serial_number": job.SerialNumber,
		"station_id":    job.StationID,
	})
	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	s.broadcastWaitingChange(job.StationID, job.ID, nil, "COMPLETED")
	return job, nil
}

func (s *PrintJobService) MarkOwnerAbsent(
	ctx context.Context,
	jobID string,
) (*model.WaitingListEntry, error) {
	entry, job, err := s.queueRepo.MarkOwnerAbsentAndCreateWaiting(ctx, jobID)
	if err != nil {
		return nil, err
	}

	s.sendUserEvent(job.UserID, model.EventCustomerAbsent, map[string]any{
		"job_id":         job.ID,
		"station_id":     job.StationID,
		"waiting_number": entry.WaitingNumber,
	})
	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	s.broadcastWaitingChange(job.StationID, job.ID, &entry.WaitingNumber, entry.Status)
	return entry, nil
}

func (s *PrintJobService) CallNextWaiting(
	ctx context.Context,
	stationID string,
) (*model.PrintJob, *model.WaitingListEntry, error) {
	job, entry, err := s.queueRepo.CallNextWaiting(ctx, stationID)
	if err != nil {
		return nil, nil, err
	}

	s.sendUserEvent(job.UserID, model.EventWaitingCalled, map[string]any{
		"job_id":         job.ID,
		"station_id":     job.StationID,
		"waiting_number": entry.WaitingNumber,
	})
	s.broadcastWaitingChange(job.StationID, job.ID, &entry.WaitingNumber, entry.Status)
	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	return job, entry, nil
}

func (s *PrintJobService) GetWaitingList(
	ctx context.Context,
	stationID string,
) ([]model.WaitingListEntry, error) {
	return s.queueRepo.GetWaitingList(ctx, stationID)
}

func (s *PrintJobService) RemoveWaitingEntry(
	ctx context.Context,
	waitingID string,
) (*model.WaitingListEntry, *model.PrintJob, error) {
	entry, job, err := s.queueRepo.RemoveWaitingEntry(ctx, waitingID)
	if err != nil {
		return nil, nil, err
	}

	if job != nil {
		s.sendUserEvent(job.UserID, model.EventQueueUpdated, map[string]any{
			"station_id": job.StationID,
			"job_id":     job.ID,
			"status":     model.StatusCancelled,
		})
		s.broadcastWaitingChange(job.StationID, job.ID, &entry.WaitingNumber, entry.Status)
		s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	}

	return entry, job, nil
}

func (s *PrintJobService) GetTracking(
	ctx context.Context,
	jobID string,
	userID string,
) (*model.PrintJobTrackingResponse, error) {
	var (
		tracking *model.PrintJobTrackingResponse
		err      error
	)
	if userID != "" {
		tracking, err = s.queueRepo.GetTrackingByID(ctx, jobID, userID)
	} else {
		tracking, err = s.queueRepo.GetTrackingByIDPublic(ctx, jobID)
	}
	if err != nil || tracking == nil {
		return tracking, err
	}
	tracking.StationIsOpen = stationOpenForCustomers(s.hub, tracking.StationID, tracking.StationIsOpen)
	return tracking, nil
}

func (s *PrintJobService) ClaimJobs(
	ctx context.Context,
	userID string,
	jobIDs []string,
) error {
	if len(jobIDs) > 100 {
		return errors.New("cannot claim more than 100 jobs at once")
	}
	for _, id := range jobIDs {
		if _, err := uuid.Parse(id); err != nil {
			return errors.New("invalid job id in job_ids")
		}
	}
	if err := s.queueRepo.ClaimGuestJobs(ctx, userID, jobIDs); err != nil {
		return err
	}
	if s.hub != nil && len(jobIDs) > 0 {
		s.hub.BroadcastAll(&model.WebSocketMessage{
			Type: model.EventQueueUpdated,
			Data: map[string]any{"claimed": len(jobIDs)},
		})
	}
	return nil
}

func (s *PrintJobService) GetMyJobs(
	ctx context.Context,
	userID string,
	limit int,
	offset int,
) ([]model.PrintJobTrackingResponse, error) {
	if limit < 1 || limit > 100 {
		limit = 20
	}
	if offset < 0 {
		offset = 0
	}
	jobs, err := s.queueRepo.GetUserJobs(ctx, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	for i := range jobs {
		jobs[i].StationIsOpen = stationOpenForCustomers(s.hub, jobs[i].StationID, jobs[i].StationIsOpen)
	}
	return jobs, nil
}

func (s *PrintJobService) AddFilesToJob(
	ctx context.Context,
	jobID string,
	userID string,
	fileHeaders []*multipart.FileHeader,
) ([]model.PrintJobFile, *model.PrintJob, error) {
	if len(fileHeaders) == 0 {
		return nil, nil, errors.New("no files uploaded")
	}

	job, err := s.queueRepo.GetJobByID(ctx, jobID)
	if err != nil {
		return nil, nil, err
	}

	if job.UserID != nil && *job.UserID != "" {
		if userID == "" || *job.UserID != userID {
			return nil, nil, errors.New("unauthorized to modify this print job")
		}
	}

	if job.Status == model.StatusCompleted || job.Status == model.StatusCancelled || job.Status == model.StatusFailed {
		return nil, nil, errors.New("cannot add files to a completed or cancelled job")
	}

	currentCount, err := s.queueRepo.CountJobFiles(ctx, jobID)
	if err != nil {
		return nil, nil, err
	}

	if currentCount+len(fileHeaders) > maxFilesPerJob {
		return nil, nil, errors.New("cannot add files: exceeds maximum 20 files per job")
	}

	files := make([]*model.PrintJobFile, 0, len(fileHeaders))
	savedPaths := make([]string, 0, len(fileHeaders))

	for _, fh := range fileHeaders {
		storedName, fullPath, canonicalMIME, err := s.storage.SaveUploadedFile(fh)
		if err != nil {
			s.storage.RemoveFiles(savedPaths)
			return nil, nil, err
		}
		savedPaths = append(savedPaths, fullPath)

		files = append(files, &model.PrintJobFile{
			OriginalName:   cleanUploadName(fh.Filename),
			StoredFilename: storedName,
			StoragePath:    fullPath,
			MimeType:       canonicalMIME,
			FileSize:       fh.Size,
		})
	}

	inserted, err := s.queueRepo.AddJobFiles(ctx, jobID, files)
	if err != nil {
		s.storage.RemoveFiles(savedPaths)
		return nil, nil, err
	}

	job.Files = append(job.Files, inserted...)
	for _, f := range inserted {
		job.FileNames = append(job.FileNames, f.OriginalName)
	}

	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)

	return inserted, job, nil
}

func (s *PrintJobService) ResendJob(
	ctx context.Context,
	jobID string,
	userID string,
) (*model.PrintJob, error) {
	job, err := s.queueRepo.ResendJob(ctx, jobID, userID)
	if err != nil {
		return nil, err
	}

	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)
	s.broadcastWaitingChange(job.StationID, jobID, nil, "CANCELLED")

	return job, nil
}

func (s *PrintJobService) DeleteJob(
	ctx context.Context,
	jobID string,
	userID string,
) error {
	job, err := s.queueRepo.GetJobByID(ctx, jobID)
	if err != nil {
		// Propagate repository.ErrJobNotFound cleanly if missing
		return s.queueRepo.DeleteJob(ctx, jobID, userID)
	}

	storagePaths, _ := s.queueRepo.GetStoragePathsForJob(ctx, jobID)

	if err := s.queueRepo.DeleteJob(ctx, jobID, userID); err != nil {
		return err
	}

	for _, p := range storagePaths {
		if count, countErr := s.queueRepo.CountFilesByStoragePath(ctx, p); countErr == nil && count == 0 {
			_ = os.Remove(p)
		}
	}

	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, model.StatusCancelled)
	s.broadcastWaitingChange(job.StationID, job.ID, nil, "CANCELLED")
	return nil
}

func (s *PrintJobService) ResolveDownloadFile(
	ctx context.Context,
	fileID string,
) (*model.PrintJobFile, string, error) {
	file, err := s.queueRepo.GetJobFileByID(ctx, fileID)
	if err != nil {
		return nil, "", err
	}
	safePath, err := s.storage.ResolveSafePath(file.StoragePath, file.StoredFilename)
	if err != nil {
		return nil, "", err
	}
	return file, safePath, nil
}

func (s *PrintJobService) GetStationSummary(
	ctx context.Context,
	stationID string,
) (*model.StationSummaryResponse, error) {
	return s.queueRepo.GetStationSummary(ctx, stationID)
}
