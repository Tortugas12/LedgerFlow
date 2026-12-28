import { describe, it, expect } from "vitest";
import { encryptSecret, decryptSecret, maskSecret } from "@/lib/crypto";
import { hashPassword, verifyPassword, signSessionToken, verifySessionToken } from "@/lib/auth";
import { createInMemoryDb } from "@/db";
import { users, userSettings, debts, bankAccounts, timesheetDays, timesheetPeriods } from "@/db/schema";
import { buildHouseholdFinancials } from "@/lib/household";

describe("security, encryption, and privacy isolation", () => {
  it("encrypts and decrypts SimpleFIN tokens with AES-256-GCM and rejects tampering", () => {
    const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const token = "https://user:secret@bridge.simplefin.org/simplefin";

    const encrypted = encryptSecret(token, key);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain("secret");

    const decrypted = decryptSecret(encrypted, key);
    expect(decrypted).toBe(token);
    expect(maskSecret(token)).toBe("••••efin");

    // Tamper with ciphertext
    const parts = encrypted.split(":");
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:AAAA${parts[3].slice(4)}`;
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it("hashes passwords with salted scrypt and enforces HMAC session scope isolation", () => {
    const hash1 = hashPassword("StrongPassword!2026");
    const hash2 = hashPassword("StrongPassword!2026");
    expect(hash1).not.toBe(hash2); // random salt per hash
    expect(verifyPassword("StrongPassword!2026", hash1)).toBe(true);
    expect(verifyPassword("WrongPassword!2026", hash1)).toBe(false);

    const userTok = signSessionToken("usr_123", "user");
    const adminTok = signSessionToken("blind-admin", "admin");

    expect(verifySessionToken(userTok, "user")?.sub).toBe("usr_123");
    expect(verifySessionToken(userTok, "admin")).toBeNull(); // user cookie cannot act as admin
    expect(verifySessionToken(adminTok, "admin")?.sub).toBe("blind-admin");
    expect(verifySessionToken(adminTok, "user")).toBeNull(); // admin cookie cannot read user data
  });

  it("strictly excludes timesheets, private pay rates, and SimpleFIN tokens from Household Financials", () => {
    const { db } = createInMemoryDb();
    const now = new Date().toISOString();

    db.insert(users)
      .values({
        id: "usr_a",
        username: "alice",
        displayName: "Alice",
        passwordHash: hashPassword("AlicePass!2026"),
        isActive: true,
        isHouseholdMember: true,
        theme: "financial",
        themeMode: "dark",
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(userSettings)
      .values({
        userId: "usr_a",
        hourlyRate: 48.75,
        simplefinTokenEnc: "v1:secret-encrypted-blob",
        shareInHousehold: true,
        cashBuffer: 1500,
        updatedAt: now,
      })
      .run();

    db.insert(bankAccounts)
      .values({
        id: "acct_1",
        userId: "usr_a",
        name: "Checking",
        accountType: "checking",
        balance: 3000,
        updatedAt: now,
      })
      .run();

    db.insert(debts)
      .values({
        id: "debt_1",
        userId: "usr_a",
        name: "Card A",
        originalBalance: 2000,
        currentBalance: 1000,
        minPayment: 50,
        apr: 18,
        dueDay: 15,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(timesheetPeriods)
      .values({
        id: "tp_1",
        userId: "usr_a",
        periodKey: "2026-1",
        periodEndYear: 2026,
        periodNumber: 1,
        startDate: "2026-01-01",
        endDate: "2026-01-14",
        payDate: "2026-01-19",
        payDateYear: 2026,
        note: "CONFIDENTIAL_PAYSTUB_NOTE",
        updatedAt: now,
      })
      .run();

    db.insert(timesheetDays)
      .values({
        id: "td_1",
        userId: "usr_a",
        periodKey: "2026-1",
        workDate: "2026-01-02",
        regHrs: 8,
        note: "PRIVATE_SHIFT_NOTE",
        updatedAt: now,
      })
      .run();

    const household = buildHouseholdFinancials(db as unknown as Parameters<typeof buildHouseholdFinancials>[0]);
    const serialized = JSON.stringify(household);

    expect(household.totalDebt).toBe(1000);
    expect(household.netCashAvailable).toBe(3000);
    expect(serialized).not.toContain("CONFIDENTIAL_PAYSTUB_NOTE");
    expect(serialized).not.toContain("PRIVATE_SHIFT_NOTE");
    expect(serialized).not.toContain("48.75");
    expect(serialized).not.toContain("secret-encrypted-blob");
    expect(serialized).not.toContain("timesheet");
    expect(serialized).not.toContain("hourlyRate");
  });
});
