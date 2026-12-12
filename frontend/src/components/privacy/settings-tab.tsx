"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { QueryBoundary, CardSkeleton } from "@/components/common/states";
import { Field } from "@/components/common/misc";
import { useConfirm } from "@/components/common/confirm-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { api } from "@/lib/api";
import type { PrivacySettings } from "@/types/api";

export function SettingsTab() {
  const q = useQuery({
    queryKey: ["privacy", "settings"],
    queryFn: ({ signal }) => api.get<PrivacySettings>("/privacy/settings", undefined, { signal }),
  });
  return (
    <QueryBoundary query={q} loading={<CardSkeleton className="h-64" />}>
      {(s) => <SettingsForm initial={s} />}
    </QueryBoundary>
  );
}

const RETENTION_FIELDS: { key: keyof PrivacySettings["retention"]; label: string; hint: string }[] = [
  { key: "loginHistoryDays", label: "Sign-in history", hint: "Console sign-in records (time, IP, browser). 180 is common." },
  { key: "usbEventDays", label: "USB events", hint: "USB storage plugged in / blocked on laptops." },
  { key: "closedRequestDays", label: "Closed privacy requests", hint: "Completed, refused or cancelled requests." },
];

function SettingsForm({ initial }: { initial: PrivacySettings }) {
  const confirm = useConfirm();
  const [name, setName] = React.useState(initial.grievanceOfficer.name);
  const [email, setEmail] = React.useState(initial.grievanceOfficer.email);
  const [phone, setPhone] = React.useState(initial.grievanceOfficer.phone ?? "");
  const [responseDays, setResponseDays] = React.useState(String(initial.responseDays));
  const [retention, setRetention] = React.useState<Record<string, string>>(
    Object.fromEntries(Object.entries(initial.retention).map(([k, v]) => [k, String(v)])),
  );

  const save = useApiMutation((body: PrivacySettings) => api.put<PrivacySettings>("/privacy/settings", body), {
    success: "Privacy settings saved",
    invalidate: [["privacy"]],
  });

  const days = Number(responseDays);
  const ret = Object.fromEntries(Object.entries(retention).map(([k, v]) => [k, v.trim() === "" ? 0 : Number(v)])) as PrivacySettings["retention"];
  const retBad = Object.values(ret).some((v) => !Number.isInteger(v) || v < 0 || v > 3650);
  const emailBad = email.trim() !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const invalid = !Number.isInteger(days) || days < 1 || days > 90 || retBad || emailBad;

  const onSave = async () => {
    // Shortening a period deletes data at the next nightly run: say so first.
    const shortened = RETENTION_FIELDS.filter((f) => ret[f.key] > 0 && (initial.retention[f.key] === 0 || ret[f.key] < initial.retention[f.key]));
    if (shortened.length) {
      const ok = await confirm({
        title: "Older records will be deleted",
        description: (
          <div className="grid gap-1 text-sm">
            <p>At the next nightly run (03:45 UTC) these records are permanently deleted:</p>
            <ul className="list-disc pl-5">
              {shortened.map((f) => (
                <li key={f.key}>
                  {f.label} older than {ret[f.key]} days
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">Audit logs are not affected.</p>
          </div>
        ),
        confirmLabel: "Save and delete",
        destructive: true,
      });
      if (!ok) return;
    }
    save.mutate({ grievanceOfficer: { name: name.trim(), email: email.trim(), phone: phone.trim() }, responseDays: days, retention: ret });
  };

  return (
    <div className="grid max-w-3xl gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Grievance Officer</CardTitle>
          <CardDescription>Shown to every employee on My Privacy. The DPDP Act requires a published contact for questions and complaints.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" htmlFor="go-name">
            <Input id="go-name" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="E-mail" htmlFor="go-email" error={emailBad ? "Not a valid e-mail" : undefined}>
            <Input id="go-email" type="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Phone (optional)" htmlFor="go-phone">
            <Input id="go-phone" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Reply time</CardTitle>
          <CardDescription>Days the privacy team has to answer an employee request. The DPDP Rules allow at most 90.</CardDescription>
        </CardHeader>
        <CardContent>
          <Field label="Days" htmlFor="resp-days" error={!Number.isInteger(days) || days < 1 || days > 90 ? "1 to 90" : undefined}>
            <Input id="resp-days" inputMode="numeric" className="w-32" value={responseDays} onChange={(e) => setResponseDays(e.target.value)} />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Retention</CardTitle>
          <CardDescription>Personal data must not be kept longer than needed. 0 = keep (nothing is deleted automatically).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {RETENTION_FIELDS.map((f) => (
            <Field key={f.key} label={`${f.label} (days)`} htmlFor={`ret-${f.key}`} hint={f.hint}>
              <Input
                id={`ret-${f.key}`}
                inputMode="numeric"
                className="w-32"
                value={retention[f.key]}
                onChange={(e) => setRetention((r) => ({ ...r, [f.key]: e.target.value }))}
              />
            </Field>
          ))}
        </CardContent>
      </Card>
      <div>
        <Button onClick={onSave} disabled={invalid || save.isPending}>
          <Save /> Save
        </Button>
      </div>
    </div>
  );
}
