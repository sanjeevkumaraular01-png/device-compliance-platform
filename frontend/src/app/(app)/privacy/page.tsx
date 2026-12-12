"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, FileSignature, Inbox, Scale, ShieldAlert, UserRoundCheck } from "lucide-react";
import { PageHeader } from "@/components/common/page-header";
import { TableSkeleton, Forbidden } from "@/components/common/states";
import { SummaryTile } from "@/components/common/summary-tile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { api } from "@/lib/api";
import type { PrivacySummary } from "@/types/api";
import { RequestsTab } from "@/components/privacy/requests-tab";
import { BreachesTab } from "@/components/privacy/breaches-tab";
import { SettingsTab } from "@/components/privacy/settings-tab";

const TABS = ["requests", "breaches", "settings"] as const;
type Tab = (typeof TABS)[number];

export default function PrivacyPage() {
  const { can } = useAuth();
  return (
    <>
      <PageHeader
        title="Privacy (DPDP)"
        icon={Scale}
        description="Digital Personal Data Protection Act, 2023: employee data requests, the breach register, the Grievance Officer and retention."
      />
      {can("privacy:manage") ? (
        <React.Suspense fallback={<TableSkeleton rows={6} />}>
          <Summary />
          <PrivacyTabs />
        </React.Suspense>
      ) : (
        <Forbidden message="You need the privacy:manage permission." />
      )}
    </>
  );
}

function Summary() {
  const q = useQuery({
    queryKey: ["privacy", "summary"],
    queryFn: ({ signal }) => api.get<PrivacySummary>("/privacy/summary", undefined, { signal }),
  });
  const s = q.data;
  const consentGap = s ? s.consent.activeUsers - s.consent.signedCurrent : undefined;
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <SummaryTile icon={Inbox} label="Open requests" value={s?.requests.open} hint={s ? `${s.requests.closedLast30Days} closed in 30 days` : undefined} />
      <SummaryTile icon={AlarmClock} label="Past due" value={s?.requests.overdue} warn={!!s?.requests.overdue} hint="Reply deadline passed" />
      <SummaryTile icon={ShieldAlert} label="Open breaches" value={s?.breaches.open} warn={!!s?.breaches.boardNotNotified} hint={s?.breaches.boardNotNotified ? `${s.breaches.boardNotNotified} not yet reported to the Board` : "All reported"} />
      <SummaryTile
        icon={FileSignature}
        label="Notice signed"
        value={s?.consent.signedCurrent}
        warn={!!consentGap && consentGap > 0}
        hint={s ? (s.consent.noticeVersion ? `of ${s.consent.activeUsers} active users, version ${s.consent.noticeVersion}` : "No notice published") : undefined}
      />
      <Link href="?tab=settings" className="rounded-xl focus-visible:outline-2">
        <SummaryTile
          icon={UserRoundCheck}
          label="Grievance Officer"
          value={undefined}
          warn={s ? !s.grievanceOfficerSet : false}
          hint={s ? (s.grievanceOfficerSet ? "Published to employees" : "Not set — add in Settings") : undefined}
        />
      </Link>
    </div>
  );
}

function PrivacyTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? "") ? (raw as Tab) : "requests";
  const setTab = (t: string) => router.replace(`${pathname}?tab=${t}`, { scroll: false });
  return (
    <Tabs value={tab} onValueChange={setTab} className="min-w-0">
      <TabsList aria-label="Privacy sections">
        <TabsTrigger value="requests">Requests</TabsTrigger>
        <TabsTrigger value="breaches">Breach register</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>
      <TabsContent value="requests">
        <RequestsTab />
      </TabsContent>
      <TabsContent value="breaches">
        <BreachesTab />
      </TabsContent>
      <TabsContent value="settings">
        <SettingsTab />
      </TabsContent>
    </Tabs>
  );
}
