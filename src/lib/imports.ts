export interface ParsedTransaction {
  txDate: string; // YYYY-MM-DD
  merchant: string;
  description: string;
  category: string;
  amount: number; // positive = outflow/spend, negative = inflow/income
  accountName: string;
  externalId?: string;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const slash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) {
    const [, m, d, y] = slash;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const ofx = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofx) {
    return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  }
  return null;
}

function inferCategory(merchant: string): string {
  const m = merchant.toLowerCase();
  if (/grocery|kroger|meijer|aldi|walmart|trader joe|whole foods|costco/.test(m)) return "Groceries";
  if (/shell|bp |exxon|marathon|speedway|sunoco|gas|fuel/.test(m)) return "Auto & Fuel";
  if (/netflix|spotify|hulu|disney|youtube|max |prime video|apple\.com\/bill/.test(m)) return "Subscriptions";
  if (/electric|gas co|water|internet|comcast|spectrum|att |verizon|t-mobile|utility/.test(m)) return "Utilities";
  if (/restaurant|cafe|coffee|starbucks|mcdonald|chipotle|panera|pizza|doordash|uber eats/.test(m)) return "Dining";
  if (/amazon|target|best buy|home depot|lowes/.test(m)) return "Shopping";
  if (/pharmacy|cvs|walgreens|doctor|dental|clinic|hospital/.test(m)) return "Healthcare";
  if (/payroll|direct dep|salary|employer/.test(m)) return "Income";
  return "Uncategorized";
}

export function parseCsvTransactions(content: string): ParsedTransaction[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const delimiter = lines[0].includes("\t") ? "\t" : ",";
  const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());

  const dateIdx = headers.findIndex((h) => /date/.test(h));
  const merchantIdx = headers.findIndex((h) => /merchant|payee|name|description/.test(h));
  const descIdx = headers.findIndex((h) => /memo|note|description/.test(h));
  const catIdx = headers.findIndex((h) => /category/.test(h));
  const amtIdx = headers.findIndex((h) => /amount|total/.test(h));
  const acctIdx = headers.findIndex((h) => /account/.test(h));

  if (dateIdx < 0 || amtIdx < 0) return [];

  const out: ParsedTransaction[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter);
    const txDate = normalizeDate(cols[dateIdx] ?? "");
    if (!txDate) continue;
    const rawAmt = (cols[amtIdx] ?? "").replace(/[$,\s]/g, "");
    const amountNum = Number(rawAmt);
    if (!Number.isFinite(amountNum)) continue;
    const merchant = (cols[merchantIdx >= 0 ? merchantIdx : 1] ?? "Unknown").slice(0, 120);
    const description = descIdx >= 0 ? (cols[descIdx] ?? "").slice(0, 200) : "";
    const providedCat = catIdx >= 0 ? (cols[catIdx] ?? "").trim() : "";
    const category = providedCat || inferCategory(merchant);
    const accountName = acctIdx >= 0 ? (cols[acctIdx] ?? "Checking").trim() || "Checking" : "Checking";
    out.push({
      txDate,
      merchant,
      description,
      category,
      amount: Number(amountNum.toFixed(2)),
      accountName,
    });
  }
  return out;
}

export function parseOfxTransactions(content: string): ParsedTransaction[] {
  const blocks = content.split(/<STMTTRN>/i).slice(1);
  const out: ParsedTransaction[] = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/STMTTRN>/i)[0] ?? rawBlock;
    const getTag = (tag: string): string => {
      const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, "i"));
      return m ? m[1].trim() : "";
    };
    const dtRaw = getTag("DTPOSTED");
    const txDate = normalizeDate(dtRaw);
    const amtRaw = getTag("TRNAMT");
    const amtNum = Number(amtRaw);
    if (!txDate || !Number.isFinite(amtNum)) continue;

    const merchant = (getTag("NAME") || getTag("MEMO") || "Unknown").slice(0, 120);
    const description = getTag("MEMO").slice(0, 200);
    const externalId = getTag("FITID") || undefined;
    // OFX uses negative for debits/outflows; invert to our positive = outflow convention
    const normalizedAmount = Number((-amtNum).toFixed(2));

    out.push({
      txDate,
      merchant,
      description,
      category: inferCategory(merchant),
      amount: normalizedAmount,
      accountName: "Checking",
      externalId,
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

export function detectRecurringCharges(
  txs: Array<{ merchant: string; amount: number; txDate: string; category: string }>
): RecurringCharge[] {
  const groups = new Map<
    string,
    { merchant: string; amounts: number[]; dates: string[]; category: string }
  >();

  for (const tx of txs) {
    if (tx.amount <= 0) continue; // outflows only
    const key = tx.merchant.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
    if (!key) continue;
    const existing = groups.get(key) ?? {
      merchant: tx.merchant,
      amounts: [],
      dates: [],
      category: tx.category,
    };
    existing.amounts.push(tx.amount);
    existing.dates.push(tx.txDate);
    groups.set(key, existing);
  }

  const out: RecurringCharge[] = [];
  for (const g of groups.values()) {
    if (g.amounts.length >= 2) {
      const avg = g.amounts.reduce((s, a) => s + a, 0) / g.amounts.length;
      const spread = Math.max(...g.amounts) - Math.min(...g.amounts);
      if (spread <= Math.max(5, avg * 0.2)) {
        const sortedDates = [...g.dates].sort();
        out.push({
          merchant: g.merchant,
          occurrences: g.amounts.length,
          avgAmount: Number(avg.toFixed(2)),
          lastDate: sortedDates[sortedDates.length - 1],
          category: g.category,
        });
      }
    }
  }
  return out.sort((a, b) => b.avgAmount - a.avgAmount);
}
