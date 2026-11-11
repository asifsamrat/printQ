package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/asifsamrat/printQ/backend/internal/model"
	"github.com/asifsamrat/printQ/backend/internal/repository"
)

type AuthService struct {
	userRepo  *repository.UserRepository
	jwtSecret string
}

func NewAuthService(
	userRepo *repository.UserRepository,
	jwtSecret string,
) *AuthService {
	return &AuthService{
		userRepo:  userRepo,
		jwtSecret: jwtSecret,
	}
}

func (s *AuthService) Register(
	ctx context.Context,
	req model.RegisterRequest,
) (*model.AuthResponse, error) {

	if req.Email == "" && req.Phone == "" {
		return nil, errors.New("email or phone is required")
	}

	passwordHash, err := bcrypt.GenerateFromPassword(
		[]byte(req.Password),
		bcrypt.DefaultCost,
	)

	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	var email *string
	if req.Email != "" {
		email = &req.Email
	}

	var phone *string
	if req.Phone != "" {
		phone = &req.Phone
	}

	user := &model.User{
		Name:         req.Name,
		Email:        email,
		Phone:        phone,
		PasswordHash: string(passwordHash),
		Role:         model.RoleCustomer,
	}

	if err := s.userRepo.Create(ctx, user); err != nil {
		return nil, err
	}

	token, err := s.generateToken(user)
	if err != nil {
		return nil, err
	}

	user.PasswordHash = ""

	return &model.AuthResponse{
		User:        *user,
		AccessToken: token,
	}, nil
}

func (s *AuthService) Login(
	ctx context.Context,
	req model.LoginRequest,
) (*model.AuthResponse, error) {

	user, err := s.userRepo.FindByIdentifier(
		ctx,
		req.Identifier,
	)

	if err != nil {
		return nil, errors.New("invalid credentials")
	}

	if !user.IsActive {
		return nil, errors.New("user account is disabled")
	}

	err = bcrypt.CompareHashAndPassword(
		[]byte(user.PasswordHash),
		[]byte(req.Password),
	)

	if err != nil {
		return nil, errors.New("invalid credentials")
	}

	token, err := s.generateToken(user)
	if err != nil {
		return nil, err
	}

	user.PasswordHash = ""

	return &model.AuthResponse{
		User:        *user,
		AccessToken: token,
	}, nil
}

func (s *AuthService) generateToken(
	user *model.User,
) (string, error) {

	claims := jwt.MapClaims{
		"sub":  user.ID,
		"role": user.Role,
		"iat":  time.Now().Unix(),
		"exp":  time.Now().Add(24 * time.Hour).Unix(),
	}

	token := jwt.NewWithClaims(
		jwt.SigningMethodHS256,
		claims,
	)

	return token.SignedString([]byte(s.jwtSecret))
}

func ExtractBearerToken(header string) (string, error) {
	parts := strings.SplitN(header, " ", 2)

	if len(parts) != 2 || parts[0] != "Bearer" {
		return "", errors.New("invalid authorization header")
	}

	return parts[1], nil
}

func (s *AuthService) UpdateUserRole(
    ctx context.Context,
    userID string,
    role model.UserRole,
) error {

    if role != model.RoleCustomer &&
        role != model.RoleOperator &&
        role != model.RoleAdmin {
        return errors.New("invalid user role")
    }

    return s.userRepo.UpdateRole(ctx, userID, role)
}