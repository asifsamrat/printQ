package service

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
)

const MaxUploadFileSize = 20 << 20 // 20 MB per file

var allowedFileMIMEs = map[string]string{
	".pdf":  "application/pdf",
	".doc":  "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".png":  "image/png",
}

type FileStorageService struct {
	basePath string
}

func NewFileStorageService(basePath string) *FileStorageService {
	return &FileStorageService{
		basePath: basePath,
	}
}

func ValidateAndNormalizeUpload(fh *multipart.FileHeader) (canonicalMIME string, ext string, err error) {
	if fh == nil || strings.TrimSpace(fh.Filename) == "" {
		return "", "", errors.New("invalid uploaded file")
	}
	if fh.Size <= 0 {
		return "", "", fmt.Errorf("%q is empty", fh.Filename)
	}
	if fh.Size > MaxUploadFileSize {
		return "", "", fmt.Errorf("%q exceeds the 20 MB limit", fh.Filename)
	}

	ext = strings.ToLower(filepath.Ext(fh.Filename))
	canonicalMIME, allowed := allowedFileMIMEs[ext]
	if !allowed {
		return "", "", fmt.Errorf("unsupported file type %q (allowed: PDF, DOC, DOCX, JPG, PNG)", ext)
	}

	f, err := fh.Open()
	if err != nil {
		return "", "", errors.New("failed to read uploaded file")
	}
	defer f.Close()

	sniffBuf := make([]byte, 512)
	n, err := io.ReadFull(f, sniffBuf)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", "", errors.New("failed to inspect uploaded file")
	}
	head := sniffBuf[:n]
	detected := http.DetectContentType(head)

	switch ext {
	case ".pdf":
		if !bytes.HasPrefix(head, []byte("%PDF-")) {
			return "", "", fmt.Errorf("%q is not a valid PDF document", fh.Filename)
		}
	case ".jpg", ".jpeg":
		if detected != "image/jpeg" {
			return "", "", fmt.Errorf("%q is not a valid JPEG image", fh.Filename)
		}
	case ".png":
		if detected != "image/png" {
			return "", "", fmt.Errorf("%q is not a valid PNG image", fh.Filename)
		}
	case ".docx":
		if !bytes.HasPrefix(head, []byte("PK\x03\x04")) && !bytes.HasPrefix(head, []byte("PK\x05\x06")) {
			return "", "", fmt.Errorf("%q is not a valid DOCX document", fh.Filename)
		}
	case ".doc":
		oleHeader := []byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1}
		if !bytes.HasPrefix(head, oleHeader) && !strings.HasPrefix(detected, "application/octet-stream") {
			return "", "", fmt.Errorf("%q is not a valid DOC document", fh.Filename)
		}
	}

	return canonicalMIME, ext, nil
}

func (s *FileStorageService) SaveUploadedFile(
	fileHeader *multipart.FileHeader,
) (storedName string, fullPath string, canonicalMIME string, err error) {
	canonicalMIME, ext, err := ValidateAndNormalizeUpload(fileHeader)
	if err != nil {
		return "", "", "", err
	}

	if err := os.MkdirAll(s.basePath, 0755); err != nil {
		return "", "", "", fmt.Errorf("failed to create upload directory: %w", err)
	}

	storedName = uuid.New().String() + ext
	fullPath = filepath.Join(s.basePath, storedName)

	src, err := fileHeader.Open()
	if err != nil {
		return "", "", "", fmt.Errorf("failed to open uploaded file: %w", err)
	}
	defer src.Close()

	dst, err := os.Create(fullPath)
	if err != nil {
		return "", "", "", fmt.Errorf("failed to create destination file: %w", err)
	}

	_, copyErr := io.Copy(dst, io.LimitReader(src, MaxUploadFileSize+1))
	closeErr := dst.Close()
	if copyErr != nil {
		_ = os.Remove(fullPath)
		return "", "", "", fmt.Errorf("failed to copy file contents: %w", copyErr)
	}
	if closeErr != nil {
		_ = os.Remove(fullPath)
		return "", "", "", fmt.Errorf("failed to finalize file write: %w", closeErr)
	}

	return storedName, fullPath, canonicalMIME, nil
}

func (s *FileStorageService) ResolveSafePath(storedPath string, storedFilename string) (string, error) {
	baseAbs, err := filepath.Abs(s.basePath)
	if err != nil {
		return "", err
	}

	candidates := []string{
		storedPath,
		filepath.Join(s.basePath, filepath.Base(storedFilename)),
	}

	for _, candidate := range candidates {
		if candidate == "" {
			continue
		}
		absPath, err := filepath.Abs(candidate)
		if err != nil {
			continue
		}
		rel, err := filepath.Rel(baseAbs, absPath)
		if err != nil || strings.HasPrefix(rel, "..") {
			continue
		}
		if info, statErr := os.Stat(absPath); statErr == nil && !info.IsDir() {
			return absPath, nil
		}
	}

	return "", os.ErrNotExist
}

func (s *FileStorageService) RemoveFiles(paths []string) {
	for _, p := range paths {
		if p != "" {
			_ = os.Remove(p)
		}
	}
}
