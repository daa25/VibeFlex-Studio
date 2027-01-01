import { matchLineup } from '@/lib/launch-match';
import {timingSafeEqual} from 'node:crypto';
import {MerchizeApi} from '@/lib/merchize-api';
import {loadLiveCatalog} from '@/lib/merchize-collection';
export const runtime='nodejs';export const dynamic='force-dynamic';export const maxDuration=60;
const headers={'Cache-Control':'private, no-store','Vary':'Authorization'};
export async function GET(req:Request){
 const pass=process.env.STUDIO_ADMIN_PASSWORD?.trim(),user=process.env.STUDIO_ADMIN_USER?.trim()||'vibeflex';
 if(!pass)return Response.json({status:'ADMIN_AUTH_NOT_CONFIGURED',release:false},{status:503,headers});
 const auth=req.headers.get('authorization')??'';let valid=false;
 try{if(auth.startsWith('Basic ')){const a=Buffer.from(auth.slice(6),'base64'),b=Buffer.from(user+':'+pass);valid=a.length===b.length&&timingSafeEqual(a,b)}}catch{}
 if(!valid)return Response.json({status:'AUTH_REQUIRED',release:false},{status:401,headers:{...headers,'WWW-Authenticate':'Basic realm="VibeFlex Studio Admin", charset="UTF-8"'}});
 if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_GIT_COMMIT_REF!=='studio/merchize-native-preflight'||process.env.MERCHIZE_WRITE_ENABLED!=='false')return Response.json({status:'PREVIEW_READ_ONLY_REQUIRED',release:false},{status:403,headers});
 const base=process.env.MERCHIZE_API_BASE_URL?.trim(),token=process.env.MERCHIZE_API_TOKEN?.trim();
 if(!base||!token)return Response.json({status:'MERCHIZE_NOT_CONFIGURED',release:false},{status:503,headers});
 try{const api=new MerchizeApi({base,token});const catalog=await loadLiveCatalog((search,page)=>api.readCatalog(search,page));const review=new URL(req.url).searchParams.get('review')==='launch';
    return Response.json(review?{...catalog,lineup:matchLineup(catalog)}:catalog,{headers});}catch{return Response.json({status:'CATALOG_READ_FAILED',release:false},{status:502,headers})}
}
