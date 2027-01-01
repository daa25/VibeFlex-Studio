"use client";
import compression from '@/lib/faith-compression.json';
import designs from '@/lib/drop20.json';
import {useState, useRef} from 'react';
import {parseCatalog,makePlans,reconcile,type Artwork,type Catalog,type NativeEvidence} from '@/lib/merchize-preflight';

import {matchUncookedTee,planCollection,toPlanningCatalog,suggestPrice,type LiveCatalog,type PriceInputs} from '@/lib/merchize-collection';

const priceFields: [keyof PriceInputs,string,boolean][]=[['baseCost','Blank / POD cost ($)',false],['decoration','Additional decoration ($)',false],['labels','Labels ($)',false],['packaging','Packaging ($)',false],['inboundFreight','Inbound freight ($)',false],['brandShipping','Brand-paid shipping ($)',false],['other','Other cost ($)',false],['fixedFee','Fixed payment fee ($)',false],['platformFeeRate','Platform fee (%)',true],['paymentFeeRate','Payment fee (%)',true],['returnReserveRate','Returns reserve (%)',true],['targetMarginRate','Target contribution margin (%)',true]];
function Pricing(){const [inputs,setInputs]=useState<Partial<Record<keyof PriceInputs,string>>>({});let quote:ReturnType<typeof suggestPrice>|null=null,message='Enter the actual costs and proposed rates. Use 0 for confirmed non-applicable charges.';if(priceFields.every(([k])=>inputs[k]?.trim())){try{quote=suggestPrice(Object.fromEntries(priceFields.map(([k,_,percent])=>[k,Number(inputs[k])/(percent?100:1)])) as PriceInputs);}catch(e){message=e instanceof Error?e.message:'Invalid inputs';}}return <div className="space-y-2 border-t border-slate-200 pt-4"><h3 className="font-semibold">Profit calculator</h3><div className="grid gap-2 sm:grid-cols-3">{priceFields.map(([k,label])=><label className="text-xs font-medium" key={k}>{label}<input type="number" min="0" step="0.01" className="block w-full rounded border border-slate-300 p-2" value={inputs[k]??''} onChange={e=>setInputs(x=>({...x,[k]:e.target.value}))}/></label>)}</div>{quote?<p className="text-sm font-medium">Suggested price ${quote.suggestedPrice.toFixed(2)} · contribution ${quote.contributionAtSuggestion.toFixed(2)} · proposal only</p>:<p className="text-xs text-slate-600">{message}</p>}</div>;}

function ExistingTee({catalog}:{catalog:LiveCatalog}){
 const [result,setResult]=useState<ReturnType<typeof matchUncookedTee>|null>(null);
 const [busy,setBusy]=useState(false);
 const [failed,setFailed]=useState(false);
 async function check(){
  setBusy(true);setResult(null);setFailed(false);
  try{
   const response=await fetch('/api/admin/merchize/readback?product=uncooked',{cache:'no-store'});
   if(!response.ok)throw Error();
   setResult(matchUncookedTee(catalog,await response.json()));
  }catch{setFailed(true);}finally{setBusy(false);}
 }
 return <section className="rounded border p-3 text-sm">
  <h3 className="font-semibold">Existing UNCOOKED tee · 3001US</h3>
  <p>Check the existing product before creating another tee. This compares all supplier SKUs, independent of uploaded artwork and color filters.</p>
  <button type="button" disabled={busy} className="my-2 underline" onClick={check}>{busy?'Checking…':'Compare existing tee with catalog'}</button>
  <div aria-live="polite">
   {failed&&<p>Could not verify the tee. Check private preview access and supplier records before proceeding.</p>}
   {result&&<><p>{result.matched} of 11 matched. Artwork, inventory and TikTok listing remain unverified.</p>
   {result.rows.map(row=><p key={row.sku}>{row.sku} · {row.color?row.color+' / '+row.size:'Unresolved catalog match'}</p>)}</>}
  </div>
 </section>;
}

export function MerchizeClient(){
 const [art,setArt]=useState<Artwork|null>(null),[catalog,setCatalog]=useState<Catalog>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState('3001US'),[native,setNative]=useState<NativeEvidence|null>(null),[channel,setChannel]=useState<string[]>([]);
 const [live,setLive]=useState<LiveCatalog|null>(null),[catalogStatus,setCatalogStatus]=useState<'idle'|'reading'|'live'|'fallback'|'auth'|'error'>('idle');
 const [colors,setColors]=useState<string[]>([]);
 const serial=useRef(0);
 const plans=art?(live?planCollection(art,live,colors.length?colors:undefined):makePlans(art,catalog)):[],plan=plans.find(p=>p.model===selected);
 const availableColors=live?[...new Set(Object.values(live.models).flatMap(p=>p.variants.map(v=>v.color)))].sort():[];
 async function refreshCatalog(run=serial.current, color?:string){setCatalogStatus('reading');try{const res=await fetch('/api/admin/merchize/catalog',{cache:'no-store',credentials:'same-origin'});if(run!==serial.current)return;if(res.status===401){setCatalogStatus('auth');return;}if(!res.ok)throw Error('Catalog request failed');const data=await res.json() as LiveCatalog;if(run!==serial.current)return;if(data.schema!=='studio-live-catalog-v1'||!data.models)throw Error('Invalid catalog');setLive(data);setCatalog(toPlanningCatalog(data));setColors(color?[color]:[]);setCatalogStatus('live');}catch{if(run===serial.current)setCatalogStatus('error');}}
 let result:ReturnType<typeof reconcile>|null=null, mappingError='';
 if(plan&&native){try{result=reconcile(plan,native,channel.map(s=>s.trim()).filter(Boolean));}catch(e){mappingError=e instanceof Error?e.message:'Invalid evidence';}}
 async function artwork(file:File,color?:string){const run=++serial.current;setError('');setBusy(true);setArt(null);setNative(null);setChannel([]);setLive(null);setCatalog({});setColors([]);void refreshCatalog(run,color);
  try{if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>30_000_000)throw Error('Select PNG, JPEG or WebP under 30 MB.');const bitmap=await createImageBitmap(file);try{
   if(bitmap.width*bitmap.height>40_000_000)throw Error('Artwork exceeds 40 megapixels.');const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Image analysis unavailable.');ctx.drawImage(bitmap,0,0);const pixels=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
   let minX=bitmap.width,minY=bitmap.height,maxX=-1,maxY=-1,clear=false;
   for(let y=0,i=3;y<bitmap.height;y++)for(let x=0;x<bitmap.width;x++,i+=4){const a=pixels[i]!;if(a===0){clear=true;continue;}minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
   if(maxX<0)throw Error('No visible artwork.');const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
   if(run===serial.current)setArt({name:file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').slice(0,120),sha256:hash,width:bitmap.width,height:bitmap.height,inkWidth:maxX-minX+1,inkHeight:maxY-minY+1,transparent:clear});
  }finally{bitmap.close();}}catch(e){if(run===serial.current)setError(e instanceof Error?e.message:'Artwork analysis failed.');}finally{if(run===serial.current)setBusy(false);}}
 async function loadDesign(design:typeof designs[number]){
   setBusy(true);setError('');
   try {
     const res=await fetch('/api/admin/merchize/drop20?id='+design.n,{cache:'no-store'});
     if(!res.ok)throw Error('Open this artwork in the authenticated Studio preview.');
     const file=new File([await res.blob()],design.name+'.png',{type:'image/png'});
     setSelected('3001US');
     await artwork(file,design.color);
   } catch(e) {setError(e instanceof Error?e.message:'Cannot load artwork');setBusy(false);}
 }
 async function importCatalog(file:File){try{setError('');if(file.size>30_000_000)throw Error('Catalog exceeds 30 MB.');setLive(null);setColors([]);setCatalog(parseCatalog(JSON.parse(await file.text())));setCatalogStatus('fallback');}catch(e){setError(e instanceof Error?e.message:'Catalog import failed.');}}
 async function importEvidence(file:File){try{setError('');if(file.size>2_000_000)throw Error('Evidence exceeds 2 MB.');const raw=JSON.parse(await file.text());const x=raw?.schema==='vibeflex-studio-pilot-checkpoint-v1'&&raw.product?.nativeDesignerPersisted===true&&Array.isArray(raw.variants)?{model:raw.variants[0]?.sku?.slice(0,6),productId:raw.product.merchizeProductId,nativeCreated:true,variants:raw.variants.map((v:{pilotSellerSku?:string;sku?:string;pilotMapped?:boolean;pilotArtworkSets?:number})=>({sellerSku:v.pilotSellerSku,supplierSku:v.sku,artworkAssigned:v.pilotMapped===true&&(v.pilotArtworkSets??0)>0}))}:raw;if(typeof x?.productId!=='string'||!x.productId||typeof x.model!=='string'||x.nativeCreated!==true||!Array.isArray(x.variants)||x.variants.length>300||!x.variants.every((v:unknown)=>v!==null&&typeof v==='object'&&typeof (v as Record<string,unknown>).sellerSku==='string'&&typeof (v as Record<string,unknown>).supplierSku==='string'&&typeof (v as Record<string,unknown>).artworkAssigned==='boolean'))throw Error('Import a native product evidence JSON with model, productId, nativeCreated and variant mappings.');setNative(x as NativeEvidence);setSelected(x.model);setChannel([]);}catch(e){setError(e instanceof Error?e.message:'Evidence import failed.');}}
 function download(){if(!art)return;const url=URL.createObjectURL(new Blob([JSON.stringify({schema:'studio-merchize-review-v3',placement:designs.find(d=>d.sha256===art.sha256)?.placement,artwork:art,liveCatalog:live,selectedColors:colors,plans,nativeEvidence:native,channelSellerSkus:channel,reconciliation:result,release:false},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='Studio-Merchize-Review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 const field='block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm';
 return <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 text-slate-900">
  <div><h2 className="text-xl font-semibold">Merchize → TikTok collection builder</h2><p className="mt-1 text-sm text-slate-600">Upload one original design. Studio automatically reads the connected supplier catalog and builds product copy, variants and placement for up to ten product formats. Private preview; no order or listing is submitted.</p></div>
  <details className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">490 Movement · Artwork 14–20</summary>
    <p className="my-2 text-sm">Select a graphic to check the 3001US tee in its proposed color. Center front, 3 inches below the collar seam. Faith Script is vertical, 14 inches tall on XL. Measure from the bottom front collar seam to the first visible ink.</p>
    <div className="grid gap-2 sm:grid-cols-2">{designs.map(d=><button type="button" disabled={busy} className="rounded border p-2 text-left text-sm hover:bg-blue-50" key={d.n} onClick={()=>void loadDesign(d)}>
      {d.n} · {d.name}<span className="block text-xs text-slate-600">{d.color} · {d.width} × {d.height} px</span></button>)}</div>
    <section className="mt-4 rounded border p-3 text-sm"><strong>Faith Script · Royal Blue compression top</strong><p>Long sleeves, mock neck. White vertical logo on {compression.placement.toLowerCase()}, {compression.heightIn} inches tall. Separate style pending supplier match.</p><a className="underline" href="/api/admin/merchize/drop20?id=21" download="Faith-Compression.png">Download white chest artwork</a></section>
  </details>
  <div className="grid gap-4 md:grid-cols-2"><label className="text-sm font-semibold">Artwork<input className={field} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void artwork(f);}}/></label><div className="space-y-2 text-sm"><p className="font-medium">Supplier catalog: {catalogStatus==='live'?'Connected — catalog read':catalogStatus==='reading'?'Reading supplier variants…':catalogStatus==='auth'?'Admin authentication required':catalogStatus==='fallback'?'Imported snapshot (not live)':catalogStatus==='error'?'Read unavailable':'Reads automatically on upload'}</p>{catalogStatus==='auth'&&<a className="block font-medium text-blue-700" href="/api/admin/merchize/catalog" target="_blank" rel="noreferrer">Authenticate catalog connection</a>}<button type="button" className="rounded border px-2 py-1" onClick={()=>void refreshCatalog()}>Refresh catalog</button><details><summary className="cursor-pointer text-xs">Import a saved snapshot instead</summary><label className="text-xs">Merchize catalog JSON<input className={field} type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)void importCatalog(f);}}/></label></details></div></div>
  {busy&&<p role="status" className="text-sm">Analyzing native pixels…</p>}{error&&<p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
  {live&&art&&<ExistingTee key={live.checkedAt} catalog={live}/>}{live&&art&&<div className="space-y-2"><p className="text-sm font-medium">{Object.keys(live.models).length}/10 models returned by Merchize • {Object.values(live.models).reduce((n,p)=>n+p.variants.length,0)} exact catalog SKUs (not inventory)</p><label className="text-sm">Garment colors (hold Ctrl/Cmd to select multiple; none = all)<select multiple className={field} value={colors} onChange={e=>setColors(Array.from(e.target.selectedOptions,o=>o.value))}>{availableColors.map(c=><option key={c}>{c}</option>)}</select></label></div>}{art&&<div className="space-y-3"><p className="text-sm">{art.name} · {art.inkWidth} × {art.inkHeight} artwork pixels · {art.transparent?'Transparency detected':'Opaque background: review needed'}</p><div className="grid gap-2 sm:grid-cols-2">{plans.map(p=><button key={p.planId} type="button" aria-pressed={selected===p.model} onClick={()=>setSelected(p.model)} className={'rounded-lg border p-3 text-left '+(selected===p.model?'border-blue-600 bg-blue-50':'border-slate-200')}><span className="block font-medium">{p.title}</span><span className="block text-xs text-slate-600">{p.model} · {p.variants.length} catalog SKUs · {p.effectivePPIAtTarget} PPI at target{"apiReadyVariantCount" in p && <> · {String(p.apiReadyVariantCount)} with option codes</>}</span><span className="text-xs text-amber-700">{p.variants.length?'Review required':'Catalog match unavailable'}</span></button>)}</div></div>}
  {plan&&<div className="rounded-lg border border-slate-200 p-4"><h3 className="font-semibold">{plan.title} · {plan.placement}</h3><p className="mt-1 text-sm">{plan.description}</p><p className="text-xs text-slate-600">Tags: {plan.tags.join(', ')}</p><p className="text-sm text-slate-600">Target {plan.targetWidthIn} × {plan.targetHeightIn} in; native 300 PPI fit {plan.proposedWidthIn} × {plan.proposedHeightIn} in. Template not verified.</p><p className="mt-2 text-sm font-medium">Verified catalog identifiers (not inventory)</p><div className="max-h-36 overflow-auto text-xs text-slate-600">{plan.variants.map(v=><div key={v.sku}>{live&&live.models[plan.model]?.variants.some(x=>x.sku===v.sku&&(!x.colorHex||!x.sizeValue))&&<strong>Missing codes · </strong>}{v.color} / {v.size} — {v.sku} — {v.baseCostUSD===null?'Cost unquoted':`$${v.baseCostUSD.toFixed(2)} base`}</div>)}</div><ul className="list-disc pl-5 text-sm text-amber-800">{plan.holds.map(h=><li key={h}>{h}</li>)}</ul></div>}
  <div className="space-y-2 border-t border-slate-200 pt-4"><h3 className="font-semibold">Native product → channel reconciliation</h3><a href="/api/admin/merchize/readback" target="_blank" rel="noreferrer" className="inline-block rounded border border-slate-300 px-3 py-2 text-sm font-medium text-blue-700">Read configured native pilot (admin only)</a><label className="block text-sm">Native Merchize readback JSON<input className={field} type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)void importEvidence(f);}}/></label><label className="block text-sm">Observed TikTok seller SKUs (one per line)<textarea className={field} rows={3} value={channel.join('\n')} onChange={e=>setChannel(e.target.value.split('\n'))}/></label>{mappingError&&<p className="text-sm text-amber-800">{mappingError}</p>}{result&&<p role="status" className="text-sm">{result.mapped.length} native variant attachments reported by imported evidence; {result.channelMatches.length} exact TikTok SKU matches; {result.unmatched.length} unresolved. Fulfillment unproven.</p>}</div>
  {art&&<Pricing/>}
  <button type="button" disabled={!art||busy} className="rounded bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-40" onClick={download}>Export private review package</button><p className="text-xs text-slate-500">Native creation and artwork attachment use the private, approval-gated operator API. This panel never publishes listings or sends orders.</p>
 </section>;
}

