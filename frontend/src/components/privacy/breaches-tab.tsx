"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, ShieldAlert } from "lucide-react";
import { QueryBoundary, EmptyState } from "@/components/common/states";
import { Field } from "@/components/common/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { BreachStatus, DataBreach } from "@/types/api";
import { BOARD_NOTICE, BREACH_DATA_CATEGORIES, BREACH_STATUS, toLocalInput } from "./privacy-meta";

export function BreachesTab() {
  const [editing, setEditing] = React.useState<DataBreach | "new" | null>(null);
  const q = useQuery({
    queryKey: ["privacy", "breaches"],
    queryFn: ({ signal }) => api.get<DataBreach[]>("/privacy/breaches", undefined, { signal }),
  });

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Record every personal data breach (lost laptop, leaked file, account takeover…). Under the DPDP Rules the Data Protection Board and the affected
          employees must be told without delay; the Board report is due within <b>72 hours</b> of finding out.
        </p>
        <Button onClick={() => setEditing("new")}>
          <Plus /> Record a breach
        </Button>
      </div>
      <QueryBoundary
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState icon={ShieldAlert} title="No breaches recorded" description="Good. When one happens, record it here straight away so the 72-hour clock is tracked." />}
      >
        {(rows) => (
          <ul className="grid gap-3">
            {rows.map((b) => {
              const s = BREACH_STATUS[b.status];
              const n = BOARD_NOTICE[b.boardNotice];
              return (
                <li key={b.id} className="rounded-lg border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{b.title}</span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                    <Badge tone={n.tone}>{n.label}</Badge>
                    {b.principalsNotifiedAt ? <Badge tone="success">Employees informed</Badge> : <Badge tone="medium">Employees not yet informed</Badge>}
                    <Button size="sm" variant="outline" className="ml-auto" onClick={() => setEditing(b)}>
                      Update
                    </Button>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{b.description}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Found {formatDateTime(b.discoveredAt)}</span>
                    {!b.boardNotifiedAt && <span className={b.boardNotice === "OVERDUE" ? "font-medium text-sev-critical" : ""}>Board report due {formatDateTime(b.boardDeadline)}</span>}
                    {b.boardNotifiedAt && <span>Board informed {formatDateTime(b.boardNotifiedAt)}</span>}
                    {b.affectedCount != null && <span>{b.affectedCount} people affected</span>}
                    {b.dataCategories.length > 0 && <span>Data: {b.dataCategories.join(", ")}</span>}
                    {b.reportedBy && <span>Recorded by {b.reportedBy.displayName}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </QueryBoundary>
      {editing && <BreachDialog breach={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BreachDialog({ breach, onClose }: { breach: DataBreach | null; onClose: () => void }) {
  const [title, setTitle] = React.useState(breach?.title ?? "");
  const [description, setDescription] = React.useState(breach?.description ?? "");
  const [discoveredAt, setDiscoveredAt] = React.useState(toLocalInput(breach?.discoveredAt ?? new Date()));
  const [occurredAt, setOccurredAt] = React.useState(toLocalInput(breach?.occurredAt));
  const [categories, setCategories] = React.useState<string[]>(breach?.dataCategories ?? []);
  const [affected, setAffected] = React.useState(breach?.affectedCount != null ? String(breach.affectedCount) : "");
  const [status, setStatus] = React.useState<BreachStatus>(breach?.status ?? "OPEN");
  const [actions, setActions] = React.useState(breach?.actionsTaken ?? "");
  const [boardAt, setBoardAt] = React.useState(toLocalInput(breach?.boardNotifiedAt));
  const [principalsAt, setPrincipalsAt] = React.useState(toLocalInput(breach?.principalsNotifiedAt));

  const save = useApiMutation(
    (body: Record<string, unknown>) => (breach ? api.patch<DataBreach>(`/privacy/breaches/${breach.id}`, body) : api.post<DataBreach>("/privacy/breaches", body)),
    { success: breach ? "Breach updated" : "Breach recorded — the 72-hour clock has started", invalidate: [["privacy"]], onSuccess: onClose },
  );

  const iso = (v: string) => (v ? new Date(v).toISOString() : undefined);
  const affectedNum = affected.trim() === "" ? undefined : Number(affected);
  const invalid = title.trim().length < 3 || description.trim().length < 10 || !discoveredAt || (affectedNum !== undefined && (!Number.isInteger(affectedNum) || affectedNum < 0));

  const submit = () => {
    const common = {
      title: title.trim(),
      description: description.trim(),
      occurredAt: iso(occurredAt),
      dataCategories: categories,
      affectedCount: affectedNum,
    };
    if (!breach) save.mutate({ ...common, discoveredAt: iso(discoveredAt) });
    else
      save.mutate({
        ...common,
        status,
        actionsTaken: actions,
        boardNotifiedAt: boardAt ? iso(boardAt) : null,
        principalsNotifiedAt: principalsAt ? iso(principalsAt) : null,
      });
  };

  const toggle = (c: string) => setCategories((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{breach ? "Update breach" : "Record a personal data breach"}</DialogTitle>
          <DialogDescription>Write down what you know now; you can add details later.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="What happened (short)" htmlFor="b-title" required>
            <Input id="b-title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Laptop stolen from a cab" />
          </Field>
          <Field label="Details" htmlFor="b-desc" required>
            <Textarea id="b-desc" rows={3} maxLength={8000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="When we found out" htmlFor="b-found" required hint={breach ? "Cannot be changed: the 72-hour clock runs from here." : undefined}>
              <Input id="b-found" type="datetime-local" value={discoveredAt} onChange={(e) => setDiscoveredAt(e.target.value)} disabled={!!breach} />
            </Field>
            <Field label="When it happened (if known)" htmlFor="b-occ">
              <Input id="b-occ" type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} />
            </Field>
          </div>
          <Field label="Personal data involved">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {BREACH_DATA_CATEGORIES.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={categories.includes(c)} onCheckedChange={() => toggle(c)} /> {c}
                </label>
              ))}
            </div>
          </Field>
          <Field label="People affected (approx.)" htmlFor="b-aff">
            <Input id="b-aff" inputMode="numeric" value={affected} onChange={(e) => setAffected(e.target.value)} className="w-40" />
          </Field>
          {breach && (
            <>
              <Field label="Status" htmlFor="b-status" hint="To close, first record when the Board was informed.">
                <Select value={status} onValueChange={(v) => setStatus(v as BreachStatus)}>
                  <SelectTrigger id="b-status" className="w-48">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(BREACH_STATUS) as BreachStatus[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {BREACH_STATUS[k].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Actions taken" htmlFor="b-act">
                <Textarea id="b-act" rows={3} maxLength={8000} value={actions} onChange={(e) => setActions(e.target.value)} placeholder="Laptop wiped remotely, password reset, police complaint filed…" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Data Protection Board informed on" htmlFor="b-board">
                  <Input id="b-board" type="datetime-local" value={boardAt} onChange={(e) => setBoardAt(e.target.value)} />
                </Field>
                <Field label="Affected employees informed on" htmlFor="b-prin">
                  <Input id="b-prin" type="datetime-local" value={principalsAt} onChange={(e) => setPrincipalsAt(e.target.value)} />
                </Field>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={invalid || save.isPending}>
            {breach ? "Save" : "Record breach"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
