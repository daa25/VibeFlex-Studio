'use client';

import { useState } from 'react';
import { reviewTee, tees, type Tee } from '@/lib/tee-shipping';
import type { LiveCatalog } from '@/lib/merchize-collection';

import type { matchLineup } from '@/lib/launch-match';

type Lineup = ReturnType<typeof matchLineup>;
type Check = ReturnType<typeof reviewTee>;
const products = Object.keys(tees) as Tee[];

export function TeeReview() {
  const [lineup, setLineup] = useState<Lineup>([]);
  const [results, setResults] = useState<Partial<Record<Tee, Check>>>({});
  const [status, setStatus] = useState<'idle' | 'busy' | 'error' | 'done'>('idle');

  async function refresh() {
    setStatus('busy');
    setResults({});
    setLineup([]);
    try {
      const response = await fetch('/api/admin/merchize/catalog?review=launch', { cache: 'no-store' });
      if (!response.ok) throw Error();
      const catalog: LiveCatalog & { lineup: Lineup } = await response.json();
      if (!Array.isArray(catalog.lineup)) throw Error();
      setLineup(catalog.lineup);
      const checks = await Promise.allSettled(products.map(async key => {
        const r = await fetch('/api/admin/merchize/readback?product=' + key, { cache: 'no-store' });
        if (!r.ok) throw Error();
        return reviewTee(catalog, key, await r.json());
      }));
      const next: Partial<Record<Tee, Check>> = {};
      checks.forEach((check, i) => {
        if (check.status === 'fulfilled') next[products[i]!] = check.value;
      });
      setResults(next);
      setStatus('done');
    } catch { setStatus('error'); }
  }

  return <section className="space-y-3 rounded-lg border border-slate-300 p-4 text-sm">
    <h3 className="font-semibold">TikTok Shop US · Existing Merchize tees</h3>
    <p>Check the supplier records without uploading artwork again. Each packed 3001US tee measures 13 × 10 × 2 in. Allow $0.50 per TikTok label order. US orders exclude the Vietnam branding kit.</p>
    <button type="button" onClick={refresh} disabled={status === 'busy'} className="rounded bg-slate-900 px-3 py-2 font-semibold text-white">
      {status === 'busy' ? 'Checking…' : 'Check sizes, shipping and pricing'}
    </button>
    <div aria-live="polite">
      {status === 'error' && <p role="alert">Catalog unavailable. Check the private preview login and Merchize connection.</p>}
      {products.map(key => {
        const spec = tees[key], check = results[key];
        return <div key={key} className="border-b py-3">
          <a href={'https://seller.merchize.com/a/products/' + spec.id} target="_blank" rel="noreferrer" className="font-semibold text-blue-800 underline">{spec.name} ↗</a>
          {status === 'done' && !check && <p>Unverified. Check the supplier product and variant set.</p>}
          {check && <details>
            <summary className="cursor-pointer py-1">{check.rows.length} matched · {check.rows.filter(v=>v.package).length} packed weights · {check.rows.filter(v=>v.priceNeedsReview).length} prices missing cost coverage or data</summary>
            <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-xs">
              <thead><tr>{['Supplier SKU','Color','Size','Packed oz','Supplier retail','Base cost'].map(h=><th className="p-1" key={h}>{h}</th>)}</tr></thead>
              <tbody>{check.rows.map(v=><tr key={v.supplierSku} className="border-t">
                <td className="p-1">{v.supplierSku}</td><td>{v.color}</td><td>{v.size}</td><td>{v.package?.weightOz ?? 'Check'}</td>
                <td>{v.supplierRetailUSD == null ? 'Unknown' : '$'+v.supplierRetailUSD.toFixed(2)}{v.priceNeedsReview && ' ⚠'}</td>
                <td>{v.baseCostUSD == null ? 'Unknown' : '$'+v.baseCostUSD.toFixed(2)}</td>
              </tr>)}</tbody>
            </table></div>
          </details>}
        </div>;
      })}
    </div>
    {lineup.length > 0 && <details className="rounded bg-slate-50 p-3">
      <summary className="cursor-pointer font-semibold">Shopify · 20 launch products + Faith compression</summary>
      <p className="py-2 text-xs">Open any product in Shopify. Listed sizes are catalog candidates in the exact color. Stock, artwork assignment and publication still need verification.</p>
      {lineup.map(item => <div key={item.id} className="border-t py-2">
        <a className="font-medium text-blue-800 hover:underline" target="_blank" rel="noreferrer" href={item.shopifyAdmin}>
          {item.n}. {item.title} ↗
        </a>
        {item.n === 12 ? <p>Existing listing · check current fulfillment</p> :
          <p>{item.color} · {item.model ?? 'Model pending'} · {item.options.length ? item.options.map(v=>v.size).join(' / ') : 'No exact options verified'}</p>}
        {item.missingCodes > 0 && <p>Missing option codes for {item.missingCodes} variants</p>}
      </div>)}
      <a download="VibeFlex-private-catalog-match.json" className="text-blue-800 underline"
        href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({lineup, existingTees:results, release:false},null,2))}>
        Download private SKU and shipping review
      </a>
    </details>}
    <p>Price check covers base cost and one label only. Confirm fees, retail prices, stock and warehouse selection in Merchize. Check listing approval in <a href="https://seller-us.tiktok.com/product/manage?shop_region=US" target="_blank" rel="noreferrer" className="text-blue-800 underline">Seller Center ↗</a>.</p>
  </section>;
}
