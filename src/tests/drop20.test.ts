import {test,expect,vi,afterEach} from 'vitest';
import designs from '../lib/drop20.json';
import {GET} from '../app/api/admin/merchize/drop20/route';
afterEach(()=>vi.unstubAllEnvs());
test('only the seven additional artworks are in this drop',()=>{
 expect(designs.map(d=>d.n)).toEqual([14,15,16,17,18,19,20]);
 expect(new Set(designs.map(d=>d.sha256)).size).toBe(7);
 expect(designs.every(d=>d.transparent&&(d.n===18 ? d.height===4800 && d.width<d.height : d.width===4500)&&d.height*d.width<40000000)).toBe(true);
});
test('artwork stays private and rejects invalid ids',async()=>{
 const req=new Request('https://studio.invalid/?id=14');
 vi.stubEnv('STUDIO_ADMIN_PASSWORD','fixture');
 vi.stubEnv('VERCEL_ENV','production');
 expect((await GET(req)).status).toBe(404);
 vi.stubEnv('VERCEL_ENV','preview');
 vi.stubEnv('VERCEL_GIT_COMMIT_REF','studio/merchize-native-preflight');
 vi.stubEnv('STUDIO_ADMIN_USER','test');
 expect((await GET(req)).status).toBe(401);
 const invalid=new Request('https://studio.invalid/?id=22',{headers:{authorization:'Basic '+btoa('test:fixture')}});
 expect((await GET(invalid)).status).toBe(404);
});
