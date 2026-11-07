package main

import (
	"log"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/config"
	"github.com/asifsamrat/printQ/backend/internal/database"
	"github.com/asifsamrat/printQ/backend/internal/handler"
	"github.com/asifsamrat/printQ/backend/internal/repository"
	"github.com/asifsamrat/printQ/backend/internal/router"
	"github.com/asifsamrat/printQ/backend/internal/service"
)

func main() {
	cfg := config.Load()

	if cfg.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is not configured")
	}

	if cfg.JWTSecret == "" {
		log.Fatal("JWT_SECRET is not configured")
	}

	db, err := database.Connect(cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	if err := database.RunMigrations(cfg.DatabaseURL); err != nil {
		log.Fatal(err)
	}

	// Repositories
	userRepo := repository.NewUserRepository(db)
	stationRepo := repository.NewStationRepository(db)

	// Services
	authService := service.NewAuthService(
		userRepo,
		cfg.JWTSecret,
	)

	stationService := service.NewStationService(
		stationRepo,
	)

	// Handlers
	authHandler := handler.NewAuthHandler(
		authService,
	)

	userHandler := handler.NewUserHandler(
		userRepo,
	)

	stationHandler := handler.NewStationHandler(
		stationService,
	)

	// Gin
	r := gin.Default()

	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status": "ok",
		})
	})

	r.GET("/health/db", func(c *gin.Context) {
		if err := db.Ping(c.Request.Context()); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{
				"status": "database unavailable",
			})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"status": "database ok",
		})
	})

	router.Setup(
		r,
		authHandler,
		userHandler,
		stationHandler,
		cfg.JWTSecret,
	)

	log.Printf(
		"PrintQ API running on port %s",
		cfg.Port,
	)

	if err := r.Run(":" + cfg.Port); err != nil {
		log.Fatal(err)
	}
}