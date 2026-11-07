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
	jwtSecret string,
) {

	api := r.Group("/api/v1")

	auth := api.Group("/auth")
	{
		auth.POST("/register", authHandler.Register)
		auth.POST("/login", authHandler.Login)
	}

	protected := api.Group("")
	protected.Use(middleware.AuthRequired(jwtSecret))
	{
		protected.GET("/users/me", userHandler.Me)
	}
}