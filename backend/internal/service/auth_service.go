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
	ws "github.com/asifsamrat/printQ/backend/internal/websocket"
)

type AuthService struct {
	userRepo       *repository.UserRepository
	stationRepo    *repository.StationRepository
	hub            *ws.Hub
	jwtSecret      string
	googleClientID string
}

func NewAuthService(
	userRepo *repository.UserRepository,
	stationRepo *repository.StationRepository,
	hub *ws.Hub,
	jwtSecret string,
	googleClientID string,
) *AuthService {
	return &AuthService{
		userRepo:       userRepo,
		stationRepo:    stationRepo,
		hub:            hub,
		jwtSecret:      jwtSecret,
		googleClientID: googleClientID,
	}
}

func (s *AuthService) authResponseForUser(user *model.User) (*model.AuthResponse, error) {
	token, err := s.generateToken(user)
	if err != nil {
		return nil, err
	}
	sanitized := *user
	sanitized.PasswordHash = ""
	return &model.AuthResponse{
		User:        sanitized,
		AccessToken: token,
	}, nil
}

func (s *AuthService) Register(
	ctx context.Context,
	req model.RegisterRequest,
) (*model.AuthResponse, error) {
	if strings.TrimSpace(req.Email) == "" && strings.TrimSpace(req.Phone) == "" {
		return nil, errors.New("email or phone is required")
	}
	if strings.TrimSpace(req.Name) == "" {
		return nil, errors.New("name is required")
	}

	// Emails are matched case-insensitively at login, so reject duplicates that differ only by case.
	if trimmed := strings.TrimSpace(req.Email); trimmed != "" {
		if _, err := s.userRepo.FindByEmail(ctx, trimmed); err == nil {
			return nil, repository.ErrUserAlreadyExists
		} else if !errors.Is(err, repository.ErrUserNotFound) {
			return nil, err
		}
	}

	passwordHash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	var email *string
	if strings.TrimSpace(req.Email) != "" {
		val := strings.ToLower(strings.TrimSpace(req.Email))
		email = &val
	}

	var phone *string
	if strings.TrimSpace(req.Phone) != "" {
		val := strings.TrimSpace(req.Phone)
		phone = &val
	}

	user := &model.User{
		Name:         strings.TrimSpace(req.Name),
		Email:        email,
		Phone:        phone,
		PasswordHash: string(passwordHash),
		Role:         model.RoleCustomer,
	}

	if err := s.userRepo.Create(ctx, user); err != nil {
		return nil, err
	}

	_, _ = createUserDefaultStation(ctx, s.stationRepo, s.hub, user)
	return s.authResponseForUser(user)
}

func (s *AuthService) Login(
	ctx context.Context,
	req model.LoginRequest,
) (*model.AuthResponse, error) {
	user, err := s.userRepo.FindByIdentifier(ctx, strings.TrimSpace(req.Identifier))
	if err != nil {
		return nil, errors.New("invalid credentials")
	}

	if !user.IsActive {
		return nil, errors.New("user account is disabled")
	}

	if err = bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		return nil, errors.New("invalid credentials")
	}

	return s.authResponseForUser(user)
}

type GoogleClaims struct {
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
	GivenName     string `json:"given_name"`
	FamilyName    string `json:"family_name"`
	jwt.RegisteredClaims
}

func (s *AuthService) GoogleLogin(
	ctx context.Context,
	credential string,
) (*model.AuthResponse, error) {
	claims, err := verifyGoogleOrFirebaseToken(ctx, credential, s.googleClientID)
	if err != nil {
		return nil, err
	}

	// Find user by email or create new account
	user, err := s.userRepo.FindByEmail(ctx, claims.Email)
	if err != nil {
		if !errors.Is(err, repository.ErrUserNotFound) {
			return nil, err
		}

		name := strings.TrimSpace(claims.Name)
		if name == "" {
			name = strings.Split(claims.Email, "@")[0]
		}

		// Generate random password hash for OAuth accounts
		randomPassword := fmt.Sprintf("oauth_%d_%s", time.Now().UnixNano(), claims.Email)
		hash, err := bcrypt.GenerateFromPassword([]byte(randomPassword), bcrypt.DefaultCost)
		if err != nil {
			return nil, fmt.Errorf("generate hash: %w", err)
		}

		emailStr := claims.Email
		newUser := &model.User{
			Name:         name,
			Email:        &emailStr,
			PasswordHash: string(hash),
			Role:         model.RoleCustomer,
		}

		if err := s.userRepo.Create(ctx, newUser); err != nil {
			return nil, fmt.Errorf("create google user: %w", err)
		}

		_, _ = createUserDefaultStation(ctx, s.stationRepo, s.hub, newUser)
		user = newUser
	}

	if !user.IsActive {
		return nil, errors.New("user account is disabled")
	}

	return s.authResponseForUser(user)
}

func (s *AuthService) generateToken(
	user *model.User,
) (string, error) {

	claims := jwt.MapClaims{
		"sub":  user.ID,
		"role": user.Role,
		"iat":  time.Now().Unix(),
		"exp":  time.Now().Add(7 * 24 * time.Hour).Unix(),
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

func (s *AuthService) UpdateSettings(
	ctx context.Context,
	userID string,
	name string,
	currentPassword string,
	newPassword string,
) (*model.AuthResponse, error) {
	trimmedName := strings.TrimSpace(name)
	if len(trimmedName) < 2 || len(trimmedName) > 100 {
		return nil, errors.New("name must be between 2 and 100 characters")
	}

	user, err := s.userRepo.FindByID(ctx, userID)
	if err != nil {
		return nil, err
	}

	trimmedNewPassword := strings.TrimSpace(newPassword)
	if trimmedNewPassword != "" {
		if len(trimmedNewPassword) < 8 {
			return nil, errors.New("new password must be at least 8 characters")
		}

		if user.PasswordHash != "" {
			if currentPassword == "" {
				return nil, errors.New("current password is required to set a new password")
			}
			if err = bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(currentPassword)); err != nil {
				return nil, errors.New("current password does not match")
			}
		}

		newHash, err := bcrypt.GenerateFromPassword([]byte(trimmedNewPassword), bcrypt.DefaultCost)
		if err != nil {
			return nil, errors.New("failed to hash password")
		}

		if err := s.userRepo.UpdatePassword(ctx, userID, string(newHash)); err != nil {
			return nil, err
		}
	}

	if user.Name != trimmedName {
		if err := s.userRepo.UpdateProfile(ctx, userID, trimmedName, user.Role); err != nil {
			return nil, err
		}
		user.Name = trimmedName
	}

	return s.authResponseForUser(user)
}

func (s *AuthService) SwitchRole(
	ctx context.Context,
	userID string,
	targetRole model.UserRole,
) (*model.AuthResponse, error) {
	if targetRole != model.RoleCustomer && targetRole != model.RoleOperator {
		return nil, errors.New("invalid user role")
	}

	user, err := s.userRepo.FindByID(ctx, userID)
	if err != nil {
		return nil, err
	}

	if user.Role != targetRole {
		if err := s.userRepo.UpdateRole(ctx, userID, targetRole); err != nil {
			return nil, err
		}
		user.Role = targetRole
	}

	return s.authResponseForUser(user)
}