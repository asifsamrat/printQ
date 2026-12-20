package service

import "testing"

func TestCleanUploadName(t *testing.T) {
	cases := map[string]string{
		"My%20Report.pdf":         "My Report.pdf",
		"%E0%A6%AA%E0%A6%B0.docx": "পর.docx",
		"100% done.pdf":           "100% done.pdf",
		"plain.pdf":               "plain.pdf",
		"folder/sub/a%20b.png":    "a b.png",
		"C:\\Users\\x\\file.pdf":  "file.pdf",
		"  spaced.pdf ":           "spaced.pdf",
	}
	for in, want := range cases {
		if got := cleanUploadName(in); got != want {
			t.Errorf("cleanUploadName(%q) = %q, want %q", in, got, want)
		}
	}
}
