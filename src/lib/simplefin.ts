export interface SimpleFinAccount {
  id: string;
  name: string;
  balance: number;
  orgName?: string;
  transactions: Array<{
    id: string;
    posted: number;
    amount: string;
    description: string;
    payee?: string;
  }>;
}

export function isAccessUrl(tokenOrUrl: string): boolean {
  return /^https?:\/\//i.test(tokenOrUrl.trim());
}

/**
 * Claims a SimpleFIN Bridge setup token (base64 claim URL) into an access URL.
 */
export async function claimSimpleFinToken(setupToken: string): Promise<string> {
  const trimmed = setupToken.trim();
  if (isAccessUrl(trimmed)) return trimmed;

  let claimUrl = "";
  try {
    claimUrl = Buffer.from(trimmed, "base64").toString("utf8").trim();
  } catch {
    throw new Error("Invalid SimpleFIN setup token encoding");
  }
  if (!/^https?:\/\//i.test(claimUrl)) {
    throw new Error("Decoded SimpleFIN setup token is not a valid HTTPS URL");
  }

  const res = await fetch(claimUrl, {
    method: "POST",
    headers: { "Content-Length": "0" },
  });
  if (!res.ok) {
    throw new Error(`SimpleFIN claim failed with HTTP ${res.status}`);
  }
  const accessUrl = (await res.text()).trim();
  if (!/^https?:\/\//i.test(accessUrl)) {
    throw new Error("SimpleFIN did not return a valid access URL");
  }
  return accessUrl;
}

export async function fetchSimpleFinAccounts(accessUrl: string): Promise<SimpleFinAccount[]> {
  const parsed = new URL(accessUrl);
  const authHeader =
    parsed.username || parsed.password
      ? `Basic ${Buffer.from(`${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}`).toString("base64")}`
      : undefined;

  parsed.username = "";
  parsed.password = "";
  const basePath = parsed.toString().replace(/\/+$/, "");
  const endpoint = `${basePath}/accounts`;

  const res = await fetch(endpoint, {
    headers: authHeader ? { Authorization: authHeader } : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`SimpleFIN sync failed with HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    accounts?: Array<{
      id: string;
      name: string;
      balance: string;
      org?: { name?: string };
      transactions?: Array<{
        id: string;
        posted: number;
        amount: string;
        description: string;
        payee?: string;
      }>;
    }>;
  };
  return (json.accounts ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    balance: Number(a.balance) || 0,
    orgName: a.org?.name,
    transactions: a.transactions ?? [],
  }));
}
