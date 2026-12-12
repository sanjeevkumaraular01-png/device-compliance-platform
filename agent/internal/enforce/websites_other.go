//go:build !windows

package enforce

import (
	"context"
	"log/slog"
)

// Website blocking is enforced through Windows browser policies only for now.
func websites(ctx context.Context, log *slog.Logger, blocked []string) Result {
	r := Result{Setting: "websites", Skipped: true}
	if len(NormalizeDomains(blocked)) > 0 {
		r.Detail = "website blocking is not supported on this platform yet"
	}
	return r
}
