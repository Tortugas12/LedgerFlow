import { NextResponse } from "next/server";
import { userRoute } from "@/lib/route";
import { buildHouseholdFinancials, emptyHousehold } from "@/lib/household";

export const dynamic = "force-dynamic";

export const GET = userRoute((_req, user) =>
  NextResponse.json(user.isHouseholdMember ? buildHouseholdFinancials() : emptyHousehold(false))
);
