"use client";

import * as React from "react";
import { KeyRound, Mail } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CopyButton } from "@/components/common/misc";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { User } from "@/types/api";

interface PasswordLinkResult {
  url: string;
  expiresAt: string;
  emailed: boolean;
  purpose: "reset" | "set";
  email: string;
}

/** Issues a one-time set-password link. The link is shown once and is never stored in clear. */
export function PasswordLinkDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [result, setResult] = React.useState<PasswordLinkResult | null>(null);
  React.useEffect(() => setResult(null), [user]);

  const issue = useApiMutation((sendEmail: boolean) => api.post<PasswordLinkResult>(`/users/${user!.id}/password-link`, { sendEmail }), {
    success: (r) => (r?.emailed ? `Link e-mailed to ${r.email}` : "Link created"),
    onSuccess: (r) => setResult(r),
  });

  if (!user) return null;
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" /> Password link for {user.displayName}
          </DialogTitle>
          <DialogDescription>
            {user.displayName} opens the link and chooses their own password, so nobody else knows it. The link works once and expires in 24 hours. A new link
            cancels any earlier one.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <DialogFooter className="gap-2 sm:justify-start">
            <Button onClick={() => issue.mutate(false)} disabled={issue.isPending}>
              <KeyRound /> Create link
            </Button>
            <Button variant="outline" onClick={() => issue.mutate(true)} disabled={issue.isPending}>
              <Mail /> Create and e-mail to {user.email}
            </Button>
          </DialogFooter>
        ) : (
          <div className="grid gap-3">
            <div className="flex gap-2">
              <Input readOnly value={result.url} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Password link" />
              <CopyButton value={result.url} label="Copy link" size="sm" />
            </div>
            <p className="text-xs text-muted-foreground">
              {result.emailed ? `Also e-mailed to ${result.email}. ` : ""}
              Valid until {formatDateTime(result.expiresAt)}. Send it only to {user.displayName} (WhatsApp, Teams or in person). Anyone with the link can set
              this account’s password until it is used. It is shown only now.
            </p>
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
