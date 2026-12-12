package enforce

import (
	"regexp"
	"strings"
)

var domainRE = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)

// NormalizeDomains lower-cases and trims the policy's blocked websites, drops a
// leading "www." and anything that is not a bare domain, and removes duplicates
// while keeping the server's order. The server validates too; this keeps a bad
// entry from ever reaching a browser policy.
func NormalizeDomains(in []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, d := range in {
		d = strings.TrimSuffix(strings.TrimPrefix(strings.ToLower(strings.TrimSpace(d)), "www."), ".")
		if len(d) > 253 || !domainRE.MatchString(d) || seen[d] {
			continue
		}
		seen[d] = true
		out = append(out, d)
	}
	return out
}

// FirefoxPatterns turns domains into Firefox WebsiteFilter match patterns that
// cover the domain itself and every subdomain. Chrome and Edge take the bare
// domain, which already includes subdomains.
func FirefoxPatterns(domains []string) []string {
	out := make([]string, 0, len(domains)*2)
	for _, d := range domains {
		out = append(out, "*://"+d+"/*", "*://*."+d+"/*")
	}
	return out
}
