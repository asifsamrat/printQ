package service

import (
	"net/url"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

// cleanUploadName turns the file name a client sent into the name people see.
// Some clients (React Native on Android among them) percent-encode the multipart
// file name, so "My%20Report.pdf" is decoded back to "My Report.pdf". Any folder
// part is dropped.
func cleanUploadName(name string) string {
	name = strings.TrimSpace(name)
	if strings.Contains(name, "%") {
		if decoded, err := url.PathUnescape(name); err == nil && utf8.ValidString(decoded) {
			name = strings.TrimSpace(decoded)
		}
	}
	name = filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	if name == "." || name == "/" || name == "" {
		return "document"
	}
	return name
}
