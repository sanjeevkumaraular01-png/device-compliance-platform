import type { Tone } from "@/lib/status";
import type { BoardNoticeState, BreachStatus, PrivacyRequestStatus, PrivacyRequestType } from "@/types/api";
import { saveBlob } from "@/lib/utils";

export const REQUEST_TYPES: { value: PrivacyRequestType; label: string; hint: string }[] = [
  { value: "ACCESS", label: "Access my data", hint: "Get a summary and a copy of the personal data the company holds about you." },
  { value: "CORRECTION", label: "Correct my data", hint: "Something about you is wrong or incomplete (name, designation, e-mail…)." },
  { value: "ERASURE", label: "Erase my data", hint: "Ask for your data to be erased when it is no longer needed. Some records must be kept by law." },
  { value: "CONSENT_WITHDRAWAL", label: "Withdraw consent", hint: "Withdraw the consent you gave in the monitoring notice." },
  { value: "GRIEVANCE", label: "Raise a grievance", hint: "A complaint about how your personal data is handled." },
  { value: "NOMINATION", label: "Nominate a person", hint: "Name someone who can use your rights if you are unable to." },
];

export const REQUEST_TYPE_LABEL = Object.fromEntries(REQUEST_TYPES.map((t) => [t.value, t.label])) as Record<PrivacyRequestType, string>;

export const REQUEST_STATUS: Record<PrivacyRequestStatus, { label: string; tone: Tone }> = {
  OPEN: { label: "Open", tone: "medium" },
  IN_PROGRESS: { label: "In progress", tone: "info" },
  COMPLETED: { label: "Completed", tone: "success" },
  REJECTED: { label: "Refused", tone: "high" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const BREACH_STATUS: Record<BreachStatus, { label: string; tone: Tone }> = {
  OPEN: { label: "Open", tone: "critical" },
  CONTAINED: { label: "Contained", tone: "medium" },
  CLOSED: { label: "Closed", tone: "success" },
};

export const BOARD_NOTICE: Record<BoardNoticeState, { label: string; tone: Tone }> = {
  NOTIFIED: { label: "Board informed", tone: "success" },
  DUE: { label: "Board notice due", tone: "medium" },
  OVERDUE: { label: "Board notice overdue", tone: "critical" },
};

export const BREACH_DATA_CATEGORIES = ["Identity", "Contact details", "Sign-in data", "Device data", "Security status", "Software list", "USB records", "Consent records", "Financial", "Other"];

export function isOpenRequest(s: PrivacyRequestStatus) {
  return s === "OPEN" || s === "IN_PROGRESS";
}

export function saveJson(data: unknown, name: string) {
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), name);
}

/** "2026-12-13T10:00" for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(d: Date | string | null | undefined): string {
  if (!d) return "";
  const x = new Date(d);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}
