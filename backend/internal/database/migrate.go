
package database

import (
    "fmt"
    "os"
    "path/filepath"

    "github.com/golang-migrate/migrate/v4"
    _ "github.com/golang-migrate/migrate/v4/database/postgres"
    _ "github.com/golang-migrate/migrate/v4/source/file"
)

func RunMigrations(databaseURL string) error {
    cwd, err := os.Getwd()
    if err != nil {
        return err
    }

    migrationPath, err := filepath.Abs("migrations")
    if err != nil {
        return err
    }

    fmt.Println("Current directory:", cwd)
    fmt.Println("Migration path:", migrationPath)

    info, err := os.Stat(migrationPath)
    if err != nil {
        return fmt.Errorf("migration directory not found: %w", err)
    }

    if !info.IsDir() {
        return fmt.Errorf("migration path is not a directory")
    }

    migrationURL := "file://" + filepath.ToSlash(migrationPath)

    fmt.Println("Migration URL:", migrationURL)

    m, err := migrate.New(migrationURL, databaseURL)
    if err != nil {
        return fmt.Errorf("create migration instance: %w", err)
    }

    defer m.Close()

    if err := m.Up(); err != nil && err != migrate.ErrNoChange {
        return fmt.Errorf("run migrations: %w", err)
    }

    fmt.Println("Migrations completed successfully")
    return nil
}
