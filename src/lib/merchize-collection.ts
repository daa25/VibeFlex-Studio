import { singleTeePackage } from './tee-shipping';
import { MODELS, makePlans, type Artwork, type Catalog } from './merchize-preflight';

// Publicly documented GET /product/catalog is the sole source of blank variants.
// Only these fields are projected; no provider credentials/PII or raw response leave the server.
type Obj=Record<string,unknown>;
const obj=(x:unknown):Obj=>x&&typeof x==='object'&&!Array.isArray(x)?x as Obj:{};
const arr=(x:unknown):unknown[]=>Array.isArray(x)?x:[];
const str=(x:unknown)=>typeof x==='string'?x.trim():'';
const num=(x:unknown):number|null=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
const modelSet=new Set<string>(MODELS.map(m=>m[0]));
export type ExactVariant={sku:string;color:string;size:string;colorHex:string|null;sizeValue:string|null;tierCosts:{name:string;price:number}[];usFirstItemShippingUSD:number|null;baseCostUSD:number|null;availability:'UNVERIFIED'};
export type LiveCatalog = {schema:'studio-live-catalog-v1'; checkedAt:string; models:Record<string,{title:string;variants:ExactVariant[]}>; missingModels:string[]; release:false};
export async function loadLiveCatalog(read:(search:string,page:number)=>Promise<unknown>):Promise<LiveCatalog>{
 const search=MODELS.map(m=>m[0]).join(','); const models:LiveCatalog['models']=Object.create(null); const warnings=new Set<string>();
 for(let page=1;page<=10;page++){
  const data=obj(await read(search,page)), products=data.products;
  if(!Array.isArray(products)||products.length>50)throw Error('Invalid provider catalog page');
  for(const raw of products){const p=obj(raw), model=str(p.sku), loc=obj(p.fulfillment_location);if(!modelSet.has(model)||!(/^(US|USA|United States)$/i.test(str(loc.code))||/^(US|USA|United States)$/i.test(str(loc.name))))continue;
   if(models[model]||warnings.has(model)){delete models[model];warnings.add(model);continue;}
   const vars:ExactVariant[]=[],skus=new Set<string>(),pairs=new Set<string>();let ambiguous=false;
   for(const item of arr(p.variants)){const v=obj(item),sku=str(v.sku),aa=arr(v.attributes).map(obj),color=aa.find(a=>['color','colour'].includes(str(a.type||a.name).toLowerCase())),size=aa.find(a=>str(a.type||a.name).toLowerCase()==='size'),colorName=str(color?.value_text),sizeName=str(size?.value_text);
    if(!sku||!colorName||!sizeName||colorName.length>=30||sizeName.length>=30)continue;
    const pair=colorName.toLowerCase()+'\0'+sizeName.toLowerCase(); if(skus.has(sku)||pairs.has(pair)){ambiguous=true;break;} skus.add(sku);pairs.add(pair);
    // Live catalog encodes color name in value_code; color_code is its authoritative hex.
    const colorCode=str(color?.color_code),sizeCode=str(size?.value_code);
    const tierCosts=arr(v.tiers).map(obj).flatMap(t=>{const price=num(t.price),name=str(t.name);return name&&price!==null&&price>0?[{name,price}]:[]});
    const distinct=new Set(tierCosts.map(t=>t.price)); const baseCostUSD=distinct.size===1?tierCosts[0]!.price:null;
    const us=arr(v.shipping_prices).map(obj).filter(x=>str(x.to_zone).toUpperCase()==='US'&&/^(all|US|USA|United States)$/i.test(str(x.to_country))).map(x=>num(x.first_item));
    const shipping=us.length&&us.every(x=>x!==null&&x===us[0])?us[0]!:null;
    vars.push({sku,color:colorName,size:sizeName,colorHex:/^#[0-9a-f]{6}$/i.test(colorCode)?colorCode.toLowerCase():null,sizeValue:sizeCode&&sizeCode.length<30?sizeCode:null,tierCosts,baseCostUSD,usFirstItemShippingUSD:shipping,availability:'UNVERIFIED'});
   }
   if(ambiguous){warnings.add(model);continue;} if(vars.length)models[model]={title:str(p.title)||model,variants:vars};
  }
  const total=num(data.total),limit=num(data.limit)||50; if(products.length===0||products.length<limit||(total!==null&&page*limit>=total))break; if(page===10)throw Error('Catalog pagination limit reached');
 }
 return {schema:'studio-live-catalog-v1',checkedAt:new Date().toISOString(),models,missingModels:MODELS.map(m=>m[0]).filter(m=>!models[m]),release:false};
}
export function toPlanningCatalog(c:LiveCatalog):Catalog{
 const out:Catalog=Object.create(null); for(const [model,p] of Object.entries(c.models))out[model]=p.variants.map(({sku,color,size,baseCostUSD,availability})=>({sku,color,size,baseCostUSD,availability}));return out;
}
export type PriceInputs={baseCost:number;decoration:number;labels:number;packaging:number;inboundFreight:number;brandShipping:number;other:number;fixedFee:number;platformFeeRate:number;paymentFeeRate:number;returnReserveRate:number;targetMarginRate:number};
export function suggestPrice(p:PriceInputs){
 const fixed=[p.baseCost,p.decoration,p.labels,p.packaging,p.inboundFreight,p.brandShipping,p.other,p.fixedFee];
 const rates=[p.platformFeeRate,p.paymentFeeRate,p.returnReserveRate,p.targetMarginRate];
 if(fixed.some(x=>!Number.isFinite(x)||x<0)||p.baseCost<=0||rates.some(x=>!Number.isFinite(x)||x<0||x>=1))throw Error('Enter actual nonnegative costs and valid rates');
 const cost=fixed.reduce((s,n)=>s+n,0), variable=rates[0]!+rates[1]!+rates[2]!,denominator=1-variable-p.targetMarginRate;
 if(denominator<=0)throw Error('Fees, return reserve and target margin total 100% or more');
 const suggested=Math.ceil((cost/denominator)*100-1e-8)/100;
 if(suggested>7600)throw Error('Suggested price exceeds channel ceiling');
 return {suggestedPrice:suggested,contributionAtSuggestion:Math.round((suggested*(1-variable)-cost)*100)/100,approved:false as const};
}
export function planCollection(art:Artwork,c:LiveCatalog,colors?:readonly string[]){
 const wanted=colors?new Set(colors.map(x=>x.toLowerCase())):null;
 const raw=toPlanningCatalog(c);if(wanted)for(const k of Object.keys(raw))raw[k]=raw[k]!.filter(v=>wanted.has(v.color.toLowerCase()));
 return makePlans(art,raw).map(p=>{
  const source=c.models[p.model], exact=source?.variants.filter(v=>p.variants.some(x=>x.sku===v.sku))??[];
  // A plan may have thousands of catalog possibilities, but only real selections are exportable.
  const eligible=exact.filter(v=>v.colorHex&&v.sizeValue);
  const missingCodes=exact.filter(v=>!v.colorHex||!v.sizeValue).map(v=>v.sku);
  if(missingCodes.length)p.holds.push('Missing provider color or size codes for '+missingCodes.length+' selected SKUs. Batch creation blocked.');
  const name=art.name.trim().slice(0,120);const label=MODELS.find(m=>m[0]===p.model)![1];
  return {...p,variants:p.variants.map(v=>({...v,singleTikTokPackage:singleTeePackage(p.model,v.size)})),missingCodes,title:`${name} | ${label}`,description:`${name} by VibeFlex Sports. ${label} featuring the original ${name} artwork. Choose your available color and size. Made to order.`,tags:[name,label,'VibeFlex Sports','490 Movement','made to order'],exactVariantCount:exact.length,apiReadyVariantCount:eligible.length,sourceTitle:source?.title??null,approval:{artwork:false,pricing:false,mockups:false,shipping:false,channel:false},release:false as const};
 });
}

// Read-only cross-check for the existing pilot tee. Never infer options from SKU suffixes.
export function matchUncookedTee(c:LiveCatalog, response:unknown){
 const data=obj(response);
 const variants=arr(data.variants);
 if(data.product!=='uncooked'||data.status!=='VARIANTS_READ_ONLY'||data.exactSupplierSkus!==true||
    data.productId!=='6b33ba8af0afce4369c55f0b'||variants.length!==11)
   throw Error('Existing UNCOOKED product could not be verified');
 const seen=new Set<string>();
 const rows=variants.map(raw=>{
   const sku=str(obj(raw).supplierSku);
   if(!sku||seen.has(sku))throw Error('Missing or duplicate native SKU');
   seen.add(sku);
   const matches=c.models['3001US']?.variants.filter(v=>v.sku===sku)??[];
   const match=matches.length===1?matches[0]:undefined;
   return {sku,color:match?.color??null,size:match?.size??null};
 });
 return {productId:data.productId,rows,matched:rows.filter(r=>r.color&&r.size).length,release:false};
}
