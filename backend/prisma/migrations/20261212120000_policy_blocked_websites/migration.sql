-- Websites blocked in Chrome, Edge and Firefox on devices with this policy (additive).
ALTER TABLE "device_policies" ADD COLUMN "blocked_websites" TEXT[] DEFAULT ARRAY[]::TEXT[];
