import Link from "next/link";
import { AdminConsoleView } from "@/components/AdminConsoleView";

export default function AdminPage() {
  return (
    <div className="min-h-screen bg-bg p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-xs font-medium text-accent hover:underline">
            ← Back to LedgerFlow
          </Link>
        </div>
        <AdminConsoleView />
      </div>
    </div>
  );
}
