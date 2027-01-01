import type { LiveCatalog } from './merchize-collection';
import lineup from './launch-shopify.json';
import { singleTeePackage } from './tee-shipping';

// This manifest links the existing VibeFlex Sports products. Model and color are
// candidates only. Keep the active third-party Paid in Full listing out of remapping.
export function matchLineup(catalog: LiveCatalog) {
  return lineup.map(item => {
    const {model, color} = item;
    const variants = model ? catalog.models[model]?.variants ?? [] : [];
    const matches = variants.filter(v => v.color.toLowerCase() === color.toLowerCase());
    const options = matches.filter(v => v.colorHex && v.sizeValue).map(v => ({
      size: v.size, color: v.color, supplierSku: v.sku,
      singleTikTokPackage: singleTeePackage(model!, v.size),
    }));
    return {...item, options, missingCodes: matches.length - options.length,
      shopifyAdmin: 'https://admin.shopify.com/store/59bf48-92/products/' + item.id,
      release: false, inventoryVerified: false, tiktokVerified: false };
  });
}
