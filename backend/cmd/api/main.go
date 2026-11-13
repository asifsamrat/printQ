package main

import (
	"log"

	"github.com/asifsamrat/printQ/backend/internal/config"
	"github.com/asifsamrat/printQ/backend/internal/database"
	"github.com/asifsamrat/printQ/backend/internal/handler"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/router"
	"github.com/asifsamrat/printQ/backend/internal/service"
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

func main() {
	cfg := config.Load()

	db, err := database.Connect(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("failed to connect to database: %v", err)
	}
	defer db.Close()

	if err := database.RunMigrations(cfg.DatabaseURL); err != nil {
		log.Printf("migration notice: %v", err)
	}

	// Repositories
	userRepo := repository.NewUserRepository(db)
	stationRepo := repository.NewStationRepository(db)
	stationOperatorRepo := repository.NewStationOperatorRepository(db)
	queueRepo := repository.NewQueueRepository(db)
	notificationRepo := repository.NewNotificationRepository(db)
	wsTicketRepo := repository.NewWebSocketTicketRepository(db)

	// WebSocket Hub
	hub := ws.NewHub()
	go hub.Run()

	// Storage Service
	storagePath := cfg.StoragePath
	if storagePath == "" {
		storagePath = "./storage/uploads"
	}
	fileStorageService := service.NewFileStorageService(storagePath)

	// Services
	authService := service.NewAuthService(userRepo, stationRepo, cfg.JWTSecret, cfg.GoogleClientID)
	stationService := service.NewStationService(stationRepo)
	stationOperatorService := service.NewStationOperatorService(stationRepo, userRepo, stationOperatorRepo)
	printJobService := service.NewPrintJobService(queueRepo, stationRepo, fileStorageService, hub)
	notificationService := service.NewNotificationService(notificationRepo)
	wsTicketService := service.NewWebSocketTicketService(wsTicketRepo)

	// Handlers
	authHandler := handler.NewAuthHandler(authService)
	userHandler := handler.NewUserHandler(userRepo, authService)
	stationHandler := handler.NewStationHandler(stationService)
	stationOperatorHandler := handler.NewStationOperatorHandler(stationOperatorService)
	printJobHandler := handler.NewPrintJobHandler(printJobService)
	notificationHandler := handler.NewNotificationHandler(notificationService)
	wsTicketHandler := handler.NewWebSocketTicketHandler(wsTicketService)
	wsHandler := handler.NewWebSocketHandler(hub, stationOperatorRepo, wsTicketService)

	// Router setup
	r := router.SetupRouter(
		&cfg,
		authHandler,
		userHandler,
		stationHandler,
		stationOperatorHandler,
		printJobHandler,
		notificationHandler,
		wsHandler,
		wsTicketHandler,
	)

	log.Printf("server running on port %s", cfg.Port)
	if err := r.Run(":" + cfg.Port); err != nil {
		log.Fatalf("server failed: %v", err)
	}
}
