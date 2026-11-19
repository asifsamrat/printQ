package router

import (
	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/config"
	"github.com/asifsamrat/printQ/backend/internal/handler"
	"github.com/asifsamrat/printQ/backend/internal/middleware"
)

func SetupRouter(
	cfg *config.Config,
	authHandler *handler.AuthHandler,
	userHandler *handler.UserHandler,
	stationHandler *handler.StationHandler,
	stationOperatorHandler *handler.StationOperatorHandler,
	printJobHandler *handler.PrintJobHandler,
	notificationHandler *handler.NotificationHandler,
	wsHandler *handler.WebSocketHandler,
	wsTicketHandler *handler.WebSocketTicketHandler,
) *gin.Engine {
	r := gin.Default()

	r.Use(gin.Recovery())

	// CORS configuration
	r.Use(func(c *gin.Context) {
		c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, Content-Length, Accept-Encoding, X-CSRF-Token, Authorization, accept, origin, Cache-Control, X-Requested-With")
		c.Writer.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS, GET, PUT, PATCH, DELETE")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(204)
			return
		}

		c.Next()
	})

	api := r.Group("/api/v1")
	{
		// Health check
		api.GET("/health", func(c *gin.Context) {
			c.JSON(200, gin.H{"status": "ok"})
		})

		// Public Auth
		auth := api.Group("/auth")
		{
			auth.POST("/register", authHandler.Register)
			auth.POST("/login", authHandler.Login)
			auth.POST("/google", authHandler.GoogleLogin)
		}

		// Public Stations
		api.GET("/stations", stationHandler.GetAll)
		api.GET("/stations/:id", stationHandler.GetByID)

		// Print Jobs (Public / Guest upload & public tracking with optional auth)
		api.POST("/print-jobs", middleware.OptionalAuth(cfg.JWTSecret), printJobHandler.Create)
		api.POST("/print-jobs/:id/resend", middleware.OptionalAuth(cfg.JWTSecret), printJobHandler.Resend)
		api.GET("/print-jobs/:id/tracking", middleware.OptionalAuth(cfg.JWTSecret), printJobHandler.GetTracking)
		api.DELETE("/print-jobs/:id", middleware.OptionalAuth(cfg.JWTSecret), printJobHandler.Delete)
		api.GET("/print-jobs/files/:fileId", printJobHandler.DownloadFile)

		// WebSocket connection authenticated via ticket
		api.GET("/ws", wsHandler.HandleConnection)

		// Protected routes
		protected := api.Group("")
		protected.Use(middleware.AuthRequired(cfg.JWTSecret))
		{
			// Users
			protected.GET("/users/me", userHandler.Me)
			protected.PATCH("/users/profile", userHandler.UpdateProfile)
			protected.PATCH("/users/settings", userHandler.UpdateSettings)
			protected.POST("/users/switch-mode", userHandler.SwitchMode)
			protected.PATCH("/users/:id/role", middleware.RequireRole("ADMIN"), userHandler.UpdateRole)

			// Stations (Management by any authenticated user for their own station)
			protected.POST("/stations", stationHandler.Create)
			protected.PATCH("/stations/:id", stationHandler.Update)

			// Station Operators (Admin management)
			protected.POST("/stations/:id/operators", middleware.RequireRole("ADMIN"), stationOperatorHandler.AddOperator)
			protected.GET("/stations/:id/operators", middleware.RequireRole("ADMIN"), stationOperatorHandler.ListOperators)
			protected.DELETE("/stations/:id/operators/:userId", middleware.RequireRole("ADMIN"), stationOperatorHandler.RemoveOperator)

			// Operator Stations (Station discovery for logged in user)
			protected.GET("/operator/stations", stationOperatorHandler.GetAssignedStations)

			// Print Jobs (Customer my jobs & claim guest jobs)
			protected.GET("/print-jobs/me", printJobHandler.GetMyJobs)
			protected.POST("/print-jobs/claim", printJobHandler.Claim)

			// Queue Management (Any authenticated user managing their station queue)
			operatorQueue := protected.Group("")
			{
				operatorQueue.GET("/stations/:id/queue", printJobHandler.GetQueue)
				operatorQueue.GET("/stations/:id/summary", printJobHandler.GetSummary)
				operatorQueue.POST("/stations/:id/queue/next", printJobHandler.CallNext)
				operatorQueue.POST("/stations/:id/waiting/next", printJobHandler.CallNextWaiting)
				operatorQueue.GET("/stations/:id/waiting", printJobHandler.GetWaitingList)
				operatorQueue.DELETE("/waiting/:id", printJobHandler.RemoveWaiting)
				operatorQueue.POST("/waiting/:id/cancel", printJobHandler.RemoveWaiting)

				operatorQueue.POST("/print-jobs/:id/start", printJobHandler.StartPrinting)
				operatorQueue.POST("/print-jobs/:id/complete", printJobHandler.Complete)
				operatorQueue.POST("/print-jobs/:id/absent", printJobHandler.OwnerAbsent)
			}

			// Notifications
			protected.GET("/notifications", notificationHandler.GetMyNotifications)
			protected.GET("/notifications/unread/count", notificationHandler.CountUnread)
			protected.PATCH("/notifications/:id/read", notificationHandler.MarkAsRead)
			protected.POST("/notifications/read-all", notificationHandler.MarkAllAsRead)

			// WebSocket Ticket
			protected.POST("/ws/ticket", wsTicketHandler.CreateTicket)
		}
	}

	return r
}
