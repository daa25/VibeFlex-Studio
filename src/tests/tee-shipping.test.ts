import { expect, test } from 'vitest';
import { reviewTee, tees, singleTeePackage } from '../lib/tee-shipping';
import type { LiveCatalog } from '../lib/merchize-collection';

test('US 3001 single-item weights are restricted to the supplied size chart', () => {
  expect(['XS','S','M','L','XL','2XL','3XL'].map(s=>singleTeePackage('3001US',s)?.weightOz))
    .toEqual([4.27,4.75,5.07,5.71,6.19,6.67,7.65]);
  expect(singleTeePackage('3001US',' xl ')).toEqual({weightOz:6.19,lengthIn:13,widthIn:10,heightIn:2});
  expect(singleTeePackage('3001US','4XL')).toBeNull();
  expect(singleTeePackage('3501US','XL')).toBeNull();
});

test('Built Different checks the product, color and every SKU before attaching shipping data', () => {
  const variants = ['S','M','L','XL','2XL','3XL'].map((size,i)=>({
    sku:'fixture'+i, size, color:'Natural', colorHex:'#ffffcc', sizeValue:size,
    tierCosts:[], baseCostUSD:8.4, usFirstItemShippingUSD:null, availability:'UNVERIFIED' as const
  }));
  const c:LiveCatalog = {schema:'studio-live-catalog-v1', checkedAt:'now', missingModels:[],
    models:{'3001US':{title:'Tee', variants}}, release:false};
  const key='built-different';
  const data={product:key,productId:tees[key].id,status:'VARIANTS_READ_ONLY',exactSupplierSkus:null,
    variants:variants.map(v=>({supplierSku:v.sku, retailPrice:8.4}))};
  const r=reviewTee(c,key,data);
  expect(r.rows[3]?.package?.weightOz).toBe(6.19);
  expect(r.rows.every(v=>v.priceNeedsReview)).toBe(true);
  expect(r.release || r.tiktokVerified || r.inventoryVerified).toBe(false);
  expect(()=>reviewTee(c,key,{...data, productId:'other'})).toThrow();
  expect(()=>reviewTee(c,key,{...data, variants:Array(6).fill(data.variants[0])})).toThrow();
  variants[0]!.color='Black';
  expect(()=>reviewTee(c,key,data)).toThrow();
});

import { matchLineup } from '../lib/launch-match';
test('launch links are unique and never substitute a different model or color', () => {
  const catalog:LiveCatalog = {schema:'studio-live-catalog-v1', checkedAt:'now', missingModels:[],
    models:{'3001US':{title:'Tee', variants:[{
      sku:'fixture', color:'Natural', colorHex:'#ffffcc', size:'M', sizeValue:'m',
      tierCosts:[], baseCostUSD:null, usFirstItemShippingUSD:null, availability:'UNVERIFIED'
    }]}}, release:false};
  const rows=matchLineup(catalog);
  expect(new Set(rows.map(r=>r.shopifyAdmin)).size).toBe(21);
  expect(rows.every(r=>r.shopifyAdmin.startsWith('https://admin.shopify.com/store/59bf48-92/products/')&&!r.release)).toBe(true);
  expect(rows.find(r=>r.n===13)?.options[0]?.singleTikTokPackage?.weightOz).toBe(5.07);
  for (const n of [1,12,14,18,21]) expect(rows.find(r=>r.n===n)?.options).toEqual([]);
});
