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

func (s *AuthService) broadcastStationCreated(station *model.PrintStation) {
	if s.hub == nil || station == nil {
		return
	}
	s.hub.BroadcastAll(&model.WebSocketMessage{
		Type: model.EventStationUpdated,
		Data: map[string]any{
			"station_id": station.ID,
			"is_open":    station.IsOpen,
			"name":       station.Name,
		},
	})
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

	// Automatically create a Print Station for this user
	address := "Main Station"
	if user.Email != nil && *user.Email != "" {
		address = *user.Email
	}
	station := &model.PrintStation{
		Name:      user.Name,
		Address:   address,
		Phone:     user.Phone,
		IsOpen:    true,
		CreatedBy: user.ID,
	}
	if err := s.stationRepo.Create(ctx, station); err == nil {
		s.broadcastStationCreated(station)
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
	// Parse Google JWT unverified first to get claims (standard OpenID Connect format)
	token, _, err := new(jwt.Parser).ParseUnverified(credential, &GoogleClaims{})
	if err != nil {
		return nil, errors.New("invalid google token format")
	}

	claims, ok := token.Claims.(*GoogleClaims)
	if !ok || claims.Email == "" {
		return nil, errors.New("invalid google token claims")
	}

	// Verify audience matches configured Google Client ID or Firebase Project ID
	if s.googleClientID != "" {
		audMatched := false
		for _, aud := range claims.Audience {
			if aud == s.googleClientID || aud == "printq-d29a6" {
				audMatched = true
				break
			}
		}
		if !audMatched {
			return nil, errors.New("google client ID mismatch")
		}
	}

	// Verify token is not expired
	if claims.ExpiresAt != nil && claims.ExpiresAt.Time.Before(time.Now()) {
		return nil, errors.New("google token has expired")
	}

	// Find user by email or create new account
	user, err := s.userRepo.FindByEmail(ctx, claims.Email)
	if err != nil {
		if errors.Is(err, repository.ErrUserNotFound) {
			name := claims.Name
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

			// Automatically create a Print Station for Google OAuth user
			gAddress := claims.Email
			gStation := &model.PrintStation{
				Name:      newUser.Name,
				Address:   gAddress,
				Phone:     newUser.Phone,
				IsOpen:    true,
				CreatedBy: newUser.ID,
			}
			if err := s.stationRepo.Create(ctx, gStation); err == nil {
				s.broadcastStationCreated(gStation)
			}

			user = newUser
		} else {
			return nil, err
		}
	}

	if !user.IsActive {
		return nil, errors.New("user account is disabled")
	}

	jwtToken, err := s.generateToken(user)
	if err != nil {
		return nil, err
	}

	user.PasswordHash = ""

	return &model.AuthResponse{
		User:        *user,
		AccessToken: jwtToken,
	}, nil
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

func (s *AuthService) UpdateProfile(
	ctx context.Context,
	userID string,
	name string,
	role model.UserRole,
) (*model.AuthResponse, error) {
	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return nil, errors.New("name cannot be empty")
	}

	if role != model.RoleCustomer && role != model.RoleOperator {
		role = model.RoleCustomer
	}

	user, err := s.userRepo.FindByID(ctx, userID)
	if err != nil {
		return nil, err
	}

	if err := s.userRepo.UpdateProfile(ctx, userID, trimmedName, role); err != nil {
		return nil, err
	}

	user.Name = trimmedName
	user.Role = role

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

func (s *AuthService) UpdateSettings(
	ctx context.Context,
	userID string,
	name string,
	currentPassword string,
	newPassword string,
) (*model.AuthResponse, error) {
	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		return nil, errors.New("name cannot be empty")
	}

	user, err := s.userRepo.FindByID(ctx, userID)
	if err != nil {
		return nil, err
	}

	trimmedNewPassword := strings.TrimSpace(newPassword)
	if trimmedNewPassword != "" {
		if len(trimmedNewPassword) < 6 {
			return nil, errors.New("new password must be at least 6 characters")
		}

		// If user already has a password hash, require current password verification
		if user.PasswordHash != "" {
			if currentPassword == "" {
				return nil, errors.New("current password is required to set a new password")
			}
			err = bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(currentPassword))
			if err != nil {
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

func (s *AuthService) SwitchRole(
	ctx context.Context,
	userID string,
	targetRole model.UserRole,
) (*model.AuthResponse, error) {
	if targetRole != model.RoleCustomer &&
		targetRole != model.RoleOperator {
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