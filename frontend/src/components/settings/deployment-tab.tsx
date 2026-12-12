"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Info, Save, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { CardSkeleton, ErrorState, Forbidden } from "@/components/common/states";
import { Field, CopyButton } from "@/components/common/misc";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { usePermission } from "@/lib/auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { DeploySettings, DeploySettingsInput, SelfRegisterRange } from "@/types/api";

interface Draft {
  enabled: boolean;
  companyName: string;
  regOn: boolean;
  regPrefix: string;
  regFrom: string;
  regTo: string;
}

function toDraft(s: DeploySettings): Draft {
  const r = s.selfRegister;
  return {
    enabled: s.enabled,
    companyName: s.companyName ?? "",
    regOn: !!r,
    regPrefix: r?.prefix ?? "",
    regFrom: r ? String(r.from) : "",
    regTo: r ? String(r.to) : "",
  };
}

/** The range the draft describes, or an error message when it is incomplete. */
function draftRange(d: Draft): { range: SelfRegisterRange | null; error?: string } {
  if (!d.regOn) return { range: null };
  const prefix = d.regPrefix.trim().toUpperCase();
  const from = Number(d.regFrom);
  const to = Number(d.regTo);
  if (!/^[A-Z][A-Z-]{0,15}$/.test(prefix)) return { range: null, error: "Prefix must be letters, for example WDC." };
  if (!Number.isInteger(from) || from < 1 || !Number.isInteger(to) || to < 1) return { range: null, error: "Enter whole numbers for the first and last ID." };
  if (to < from) return { range: null, error: "The last ID must not be lower than the first." };
  return { range: { prefix, from, to } };
}

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function DeploymentTab() {
  const canWrite = usePermission("settings:write");
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["deploy", "settings"],
    queryFn: ({ signal }) => api.get<DeploySettings>("/deploy/settings", undefined, { signal }),
    enabled: canWrite,
  });

  const [draft, setDraft] = React.useState<Draft | null>(null);
  React.useEffect(() => {
    if (query.data && draft === null) setDraft(toDraft(query.data));
  }, [query.data, draft]);

  const save = useApiMutation((body: DeploySettingsInput) => api.put<DeploySettings>("/deploy/settings", body), {
    success: "Deployment settings saved",
    invalidate: [["deploy", "settings"]],
    onSuccess: (data) => {
      if (data && typeof data === "object") {
        qc.setQueryData(["deploy", "settings"], data);
        setDraft(toDraft(data));
      }
    },
  });

  if (!canWrite) return <Forbidden />;

  if (query.isLoading || (draft === null && !query.isError)) {
    return (
      <div className="grid max-w-3xl gap-4">
        <CardSkeleton className="h-48" />
        <CardSkeleton className="h-32" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <Card className="max-w-3xl">
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Card>
    );
  }

  const server = query.data!;
  const d = draft!;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));

  const reg = draftRange(d);
  const next: DeploySettingsInput = { enabled: d.enabled, companyName: d.companyName.trim(), selfRegister: reg.range };
  const current: DeploySettingsInput = { enabled: server.enabled, companyName: server.companyName ?? "", selfRegister: server.selfRegister ?? null };
  const dirty = !eq(next, current);

  const onSave = () => save.mutate(next);

  return (
    <div className="grid max-w-3xl gap-4 pb-16">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" /> Self-service enrollment
          </CardTitle>
          <CardDescription>
            Employees install the agent from the link below by entering their <strong>Employee ID</strong>. Every self-enrolled device is bound to that
            employee and waits for admin approval.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5">
            <div className="grid gap-0.5">
              <Label htmlFor="deploy-enabled">Enable self-service enrollment</Label>
              <span className="text-xs text-muted-foreground">Turn on the public /install page for employees.</span>
            </div>
            <Switch id="deploy-enabled" checked={d.enabled} onCheckedChange={(v) => set("enabled", v)} />
          </div>

          <Field label="Company name" htmlFor="deploy-company" hint="Shown to employees on the enrollment screen.">
            <Input id="deploy-company" value={d.companyName} onChange={(e) => set("companyName", e.target.value)} placeholder="Acme Inc." maxLength={200} />
          </Field>

          <div className="flex items-start gap-2 rounded-md border border-info/30 bg-info/8 px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-info" />
            <span>
              Each employee must have an Employee ID set on their user record (Users → edit → Employee ID). The Employee ID is not a password, so admin
              approval of every self-enrolled device is what secures the flow.
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Employee ID self-registration</CardTitle>
          <CardDescription>
            Let new employees register an Employee ID from a fixed range themselves. On their first visit to the install page they enter their name and
            work email. Their device still waits for IT approval, so check those details before approving.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5">
            <div className="grid gap-0.5">
              <Label htmlFor="reg-on">Allow self-registration</Label>
              <span className="text-xs text-muted-foreground">IDs outside the range still need a user created by IT.</span>
            </div>
            <Switch id="reg-on" checked={d.regOn} onCheckedChange={(v) => set("regOn", v)} />
          </div>
          {d.regOn && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Prefix" htmlFor="reg-prefix">
                <Input id="reg-prefix" value={d.regPrefix} onChange={(e) => set("regPrefix", e.target.value)} placeholder="WDC" maxLength={16} />
              </Field>
              <Field label="First number" htmlFor="reg-from">
                <Input id="reg-from" inputMode="numeric" value={d.regFrom} onChange={(e) => set("regFrom", e.target.value)} placeholder="101" />
              </Field>
              <Field label="Last number" htmlFor="reg-to">
                <Input id="reg-to" inputMode="numeric" value={d.regTo} onChange={(e) => set("regTo", e.target.value)} placeholder="250" />
              </Field>
            </div>
          )}
          {d.regOn && reg.error && <p className="text-xs text-destructive">{reg.error}</p>}
          {d.regOn && reg.range && (
            <p className="text-xs text-muted-foreground">
              Allowed: <span className="font-mono">{reg.range.prefix}{reg.range.from}</span> to <span className="font-mono">{reg.range.prefix}{reg.range.to}</span> (
              {reg.range.to - reg.range.from + 1} IDs).
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Links</CardTitle>
          <CardDescription>Share the install link with employees. The MSI is the same for everyone.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Employee install link</Label>
            <div className="flex items-stretch gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-muted/50 px-2.5 py-2 font-mono text-xs">{server.installUrl}</code>
              <CopyButton value={server.installUrl} label="Copy link" className="self-start" />
              <Button variant="outline" size="icon-sm" asChild className="self-start" aria-label="Open install page">
                <a href={server.installUrl} target="_blank" rel="noreferrer">
                  <ExternalLink />
                </a>
              </Button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Agent download (MSI)</Label>
            <div className="flex items-stretch gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-muted/50 px-2.5 py-2 font-mono text-xs">{server.agentDownloadUrl}</code>
              <CopyButton value={server.agentDownloadUrl} label="Copy link" className="self-start" />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1 text-xs">
            <span className="text-muted-foreground">Configuration status:</span>
            {server.configured ? <Badge tone="success">Enabled</Badge> : <Badge tone="medium">Disabled</Badge>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pending self-enrolled devices</CardTitle>
          <CardDescription>Devices enrolled through the install link land here awaiting approval, bound to the employee who signed in.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" size="sm" asChild>
            <Link href="/enrollment">
              Review pending devices <ExternalLink />
            </Link>
          </Button>
        </CardContent>
      </Card>

      <div
        className={cn(
          "sticky bottom-3 z-10 flex flex-col gap-2 rounded-lg border bg-popover p-3 shadow-lg transition-opacity sm:flex-row sm:items-center",
          !dirty && "pointer-events-none opacity-0",
        )}
        aria-hidden={!dirty}
      >
        <p className="flex-1 text-sm">You have unsaved changes</p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setDraft(toDraft(server))} disabled={save.isPending}>
            Discard
          </Button>
          <Button size="sm" onClick={onSave} loading={save.isPending} disabled={!dirty || (d.regOn && !!reg.error)}>
            {!save.isPending && <Save />} Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}
