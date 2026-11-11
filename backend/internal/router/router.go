package router

import (
	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/handler"
	"github.com/asifsamrat/printQ/backend/internal/middleware"
)

func Setup(
	r *gin.Engine,
	authHandler *handler.AuthHandler,
	userHandler *handler.UserHandler,
	stationHandler *handler.StationHandler,
	jwtSecret string,
) {

	api := r.Group("/api/v1")

	// Public authentication routes
	auth := api.Group("/auth")
	{
		auth.POST("/register", authHandler.Register)
		auth.POST("/login", authHandler.Login)
	}

	// Public station routes
	stations := api.Group("/stations")
	{
		stations.GET("", stationHandler.GetAll)
		stations.GET("/:id", stationHandler.GetByID)
	}

	// Protected routes
	protected := api.Group("")
	protected.Use(middleware.AuthRequired(jwtSecret))
	{
		protected.GET("/users/me", userHandler.Me)

		// Only ADMIN can create a station
		protected.POST(
			"/stations",
			middleware.RequireRole("ADMIN"),
			stationHandler.Create,
		)

		// Only ADMIN can update a station
		protected.PATCH(
			"/stations/:id",
			middleware.RequireRole("ADMIN"),
			stationHandler.Update,
		)

		// Only ADMIN can delete a station
		protected.PATCH(
			"/users/:id/role",
			middleware.RequireRole("ADMIN"),
			userHandler.UpdateRole,
		)
	}
}