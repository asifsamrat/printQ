package handler

import (
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func requireUserID(c *gin.Context) (string, bool) {
	val, exists := c.Get("user_id")
	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return "", false
	}

	userID, ok := val.(string)
	if !ok || userID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid user identity"})
		return "", false
	}

	return userID, true
}

func optionalUserID(c *gin.Context) string {
	val, exists := c.Get("user_id")
	if !exists {
		return ""
	}
	userID, _ := val.(string)
	return userID
}

func requireUUIDParam(c *gin.Context, paramName string, label string) (string, bool) {
	value := c.Param(paramName)
	if value == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": label + " is required"})
		return "", false
	}
	if _, err := uuid.Parse(value); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid " + label})
		return "", false
	}
	return value, true
}

func respondInternalError(c *gin.Context, publicMessage string, err error) {
	log.Printf("[ERROR] %s %s - %s: %v", c.Request.Method, c.Request.URL.Path, publicMessage, err)
	c.JSON(http.StatusInternalServerError, gin.H{"error": publicMessage})
}
