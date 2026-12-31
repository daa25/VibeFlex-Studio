// Read-only preview check. Never send provider responses, IDs or credentials to logs.
async function checkChannel() {
  if (process.env.VERCEL_ENV !== 'preview' ||
      process.env.VERCEL_GIT_COMMIT_REF !== 'studio/merchize-native-preflight') return;
  const key = process.env.PRINTIFY_API_KEY?.trim();
  if (!key) return console.log('CHANNEL_READBACK missing_key');
  const get = async (path:string) => {
    const res = await fetch('https://api.printify.com/v1/shops'+path,{
      method:'GET', redirect:'error', signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+key,'User-Agent':'VibeFlex Studio'}
    });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  };
  const shops = await get('.json');
  const shop = shops.find((s:{id:number})=>String(s.id)==='22681616');
  if (!shop) return console.log('CHANNEL_READBACK shop_unavailable');
  const tiktok = /tiktok/i.test(shop.sales_channel);
  const vfs = /vibe\s*flex/i.test(shop.title);
  console.log('CHANNEL_READBACK tiktok='+tiktok+' vibeflex='+vfs);
  if (!tiktok || !vfs) return;
  let total=0,visible=0,linked=0,variants=0,matched=0,linkedMatches=0;
  for(let page=1;page<=10;page++){
    const data=await get('/22681616/products.json?limit=50&page='+page);
    for(const product of data.data){
      total++;
      if(product.visible===true)visible++;
      if(product.external?.id)linked++;
      if(/uncooked|490 movement|walk by faith|70[×x]7/i.test(product.title)){
        matched++;
        if(product.external?.id)linkedMatches++;
        variants+=product.variants.filter((v:{is_enabled:boolean})=>v.is_enabled).length;
      }
    }
    if(!data.next_page_url){
      console.log('CHANNEL_READBACK '+JSON.stringify({total,visible,linked,matched,linkedMatches,variants}));
      return;
    }
  }
  console.log('CHANNEL_READBACK incomplete');
}
checkChannel().catch(err=>console.log('CHANNEL_READBACK failed='+(/^\d{3}$/.test(err.message)?err.message:'unavailable')));
