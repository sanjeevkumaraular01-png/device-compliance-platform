"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Eraser, MessageSquareReply } from "lucide-react";
import { toast } from "sonner";
import { QueryBoundary, EmptyState } from "@/components/common/states";
import { Field } from "@/components/common/misc";
import { useConfirm } from "@/components/common/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useAuth } from "@/lib/auth";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { Paginated, PrivacyRequest } from "@/types/api";
import { REQUEST_STATUS, REQUEST_TYPE_LABEL, isOpenRequest, saveJson } from "./privacy-meta";

type View = "open" | "overdue" | "closed" | "all";

export function RequestsTab() {
  const [view, setView] = React.useState<View>("open");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [handling, setHandling] = React.useState<PrivacyRequest | null>(null);

  const q = useQuery({
    queryKey: ["privacy", "requests", view, search, page],
    queryFn: ({ signal }) =>
      api.get<Paginated<PrivacyRequest>>("/privacy/requests", { view, page, pageSize: 25, ...(search.trim() ? { search: search.trim() } : {}) }, { signal }),
  });

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={view}
          onValueChange={(v) => {
            setView(v as View);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-40" aria-label="Show">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="overdue">Past due</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
            <SelectItem value="all">All</SelectItem>
          </SelectContent>
        </Select>
        <Input
          className="w-64"
          placeholder="Search name, e-mail or Employee ID"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>
      <QueryBoundary
        query={q}
        isEmpty={(d) => d.data.length === 0}
        empty={<EmptyState title={view === "open" ? "No open requests" : "No requests"} description="Employees make requests from the My Privacy page." />}
      >
        {(d) => (
          <>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Request</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Received</TableHead>
                    <TableHead>Reply due</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.data.map((r) => {
                    const s = REQUEST_STATUS[r.status];
                    const overdue = isOpenRequest(r.status) && new Date(r.dueAt) < new Date();
                    return (
                      <TableRow key={r.id}>
                        <TableCell>
                          <div className="font-medium">{r.user.displayName}</div>
                          <div className="text-xs text-muted-foreground">
                            {r.user.employeeCode ?? r.user.email}
                            {!r.user.isActive && " · inactive"}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-80">
                          <div>{REQUEST_TYPE_LABEL[r.type]}</div>
                          <div className="truncate text-xs text-muted-foreground" title={r.details}>
                            {r.details}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </TableCell>
                        <TableCell>{formatDate(r.createdAt)}</TableCell>
                        <TableCell>{isOpenRequest(r.status) ? <Badge tone={overdue ? "critical" : "neutral"}>{formatDate(r.dueAt)}</Badge> : "—"}</TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant={isOpenRequest(r.status) ? "default" : "outline"} onClick={() => setHandling(r)}>
                            <MessageSquareReply /> {isOpenRequest(r.status) ? "Handle" : "View"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {d.meta.totalPages > 1 && (
              <div className="flex items-center justify-end gap-2 text-sm">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <span className="text-muted-foreground">
                  Page {d.meta.page} of {d.meta.totalPages}
                </span>
                <Button size="sm" variant="outline" disabled={page >= d.meta.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </QueryBoundary>
      <HandleDialog request={handling} onClose={() => setHandling(null)} />
    </div>
  );
}

function HandleDialog({ request, onClose }: { request: PrivacyRequest | null; onClose: () => void }) {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [response, setResponse] = React.useState("");
  const [downloading, setDownloading] = React.useState(false);
  React.useEffect(() => setResponse(request?.response ?? ""), [request]);

  const update = useApiMutation(
    (v: { status?: "IN_PROGRESS" | "COMPLETED" | "REJECTED"; response?: string }) => api.patch<PrivacyRequest>(`/privacy/requests/${request!.id}`, v),
    { success: "Request updated", invalidate: [["privacy"]], onSuccess: (r) => r && !isOpenRequest(r.status) && onClose() },
  );
  const erase = useApiMutation(
    () => api.post<{ signInsDeleted: number }>(`/privacy/users/${request!.user.id}/erase`, undefined, { params: { requestId: request!.id } }),
    { success: (r) => `Personal data erased (${r?.signInsDeleted ?? 0} sign-in records deleted)`, invalidate: [["privacy"], ["users"], ["hr"]] },
  );

  if (!request) return null;
  const open = isOpenRequest(request.status);
  const canErase = request.type === "ERASURE" && open && can(["users:write"]);

  const downloadCopy = async () => {
    setDownloading(true);
    try {
      const data = await api.get<unknown>(`/privacy/requests/${request.id}/export`);
      saveJson(data, `personal-data-${request.user.employeeCode ?? request.user.id.slice(0, 8)}.json`);
    } catch (e) {
      toast.error("Download failed", { description: errorMessage(e) });
    } finally {
      setDownloading(false);
    }
  };

  const onErase = async () => {
    const ok = await confirm({
      title: `Erase ${request.user.displayName}'s personal data?`,
      description: (
        <div className="grid gap-2 text-sm">
          <p>Name, e-mail, Employee ID, phone, designation and location are replaced, sign-in history and sessions are deleted, and the account can no longer sign in.</p>
          <p>Kept as the legal record: audit log entries and the signed notices. This cannot be undone.</p>
          <p className="text-muted-foreground">Only possible for an offboarded employee with no laptop assigned.</p>
        </div>
      ),
      confirmLabel: "Erase",
      destructive: true,
      typeToConfirm: "ERASE",
    });
    if (ok) erase.mutate();
  };

  return (
    <Dialog open={!!request} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {REQUEST_TYPE_LABEL[request.type]} · {request.user.displayName}
          </DialogTitle>
          <DialogDescription>
            Received {formatDate(request.createdAt)} · {open ? `reply due ${formatDate(request.dueAt)}` : `closed ${formatDate(request.closedAt)}`}
          </DialogDescription>
        </DialogHeader>
        <p className="whitespace-pre-wrap rounded-md bg-muted/60 p-3 text-sm">{request.details}</p>
        {(request.type === "ACCESS" || request.type === "ERASURE" || request.type === "CORRECTION") && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={downloadCopy} disabled={downloading}>
              <Download /> {downloading ? "Preparing…" : "Download data copy"}
            </Button>
            {canErase && (
              <Button size="sm" variant="destructive" onClick={onErase} disabled={erase.isPending}>
                <Eraser /> Erase personal data
              </Button>
            )}
          </div>
        )}
        {request.type === "CORRECTION" && open && <p className="text-xs text-muted-foreground">Make the correction on the Users page, then complete the request.</p>}
        <Field label="Reply to the employee" htmlFor="pr-response" hint="The employee sees this on their My Privacy page.">
          <Textarea id="pr-response" rows={4} maxLength={4000} value={response} onChange={(e) => setResponse(e.target.value)} disabled={!open} />
        </Field>
        {open && (
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="ghost" disabled={update.isPending || request.status === "IN_PROGRESS"} onClick={() => update.mutate({ status: "IN_PROGRESS", response: response || undefined })}>
              Mark in progress
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" disabled={update.isPending || response.trim().length < 10} onClick={() => update.mutate({ status: "REJECTED", response })}>
                Refuse
              </Button>
              <Button disabled={update.isPending || !response.trim()} onClick={() => update.mutate({ status: "COMPLETED", response })}>
                Complete
              </Button>
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
