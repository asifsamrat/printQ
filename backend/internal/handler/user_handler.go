package handler

import ( 
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
)

type UserHandler struct {
	userRepo *repository.UserRepository
}

func NewUserHandler(
	userRepo *repository.UserRepository,
) *UserHandler {
	return &UserHandler{
		userRepo: userRepo,
	}
}

func (h *UserHandler) Me(c *gin.Context) {

	userID, exists := c.Get("user_id")

	if !exists {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "unauthorized",
		})
		return
	}

	id, ok := userID.(string)

	if !ok {
		c.JSON(http.StatusUnauthorized, gin.H{
			"error": "invalid user identity",
		})
		return
	}

	user, err := h.userRepo.FindByID(
		c.Request.Context(),
		id,
	)

	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{
			"error": "user not found",
		})
		return
	}

	user.PasswordHash = ""

	c.JSON(http.StatusOK, gin.H{
		"user": user,
	})
}

func (h *UserHandler) UpdateRole(c *gin.Context) {
    userID := c.Param("id")

    var req model.UpdateUserRoleRequest

    if err := c.ShouldBindJSON(&req); err != nil {
        c.JSON(http.StatusBadRequest, gin.H{
            "error": err.Error(),
        })
        return
    }

    err := h.authService.UpdateUserRole(
        c.Request.Context(),
        userID,
        req.Role,
    )

    if err != nil {
        if errors.Is(err, repository.ErrUserNotFound) {
            c.JSON(http.StatusNotFound, gin.H{
                "error": "user not found",
            })
            return
        }

        c.JSON(http.StatusBadRequest, gin.H{
            "error": err.Error(),
        })
        return
    }

    user, err := h.userRepo.FindByID(
        c.Request.Context(),
        userID,
    )

    if err != nil {
        c.JSON(http.StatusInternalServerError, gin.H{
            "error": "failed to fetch updated user",
        })
        return
    }

    user.PasswordHash = ""

    c.JSON(http.StatusOK, gin.H{
        "message": "user role updated successfully",
        "user":    user,
    })
}