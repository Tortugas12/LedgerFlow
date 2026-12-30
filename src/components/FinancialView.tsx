"use client";

import React, { useState } from "react";
import { FinancialSummaryTab } from "@/components/FinancialSummaryTab";
import { SnowballTab } from "@/components/SnowballTab";
import { SpendTab } from "@/components/SpendTab";
import { Segmented } from "@/components/ui";

export function FinancialView() {
  const [subTab, setSubTab] = useState<"summary" | "spend" | "snowball">("summary");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-text">Financial</h1>
          <p className="text-xs text-text-muted">Private debts, spending, bank sync, and snowball payoff planning.</p>
        </div>
        <Segmented
          label="Financial view"
          value={subTab}
          onChange={setSubTab}
          options={[
            { id: "summary", label: "summary" },
            { id: "spend", label: "spend" },
            { id: "snowball", label: "snowball" },
          ]}
        />
      </div>

      {subTab === "summary" && <FinancialSummaryTab />}
      {subTab === "spend" && <SpendTab />}
      {subTab === "snowball" && <SnowballTab />}
    </div>
  );
}
