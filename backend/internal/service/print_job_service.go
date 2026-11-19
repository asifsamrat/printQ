package service

import (
	"context"
	"errors"
	"mime/multipart"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

type PrintJobService struct {
	queueRepo   *repository.QueueRepository
	stationRepo *repository.StationRepository
	storage     *FileStorageService
	hub         *ws.Hub
}

func NewPrintJobService(
	queueRepo *repository.QueueRepository,
	stationRepo *repository.StationRepository,
	storage *FileStorageService,
	hub *ws.Hub,
) *PrintJobService {
	return &PrintJobService{
		queueRepo:   queueRepo,
		stationRepo: stationRepo,
		storage:     storage,
		hub:         hub,
	}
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

	if s.hub != nil {
		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"status":        job.Status,
			},
		})
	}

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

	if s.hub != nil {
		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"status":        job.Status,
			},
		})
	}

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

	if s.hub != nil {
		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"status":        job.Status,
			},
		})
	}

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

	if s.hub != nil {
		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"status":        job.Status,
			},
		})
	}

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

	if s.hub != nil {
		if job.UserID != nil {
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

		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"status":        job.Status,
			},
		})
	}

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

	if s.hub != nil {
		if job.UserID != nil {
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

		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventWaitingListUpdate,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":         job.ID,
				"waiting_number": entry.WaitingNumber,
			},
		})
	}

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

	if s.hub != nil {
		if job.UserID != nil {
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

		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventWaitingListUpdate,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":         job.ID,
				"waiting_number": entry.WaitingNumber,
				"status":         entry.Status,
			},
		})
	}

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
					"job_id": job.ID,
					"status": model.StatusCancelled,
				},
			})
		}

		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventWaitingListUpdate,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":         job.ID,
				"waiting_number": entry.WaitingNumber,
				"status":         entry.Status,
			},
		})

		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id": job.ID,
				"status": job.Status,
			},
		})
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
	return s.queueRepo.ClaimGuestJobs(ctx, userID, jobIDs)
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

	if s.hub != nil {
		s.hub.SendToStation(job.StationID, &model.WebSocketMessage{
			Type:      model.EventQueueUpdated,
			StationID: job.StationID,
			Data: map[string]any{
				"job_id":        job.ID,
				"serial_number": job.SerialNumber,
				"status":        job.Status,
			},
		})
	}

	return job, nil
}

func (s *PrintJobService) DeleteJob(
	ctx context.Context,
	jobID string,
	userID string,
) error {
	return s.queueRepo.DeleteJob(ctx, jobID, userID)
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
