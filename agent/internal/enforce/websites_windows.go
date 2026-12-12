//go:build windows

package enforce

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"

	"golang.org/x/sys/windows/registry"
)

// Browser policy lists the agent owns. Each is a key of numbered REG_SZ values
// ("1", "2", ...), the format Chrome, Edge and Firefox read from HKLM.
var websiteBlockKeys = []struct {
	browser string
	path    string
	firefox bool
}{
	{"Chrome", `SOFTWARE\Policies\Google\Chrome\URLBlocklist`, false},
	{"Edge", `SOFTWARE\Policies\Microsoft\Edge\URLBlocklist`, false},
	{"Firefox", `SOFTWARE\Policies\Mozilla\Firefox\WebsiteFilter\Block`, true},
}

func websites(ctx context.Context, log *slog.Logger, blocked []string) Result {
	r := Result{Setting: "websites"}
	domains := NormalizeDomains(blocked)
	var errs []string
	for _, k := range websiteBlockKeys {
		entries := domains
		if k.firefox {
			entries = FirefoxPatterns(domains)
		}
		changed, err := setNumberedList(k.path, entries)
		if err != nil {
			errs = append(errs, k.browser+": "+err.Error())
			continue
		}
		r.Changed = r.Changed || changed
	}
	if len(domains) == 0 {
		r.Detail = "no websites blocked"
	} else {
		r.Detail = fmt.Sprintf("%d website(s) blocked in Chrome, Edge and Firefox", len(domains))
	}
	if len(errs) > 0 {
		r.Error = strings.Join(errs, "; ")
	}
	return r
}

// setNumberedList makes the key hold exactly entries as values "1".."n".
// Numbered values past n are removed; values with other names are left alone.
// An empty list on a key that does not exist creates nothing.
func setNumberedList(path string, entries []string) (bool, error) {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, path, registry.QUERY_VALUE|registry.SET_VALUE|registry.WOW64_64KEY)
	if errors.Is(err, registry.ErrNotExist) {
		if len(entries) == 0 {
			return false, nil
		}
		k, _, err = registry.CreateKey(registry.LOCAL_MACHINE, path, registry.QUERY_VALUE|registry.SET_VALUE|registry.WOW64_64KEY)
	}
	if err != nil {
		return false, err
	}
	defer k.Close()

	changed := false
	names, err := k.ReadValueNames(0)
	if err != nil {
		return false, err
	}
	for _, name := range names {
		if n, err := strconv.Atoi(name); err == nil && (n < 1 || n > len(entries)) {
			if err := k.DeleteValue(name); err != nil {
				return changed, err
			}
			changed = true
		}
	}
	for i, v := range entries {
		name := strconv.Itoa(i + 1)
		if cur, _, err := k.GetStringValue(name); err == nil && cur == v {
			continue
		}
		if err := k.SetStringValue(name, v); err != nil {
			return changed, err
		}
		changed = true
	}
	return changed, nil
}
