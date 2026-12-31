import {test} from 'vitest';import assert from 'node:assert/strict';
import {loadLiveCatalog,planCollection,suggestPrice} from '../lib/merchize-collection';
import {MODELS} from '../lib/merchize-preflight';
import {MerchizeApi,sharedArtworkOperation,mutationDigest} from '../lib/merchize-api';
const model=(sku:string,code='US')=>({sku,title:sku,fulfillment_location:{code},variants:[{sku:sku+'BLACKXL',attributes:[{name:'color',type:'color',value_text:'Black',value_code:'black',color_code:'#000000'},{name:'size',type:'size',value_text:'XL',value_code:'xl'}],tiers:[{name:'tier1',price:8.4}],shipping_prices:[{to_zone:'US',to_country:'all',first_item:4}]}]});
const art={name:'UNCOOKED',sha256:'a'.repeat(64),width:3600,height:3646,inkWidth:3560,inkHeight:3606,transparent:true};
test('one provider request generates ten product plans with exact sellable-identity candidates',async()=>{const c=await loadLiveCatalog(async(s,p)=>{assert.equal(s,MODELS.map(x=>x[0]).join(','));assert.equal(p,1);return {products:MODELS.map(x=>model(x[0])),limit:50,total:10}});const plans=planCollection(art,c,['Black']);assert.equal(plans.length,10);assert(plans.every(p=>p.variants.length===1&&p.apiReadyVariantCount===1&&p.status==='HOLD'&&!p.release));assert.equal(c.models['3001US']!.variants[0]!.usFirstItemShippingUSD,4);assert.equal(c.models['3001US']!.variants[0]!.colorHex,'#000000');assert.equal(c.models['3001US']!.variants[0]!.sizeValue,'xl');});
test('does not fabricate model, codes, stock, cost or wrong-location variants',async()=>{const x=model('3001US');x.variants[0]!.attributes[0]!.color_code='unknown';x.variants[0]!.tiers.push({name:'tier2',price:7.2});const c=await loadLiveCatalog(async()=>({products:[x,model('3501US','VN')],total:2}));const p=planCollection(art,c);assert.equal(c.models['3001US']!.variants[0]!.baseCostUSD,null);assert.equal(p[0]!.apiReadyVariantCount,0);assert.equal(p[1]!.variants.length,0);assert.equal(p[0]!.inventory,null);assert.equal(p[0]!.retailPrice,null);});
test('pagination, repeated exact model and malformed data fail closed',async()=>{const c=await loadLiveCatalog(async(_s,p)=>({products:p===1?[model('3001US')]:[model('3001US')],limit:1,total:2}));assert(!c.models['3001US']);await assert.rejects(loadLiveCatalog(async()=>({wrong:[]})));});
test('pricing uses all costs and rates, never approves prices',()=>{const r=suggestPrice({baseCost:8,decoration:7,labels:1,packaging:1.5,inboundFreight:.75,brandShipping:0,other:.5,fixedFee:.3,platformFeeRate:.02,paymentFeeRate:.029,returnReserveRate:.03,targetMarginRate:.45});assert.equal(r.approved,false);assert(r.suggestedPrice>39);assert.throws(()=>suggestPrice({baseCost:8,decoration:0,labels:0,packaging:0,inboundFreight:0,brandShipping:0,other:0,fixedFee:0,platformFeeRate:.5,paymentFeeRate:.5,returnReserveRate:0,targetMarginRate:0}));});
test('shared artwork binary attaches once to new product, is hash-bound and not verification',async()=>{const base='https://seller.merchize.com/example/bo-api',file={bytes:new Uint8Array([137,80,78,71]),name:'original.png',mime:'image/png'},op=sharedArtworkOperation('product1',file);let calls=0;const api=new MerchizeApi({base,token:'fixture',fetch:async(url,init)=>{calls++;assert.equal(url,base+'/artwork/artworks?product_id=product1');assert(init.body instanceof FormData);assert(init.body.get('front') instanceof Blob);return Response.json({success:true});}});const r=await api.uploadSharedArtwork('product1',file,{writeEnabled:true,approvedDigest:mutationDigest(base,op),claim:async()=>{}});assert.equal(calls,1);assert.equal(r.artworkVerified,false);assert.equal(r.release,false);});

import {matchUncookedTee} from '../lib/merchize-collection';
test('existing tee comparison leaves unknown sizes unresolved and rejects duplicate evidence',async()=>{
 const c=await loadLiveCatalog(async()=>({products:[model('3001US')]}));
 const variants=Array.from({length:11},(_,i)=>({supplierSku:i?'unknown'+i:'3001USBLACKXL'}));
 const data={product:'uncooked',productId:'6b33ba8af0afce4369c55f0b',status:'VARIANTS_READ_ONLY',exactSupplierSkus:true,variants};
 const result=matchUncookedTee(c,data);
 assert.equal(result.matched,1);
 assert.equal(result.rows[1]?.size,null);
 assert.equal(result.release,false);
 assert.throws(()=>matchUncookedTee(c,{...data,exactSupplierSkus:false}));
 variants[1]=variants[0]!;
 assert.throws(()=>matchUncookedTee(c,data));
});
test('missing codes are visible in review and never silently dropped',async()=>{
 const x=model('3001US');
 x.variants[0]!.attributes[1]!.value_code='';
 const c=await loadLiveCatalog(async()=>({products:[x]}));
 const plan=planCollection(art,c,['Black'])[0]!;
 assert.deepEqual(plan.missingCodes,['3001USBLACKXL']);
 assert.equal(plan.variants.length,1);
 assert(plan.holds.some(h=>h.includes('Batch creation blocked')));
});
