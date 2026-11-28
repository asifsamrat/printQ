package service

import (
	"context"
	"errors"
	"mime/multipart"
	"os"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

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

func (s *PrintJobService) CreateJobWithFiles(
	ctx context.Context,
	userID *string,
	req *model.CreatePrintJobRequest,
	fileHeaders []*multipart.FileHeader,
) (*model.PrintJob, error) {
	if len(fileHeaders) == 0 {
		return nil, errors.New("no files provided")
	}

	if _, err := s.stationRepo.FindByID(ctx, req.StationID); err != nil {
		return nil, errors.New("print station not found")
	}

	var files []*model.PrintJobFile
	for _, fh := range fileHeaders {
		storedName, fullPath, err := s.storage.SaveUploadedFile(fh)
		if err != nil {
			return nil, err
		}

		files = append(files, &model.PrintJobFile{
			OriginalName:   fh.Filename,
			StoredFilename: storedName,
			StoragePath:    fullPath,
			MimeType:       fh.Header.Get("Content-Type"),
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
	}

	if req.TotalPages > 0 {
		totalPages := req.TotalPages
		job.TotalPages = &totalPages
	}

	if err := s.queueRepo.CreateQueuedJobWithFiles(ctx, job, files); err != nil {
		return nil, err
	}

	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)

	return job, nil
}

func (s *PrintJobService) CreateJob(
	ctx context.Context,
	userID *string,
	req *model.CreatePrintJobRequest,
	fileHeader *multipart.FileHeader,
) (*model.PrintJob, error) {
	if _, err := s.stationRepo.FindByID(ctx, req.StationID); err != nil {
		return nil, errors.New("print station not found")
	}

	storedName, fullPath, err := s.storage.SaveUploadedFile(fileHeader)
	if err != nil {
		return nil, err
	}

	job := &model.PrintJob{
		UserID:      userID,
		StationID:   req.StationID,
		Status:      model.StatusQueued,
		Copies:      req.Copies,
		ColorMode:   req.ColorMode,
		PaperSize:   req.PaperSize,
		DoubleSided: req.DoubleSided,
	}

	if req.TotalPages > 0 {
		totalPages := req.TotalPages
		job.TotalPages = &totalPages
	}

	file := &model.PrintJobFile{
		OriginalName:   fileHeader.Filename,
		StoredFilename: storedName,
		StoragePath:    fullPath,
		MimeType:       fileHeader.Header.Get("Content-Type"),
		FileSize:       fileHeader.Size,
	}

	if err := s.queueRepo.CreateQueuedJob(ctx, job, file); err != nil {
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

	if job.UserID != nil && s.hub != nil {
		s.hub.SendToUser(*job.UserID, &model.WebSocketMessage{
			Type:   model.EventJobCalled,
			UserID: *job.UserID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"station_id":    job.StationID,
			},
		})
	}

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

	if job.UserID != nil && s.hub != nil {
		s.hub.SendToUser(*job.UserID, &model.WebSocketMessage{
			Type:   model.EventJobPrinting,
			UserID: *job.UserID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"station_id":    job.StationID,
			},
		})
	}

	s.broadcastQueueChange(job.StationID, job.ID, job.SerialNumber, job.Status)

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

	if s.hub != nil && job.UserID != nil {
		s.hub.SendToUser(*job.UserID, &model.WebSocketMessage{
			Type:   model.EventJobCompleted,
			UserID: *job.UserID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"station_id":    job.StationID,
			},
		})
	}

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

	if s.hub != nil && job.UserID != nil {
		s.hub.SendToUser(*job.UserID, &model.WebSocketMessage{
			Type:   model.EventCustomerAbsent,
			UserID: *job.UserID,
			Data: map[string]any{
				"job_id":         job.ID,
				"station_id":     job.StationID,
				"waiting_number": entry.WaitingNumber,
			},
		})
	}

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

	if s.hub != nil && job.UserID != nil {
		s.hub.SendToUser(*job.UserID, &model.WebSocketMessage{
			Type:   model.EventWaitingCalled,
			UserID: *job.UserID,
			Data: map[string]any{
				"job_id":         job.ID,
				"station_id":     job.StationID,
				"waiting_number": entry.WaitingNumber,
			},
		})
	}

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

	if s.hub != nil && job != nil {
		if job.UserID != nil {
			s.hub.SendToUser(*job.UserID, &model.WebSocketMessage{
				Type:   model.EventQueueUpdated,
				UserID: *job.UserID,
				Data: map[string]any{
					"station_id": job.StationID,
					"job_id":     job.ID,
					"status":     model.StatusCancelled,
				},
			})
		}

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
	if userID != "" {
		return s.queueRepo.GetTrackingByID(ctx, jobID, userID)
	}
	return s.queueRepo.GetTrackingByIDPublic(ctx, jobID)
}

func (s *PrintJobService) ClaimJobs(
	ctx context.Context,
	userID string,
	jobIDs []string,
) error {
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
	return s.queueRepo.GetUserJobs(ctx, userID, limit, offset)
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

func (s *PrintJobService) GetJobFile(
	ctx context.Context,
	fileID string,
) (*model.PrintJobFile, error) {
	return s.queueRepo.GetJobFileByID(ctx, fileID)
}

func (s *PrintJobService) GetStationSummary(
	ctx context.Context,
	stationID string,
) (*model.StationSummaryResponse, error) {
	return s.queueRepo.GetStationSummary(ctx, stationID)
}
