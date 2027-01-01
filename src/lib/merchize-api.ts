/** Server-side Merchize adapter. No publication, inventory, or order methods. */
import { createHash } from 'node:crypto';

type Row = Record<string, unknown>;
const row = (x: unknown): Row => x && typeof x === 'object' && !Array.isArray(x) ? x as Row : {};
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const sha = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
const id = (x: unknown): string => {
  if (typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(x)) throw Error('Invalid provider ID');
  return x;
};
const label = (x: unknown, max = 29): string => {
  if (typeof x !== 'string' || !x.trim() || x.length > max || /[\x00-\x1f]/.test(x)) throw Error('Invalid product field');
  return x.trim();
};
const price = (x: unknown): number => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < .01 || x > 7600 || Math.abs(x*100-Math.round(x*100)) > 1e-7) throw Error('An explicit approved USD price is required for every variant');
  return x;
};
export type CatalogVariant = { sku: string; color: string; size: string };
export type ApprovedVariant = { sku: string; colorHex: string; sizeValue: string; retailPrice: number };
type Option = { name: string; value: string };
type NativeVariant = { is_default: boolean; sku: string; sku_seller: string; retail_price: number; currency: 'USD'; options: Option[] };
type ProductBody = { title: string; description: string; tags: string[]; attributes: {is_preselected: boolean;position:number;type:'color'|'size';name:string;values:Option[]}[]; variants: NativeVariant[]; is_shop_hidden:true; is_collection_hidden:true; is_stealthy:true; is_featured:false };
export function prepareHiddenProduct(input: { tenant: string; designSha256: string; model: string; title: string; description: string; tags: string[]; catalog: CatalogVariant[]; selected: ApprovedVariant[] }): ProductBody {
  const tenant=id(input.tenant), model=id(input.model);
  if (!/^[a-f0-9]{64}$/.test(input.designSha256)) throw Error('Invalid design hash');
  if (!Array.isArray(input.selected) || !input.selected.length || input.selected.length > 300) throw Error('Select 1–300 exact catalog variants');
  const source=new Map<string,CatalogVariant>();
  for(const v of input.catalog){if(source.has(v.sku))throw Error('Ambiguous supplier SKU');source.set(v.sku,v);}
  const colors=new Map<string,string>(),sizes=new Map<string,string>(),seen=new Set<string>(),pairs=new Set<string>();
  const variants=input.selected.map((v,i):NativeVariant=>{
    const sku=label(v.sku,128), original=source.get(sku);
    if (!original || seen.has(sku)) throw Error('Unknown or duplicate supplier SKU');
    seen.add(sku);
    const color=label(original.color),size=label(original.size);
    if(!/^#[0-9a-fA-F]{6}$/.test(v.colorHex))throw Error('Explicit catalog color hex required');
    const hex=v.colorHex.toLowerCase(),sv=label(v.sizeValue);
    const pair=color.toLowerCase()+'\0'+size.toLowerCase();
    if(pairs.has(pair))throw Error('Duplicate color/size');
    pairs.add(pair);
    if((colors.has(color)&&colors.get(color)!==hex)||(sizes.has(size)&&sizes.get(size)!==sv))throw Error('Conflicting attribute values');
    colors.set(color,hex);sizes.set(size,sv);
    return {is_default:i===0,sku,sku_seller:'ST-'+sha(JSON.stringify([tenant,input.designSha256,model,sku])).slice(0,24).toUpperCase(),retail_price:price(v.retailPrice),currency:'USD',options:[{name:color,value:hex},{name:size,value:sv}]};
  });
  if(new Set(colors.values()).size!==colors.size||new Set(sizes.values()).size!==sizes.size)throw Error('Ambiguous attribute values');
  return {title:label(input.title,200),description:label(input.description,10000),tags:input.tags.map(t=>label(t,100)),attributes:[{is_preselected:true,position:0,type:'color',name:'Color',values:[...colors].map(([name,value])=>({name,value}))},{is_preselected:true,position:1,type:'size',name:'Size',values:[...sizes].map(([name,value])=>({name,value}))}],variants,is_shop_hidden:true,is_collection_hidden:true,is_stealthy:true,is_featured:false};
}
export function apiBase(raw: string): string {
  let u:URL;try{u=new URL(raw);}catch{throw Error('Invalid Merchize API base');}
  if(u.protocol!=='https:'||!(u.hostname==='merchize.com'||u.hostname.endsWith('.merchize.com'))||u.port||u.username||u.password||u.search||u.hash||!/^\/[A-Za-z0-9_/-]*bo-api\/?$/.test(u.pathname))throw Error('Invalid Merchize API base');
  return u.origin+u.pathname.replace(/\/$/,'');
}
export type ArtworkItem={variant_ids:string[]; artworks:Partial<Record<'front'|'back'|'sleeve'|'hood',string>>};
type Approval={writeEnabled:boolean;approvedDigest:string;claim:(digest:string)=>Promise<void>};
type Transport=(input:string,init:RequestInit)=>Promise<Response>;
type Operation={path:string;body:unknown;file?:{field:string;bytes:Uint8Array;name:string;mime:string}};
export function mutationDigest(base:string,op:Operation):string {
  return sha(JSON.stringify({base:apiBase(base),method:'POST',path:op.path,body:op.body,file:op.file?{field:op.file.field,name:op.file.name,mime:op.file.mime,sha256:sha(op.file.bytes)}:null}));
}
export function createOperation(body:ProductBody):Operation {
  if(body.is_shop_hidden!==true||body.is_collection_hidden!==true||body.is_stealthy!==true||body.is_featured!==false||body.variants.length<1||body.variants.length>300||body.variants.filter(v=>v.is_default===true).length!==1)throw Error('Hidden product contract required');
  if(new Set(body.variants.map(v=>v.sku_seller)).size!==body.variants.length)throw Error('Duplicate seller SKU');
  body.variants.forEach(v=>{price(v.retail_price);if(v.currency!=='USD')throw Error('USD required');});
  return {path:'/product/products/dropship/create',body};
}
function publicArtworkUrl(value:string):string {
  let u:URL;try{u=new URL(value);}catch{throw Error('Invalid artwork URL');}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!u.hostname.includes('.')||/^\d|^\[|\.local$|\.internal$|\.localhost$/i.test(u.hostname)||!(/\.(png|jpe?g)$/i.test(u.pathname)))throw Error('HTTPS PNG/JPEG artwork URL required');
  return u.href;
}
export function artworkOperation(productId:string,items:ArtworkItem[]):Operation {
  if(!items.length||items.length>20)throw Error('Artwork request requires 1–20 items');
  const seen=new Set<string>();
  const sanitized=items.map(item=>{
    if(!item.variant_ids.length)throw Error('Variant IDs required');
    const variant_ids=item.variant_ids.map(v=>{v=id(v);if(seen.has(v))throw Error('Duplicate artwork variant');seen.add(v);return v;});
    const artworks:Record<string,string>={};
    for(const [side,url] of Object.entries(item.artworks)){if(!['front','back','sleeve','hood'].includes(side)||typeof url!=='string')throw Error('Invalid artwork side');artworks[side]=publicArtworkUrl(url);}
    if(!Object.keys(artworks).length)throw Error('Artwork is required');
    return {variant_ids,artworks};
  });
  if(seen.size>100)throw Error('Maximum 100 variant IDs per request');
  return {path:'/artwork/external/products/'+id(productId)+'/variant-artworks',body:{items:sanitized}};
}
export function imageOperation(variantId:string,file:{bytes:Uint8Array;name:string;mime:string}):Operation{
  if(!['image/png','image/jpeg'].includes(file.mime)||file.bytes.byteLength===0||file.bytes.byteLength>30_000_000)throw Error('PNG/JPEG image under 30 MB required');
  return {path:'/product/variants/'+id(variantId)+'/image',body:null,file:{field:'images',bytes:file.bytes,name:label(file.name,200),mime:file.mime}};
}
/** Shared artwork is documented as a binary front field, not a public URL.
 * Applied-artwork verification remains a separate required step. */
export function sharedArtworkOperation(productId:string,file:{bytes:Uint8Array;name:string;mime:string}):Operation{
  if(!['image/png','image/jpeg'].includes(file.mime)||file.bytes.byteLength===0||file.bytes.byteLength>30_000_000)throw Error('PNG/JPEG artwork under 30 MB required');
  return {path:'/artwork/artworks?'+new URLSearchParams({product_id:id(productId)}),body:null,file:{field:'front',bytes:file.bytes,name:label(file.name,200),mime:file.mime}};
}
export class MerchizeApi {
  private readonly base:string;
  private readonly token:string;
  private readonly transport:Transport;
  constructor(config:{base:string;token:string;fetch?:Transport}){
    this.base=apiBase(config.base);this.token=config.token.trim();this.transport=config.fetch??fetch;
    if(!this.token||/\s/.test(this.token))throw Error('Merchize API token not configured');
  }
  private async request(path:string,method:'GET'|'POST',body?:string|FormData):Promise<unknown>{
    let res:Response;
    try{res=await this.transport(this.base+path,{method,headers:{Authorization:'Bearer '+this.token,Accept:'application/json',...(typeof body==='string'?{'Content-Type':'application/json'}:{})},body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});}catch{throw Error(method==='POST'?'Write outcome unknown; reconcile manually before retry':'Merchize read request failed');}
    if(!res.ok)throw Error('Merchize '+method+' returned HTTP '+res.status+(method==='POST'?'; verify outcome before retry':''));
    let parsed:unknown;try{parsed=await res.json();}catch{throw Error('Invalid Merchize response; verify outcome manually');}
    if(row(parsed).success!==true)throw Error('Merchize did not confirm success; verify outcome manually');
    return row(parsed).data;
  }
  async readCatalog(search:string,page=1){
    if(!Number.isInteger(page)||page<1)throw Error('Invalid catalog page');
    return this.request('/product/catalog?'+new URLSearchParams({limit:'50',page:String(page),search:label(search,120)}),'GET');
  }
  async readVariants(productId:string){
    const data=await this.request('/product/products/'+id(productId)+'/all-variants','GET');
    if(!Array.isArray(data))throw Error('Invalid variant readback');
    return data;
  }
  private async write(op:Operation,approval:Approval){
    // Snapshot exactly what will be sent before any async claim (TOCTOU protection).
    const payload=op.file?null:JSON.stringify(op.body);const file=op.file?{...op.file,bytes:new Uint8Array(op.file.bytes)}:undefined;
    const snapshot={path:op.path,body:payload===null?null:JSON.parse(payload),file};
    const digest=mutationDigest(this.base,snapshot);
    if(!approval.writeEnabled||approval.approvedDigest!==digest)throw Error('Exact owner-approved write required');
    await approval.claim(digest); // durable exclusive claim before network; never automatically retry
    if(file){const form=new FormData();form.append(file.field,new Blob([Uint8Array.from(file.bytes).buffer],{type:file.mime}),file.name);return this.request(snapshot.path,'POST',form);}
    return this.request(snapshot.path,'POST',payload!);
  }
  async createHidden(body:ProductBody,approval:Approval){
    const data=row(await this.write(createOperation(body),approval));
    return {productId:id(data._id),status:'CREATED_REVIEW_REQUIRED' as const,providerFlags:{active:data.is_active??null,draft:data.is_draft??null,private:data.is_private??null},release:false};
  }
  async queueVariantArtwork(productId:string,items:ArtworkItem[],approval:Approval){
    const data=row(await this.write(artworkOperation(productId,items),approval));
    if(data.product_id!==productId||typeof data.succeeded!=='number')throw Error('Unverified artwork import acknowledgement; reconcile manually');
    const expected=items.reduce((n,i)=>n+i.variant_ids.length,0);
    return {productId,requested:expected,accepted:data.succeeded,invalidItems:list(data.invalid_items).length,importerIds:list(data.importers).map(x=>id(row(x)._id)),status:'IMPORT_QUEUED_VERIFY_IN_DESIGNER' as const,artworkVerified:false,release:false};
  }
  async uploadSharedArtwork(productId:string,file:{bytes:Uint8Array;name:string;mime:string},approval:Approval){
    await this.write(sharedArtworkOperation(productId,file),approval);
    return {productId,status:'UPLOAD_ACKNOWLEDGED_REVIEW_REQUIRED' as const,artworkVerified:false,release:false};
  }
  async uploadVariantImage(variantId:string,file:{bytes:Uint8Array;name:string;mime:string},approval:Approval){
    await this.write(imageOperation(variantId,file),approval);
    return {variantId,status:'UPLOAD_ACKNOWLEDGED_REVIEW_REQUIRED' as const,imageVerified:false,release:false};
  }
}
export function reconcileVariantReadback(productId:string,expected:ProductBody,actual:unknown[]){
  id(productId);
  const skuSet=new Set<string>(),idSet=new Set<string>(),mismatches:string[]=[];
  const matched:{supplierSku:string;variantId:string;expectedSellerSku:string}[]=[];
  for(const raw of actual){
    const v=row(raw);let vid:string;try{vid=id(v._id);}catch{mismatches.push('Missing variant ID');continue;}
    const sku=typeof v.sku==='string'?v.sku:'';
    if(skuSet.has(sku)||idSet.has(vid)){mismatches.push('Duplicate supplier SKU or ID');continue;}
    skuSet.add(sku);idSet.add(vid);
    const target=expected.variants.find(x=>x.sku===sku);
    const parent=typeof v.product==='string'?v.product:row(v.product)._id;
    const options=list(v.options).map(row);
    const sameOptions=!!target&&options.length===target.options.length&&target.options.every(o=>options.some(a=>a.name===o.name&&a.value===o.value));
    if(!target||parent!==productId||!sameOptions||v.retail_price!==target.retail_price||v.is_default!==target.is_default){mismatches.push('Variant mismatch: '+sku);continue;}
    matched.push({supplierSku:sku,variantId:vid,expectedSellerSku:target.sku_seller});
  }
  const exact=actual.length===expected.variants.length&&matched.length===expected.variants.length&&!mismatches.length;
  return {productId,expected:expected.variants.length,read:actual.length,matched,mismatches,exact,sellerSkuVerified:false,artworkVerified:false,inventoryVerified:false,fulfillmentVerified:false,tiktokVerified:false,release:false};
}

