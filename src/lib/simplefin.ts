import { ApiError } from "@/lib/route";

export interface SimpleFinAccount {
  id: string;
  name: string;
  balance: number;
  orgName?: string;
  transactions: Array<{ id: string; posted: number; amount: number; description: string; payee?: string }>;
}

const TIMEOUT_MS = 20_000;

/** Bank data and credentials must travel over HTTPS. The opt-out exists only for local test servers. */
function requireSecureUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError(400, "That is not a valid SimpleFIN token.");
  }
  if (url.protocol !== "https:" && process.env.SIMPLEFIN_ALLOW_INSECURE !== "true") {
    throw new ApiError(400, "SimpleFIN addresses must start with https://.");
  }
  return url;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      throw new ApiError(504, "SimpleFIN did not answer in time. Try again later.");
    }
    throw new ApiError(502, "Could not reach SimpleFIN. Check the server's internet connection.");
  }
}

/** Exchanges a one-time SimpleFIN setup token for a lasting access URL. */
export async function claimSimpleFinToken(setupToken: string): Promise<string> {
  const trimmed = setupToken.trim();
  if (/^https?:\/\//i.test(trimmed)) return requireSecureUrl(trimmed).toString();

  const claimUrl = requireSecureUrl(Buffer.from(trimmed, "base64").toString("utf8").trim());
  const res = await request(claimUrl.toString(), { method: "POST", headers: { "Content-Length": "0" } });
  if (!res.ok) {
    throw new ApiError(
      400,
      "SimpleFIN refused this setup token. Tokens work only once, so create a new one and paste it here."
    );
  }
  return requireSecureUrl((await res.text()).trim()).toString();
}

export async function fetchSimpleFinAccounts(accessUrl: string, startDate: Date): Promise<SimpleFinAccount[]> {
  const url = requireSecureUrl(accessUrl);
  const credentials = `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`;
  const headers: Record<string, string> =
    credentials === ":" ? {} : { Authorization: `Basic ${Buffer.from(credentials).toString("base64")}` };
  url.username = "";
  url.password = "";
  const start = Math.floor(startDate.getTime() / 1000);

  const res = await request(`${url.toString().replace(/\/+$/, "")}/accounts?start-date=${start}`, { headers });
  if (res.status === 401 || res.status === 403) {
    throw new ApiError(502, "SimpleFIN no longer accepts this connection. Add a new setup token in Settings.");
  }
  if (!res.ok) throw new ApiError(502, `SimpleFIN had a problem (HTTP ${res.status}). Try again later.`);

  type Raw = {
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
        pending?: boolean;
      }>;
    }>;
  };
  let json: Raw;
  try {
    json = (await res.json()) as Raw;
  } catch {
    throw new ApiError(502, "SimpleFIN sent a reply LedgerFlow could not read. Try again later.");
  }
  if (!Array.isArray(json?.accounts)) throw new ApiError(502, "SimpleFIN sent no account list. Try again later.");

  return json.accounts.map((a) => ({
    id: String(a.id),
    name: String(a.name || "Account").slice(0, 60),
    balance: Number(a.balance) || 0,
    orgName: a.org?.name,
    // Pending items have no posted date and change ID when they settle, so they would import twice.
    transactions: (a.transactions ?? [])
      .filter((t) => !t.pending && t.posted > 0 && Number.isFinite(Number(t.amount)))
      .map((t) => ({
        id: String(t.id),
        posted: t.posted,
        amount: Number(t.amount),
        description: t.description ?? "",
        payee: t.payee,
      })),
  }));
}
