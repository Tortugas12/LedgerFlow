import { isRealIsoDate } from "@/lib/dates";

export interface ParsedTransaction {
  txDate: string; // YYYY-MM-DD
  merchant: string;
  description: string;
  category: string;
  amount: number; // positive = outflow/spend, negative = inflow/income
  accountName: string;
  externalId?: string;
}

/** How a CSV writes money going out. "auto" decides from the file itself. */
export type SpendingSign = "auto" | "positive" | "negative";

export interface CsvResult {
  items: ParsedTransaction[];
  skippedRows: number;
  /** True when negative amounts were read as spending. */
  flippedSigns: boolean;
}

const MAX_AMOUNT = 100_000_000;

/** Splits delimited text into rows, honouring quotes that contain delimiters or line breaks. */
function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else inQuotes = false;
    } else if (ch === '"' && cell.trim() === "") {
      inQuotes = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") endRow();
    else if (ch !== "\r") cell += ch;
  }
  endRow();
  return rows;
}

function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  let iso: string | null = null;
  const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
  const mdy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?!\d)/);
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ymd) iso = `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  else if (mdy) {
    const year = mdy[3].length === 2 ? `20${mdy[3]}` : mdy[3];
    iso = `${year}-${mdy[1].padStart(2, "0")}-${mdy[2].padStart(2, "0")}`;
  } else if (compact) iso = `${compact[1]}-${compact[2]}-${compact[3]}`;
  return iso && isRealIsoDate(iso) ? iso : null;
}

/** Reads "$1,234.50", "-5" and accounting-style "(12.34)". Returns null when it is not a number. */
function parseAmount(raw: string): number | null {
  const s = raw.replace(/[$,\s]/g, "");
  if (s === "") return null;
  const wrapped = s.match(/^\((.+)\)$/);
  const value = wrapped ? -Number(wrapped[1]) : Number(s);
  return Number.isFinite(value) && Math.abs(value) <= MAX_AMOUNT ? Number(value.toFixed(2)) : null;
}

const CATEGORY_RULES: Array<[RegExp, string]> = [
  [/\b(grocery|groceries|kroger|meijer|aldi|walmart|trader joe'?s?|whole foods|costco|publix|safeway)\b/, "Groceries"],
  [/\b(netflix|spotify|hulu|disney ?plus|disney\+|youtube|hbo ?max|prime video)|apple\.com\/bill/, "Subscriptions"],
  [
    /\b(electric|gas co|water|internet|comcast|xfinity|spectrum|at&t|verizon|t-mobile|utility|utilities)\b/,
    "Utilities",
  ],
  [/\b(shell|bp|exxon|exxonmobil|marathon|speedway|sunoco|chevron|gas|fuel)\b/, "Auto & Fuel"],
  [/\b(restaurant|cafe|coffee|starbucks|mcdonald'?s?|chipotle|panera|pizza|doordash|uber eats)\b/, "Dining"],
  [/\b(pharmacy|cvs|walgreens|doctor|dental|clinic|hospital)\b/, "Healthcare"],
  [/\b(amazon|target|best buy|home depot|lowe'?s)\b/, "Shopping"],
  [/\b(payroll|direct dep|direct deposit|salary|employer)\b/, "Income"],
];

export function inferCategory(merchant: string): string {
  const m = merchant.toLowerCase();
  return CATEGORY_RULES.find(([pattern]) => pattern.test(m))?.[1] ?? "Uncategorized";
}

/** Undoes the apostrophe our CSV export adds to stop spreadsheets running cells as formulas. */
const unguard = (cell: string) => cell.replace(/^'(?=[=+\-@])/, "");

export function parseCsv(content: string, spendingSign: SpendingSign = "auto"): CsvResult {
  const text = content.replace(/^\uFEFF/, "");
  const firstLine = text.trimStart().split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes("\t") ? "\t" : !firstLine.includes(",") && firstLine.includes(";") ? ";" : ",";
  const [header, ...rows] = parseDelimited(text, delimiter);
  const empty = { items: [], skippedRows: rows.length, flippedSigns: false };
  if (!header || rows.length === 0) return empty;

  const headers = header.map((h) => h.toLowerCase());
  const find = (...patterns: RegExp[]) => {
    for (const p of patterns) {
      const i = headers.findIndex((h) => p.test(h));
      if (i >= 0) return i;
    }
    return -1;
  };
  const dateIdx = find(/date/);
  const merchantIdx = find(/merchant|payee/, /description/, /^name$/, /name(?<!account name)$/);
  const descIdx = find(/memo|note/, /description/);
  const catIdx = find(/category/);
  const acctIdx = find(/account/);
  const amtIdx = find(/^amount$/, /amount(?<!debit amount|credit amount)/, /total/);
  const debitIdx = find(/debit|withdrawal|money out/);
  const creditIdx = find(/credit|deposit|money in/);
  const typeIdx = find(/type/);
  const splitColumns = amtIdx < 0 && debitIdx >= 0 && creditIdx >= 0;
  if (dateIdx < 0 || (amtIdx < 0 && !splitColumns)) return empty;

  const items: ParsedTransaction[] = [];
  const types: string[] = [];
  for (const cols of rows) {
    const txDate = normalizeDate(cols[dateIdx] ?? "");
    let amount: number | null;
    if (splitColumns) {
      const out = parseAmount(cols[debitIdx] ?? "");
      const inn = parseAmount(cols[creditIdx] ?? "");
      amount = out === null && inn === null ? null : Number((Math.abs(out ?? 0) - Math.abs(inn ?? 0)).toFixed(2));
    } else amount = parseAmount(cols[amtIdx] ?? "");
    if (!txDate || amount === null) continue;

    const merchant = unguard(cols[merchantIdx >= 0 ? merchantIdx : 1] ?? "").slice(0, 120) || "Unknown";
    items.push({
      txDate,
      merchant,
      description: descIdx >= 0 && descIdx !== merchantIdx ? unguard(cols[descIdx] ?? "").slice(0, 200) : "",
      category: (catIdx >= 0 ? unguard(cols[catIdx] ?? "").slice(0, 60) : "") || inferCategory(merchant),
      amount,
      accountName: (acctIdx >= 0 ? unguard(cols[acctIdx] ?? "").slice(0, 60) : "") || "Checking",
    });
    types.push(typeIdx >= 0 ? (cols[typeIdx] ?? "").toLowerCase() : "");
  }

  let flippedSigns = false;
  if (!splitColumns) {
    const negatives = items.filter((t) => t.amount < 0).length;
    const isCredit = (type: string) => /\bcredit\b/.test(type);
    const typed = negatives === 0 && types.some(isCredit) && types.some((t) => /\bdebit\b/.test(t));
    if (typed && spendingSign === "auto") {
      items.forEach((t, i) => {
        if (isCredit(types[i])) t.amount = -t.amount;
      });
    } else {
      // Most statements hold more purchases than deposits, so the commoner sign is spending.
      // Our own export has a Source column and always writes spending as positive.
      const ownExport = headers.includes("source") && headers.includes("merchant");
      flippedSigns =
        spendingSign === "negative" || (spendingSign === "auto" && !ownExport && negatives > items.length / 2);
      if (flippedSigns) for (const t of items) t.amount = t.amount === 0 ? 0 : -t.amount;
    }
  }
  return { items, skippedRows: rows.length - items.length, flippedSigns };
}

export function parseCsvTransactions(content: string): ParsedTransaction[] {
  return parseCsv(content).items;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decodeEntities = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: string) => ENTITIES[name]);

export function parseOfxTransactions(content: string): ParsedTransaction[] {
  const out: ParsedTransaction[] = [];
  for (const rawBlock of content.split(/<STMTTRN>/i).slice(1)) {
    const block = rawBlock.split(/<\/STMTTRN>/i)[0] ?? rawBlock;
    const getTag = (tag: string): string => {
      const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, "i"));
      return m ? decodeEntities(m[1].trim()) : "";
    };
    const txDate = normalizeDate(getTag("DTPOSTED"));
    const amount = parseAmount(getTag("TRNAMT"));
    if (!txDate || amount === null) continue;

    const merchant = (getTag("NAME") || getTag("MEMO") || "Unknown").slice(0, 120);
    out.push({
      txDate,
      merchant,
      description: getTag("MEMO").slice(0, 200),
      category: inferCategory(merchant),
      // OFX uses negative for debits/outflows; invert to our positive = outflow convention
      amount: amount === 0 ? 0 : -amount,
      accountName: "Checking",
      externalId: getTag("FITID") || undefined,
    });
  }
  return out;
}

export interface RecurringCharge {
  merchant: string;
  occurrences: number;
  avgAmount: number;
  lastDate: string;
  category: string;
}

// Billing rhythms in days: weekly, every two weeks, monthly, quarterly, yearly.
const RHYTHMS: Array<[min: number, max: number, minCharges: number]> = [
  [6, 8, 4],
  [13, 15, 3],
  [26, 35, 2],
  [85, 97, 2],
  [355, 375, 2],
];

/** True when charges arrive on a steady billing rhythm, not just whenever someone shops. */
function hasBillingRhythm(sortedDates: string[]): boolean {
  const days = sortedDates.map((d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000);
  const gaps = days.slice(1).map((d, i) => d - days[i]);
  if (gaps.length === 0) return false;
  return RHYTHMS.some(
    ([min, max, minCharges]) =>
      sortedDates.length >= minCharges && gaps.filter((g) => g >= min && g <= max).length >= gaps.length * 0.7
  );
}

export function detectRecurringCharges(
  txs: Array<{ merchant: string; amount: number; txDate: string; category: string }>
): RecurringCharge[] {
  const groups = new Map<string, { merchant: string; amounts: number[]; dates: Set<string>; category: string }>();
  for (const tx of txs) {
    if (tx.amount <= 0) continue; // outflows only
    const key = tx.merchant
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "")
      .slice(0, 20);
    if (!key) continue;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { merchant: tx.merchant, amounts: [], dates: new Set(), category: tx.category }));
    g.amounts.push(tx.amount);
    g.dates.add(tx.txDate);
  }

  const out: RecurringCharge[] = [];
  for (const g of groups.values()) {
    if (g.dates.size < 2) continue;
    const avg = g.amounts.reduce((s, a) => s + a, 0) / g.amounts.length;
    const spread = g.amounts.reduce((a, b) => Math.max(a, b)) - g.amounts.reduce((a, b) => Math.min(a, b));
    const dates = [...g.dates].sort();
    if (spread <= Math.max(5, avg * 0.2) && hasBillingRhythm(dates)) {
      out.push({
        merchant: g.merchant,
        occurrences: g.amounts.length,
        avgAmount: Number(avg.toFixed(2)),
        lastDate: dates[dates.length - 1],
        category: g.category,
      });
    }
  }
  return out.sort((a, b) => b.avgAmount - a.avgAmount);
}
