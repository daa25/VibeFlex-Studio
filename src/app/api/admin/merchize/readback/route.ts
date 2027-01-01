import { timingSafeEqual } from 'node:crypto';
import { tees } from '@/lib/tee-shipping';
import { MerchizeApi } from '@/lib/merchize-api';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const noStore={'Cache-Control':'private, no-store'};
function authorized(req:Request):boolean{
  const pass=process.env.STUDIO_ADMIN_PASSWORD?.trim();
  if(!pass)return false;
  const user=process.env.STUDIO_ADMIN_USER?.trim()||'vibeflex';
  const auth=req.headers.get('authorization')??'';
  if(!auth.startsWith('Basic '))return false;
  try{const supplied=Buffer.from(auth.slice(6),'base64'), expected=Buffer.from(user+':'+pass);return supplied.length===expected.length&&timingSafeEqual(supplied,expected);}catch{return false;}
}
export async function GET(req:Request){
  if(!process.env.STUDIO_ADMIN_PASSWORD?.trim())return Response.json({status:'ADMIN_AUTH_NOT_CONFIGURED'},{status:503,headers:noStore});
  if(!authorized(req))return Response.json({status:'AUTH_REQUIRED'},{status:401,headers:{...noStore,'WWW-Authenticate':'Basic realm="VibeFlex Studio Admin", charset="UTF-8"'}});
  const base=process.env.MERCHIZE_API_BASE_URL?.trim(), token=process.env.MERCHIZE_API_TOKEN?.trim();
  const alias=new URL(req.url).searchParams.get('product')??'sample';
  const pilot=process.env.MERCHIZE_PILOT_PRODUCT_ID?.trim();
  const allowed:Record<string,string|undefined>=Object.assign(Object.create(null),{
    sample:pilot,
    'paid-in-full':tees['paid-in-full'].id,
    'built-different':tees['built-different'].id,
    uncooked:tees.uncooked.id
  });
  if(!Object.prototype.hasOwnProperty.call(allowed,alias))return Response.json({status:'UNKNOWN_PILOT_PRODUCT',release:false},{status:404,headers:noStore});
  if(alias!=='sample'&&(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='studio/merchize-native-preflight'||process.env.MERCHIZE_WRITE_ENABLED!=='false'))
    return Response.json({status:'PREVIEW_READ_ONLY_REQUIRED',release:false},{status:403,headers:noStore});
  const productId=allowed[alias];
  if(!base||!token||!productId)return Response.json({status:'MERCHIZE_READBACK_NOT_CONFIGURED',release:false},{status:503,headers:noStore});
  try{
    const data=await new MerchizeApi({base,token}).readVariants(productId);
    const variants=data.map(raw=>{const v=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};return {id:typeof v._id==='string'?v._id:null,supplierSku:typeof v.sku==='string'?v.sku:null,retailPrice:typeof v.retail_price==='number'?v.retail_price:null};});
    const expected=alias==='sample'||alias==='built-different'?null:[...Array.from({length:5},(_,i)=>'3001US000ASPAA0'+(i+1)),...Array.from({length:6},(_,i)=>'3001US000BLKAA0'+(i+1))];
    const exactSupplierSkus=expected===null?null:variants.length===expected.length&&new Set(variants.map(v=>v.supplierSku)).size===expected.length&&expected.every(sku=>variants.some(v=>v.supplierSku===sku));
    return Response.json({status:'VARIANTS_READ_ONLY',product:alias,productId,variantCount:variants.length,expectedCount:expected?.length??null,exactSupplierSkus,variants,artworkVerified:false,fulfillmentVerified:false,tiktokVerified:false,release:false},{headers:noStore});
  }catch{return Response.json({status:'MERCHIZE_READBACK_FAILED',release:false},{status:502,headers:noStore});}
}
