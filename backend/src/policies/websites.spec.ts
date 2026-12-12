import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdatePolicyDto, WEBSITE_DOMAIN_RE } from './policies.dto';
import { normalizeWebsites } from './policies.service';

describe('blocked websites', () => {
  it('normalizes case, whitespace, www. and duplicates, keeping order', () => {
    expect(normalizeWebsites([' YouTube.com ', 'www.youtube.com', 'netflix.com.', '', 'netflix.com'])).toEqual(['youtube.com', 'netflix.com']);
  });

  it.each(['youtube.com', 'youtu.be', 'm.facebook.com', 'jiocinema.com', 'x.com', 'mxplayer.in'])('accepts %s', (d) =>
    expect(WEBSITE_DOMAIN_RE.test(d)).toBe(true),
  );

  it.each(['https://youtube.com', 'youtube.com/watch', 'youtube', '*.youtube.com', 'you tube.com', '-bad.com', 'localhost'])('rejects %s', (d) =>
    expect(WEBSITE_DOMAIN_RE.test(d)).toBe(false),
  );

  it('validates every entry of the policy field', () => {
    const ok = plainToInstance(UpdatePolicyDto, { blockedWebsites: ['youtube.com', 'netflix.com'] });
    expect(validateSync(ok)).toHaveLength(0);
    const bad = plainToInstance(UpdatePolicyDto, { blockedWebsites: ['youtube.com', 'https://netflix.com/'] });
    expect(validateSync(bad).map((e) => e.property)).toEqual(['blockedWebsites']);
  });
});
