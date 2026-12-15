package service

import (
	"context"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const (
	firebaseProjectID   = "printq-d29a6"
	firebaseIssuer      = "https://securetoken.google.com/" + firebaseProjectID
	firebaseCertsURL    = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
	googleOAuthCertsURL = "https://www.googleapis.com/oauth2/v1/certs"
)

type certCacheEntry struct {
	keys      map[string]*rsa.PublicKey
	expiresAt time.Time
}

var (
	googleCertMu    sync.RWMutex
	googleCertCache = make(map[string]certCacheEntry)
	googleHTTP      = &http.Client{Timeout: 8 * time.Second}
)

func splitClientIDs(value string) []string {
	ids := make([]string, 0, 2)
	for _, part := range strings.Split(value, ",") {
		if id := strings.TrimSpace(part); id != "" {
			ids = append(ids, id)
		}
	}
	return ids
}

func verifyGoogleOrFirebaseToken(ctx context.Context, credential string, googleClientID string) (*GoogleClaims, error) {
	// Read issuer cleanly first just to select the matching trusted Google cert endpoint;
	// full cryptographic RS256 verification and claim checks happen below via jwt.ParseWithClaims.
	unverified, _, err := new(jwt.Parser).ParseUnverified(credential, &GoogleClaims{})
	if err != nil {
		return nil, errors.New("invalid google token format")
	}

	preClaims, ok := unverified.Claims.(*GoogleClaims)
	if !ok {
		return nil, errors.New("invalid google token claims")
	}

	var certURL string
	var allowedIssuers []string
	var allowedAudiences []string

	// GOOGLE_CLIENT_ID may list several comma-separated client IDs (e.g. web + Android).
	clientIDs := splitClientIDs(googleClientID)

	switch preClaims.Issuer {
	case firebaseIssuer:
		certURL = firebaseCertsURL
		allowedIssuers = []string{firebaseIssuer}
		allowedAudiences = append([]string{firebaseProjectID}, clientIDs...)
	case "https://accounts.google.com", "accounts.google.com":
		if len(clientIDs) == 0 {
			return nil, errors.New("google OAuth client ID is not configured")
		}
		certURL = googleOAuthCertsURL
		allowedIssuers = []string{"https://accounts.google.com", "accounts.google.com"}
		allowedAudiences = clientIDs
	default:
		return nil, errors.New("untrusted google token issuer")
	}

	verifiedToken, err := jwt.ParseWithClaims(credential, &GoogleClaims{}, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodRSA); !ok {
			return nil, jwt.ErrSignatureInvalid
		}
		kid, _ := t.Header["kid"].(string)
		if kid == "" {
			return nil, errors.New("missing token key id")
		}
		return getGooglePublicKey(ctx, certURL, kid)
	}, jwt.WithValidMethods([]string{"RS256"}))

	if err != nil || !verifiedToken.Valid {
		return nil, errors.New("invalid or expired google token")
	}

	claims, ok := verifiedToken.Claims.(*GoogleClaims)
	if !ok || claims.Email == "" {
		return nil, errors.New("invalid google token claims")
	}
	if !claims.EmailVerified {
		return nil, errors.New("google account email is not verified")
	}
	if !stringInSlice(claims.Issuer, allowedIssuers) {
		return nil, errors.New("google issuer mismatch")
	}
	if !anyAudienceMatches(claims.Audience, allowedAudiences) {
		return nil, errors.New("google audience mismatch")
	}
	if claims.Subject == "" {
		return nil, errors.New("missing google subject claim")
	}

	return claims, nil
}

func stringInSlice(val string, list []string) bool {
	for _, item := range list {
		if val == item {
			return true
		}
	}
	return false
}

func anyAudienceMatches(auds jwt.ClaimStrings, allowed []string) bool {
	for _, aud := range auds {
		if stringInSlice(aud, allowed) {
			return true
		}
	}
	return false
}

func getGooglePublicKey(ctx context.Context, certURL string, kid string) (*rsa.PublicKey, error) {
	googleCertMu.RLock()
	cached, ok := googleCertCache[certURL]
	if ok && time.Now().Before(cached.expiresAt) {
		if key, exists := cached.keys[kid]; exists {
			googleCertMu.RUnlock()
			return key, nil
		}
	}
	googleCertMu.RUnlock()

	keys, err := refreshGoogleCerts(ctx, certURL)
	if err != nil {
		return nil, err
	}
	key, exists := keys[kid]
	if !exists {
		return nil, errors.New("matching Google signing key not found")
	}
	return key, nil
}

func refreshGoogleCerts(ctx context.Context, certURL string) (map[string]*rsa.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, certURL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := googleHTTP.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch google certificates: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("google certificates returned HTTP %d", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}

	var rawCerts map[string]string
	if err := json.Unmarshal(body, &rawCerts); err != nil {
		return nil, err
	}

	parsed := make(map[string]*rsa.PublicKey, len(rawCerts))
	for kid, pemStr := range rawCerts {
		block, _ := pem.Decode([]byte(pemStr))
		if block == nil {
			continue
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			continue
		}
		if rsaKey, ok := cert.PublicKey.(*rsa.PublicKey); ok {
			parsed[kid] = rsaKey
		}
	}

	ttl := parseMaxAge(resp.Header.Get("Cache-Control"))
	googleCertMu.Lock()
	googleCertCache[certURL] = certCacheEntry{
		keys:      parsed,
		expiresAt: time.Now().Add(ttl),
	}
	googleCertMu.Unlock()

	return parsed, nil
}

func parseMaxAge(cacheControl string) time.Duration {
	const defaultTTL = time.Hour
	for _, part := range strings.Split(cacheControl, ",") {
		part = strings.TrimSpace(part)
		if strings.HasPrefix(part, "max-age=") {
			secs, err := strconv.Atoi(strings.TrimPrefix(part, "max-age="))
			if err == nil && secs > 0 {
				return time.Duration(secs) * time.Second
			}
		}
	}
	return defaultTTL
}
