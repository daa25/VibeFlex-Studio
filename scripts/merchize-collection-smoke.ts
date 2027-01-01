import { matchLineup } from '../src/lib/launch-match';
import { tees, reviewTee, type Tee } from '../src/lib/tee-shipping';
/** Only runs in private existing preview with writes off. Logs aggregate data, not secrets or raw responses. */
import { getDropArtwork } from '../src/lib/drop20-artwork';
import designs from '../src/lib/drop20.json';
import {MerchizeApi} from '../src/lib/merchize-api';
import {GET as readback} from '../src/app/api/admin/merchize/readback/route';
import {loadLiveCatalog,planCollection} from '../src/lib/merchize-collection';
const assets=[{name:'UNCOOKED 70x7',sha256:'ad00fbff351d105093dd5f9ac3f81508e481a1e51cf4504a64e420f19dce3a04',width:3600,height:3646,inkWidth:3560,inkHeight:3606,transparent:true},{name:'490 Gold',sha256:'d5f0e52b57c177e2ca7da566498054464d90110f1c531ef19c42914a87f7e142',width:1774,height:887,inkWidth:1774,inkHeight:887,transparent:true}];
async function smoke(){
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='studio/merchize-native-preflight'||process.env.MERCHIZE_WRITE_ENABLED!=='false'){console.log('STUDIO_COLLECTION_SMOKE scope=SKIPPED');return;}
 const base=process.env.MERCHIZE_API_BASE_URL,token=process.env.MERCHIZE_API_TOKEN;if(!base||!token){console.log('STUDIO_COLLECTION_SMOKE status=CONFIG_MISSING');return;}
 const original=globalThis.fetch;let calls=0;const api=new MerchizeApi({base,token,fetch:async(url,init)=>{if(init.method!=='GET'||!url.startsWith(base.trim().replace(/\/$/,'')+'/product/catalog?'))throw Error('Read-only smoke allowlist');const res=await original(url,init);calls++;console.log('STUDIO_COLLECTION_SMOKE provider_http='+res.status);return res;}});
 const c=await loadLiveCatalog((q,p)=>api.readCatalog(q,p));const all=Object.values(c.models).flatMap(m=>m.variants),codes=all.filter(v=>v.colorHex&&v.sizeValue);console.log(`STUDIO_COLLECTION_SMOKE status=CATALOG_READ models=${Object.keys(c.models).length} variants=${all.length} exact_option_codes=${codes.length} calls=${calls} missing=${c.missingModels.join(',')||'none'}`);
 for (const row of matchLineup(c).filter(r=>r.n<14 && r.model)) {
   const sizes=['XS','S','M','L','XL','2XL','3XL','4XL','5XL'].filter(size=>row.options.some(v=>v.size===size));
   console.log('LINEUP n='+row.n+' sizes='+sizes.join(',')+' coded='+row.options.length+' missing='+row.missingCodes+' release=false');
 }
 const xl=c.models["3001US"]?.variants.filter(v=>v.size.toUpperCase()==="XL")??[];
 for(const color of ["Black","Royal","Royal Blue","True Royal","Cream","Natural","Soft Cream"]){
  const rows=xl.filter(v=>v.color.toLowerCase()===color.toLowerCase());
  console.log("XL_CHECK "+color+" matches="+rows.length+" coded="+rows.filter(v=>v.colorHex&&v.sizeValue).length);
 }
 for(const art of assets){const p=planCollection(art,c,['Black']);console.log(`STUDIO_COLLECTION_SMOKE artwork=${art.name.replace(/ /g,'_')} plans=${p.length} actual_black_models=${p.filter(x=>x.variants.length>0).length} variant_candidates=${p.reduce((n,x)=>n+x.variants.length,0)} option_code_candidates=${p.reduce((n,x)=>n+x.apiReadyVariantCount,0)} target_ppi_pass=${p.filter(x=>x.effectivePPIAtTarget>=300).length} release=false`);}
 for(const d of designs){
  try {
   await getDropArtwork(d.n);
   const tee=planCollection(d,c,[d.color]).find(p=>p.model==='3001US')!;
   const sizes=['XS','S','M','L','XL','2XL','3XL'].filter(size=>tee.variants.some(v=>v.size===size&&v.singleTikTokPackage&&!tee.missingCodes.includes(v.sku)));
   console.log('PACKED_TEE art='+d.n+' sizes='+sizes.join(',')+' total='+tee.variants.length+' release=false');
   console.log('DROP20 verified='+d.n+' rows='+tee.variants.length+' coded='+tee.apiReadyVariantCount+' ppi='+tee.effectivePPIAtTarget+' release=false');
  }catch{console.log('DROP20 unavailable='+d.n);}
 }
 const pass=process.env.STUDIO_ADMIN_PASSWORD?.trim();
 const user=process.env.STUDIO_ADMIN_USER?.trim()||'vibeflex';
 if(!pass)return;
 const authorization='Basic '+Buffer.from(user+':'+pass).toString('base64');
 for (const key of Object.keys(tees) as Tee[]) {
   try {
     const res=await readback(new Request('https://studio.invalid/api/admin/merchize/readback?product='+key,{headers:{authorization}}));
     if (!res.ok) throw Error();
     const check=reviewTee(c,key,await res.json());
     console.log('TEE_SHIPPING product='+key+' matched='+check.rows.length+' packed='+check.rows.filter(r=>r.package).length+' priceReview='+check.rows.filter(r=>r.priceNeedsReview).length+' release=false');
   } catch { console.log('TEE_SHIPPING product='+key+' status=UNVERIFIED release=false'); }
 }
}
smoke().catch(()=>{console.log('STUDIO_COLLECTION_SMOKE status=CATALOG_READ_FAILED release=false');});
