import { env, VFS_DOMAIN, VFS_SHOP_ID } from '../src/lib/env';
import { adminGraphql } from '../src/integrations/shopify/admin-client';

async function check(mode: string) {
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
  console.log('VFS_CHECK domain=MATCH admin=VERIFIED mode=' + mode);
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
// Classify failures without logging Shopify responses, credentials or account details.
async function probe(mode: string) {
  try {
    await check(mode);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    const reason = message.startsWith('Shopify rejected') ? 'AUTH_REJECTED'
      : message.startsWith('Shopify refused') ? 'OAUTH_REJECTED'
      : message.startsWith('Shopify Admin GraphQL') ? 'GRAPHQL_ERROR'
      : message.startsWith('Shopify Admin API error') ? 'HTTP_ERROR'
      : message.startsWith('Shopify Admin API is not configured') ? 'CONFIG_MISSING'
      : 'REQUEST_FAILED';
    console.log('VFS_CHECK admin=' + reason + ' mode=' + mode);
    return reason;
  }
}
async function run() {
  const token = process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN;
  const result = await probe(env.shopifyAdminToken() ? 'static' : 'oauth');
  if (result === 'AUTH_REJECTED' && token && env.shopifyClientId() && env.shopifyClientSecret()) {
    // Only this read-only build subprocess tries the configured alternative.
    delete process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN;
    try { await probe('oauth'); }
    finally { process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN = token; }
  }
}
void run();
