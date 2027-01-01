import type { LiveCatalog } from './merchize-collection';

// Merchize support #50744, Bella+Canvas 3001 (US), Ship by TikTok.
// Single-shirt packed weights. No extrapolation to other garments or multi-item labels.
const ounces = new Map([
  ['XS', 4.27], ['S', 4.75], ['M', 5.07], ['L', 5.71],
  ['XL', 6.19], ['2XL', 6.67], ['3XL', 7.65]
]);

export function singleTeePackage(model: string, size: string) {
  const weightOz = model === '3001US' && ounces.get(size.trim().toUpperCase());
  if (!weightOz) return null;
  return { weightOz, lengthIn: 13, widthIn: 10, heightIn: 2 };
}

export const tees = {
  uncooked: { id: '6b33ba8af0afce4369c55f0b', name: '#UNCOOKED 70×7', count: 11 },
  'built-different': { id: '6b346ec3948def5cd9d75d51', name: 'Built Different', count: 6 },
  'paid-in-full': { id: '6b33b613ab97550373b771e0', name: 'Paid in Full', count: 11 }
} as const;
export type Tee = keyof typeof tees;

type Readback = {
  product: string;
  productId: string;
  status: string;
  exactSupplierSkus: boolean | null;
  variants: { supplierSku: string | null; retailPrice: number | null }[];
};

export function reviewTee(catalog: LiveCatalog, key: Tee, data: Readback) {
  const spec = tees[key];
  if (data.product !== key || data.productId !== spec.id || data.status !== 'VARIANTS_READ_ONLY' ||
      !Array.isArray(data.variants) || data.variants.length !== spec.count ||
      (key !== 'built-different' && data.exactSupplierSkus !== true)) {
    throw Error('Product or variant set has changed');
  }
  const seen = new Set<string>();
  const rows = data.variants.map(({ supplierSku, retailPrice }) => {
    if (!supplierSku || seen.has(supplierSku)) throw Error('Missing or duplicate supplier SKU');
    seen.add(supplierSku);
    const matches = catalog.models['3001US']?.variants.filter(v => v.sku === supplierSku);
    const v = matches?.length === 1 ? matches[0] : undefined;
    if (!v || !v.colorHex || !v.sizeValue || (key === 'built-different' && v.color.toLowerCase() !== 'natural')) {
      throw Error('Check the garment, color and size against the current catalog');
    }
    return {
      supplierSku, color: v.color, size: v.size,
      package: singleTeePackage('3001US', v.size),
      supplierRetailUSD: retailPrice, baseCostUSD: v.baseCostUSD,
      priceNeedsReview: !retailPrice || !v.baseCostUSD || retailPrice <= v.baseCostUSD + 0.50,
    };
  });
  return { ...spec, rows, checkedAt: catalog.checkedAt, labelHandlingUSDPerOrder: 0.50,
    inventoryVerified: false, tiktokVerified: false, release: false };
}
