# Merchize native connector — operator pilot
This is the existing Studio pilot, not another store or an automatic publisher.
The authenticated Merchize developer documentation (seller.merchize.com/a/api-documents) describes product creation, per-variant artwork import, variant image upload and variant readback. The public TikTok guide describes direct creation in Merchize and subsequent channel publishing. The API's dropship-create response does **not** establish that a product is eligible for native TikTok publication. Confirm in the designer/provider before syncing.
 
## Implementation
- Studio's preflight produces ten held plans from one design. It never fabricates inventory, price, print dimensions or availability.
- Server adapter builds a hidden product payload from exact catalog SKU, provider color hex/size value and owner-approved USD price; deterministic seller SKUs use the tenant, design and supplier SKU.
- Write approval is an exact SHA-256 of API account base, operation, payload, and any uploaded image bytes. The local runner uses an exclusive durable claim before a write. **This is a single-operator pilot**, not a distributed job queue or multi-tenant approval system. Keep the same persistent local receipt directory across attempts; do not clear claims or retry ambiguous writes. Inspect the provider first.
- Product variant GET verifies supplier SKU, parent ID, options, price, default variant, and count. It cannot establish seller SKU, applied artwork, packaged weight/dimensions, inventory or fulfillment.
- Artwork URL import acceptance is only queued work. Confirm each variant in the provider's designer/import log; verify placement and exact artwork against the approved asset. Variant image upload acceptance is not image approval.
- API has no implemented channel-publish, order, payment, warehouse, or inventory write. No live listing is released by these files.

## Operator configuration (private, outside repository)
Set MERCHIZE_API_BASE_URL to the API base shown in your authenticated developer documentation, ending in /bo-api, and keep MERCHIZE_API_TOKEN in the server/operator environment. Do not use NEXT_PUBLIC variables or commit the config, catalogs, claims or credentials. For admin GET, configure MERCHIZE_PILOT_PRODUCT_ID plus STUDIO_ADMIN_PASSWORD; route fails closed otherwise. Visit /api/admin/merchize/readback to see safe variant identity readback. No arbitrary product parameter is accepted.

The local config for prepare/create/readback contains tenant, designSha256, model, title, description, tags, catalogPath (the saved read-only catalog JSON), selected (each entry: sku, colorHex, sizeValue, retailPrice), and productId for readback. It must use real catalog data, exact supplier attribute values and owner-approved prices. No price is inferred. Run:
 
    npx tsx scripts/merchize-native.ts prepare PRIVATE_CONFIG.json

Review the resulting payload and digest; only the owner-approved exact digest can be set to MERCHIZE_APPROVED_DIGEST. Creation also requires MERCHIZE_WRITE_ENABLED=true and a private persistent MERCHIZE_WRITE_JOURNAL directory. These remain off or unset by default. A deliberately approved write can be issued with the runner's create command. Afterward run readback with the product ID; reconcile provider designer seller SKUs separately. If the provider returns an unexpected visibility state, stop and inspect manually.

Artwork config contains productId and items (each variant_ids array + artworks.front HTTPS PNG/JPEG URL). Use artwork-preview then artwork only after exact owner approval. The URL must point to the approved immutable image; a URL does not prove asset content or availability. A separate image config contains productId, variantId, imagePath, imageName and mime; use image-preview and image after approval. Provider mockups and the actual shirt design must be reviewed in the designer. Do not alter existing live products.

## TikTok release gate
Confirm direct native product eligibility, exact seller SKU/channel mapping, product and variant images, artwork import completion, real stock/availability, actual packaged dimensions and weight, authorized pickup/return warehouse, label routing, shipping mode and fees. Avoid supplier defaults and duplicate Shopify/TikTok importer routes. No channel publish until owner approval and fulfillment verified. Real order acceptance, fulfillment and tracking must be tested by an authorized purchase, not inferred from catalog or mock responses.

## Test scope
Mock-transport tests exercise the contract, hidden payload, exact approval and duplicate attempt lock, no credential redirects, failed/ambiguous writes, variant reconciliation, queued artwork and multipart image uploads. They are not proof of a successful real supplier API request or TikTok sync. Run npm test in the full checkout before deploying.
