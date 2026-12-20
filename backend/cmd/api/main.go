package main

import (
	"context"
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
	if cfg.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	if cfg.JWTSecret == "" {
		log.Fatal("JWT_SECRET is required")
	}

	db, err := database.Connect(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("failed to connect to database: %v", err)
	}
	defer db.Close()

	if err := database.EnsureSchema(context.Background(), db); err != nil {
		log.Fatalf("failed to ensure database schema: %v", err)
	}

	// Repositories
	userRepo := repository.NewUserRepository(db)
	stationRepo := repository.NewStationRepository(db)
	stationOperatorRepo := repository.NewStationOperatorRepository(db)
	queueRepo := repository.NewQueueRepository(db)
	notificationRepo := repository.NewNotificationRepository(db)
	wsTicketRepo := repository.NewWebSocketTicketRepository(db)

	// WebSocket Hub (started below, once the services that react to it exist)
	hub := ws.NewHub()

	// Storage Service
	fileStorageService := service.NewFileStorageService(cfg.StoragePath)

	// Services
	authService := service.NewAuthService(userRepo, stationRepo, hub, cfg.JWTSecret, cfg.GoogleClientID)
	stationService := service.NewStationService(stationRepo, stationOperatorRepo, hub)
	stationOperatorService := service.NewStationOperatorService(stationRepo, userRepo, stationOperatorRepo, hub)
	printJobService := service.NewPrintJobService(queueRepo, stationRepo, stationOperatorRepo, fileStorageService, hub)
	notificationService := service.NewNotificationService(notificationRepo)
	wsTicketService := service.NewWebSocketTicketService(wsTicketRepo)

	// A station shows as open to customers only while its operator dashboard is online.
	hub.SetStationPresenceHandler(stationService.StationPresenceChanged)
	go hub.Run()

	// Restart queue serial numbers from 1 every new day.
	go printJobService.RunDailyRollover(context.Background())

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
