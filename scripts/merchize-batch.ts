/** Private operator pipeline. One artwork, exact provider catalog, 5–10 hidden products.
 * No storefront publishing/payment/stock/warehouse operations. Never retry an unknown write. */
import {readFile,mkdir,open} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {loadLiveCatalog,planCollection} from '../src/lib/merchize-collection';
import {MerchizeApi,apiBase,createOperation,mutationDigest,prepareHiddenProduct,reconcileVariantReadback,sharedArtworkOperation,type ApprovedVariant} from '../src/lib/merchize-api';
import {MODELS,type Artwork} from '../src/lib/merchize-preflight';
const sha=(s:string|Uint8Array)=>createHash('sha256').update(s).digest('hex');
const [mode,path]=process.argv.slice(2);
type Config={artwork:Artwork;artworkPath:string;models:string[];colors:string[];priceByModel:Record<string,number>;existingModels:string[]};
async function run(){
 if(!path||!['prepare','create'].includes(mode??''))throw Error('Usage: merchize-batch.ts prepare|create configuration.json');
 const cfg=JSON.parse(await readFile(path,'utf8')) as Config;
 if(!Array.isArray(cfg.models)||cfg.models.length<5||cfg.models.length>10||new Set(cfg.models).size!==cfg.models.length||cfg.models.some(m=>!MODELS.some(x=>x[0]===m)))throw Error('Choose 5–10 unique supported models');
 if(!Array.isArray(cfg.existingModels)||cfg.models.some(m=>cfg.existingModels.includes(m)))throw Error('Exclude existing design/model combinations; review supplier first');
 if(!Array.isArray(cfg.colors)||!cfg.colors.length||cfg.colors.some(c=>typeof c!=='string'||!c.trim()))throw Error('Choose reviewed garment colors for the original artwork');
 const bytes=new Uint8Array(await readFile(cfg.artworkPath));const hash=sha(bytes);
 if(hash!==cfg.artwork.sha256||bytes.length>30_000_000)throw Error('Artwork fingerprint mismatch or file too large');
 const png=bytes.length>8&&[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b),jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(!png&&!jpeg)throw Error('Original PNG/JPEG required');
 const file={bytes,name:basename(cfg.artworkPath),mime:png?'image/png':'image/jpeg'};
 const base=apiBase(process.env.MERCHIZE_API_BASE_URL??''),api=new MerchizeApi({base,token:process.env.MERCHIZE_API_TOKEN??''});
 const catalog=await loadLiveCatalog((s,p)=>api.readCatalog(s,p));const plans=planCollection(cfg.artwork,catalog,cfg.colors);
 const products=cfg.models.map(model=>{
  const plan=plans.find(p=>p.model===model)!;if(!plan.variants.length||plan.variants.length>300)throw Error('No exact or excessive variants for '+model);
  const price=cfg.priceByModel[model];const selected:ApprovedVariant[]=plan.variants.map(v=>{
   const exact=catalog.models[model]?.variants.find(x=>x.sku===v.sku);if(!exact?.colorHex||!exact.sizeValue)throw Error('Missing provider code: '+v.sku);
   return {sku:v.sku,colorHex:exact.colorHex,sizeValue:exact.sizeValue,retailPrice:price!};
  });
  const body=prepareHiddenProduct({tenant:'vibeflex-sports',designSha256:hash,model,title:plan.title,description:plan.description,tags:plan.tags,catalog:plan.variants,selected});
  return {model,body,placement:plan.placement,ppi:plan.effectivePPIAtTarget,holds:plan.holds};
 });
 // Digests bind every exact API payload, account and original bytes. Only this full manifest is approved.
 const digest=sha(JSON.stringify({schema:'studio-native-batch-v1',base,designSha256:hash,artworkName:file.name,mime:file.mime,products}));
 if(mode==='prepare'){console.log(JSON.stringify({digest,designSha256:hash,products,release:false},null,2));return;}
 if(process.env.MERCHIZE_WRITE_ENABLED!=='true'||process.env.MERCHIZE_APPROVED_BATCH_DIGEST!==digest)throw Error('Exact batch digest and explicit write approval required');
 const journal=process.env.MERCHIZE_WRITE_JOURNAL;if(!journal)throw Error('Persistent private journal required');const dir=resolve(journal);await mkdir(dir,{recursive:true,mode:0o700});
 const claim=async(key:string,record:unknown)=>{const h=await open(resolve(dir,key+'.json'),'wx',0o600);try{await h.writeFile(JSON.stringify(record));await h.sync();}finally{await h.close();}};
 // Exclusive model-level claims guard reuse even when a price changes. No automatic retry/resume.
 for(const p of products){
  const operation=createOperation(p.body),opDigest=mutationDigest(base,operation),modelKey=sha(JSON.stringify([base,'vibeflex-sports',hash,p.model]));
  const created=await api.createHidden(p.body,{writeEnabled:true,approvedDigest:opDigest,claim:async()=>claim(modelKey,{batchDigest:digest,model:p.model,state:'ATTEMPT_CLAIMED_DO_NOT_RETRY',at:new Date().toISOString()})});
  await claim(modelKey+'.created',{productId:created.productId,model:p.model,flags:created.providerFlags,batchDigest:digest});
  if(created.providerFlags.active!==false)throw Error('Provider did not confirm inactive product; inspect immediately');
  const read=reconcileVariantReadback(created.productId,p.body,await api.readVariants(created.productId));
  if(!read.exact)throw Error('Variant readback mismatch; inspect created record, do not retry');
  const op=sharedArtworkOperation(created.productId,file),artDigest=mutationDigest(base,op);
  const artwork=await api.uploadSharedArtwork(created.productId,file,{writeEnabled:true,approvedDigest:artDigest,claim:async()=>claim(modelKey+'.artwork',{batchDigest:digest,productId:created.productId,state:'ATTEMPT_CLAIMED_DO_NOT_RETRY',at:new Date().toISOString()})});
  const receipt={model:p.model,productId:created.productId,variantCount:read.read,exactVariantReadback:read.exact,artworkStatus:artwork.status,artworkVerified:false,mockupsVerified:false,tiktokPublished:false,release:false};
  await claim(modelKey+'.receipt',receipt);console.log(JSON.stringify(receipt));
 }
}
run().catch(()=>{console.error('Batch stopped. Inspect private configuration, exact approval, journal and provider state before any retry. No release asserted.');process.exitCode=1;});
