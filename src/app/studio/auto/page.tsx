import Link from "next/link";
import { AutoCreateClient } from "./auto-create-client";
import { MerchizeClient } from "./merchize-client";

export default function StudioAutoPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Link href="/studio" className="text-sm text-slate-500 hover:underline">
        &larr; Back to Studio
      </Link>
      <h1 className="mt-2 text-2xl font-semibold text-slate-900">Upload once, get every fitting product</h1>
      <p className="mt-2 text-sm text-slate-600">Build a complete collection from one design. Prepare Merchize products for TikTok first, or use the existing Printify/Shopify draft workflow.</p>
      <div className="mt-8">
        <MerchizeClient />
        <details className="mt-8 rounded-xl border border-slate-200 p-4">
          <summary className="cursor-pointer font-medium">Existing Printify → Shopify Draft workflow</summary>
          <div className="mt-4"><AutoCreateClient /></div>
        </details>
      </div>
    </main>
  );
}
