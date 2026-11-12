package service

import (
	"fmt"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"

	"github.com/google/uuid"
)

type FileStorageService struct {
	basePath string
}

func NewFileStorageService(basePath string) *FileStorageService {
	return &FileStorageService{
		basePath: basePath,
	}
}

func (s *FileStorageService) SaveUploadedFile(
	fileHeader *multipart.FileHeader,
) (storedName string, fullPath string, err error) {
	if err := os.MkdirAll(s.basePath, 0755); err != nil {
		return "", "", fmt.Errorf("failed to create upload directory: %w", err)
	}

	ext := filepath.Ext(fileHeader.Filename)
	storedName = fmt.Sprintf("%s%s", uuid.New().String(), ext)
	fullPath = filepath.Join(s.basePath, storedName)

	src, err := fileHeader.Open()
	if err != nil {
		return "", "", fmt.Errorf("failed to open uploaded file: %w", err)
	}
	defer src.Close()

	dst, err := os.Create(fullPath)
	if err != nil {
		return "", "", fmt.Errorf("failed to create destination file: %w", err)
	}
	defer dst.Close()

	if _, err = io.Copy(dst, src); err != nil {
		return "", "", fmt.Errorf("failed to copy file contents: %w", err)
	}

	return storedName, fullPath, nil
}

