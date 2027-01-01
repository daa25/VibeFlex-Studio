/** Merchize native-first collection preflight. No commerce mutation or credentials. */
export const MODELS = [
 ['3001US','Jersey tee',13,14], ['3501US','Long-sleeve tee',11,13], ['4200US','Performance tee',11,13], ['T365US','Raglan tee',11,13], ['T246US','Ringer tee',11,13], ['LS004US','Raglan hoodie',11,10], ['18600US','Zip hoodie',3.5,4], ['1466US','Crewneck',11,10], ['P500US','Polo',3.5,4], ['G5200US','Tank',10,12]
] as const; // planning ceilings only: provider template must be verified before placement
export type Artwork = { name: string; sha256: string; width: number; height: number; inkWidth: number; inkHeight: number; transparent: boolean };
export type Variant = { sku: string; color: string; size: string; baseCostUSD: number | null; availability:'UNVERIFIED' };
export type Catalog = Record<string, Variant[]>;
function obj(x:unknown):Record<string,unknown> {return x && typeof x==='object' && !Array.isArray(x)?x as Record<string,unknown>:{};}
function arr(x:unknown):unknown[]{return Array.isArray(x)?x:[];}
function str(x:unknown):string{return typeof x==='string'?x.trim():'';}
const supported = new Set<string>(MODELS.map(m=>m[0]));
export function parseCatalog(data:unknown): Catalog {
 const root=obj(data); const source=root.schema==='merchize-catalog-readonly-v1'?root.products:root.success===true?obj(root.data).products:null;
 if(!Array.isArray(source)||source.length>500)throw Error('Invalid read-only Merchize catalog');
 const result:Catalog=Object.create(null), seenModels=new Set<string>();
 for(const raw of source){const p=obj(raw),model=str(p.sku),location=obj(p.fulfillment_location);if(!supported.has(model))continue;
  if(seenModels.has(model))throw Error('Ambiguous catalog model: '+model);seenModels.add(model);
  if(!/^(US|USA|United States)$/i.test(str(location.code))&&!/^(US|USA|United States)$/i.test(str(location.name)))continue;
  const variants:Variant[]=[],skus=new Set<string>(),pairs=new Set<string>();
  for(const item of arr(p.variants)){const v=obj(item),sku=str(v.sku);const attributes=arr(v.attributes).map(obj);
   const attr=(name:string)=>str(attributes.find(a=>str(a.name).toLowerCase()===name||str(a.type).toLowerCase()===name)?.value_text);
   const color=attr('color')||attr('colour'),size=attr('size');if(!sku||!color||!size||color.length>=30||size.length>=30)continue;
   const pair=color.toLowerCase()+'/'+size.toLowerCase();if(skus.has(sku)||pairs.has(pair))throw Error('Ambiguous SKU or variant combination: '+model);skus.add(sku);pairs.add(pair);
   // A catalog entry is not an inventory promise. Multiple tier values are not an exact quote.
   const tiers=arr(v.tiers).map(obj).map(x=>x.price).filter((x):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0);
   variants.push({sku,color,size,baseCostUSD:tiers.length===1?tiers[0]!:null,availability:'UNVERIFIED'});
  }
  result[model]=variants;
 }
 return result;
}
export function makePlans(a:Artwork,catalog:Catalog){
 if(!/^[a-f0-9]{64}$/.test(a.sha256)||![a.width,a.height,a.inkWidth,a.inkHeight].every(n=>Number.isInteger(n)&&n>0)||a.inkWidth>a.width||a.inkHeight>a.height)throw Error('Invalid artwork metrics');
 return MODELS.map(([model,label,w,h])=>{const scale=Math.min(w/a.inkWidth,h/a.inkHeight),atTarget=Math.floor(1/scale),qualifiedScale=Math.min(scale,1/300);
 const round=(v:number)=>Math.floor(v*1000)/1000;const variants=catalog[model]??[];
 const holds=['Supplier placement/template and mockup approval','Actual availability and packaged shipping dimensions','Owner-approved variant prices, warehouse and TikTok label routing','Native product attachment and channel readback'];
 if(!a.transparent)holds.unshift('Background review: no clear pixels detected');if(atTarget<300)holds.unshift('Artwork below 300 effective PPI at target; obtain higher resolution or accept smaller print');
 if(!variants.length)holds.unshift('No exact supplier variants imported');if(variants.length>300)holds.unshift('More than 300 variants; select subset before TikTok sync');
 return {planId:a.sha256+'-'+model,model,title:a.name+' '+label,description:a.name+' — '+label+' with chest artwork.',tags:[a.name,label,'merchize'],placement:w<4?'Left chest':'Center chest',proposedWidthIn:round(a.inkWidth*qualifiedScale),proposedHeightIn:round(a.inkHeight*qualifiedScale),targetWidthIn:round(a.inkWidth*scale),targetHeightIn:round(a.inkHeight*scale),effectivePPIAtTarget:atTarget,variants:variants.map(v=>({...v})),inventory:null,retailPrice:null,release:false,status:'HOLD' as const,holds};});
}
/** Native internal product and TikTok listing must be separate records; duplicate importer routes are blocked. */
export type NativeEvidence={model:string;productId:string;nativeCreated:boolean;variants:{sellerSku:string;supplierSku:string;artworkAssigned:boolean}[]};
export function reconcile(plan:ReturnType<typeof makePlans>[number],evidence:NativeEvidence,channelSellerSkus:readonly string[]){
 const approved=new Set(plan.variants.map(v=>v.sku)),seen=new Set<string>();const mapped:string[]=[],unmatched:string[]=[];
 if(!evidence.nativeCreated||!evidence.productId||evidence.model!==plan.model)throw Error('Native product identity not verified');
 for(const v of evidence.variants){if(!v.sellerSku||seen.has(v.sellerSku))throw Error('Duplicate or missing seller SKU');seen.add(v.sellerSku);if(v.artworkAssigned&&approved.has(v.supplierSku))mapped.push(v.sellerSku);else unmatched.push(v.sellerSku);}
 const channelSet=new Set(channelSellerSkus);return {nativeProductId:evidence.productId,mapped,unmatched,channelMatches:mapped.filter(s=>channelSet.has(s)),fulfillmentVerified:false,release:false};
}
