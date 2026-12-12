"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileLock2, Mail, Phone, Send, UserRoundCheck } from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { QueryBoundary, CardSkeleton, EmptyState } from "@/components/common/states";
import { Field } from "@/components/common/misc";
import { useConfirm } from "@/components/common/confirm-dialog";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatNumber } from "@/lib/format";
import { toast } from "sonner";
import { WORKFORCE_ENABLED } from "@/lib/features";
import type { MyPrivacy, PrivacyRequest, PrivacyRequestType } from "@/types/api";
import { REQUEST_STATUS, REQUEST_TYPES, REQUEST_TYPE_LABEL, isOpenRequest, saveJson } from "@/components/privacy/privacy-meta";

export default function MyPrivacyPage() {
  const q = useQuery({
    queryKey: ["privacy", "me"],
    queryFn: ({ signal }) => api.get<MyPrivacy>("/privacy/me", undefined, { signal }),
  });

  return (
    <>
      <PageHeader
        title="My Privacy"
        icon={FileLock2}
        description="What personal data the company holds about you, why, and how to use your rights under India's Digital Personal Data Protection Act, 2023."
      />
      <QueryBoundary query={q} loading={<CardSkeleton className="h-64" />}>
        {(d) => (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="grid min-w-0 gap-4">
              <WhatWeHold data={d} />
              <MyRequests requests={d.requests} />
            </div>
            <div className="grid content-start gap-4">
              <NewRequest responseDays={d.responseDays} />
              <GrievanceOfficer officer={d.grievanceOfficer} />
            </div>
          </div>
        )}
      </QueryBoundary>
    </>
  );
}

function WhatWeHold({ data }: { data: MyPrivacy }) {
  const [busy, setBusy] = React.useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const copy = await api.get<unknown>("/privacy/me/export");
      saveJson(copy, `my-personal-data-${new Date().toISOString().slice(0, 10)}.json`);
    } catch (e) {
      toast.error("Download failed", { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const c = data.counts;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Data we hold about you</CardTitle>
          <CardDescription>
            {formatNumber(c.devices)} laptop(s) · {formatNumber(c.signIns)} sign-ins · {formatNumber(c.usbRequests)} USB request(s) · {formatNumber(c.acknowledgements)} signed notice(s)
          </CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={download} disabled={busy}>
          <Download /> {busy ? "Preparing…" : "Download my data"}
        </Button>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>From</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.inventory.map((i) => (
              <TableRow key={i.category}>
                <TableCell className="font-medium">{i.category}</TableCell>
                <TableCell className="min-w-56 whitespace-normal text-muted-foreground">{i.items}</TableCell>
                <TableCell className="min-w-40 whitespace-normal">{i.purpose}</TableCell>
                <TableCell className="whitespace-normal text-muted-foreground">{i.source}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-3 text-xs text-muted-foreground">
          {/* Only true while the Workforce feature set is off (the default). */}
          {!WORKFORCE_ENABLED && "SecureEndpoint does not record your screen, keystrokes, browsing history or the content of your files. "}
          {retentionLine(data.retention)}
        </p>
      </CardContent>
    </Card>
  );
}

function retentionLine(r: MyPrivacy["retention"]) {
  const parts: string[] = [];
  if (r.loginHistoryDays) parts.push(`sign-in history is deleted after ${r.loginHistoryDays} days`);
  if (r.usbEventDays) parts.push(`USB records after ${r.usbEventDays} days`);
  return parts.length ? `Retention: ${parts.join(", ")}.` : "";
}

function NewRequest({ responseDays }: { responseDays: number }) {
  const [type, setType] = React.useState<PrivacyRequestType>("ACCESS");
  const [details, setDetails] = React.useState("");
  const hint = REQUEST_TYPES.find((t) => t.value === type)?.hint;
  const create = useApiMutation((v: { type: PrivacyRequestType; details: string }) => api.post<PrivacyRequest>("/privacy/requests", v), {
    success: `Request sent. You will get a reply within ${responseDays} days.`,
    invalidate: [["privacy"]],
    onSuccess: () => setDetails(""),
  });
  const tooShort = details.trim().length < 5;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Make a request</CardTitle>
        <CardDescription>The privacy team must reply within {responseDays} days.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Field label="I want to" htmlFor="pr-type" hint={hint}>
          <Select value={type} onValueChange={(v) => setType(v as PrivacyRequestType)}>
            <SelectTrigger id="pr-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REQUEST_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Details" htmlFor="pr-details" required>
          <Textarea
            id="pr-details"
            rows={4}
            maxLength={4000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={type === "CORRECTION" ? "Which detail is wrong, and what should it be?" : "Describe your request"}
          />
        </Field>
        <Button onClick={() => create.mutate({ type, details: details.trim() })} disabled={tooShort || create.isPending}>
          <Send /> {create.isPending ? "Sending…" : "Send request"}
        </Button>
      </CardContent>
    </Card>
  );
}

function MyRequests({ requests }: { requests: PrivacyRequest[] }) {
  const confirm = useConfirm();
  const cancel = useApiMutation((id: string) => api.post(`/privacy/requests/${id}/cancel`), { success: "Request cancelled", invalidate: [["privacy"]] });
  return (
    <Card>
      <CardHeader>
        <CardTitle>My requests</CardTitle>
      </CardHeader>
      <CardContent>
        {requests.length === 0 ? (
          <EmptyState compact title="No requests yet" description="Requests you make appear here with the reply from the privacy team." />
        ) : (
          <ul className="grid gap-3">
            {requests.map((r) => {
              const s = REQUEST_STATUS[r.status];
              const overdue = isOpenRequest(r.status) && new Date(r.dueAt) < new Date();
              return (
                <li key={r.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{REQUEST_TYPE_LABEL[r.type]}</span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                    {overdue && <Badge tone="critical">Past due</Badge>}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {formatDate(r.createdAt)} · {isOpenRequest(r.status) ? `reply due ${formatDate(r.dueAt)}` : `closed ${formatDate(r.closedAt)}`}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{r.details}</p>
                  {r.response && (
                    <div className="mt-2 rounded-md bg-muted/60 p-2 text-sm">
                      <div className="text-xs font-medium text-muted-foreground">Reply{r.handledBy ? ` from ${r.handledBy.displayName}` : ""}</div>
                      <p className="whitespace-pre-wrap">{r.response}</p>
                    </div>
                  )}
                  {r.status === "OPEN" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="mt-1"
                      onClick={async () => {
                        if (await confirm({ title: "Cancel this request?", confirmLabel: "Cancel request" })) cancel.mutate(r.id);
                      }}
                    >
                      Cancel request
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function GrievanceOfficer({ officer }: { officer: MyPrivacy["grievanceOfficer"] }) {
  const set = officer.name || officer.email;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserRoundCheck className="size-4 text-primary" /> Grievance Officer
        </CardTitle>
        <CardDescription>Contact for any question or complaint about your personal data.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-1.5 text-sm">
        {set ? (
          <>
            <div className="font-medium">{officer.name}</div>
            {officer.email && (
              <a className="flex items-center gap-2 text-primary hover:underline" href={`mailto:${officer.email}`}>
                <Mail className="size-4" /> {officer.email}
              </a>
            )}
            {officer.phone && (
              <span className="flex items-center gap-2 text-muted-foreground">
                <Phone className="size-4" /> {officer.phone}
              </span>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">Not published yet. Use “Raise a grievance” above.</p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          If you are not satisfied with the reply, you may complain to the Data Protection Board of India.
        </p>
      </CardContent>
    </Card>
  );
}
