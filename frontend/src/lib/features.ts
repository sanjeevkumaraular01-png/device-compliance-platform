/**
 * Workforce pages (activity, attendance, tasks, daily reports, AI insights) are hidden unless
 * NEXT_PUBLIC_WORKFORCE_ENABLED=true at build time. Pair it with WORKFORCE_ENABLED=true on the backend.
 */
export const WORKFORCE_ENABLED = process.env.NEXT_PUBLIC_WORKFORCE_ENABLED === "true";
