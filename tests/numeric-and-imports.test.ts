import { describe, it, expect } from "vitest";
import {
  formatNumericInputValue,
  parseNumericInput,
  sanitizeDecimalDraft,
  sanitizeIntegerDraft,
} from "@/lib/numeric";
import {
  parseCsvTransactions,
  parseOfxTransactions,
  detectRecurringCharges,
} from "@/lib/imports";

describe("numeric input helpers (sticky zero fix)", () => {
  it("renders zero as empty string so muted placeholder shows instead of sticky 0", () => {
    expect(formatNumericInputValue(0)).toBe("");
    expect(formatNumericInputValue(null)).toBe("");
    expect(formatNumericInputValue(undefined)).toBe("");
    expect(formatNumericInputValue(8)).toBe("8");
    expect(formatNumericInputValue(12.5)).toBe("12.5");
  });

  it("prevents '8 -> 80' by stripping leading zeros when typing into decimal or integer fields", () => {
    expect(sanitizeDecimalDraft("08")).toBe("8");
    expect(sanitizeDecimalDraft("0.5")).toBe("0.5");
    expect(sanitizeDecimalDraft("12.3.4")).toBe("12.34");
    expect(sanitizeIntegerDraft("05")).toBe("5");
    expect(sanitizeIntegerDraft("0")).toBe("");
    expect(parseNumericInput("$1,250.50")).toBe(1250.5);
    expect(parseNumericInput("")).toBe(0);
  });
});

describe("CSV/OFX import & recurring charge detector", () => {
  it("parses CSV and TSV exports", () => {
    const csv = "Date,Merchant,Amount,Category\n2026-12-01,Kroger,120.45,Groceries\n2026-12-05,Netflix,15.49,";
    const rows = parseCsvTransactions(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].amount).toBe(120.45);
    expect(rows[1].category).toBe("Subscriptions");
  });

  it("parses OFX STMTTRN blocks and normalizes debits to positive outflows", () => {
    const ofx = `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261207<TRNAMT>-15.49<FITID>abc123<NAME>NETFLIX</STMTTRN>`;
    const rows = parseOfxTransactions(ofx);
    expect(rows).toHaveLength(1);
    expect(rows[0].txDate).toBe("2026-12-07");
    expect(rows[0].amount).toBe(15.49);
    expect(rows[0].externalId).toBe("abc123");
  });

  it("detects recurring charges across months", () => {
    const rec = detectRecurringCharges([
      { merchant: "Netflix", amount: 15.49, txDate: "2026-11-07", category: "Subscriptions" },
      { merchant: "Netflix", amount: 15.49, txDate: "2026-12-07", category: "Subscriptions" },
      { merchant: "Coffee Shop", amount: 5.5, txDate: "2026-12-10", category: "Dining" },
    ]);
    expect(rec).toHaveLength(1);
    expect(rec[0].merchant).toBe("Netflix");
    expect(rec[0].occurrences).toBe(2);
  });
});
