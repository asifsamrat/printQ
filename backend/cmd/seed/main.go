package main

import (
	"context"
	"fmt"
	"log"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

func main() {
	dbURL := "postgres://postgres:asif%40samrat2117@localhost:5432/print_queue?sslmode=disable"
	db, err := pgxpool.New(context.Background(), dbURL)
	if err != nil {
		log.Fatalf("connect failed: %v", err)
	}
	defer db.Close()

	ctx := context.Background()

	// 1. Ensure an Admin user exists
	hash, _ := bcrypt.GenerateFromPassword([]byte("admin1234"), bcrypt.DefaultCost)
	var adminID string
	err = db.QueryRow(ctx, `
		INSERT INTO users (name, email, password_hash, role)
		VALUES ('System Admin', 'admin@printq.local', $1, 'ADMIN')
		ON CONFLICT (email) DO UPDATE SET role = 'ADMIN'
		RETURNING id
	`, string(hash)).Scan(&adminID)
	if err != nil {
		log.Fatalf("admin user error: %v", err)
	}
	fmt.Printf("Admin user ready: %s\n", adminID)

	// 2. Sample station auto-seeding removed. Real stations must be created by operators/admins.
}

