/** Local/operator-only runner. Never import into a public or serverless write route. */
import { readFile, mkdir, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { MerchizeApi, prepareHiddenProduct, createOperation, artworkOperation, imageOperation, mutationDigest, reconcileVariantReadback, type ApprovedVariant, type ArtworkItem } from '../src/lib/merchize-api';
import { parseCatalog } from '../src/lib/merchize-preflight';

const [action, configPath] = process.argv.slice(2);
async function run(){
  if(!action || !configPath)throw Error('Usage: npx tsx scripts/merchize-native.ts <prepare|create|readback|artwork-preview|artwork|image-preview|image> <private-config.json>');
  const cfg=JSON.parse(await readFile(configPath,'utf8'));
  const base=process.env.MERCHIZE_API_BASE_URL??'';
  const prepare=async()=>{
    const catalog=parseCatalog(JSON.parse(await readFile(cfg.catalogPath,'utf8')));
    const selected=catalog[cfg.model]??[];
    return prepareHiddenProduct({tenant:cfg.tenant,designSha256:cfg.designSha256,model:cfg.model,title:cfg.title,description:cfg.description,tags:cfg.tags,catalog:selected,selected:cfg.selected as ApprovedVariant[]});
  };
  const approval={writeEnabled:process.env.MERCHIZE_WRITE_ENABLED==='true',approvedDigest:process.env.MERCHIZE_APPROVED_DIGEST??'',claim:async(digest:string)=>{
    const journal=process.env.MERCHIZE_WRITE_JOURNAL;
    if(!journal)throw Error('Persistent private write journal required');
    const dir=resolve(journal);await mkdir(dir,{recursive:true,mode:0o700});
    const file=await open(resolve(dir,digest+'.claim'),'wx',0o600);
    try{await file.writeFile(JSON.stringify({at:new Date().toISOString(),digest,state:'ATTEMPT_CLAIMED_DO_NOT_RETRY'}));await file.sync();}finally{await file.close();}
  }};
  const api=()=>new MerchizeApi({base,token:process.env.MERCHIZE_API_TOKEN??''});
  const print=(x:unknown)=>console.log(JSON.stringify(x,null,2));
  if(action==='prepare'){const body=await prepare();print({digest:mutationDigest(base,createOperation(body)),body,release:false});return;}
  if(action==='create'){const result=await api().createHidden(await prepare(),approval);print(result);return;}
  if(action==='readback'){const expected=await prepare();print(reconcileVariantReadback(cfg.productId,expected,await api().readVariants(cfg.productId)));return;}
  if(action==='artwork-preview'||action==='artwork'){
    const items=cfg.items as ArtworkItem[];
    if(!Array.isArray(items)||items.some(i=>Object.keys(i.artworks).some(s=>s!=='front')))throw Error('Only owner-approved front/chest artwork in this pilot');
    const op=artworkOperation(cfg.productId,items);
    if(action==='artwork-preview'){print({digest:mutationDigest(base,op),body:op.body,release:false});return;}
    // Confirm destination variant IDs are on this product before any artwork write.
    const actual=await api().readVariants(cfg.productId);
    const ids=new Set(actual.map(v=>v&&typeof v==='object'?(v as Record<string,unknown>)._id:null));
    if(items.some(i=>i.variant_ids.some(v=>!ids.has(v))))throw Error('Artwork destination variant does not belong to product');
    print(await api().queueVariantArtwork(cfg.productId,items,approval));return;
  }
  if(action==='image-preview'||action==='image'){
    const file={bytes:new Uint8Array(await readFile(cfg.imagePath)),name:cfg.imageName,mime:cfg.mime};
    const op=imageOperation(cfg.variantId,file);
    if(action==='image-preview'){print({digest:mutationDigest(base,op),variantId:cfg.variantId,release:false});return;}
    const actual=await api().readVariants(cfg.productId);
    if(!actual.some(v=>v&&typeof v==='object'&&(v as Record<string,unknown>)._id===cfg.variantId))throw Error('Image destination variant does not belong to product');
    print(await api().uploadVariantImage(cfg.variantId,file,approval));return;
  }
  throw Error('Unknown command');
}
// Error output deliberately avoids raw response bodies, paths, tokens, or config data.
run().catch(()=>{console.error('Merchize operation stopped. Check private configuration, approval, journal and provider readback before retrying.');process.exitCode=1;});
