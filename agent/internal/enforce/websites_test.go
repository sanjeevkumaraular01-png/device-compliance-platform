package enforce

import (
	"reflect"
	"testing"
)

func TestNormalizeDomains(t *testing.T) {
	got := NormalizeDomains([]string{" YouTube.com ", "www.youtube.com", "netflix.com.", "", "https://x.com", "bad domain", "youtu.be"})
	want := []string{"youtube.com", "netflix.com", "youtu.be"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("NormalizeDomains = %v, want %v", got, want)
	}
	if out := NormalizeDomains(nil); len(out) != 0 {
		t.Fatalf("NormalizeDomains(nil) = %v, want empty", out)
	}
}

func TestFirefoxPatterns(t *testing.T) {
	got := FirefoxPatterns([]string{"youtube.com"})
	want := []string{"*://youtube.com/*", "*://*.youtube.com/*"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("FirefoxPatterns = %v, want %v", got, want)
	}
}
