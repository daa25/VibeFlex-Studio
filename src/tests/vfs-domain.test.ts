import { afterEach, expect, test, vi } from "vitest";
import { env, VFS_DOMAIN } from "../lib/env";
import { adminGraphql } from "../integrations/shopify/admin-client";
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
test("VibeFlex pilot rejects other stores before sending any Shopify credentials", async () => {
  vi.stubEnv("VERCEL_GIT_COMMIT_REF","studio/merchize-native-preflight");
  vi.stubEnv("SHOPIFY_SHOP_DOMAIN","other.myshopify.com");
  vi.stubEnv("SHOPIFY_ADMIN_API_ACCESS_TOKEN","fixture");
  const request = vi.fn();
  vi.stubGlobal("fetch",request);
  await expect(adminGraphql("{shop{id}}")).rejects.toThrow("SHOPIFY_SHOP_DOMAIN");
  expect(request).not.toHaveBeenCalled();
  vi.stubEnv("SHOPIFY_SHOP_DOMAIN",VFS_DOMAIN);
  expect(env.shopDomain()).toBe(VFS_DOMAIN);
});
