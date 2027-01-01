import { timingSafeEqual } from 'node:crypto';
import { getDropArtwork } from '@/lib/drop20-artwork';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
  const headers={'Cache-Control':'private, no-store','Vary':'Authorization'};
  const password=process.env.STUDIO_ADMIN_PASSWORD?.trim();
  if(!password || process.env.VERCEL_ENV!=='preview' ||
     process.env.VERCEL_GIT_COMMIT_REF!=='studio/merchize-native-preflight')
    return new Response(null,{status:404,headers});
  const account=process.env.STUDIO_ADMIN_USER?.trim()||'vibeflex';
  const expected=Buffer.from('Basic '+Buffer.from(account+':'+password).toString('base64'));
  const actual=Buffer.from(request.headers.get('authorization')||'');
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))
    return new Response(null,{status:401,headers:{...headers,'WWW-Authenticate':'Basic realm="VibeFlex Studio Admin"'}});
  const id=Number(new URL(request.url).searchParams.get('id'));
  try{
    return new Response(new Uint8Array(await getDropArtwork(id)),{headers:{...headers,'Content-Type':'image/png','X-Content-Type-Options':'nosniff'}});
  }catch{return new Response(null,{status:404,headers});}
}
