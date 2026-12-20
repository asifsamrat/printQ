package model

import "time"

type PrintStation struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description *string   `json:"description,omitempty"`
	Address     string    `json:"address"`
	Phone             *string   `json:"phone,omitempty"`
	IsOpen            bool      `json:"is_open"`
	BwPricePerPage    float64   `json:"bw_price_per_page"`
	ColorPricePerPage float64   `json:"color_price_per_page"`
	// Station location (null until the operator sets it).
	Latitude  *float64 `json:"latitude"`
	Longitude *float64 `json:"longitude"`
	CreatedBy         string    `json:"created_by"`
	OwnerEmail  *string   `json:"owner_email,omitempty"`
	OwnerName   *string   `json:"owner_name,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type CreatePrintStationRequest struct {
	Name        string `json:"name" binding:"required,min=2,max=150"`
	Description string `json:"description,omitempty"`
	Address     string `json:"address" binding:"required,min=3"`
	Phone       string `json:"phone,omitempty"`
}

type UpdatePrintStationRequest struct {
	Name    string `json:"name,omitempty"`
	Address string `json:"address,omitempty"`
	// Pointers distinguish "not sent" (nil, keep) from "sent empty" (clear the value).
	Description       *string  `json:"description,omitempty"`
	Phone             *string  `json:"phone,omitempty"`
	IsOpen            *bool    `json:"is_open,omitempty"`
	BwPricePerPage    *float64 `json:"bw_price_per_page,omitempty"`
	ColorPricePerPage *float64 `json:"color_price_per_page,omitempty"`
	// Latitude and longitude are set together; ClearLocation removes the location.
	Latitude      *float64 `json:"latitude,omitempty"`
	Longitude     *float64 `json:"longitude,omitempty"`
	ClearLocation bool     `json:"clear_location,omitempty"`
}