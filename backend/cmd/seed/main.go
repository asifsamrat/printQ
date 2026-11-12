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

	// 2. Insert sample print stations if none exist
	var count int
	_ = db.QueryRow(ctx, "SELECT count(*) FROM print_stations").Scan(&count)
	if count == 0 {
		stations := []struct {
			name        string
			description string
			address     string
			phone       string
			isOpen      bool
		}{
			{
				name:        "Campus Central Print Lab",
				description: "High-speed laser printing, A4/A3, Color & Black/White",
				address:     "Library Building, 1st Floor, Room 102",
				phone:       "+1 (555) 019-2831",
				isOpen:      true,
			},
			{
				name:        "Engineering Annex Station",
				description: "Standard document printing, duplex enabled",
				address:     "Faculty of Engineering, Ground Floor",
				phone:       "+1 (555) 019-2832",
				isOpen:      true,
			},
			{
				name:        "Student Center Print Hub",
				description: "Fast self-service print jobs & report binding",
				address:     "Student Union Center, Gate 2",
				phone:       "+1 (555) 019-2833",
				isOpen:      true,
			},
		}

		for _, s := range stations {
			var stID string
			err := db.QueryRow(ctx, `
				INSERT INTO print_stations (name, description, address, phone, is_open, created_by)
				VALUES ($1, $2, $3, $4, $5, $6)
				RETURNING id
			`, s.name, s.description, s.address, s.phone, s.isOpen, adminID).Scan(&stID)
			if err != nil {
				log.Printf("failed to insert station %s: %v", s.name, err)
			} else {
				// Seed counter for queue
				_, _ = db.Exec(ctx, `
					INSERT INTO station_queue_counters (station_id, last_serial_number)
					VALUES ($1, 0)
					ON CONFLICT (station_id) DO NOTHING
				`, stID)
				_, _ = db.Exec(ctx, `
					INSERT INTO station_waiting_counters (station_id, last_waiting_number)
					VALUES ($1, 0)
					ON CONFLICT (station_id) DO NOTHING
				`, stID)
				fmt.Printf("Seeded station: %s (%s)\n", s.name, stID)
			}
		}
	} else {
		fmt.Printf("Already have %d stations in database.\n", count)
	}
}

