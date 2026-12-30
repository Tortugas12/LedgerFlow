import { z } from "zod";
import { isRealIsoDate } from "@/lib/dates";

export const isoDateSchema = z.string().refine(isRealIsoDate, "Enter a real date.");
