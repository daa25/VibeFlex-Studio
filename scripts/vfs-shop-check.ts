import { env, VFS_DOMAIN, VFS_SHOP_ID } from '../src/lib/env';
import { adminGraphql } from '../src/integrations/shopify/admin-client';

async function check() {
  if (process.env.VERCEL_ENV !== 'preview' ||
      process.env.VERCEL_GIT_COMMIT_REF !== 'studio/merchize-native-preflight') return;
  if (!env.shopDomain()) {
    console.log('VFS_CHECK domain=BLOCKED');
    return;
  }
  const { shop } = await adminGraphql<{shop:{id:string;myshopifyDomain:string}}>(
    'query VerifyDestination { shop { id myshopifyDomain } }'
  );
  console.log(shop.id === VFS_SHOP_ID && shop.myshopifyDomain === VFS_DOMAIN
    ? 'VFS_CHECK domain=MATCH admin=VERIFIED' : 'VFS_CHECK domain=MATCH admin=MISMATCH');
}
check().catch(() => console.log('VFS_CHECK domain=MATCH admin=UNVERIFIED'));
