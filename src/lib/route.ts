import crypto from "crypto";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { getSessionUser, isAdminAuthenticated, type AuthenticatedUser } from "@/lib/auth";

/** An error whose message is safe to show to the person using the app. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export interface RouteContext {
  params: Promise<Record<string, string>>;
}

type Result = Response | Promise<Response>;

/**
 * True when another website sent this request. SameSite=Lax cookies already block that; this is a
 * second check. Browsers send Sec-Fetch-Site only over HTTPS, so plain HTTP falls back to Origin.
 */
function isCrossSite(req: Request): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "cross-site";
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const hosts = [req.headers.get("host"), req.headers.get("x-forwarded-host")];
  return !URL.canParse(origin) || !hosts.includes(new URL(origin).host);
}

async function run(req: Request, handler: () => Result): Promise<Response> {
  try {
    if (req.method !== "GET" && isCrossSite(req)) {
      throw new ApiError(403, "Cross-site request refused.");
    }
    return await handler();
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error(`${req.method} ${new URL(req.url).pathname} failed:`, err);
    return NextResponse.json({ error: "Something went wrong. Nothing was saved." }, { status: 500 });
  }
}

export function publicRoute(handler: (req: Request) => Result) {
  return (req: Request) => run(req, () => handler(req));
}

export function userRoute(handler: (req: Request, user: AuthenticatedUser, params: Record<string, string>) => Result) {
  return (req: Request, ctx: RouteContext) =>
    run(req, async () => {
      const user = await getSessionUser();
      if (!user) throw new ApiError(401, "Your session has ended. Please sign in again.");
      return handler(req, user, await ctx.params);
    });
}

export function adminRoute(handler: (req: Request, params: Record<string, string>) => Result) {
  return (req: Request, ctx: RouteContext) =>
    run(req, async () => {
      if (!(await isAdminAuthenticated())) throw new ApiError(401, "Admin authentication required.");
      return handler(req, await ctx.params);
    });
}

/** Parses and validates a JSON body, or fails with a 400 that names the bad fields. */
export async function parseBody<T extends z.ZodType>(req: Request, schema: T, message: string): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiError(400, "The request was not valid JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".")).filter(Boolean))].slice(0, 4);
    throw new ApiError(400, fields.length > 0 ? `${message} Check: ${fields.join(", ")}.` : message);
  }
  return parsed.data;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export function roundMoney(value: number): number {
  return Number(value.toFixed(2));
}
