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
  if (shop.id !== VFS_SHOP_ID || shop.myshopifyDomain !== VFS_DOMAIN) {
    console.log('VFS_CHECK domain=MATCH admin=MISMATCH');
    return;
  }
  console.log('VFS_CHECK domain=MATCH admin=VERIFIED');
  try {
    const result = await adminGraphql<{publication:{catalog:{title:string}}}>(
      'query VerifyChannel { publication(id:"gid://shopify/Publication/131482222830"){ catalog { title } } }'
    );
    console.log(result.publication?.catalog?.title?.endsWith(' for TikTok')
      ? 'VFS_CHANNEL shopify=VERIFIED' : 'VFS_CHANNEL shopify=UNVERIFIED');
  } catch {
    console.log('VFS_CHANNEL shopify=UNVERIFIED');
  }
}
check().catch(() => console.log('VFS_CHECK domain=MATCH admin=UNVERIFIED'));
