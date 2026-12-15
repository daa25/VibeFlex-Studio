// GET /api/admin/tiktok-drafts — builds UNPUBLISHED Printify draft products for
// the VibeFlex TikTok Shop rebuild, and returns their mockups for review.
//
// Scope is deliberately narrow:
//  - It can read shops, catalog blueprints/providers/variants and products,
//    upload the approved artwork files, create draft products and adjust a
//    draft's placement/prices/images. That is all.
//  - It never deletes and never touches orders. It publishes only the 19
//    approved drafts below, to the VibeFlex Sports TikTok shop, one at a time.
//  - Every call needs ?token= matching TIKTOK_DRAFTS_TOKEN (constant-time).
//
// Actions:
//  shops                                  list Printify shops
//  providers&blueprint=ID                 print providers for a blueprint
//  variants&blueprint=ID&provider=ID      variants (+placeholders) for a provider
//  upload_art&file=NAME                   decrypt public/enc/NAME.bin and upload it
//  create&shop=ID&spec=<base64url JSON>   create one draft product (unpublished)
//  update&shop=ID&product=ID&spec=...     update an existing draft (no publish)
//  product&shop=ID&product=ID             read one product
//  mockup&url=URL                         stream one Printify mockup image
//  publish&product=ID                     publish one approved draft to TikTok
//  status&product=ID                      publish state of one approved product

import { NextRequest, NextResponse } from "next/server";
import { createDecipheriv, createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const API = "https://api.printify.com/v1";
const TIKTOK_SHOP = "22681616";
// The 19 drafts Delbert approved for publishing on Dec 14, 2026.
const APPROVED = new Set([
  "6b1f7580806926d2f20b926c",
  "6b1f75c61aa6d456680a12d1",
  "6b1f75de1aa6d456680a12f4",
  "6b1f7681f2e4c92ced0cb648",
  "6b1f75f622670bcb7b02bc4b",
  "6b1f74f6806926d2f20b91fa",
  "6b1f7692f8422930b60d2011",
  "6b1f76440cd1856ab808719e",
  "6b1f76a4c1293ab3df044176",
  "6b1f76b522670bcb7b02bd3b",
  "6b1f76c00cd1856ab8087277",
  "6b1f76d0c1293ab3df04423a",
  "6b1f76ddc1293ab3df044265",
  "6b1f76ee71c9e256d30fe361",
  "6b1f76fcdc5a98834c03070f",
  "6b1f770971c9e256d30fe3af",
  "6b20710b7bb9d3cf99010911",
  "6b20710d9c31bec6f504bb7e",
  "6b20710f7a14ae396a021dac",
,
  // Dec 14: 8 more he approved in the thread
  "6b209609d80b71ac36068cb1", "6b20960bed8b2e2598072fc7", "6b20960e7bb9d3cf990134c3", "6b2096517bb9d3cf99013522", "6b209654d80b71ac36068d00", "6b2096a8a03e89d119068f2d", "6b2096acd710c6f2470d5dbe", "6b2096b47bb9d3cf99013578",
  // Dec 14: beanie and dad hat he approved in the thread
  "6b209cf89c31bec6f504effd", "6b209d16d710c6f2470d6672"
]);
const MOCKUP_HOSTS = ["images-api.printify.com", "images.printify.com"];

function authorized(supplied: string | null): boolean {
  const expected = process.env.TIKTOK_DRAFTS_TOKEN?.trim();
  if (!expected || !supplied) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function call(method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: unknown) {
  const key = process.env.PRINTIFY_API_KEY?.trim();
  if (!key) throw new Error("PRINTIFY_API_KEY is not configured.");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "User-Agent": "VibeFlex-Studio",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { status: res.status, data };
}

const id = (v: string | null) => (v && /^[A-Za-z0-9]+$/.test(v) ? v : null);

// Short summary of a create/update answer: id, title and the default
// front mockup for each colour, so responses stay small.
function compact(r: { status: number; data: unknown }) {
  const d = r.data as any;
  if (!d || !d.id) return r;
  const fronts = (d.images ?? [])
    .filter((im: any) => im.is_default || /camera_label=front$/.test(im.src ?? ""))
    .map((im: any) => ({ src: im.src, first_variant: im.variant_ids?.[0], is_default: im.is_default }));
  return { status: r.status, id: d.id, title: d.title, visible: d.visible, fronts };
}

function decodeSpec(raw: string | null): Record<string, unknown> {
  if (!raw) throw new Error("Missing spec.");
  const spec = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  if (typeof spec !== "object" || spec === null) throw new Error("Bad spec.");
  // Drafts only: strip anything that could publish or make the product visible.
  for (const k of ["visible", "is_locked", "sales_channel_properties", "external"]) {
    delete (spec as Record<string, unknown>)[k];
  }
  return spec as Record<string, unknown>;
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  if (!authorized(q.get("token"))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    switch (q.get("action")) {
      case "shops":
        return NextResponse.json(await call("GET", "/shops.json"));

      case "catalog": {
        // Read-only: blueprint names matching a search word, for picking new product types.
        const term = (q.get("q") ?? "").toLowerCase().slice(0, 40);
        const r = await call("GET", "/catalog/blueprints.json");
        const list = ((r.data as any) ?? []) as any[];
        return NextResponse.json({
          status: r.status,
          blueprints: list
            .filter((b) => !term || `${b.title} ${b.brand} ${b.model}`.toLowerCase().includes(term))
            .slice(0, 60)
            .map((b) => [b.id, b.title, b.brand, b.model]),
        });
      }

      case "blueprint": {
        const bp = id(q.get("blueprint"));
        if (!bp) break;
        return NextResponse.json(await call("GET", `/catalog/blueprints/${bp}.json`));
      }

      case "providers": {
        const bp = id(q.get("blueprint"));
        if (!bp) break;
        return NextResponse.json(await call("GET", `/catalog/blueprints/${bp}/print_providers.json`));
      }

      case "variants": {
        const bp = id(q.get("blueprint"));
        const pp = id(q.get("provider"));
        if (!bp || !pp) break;
        const r = await call("GET", `/catalog/blueprints/${bp}/print_providers/${pp}/variants.json?show-out-of-stock=0`);
        const variants = ((r.data as any)?.variants ?? []) as any[];
        return NextResponse.json({
          status: r.status,
          placeholders: variants[0]?.placeholders ?? [],
          variants: variants.map((v) => [v.id, v.options?.color, v.options?.size]),
        });
      }

      case "products": {
        const shop = id(q.get("shop"));
        if (!shop) break;
        const page = id(q.get("page")) ?? "1";
        const r = await call("GET", `/shops/${shop}/products.json?limit=50&page=${page}`);
        const d = r.data as any;
        return NextResponse.json({
          status: r.status,
          total: d?.total,
          last_page: d?.last_page,
          products: ((d?.data ?? []) as any[]).map((p) => ({
            id: p.id,
            title: p.title,
            visible: p.visible,
            locked: p.is_locked,
            blueprint: p.blueprint_id,
            created: p.created_at,
            external: p.external?.id ?? null,
          })),
        });
      }

      case "upload_art": {
        const file = q.get("file") ?? "";
        if (!/^[a-z0-9-]+$/.test(file)) break;
        const encRes = await fetch(new URL(`/enc/${file}.bin`, req.nextUrl.origin));
        if (!encRes.ok) {
          return NextResponse.json({ error: `Artwork file not found (${encRes.status}).` }, { status: 404 });
        }
        const blob = Buffer.from(await encRes.arrayBuffer());
        const key = createHash("sha256").update(process.env.TIKTOK_DRAFTS_TOKEN!.trim()).digest();
        const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
        decipher.setAuthTag(blob.subarray(12, 28));
        const png = Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
        return NextResponse.json(
          await call("POST", "/uploads/images.json", { file_name: `${file}.png`, contents: png.toString("base64") })
        );
      }

      case "upload_canva": {
        // Original artwork exported from the owner's own Canva designs.
        const url = new URL(q.get("url") ?? "");
        const file = q.get("file") ?? "";
        if (url.protocol !== "https:" || url.hostname !== "export-download.canva.com") break;
        if (!/^[a-z0-9-]+$/.test(file)) break;
        return NextResponse.json(
          await call("POST", "/uploads/images.json", { file_name: `${file}.png`, url: url.toString() })
        );
      }

      case "create": {
        const shop = id(q.get("shop"));
        if (!shop) break;
        const r = await call("POST", `/shops/${shop}/products.json`, decodeSpec(q.get("spec")));
        return NextResponse.json(compact(r));
      }

      case "update": {
        const shop = id(q.get("shop"));
        const product = id(q.get("product"));
        if (!shop || !product) break;
        const body = decodeSpec(q.get("spec")) as any;
        // Printify wants every variant of the product (enabled or not) listed in
        // print_areas, so add the ones the spec leaves out to the first area.
        if (Array.isArray(body.print_areas) && body.print_areas.length) {
          const cur = (await call("GET", `/shops/${shop}/products/${product}.json`)).data as any;
          const listed = new Set(body.print_areas.flatMap((a: any) => a.variant_ids ?? []));
          const missing = (cur?.variants ?? []).map((v: any) => v.id).filter((v: number) => !listed.has(v));
          body.print_areas[0].variant_ids = [...body.print_areas[0].variant_ids, ...missing];
        }
        delete body.blueprint_id;
        delete body.print_provider_id;
        const r = await call("PUT", `/shops/${shop}/products/${product}.json`, body);
        return NextResponse.json(compact(r));
      }

      case "product": {
        const shop = id(q.get("shop"));
        const product = id(q.get("product"));
        if (!shop || !product) break;
        const r = await call("GET", `/shops/${shop}/products/${product}.json`);
        const d = r.data as any;
        if (q.get("full") === "1" || r.status !== 200) return NextResponse.json(r);
        if (q.get("brief") === "1") {
          // Which color leads the listing: the default variant and the order of front mockups.
          return NextResponse.json({
            status: r.status,
            id: d.id,
            blueprint: d.blueprint_id,
            external: d.external?.id ?? null,
            enabled: (d.variants ?? []).filter((v: any) => v.is_enabled).map((v: any) => [v.id, v.title, v.price, v.is_default ? 1 : 0]),
            fronts: (d.images ?? []).filter((i: any) => i.position === "front").map((i: any) => [i.mockup_id, i.variant_ids?.[0], i.is_default ? 1 : 0, i.order]),
          });
        }
        return NextResponse.json({
          status: r.status,
          id: d.id,
          title: d.title,
          visible: d.visible,
          blueprint: d.blueprint_id,
          provider: d.print_provider_id,
          print_areas: (d.print_areas ?? []).map((a: any) => ({
            variant_count: a.variant_ids?.length,
            placeholders: a.placeholders,
          })),
          variants: (d.variants ?? [])
            .filter((v: any) => v.is_enabled)
            .map((v: any) => [v.id, v.title, v.price, v.cost]),
          images: (d.images ?? []).map((i: any) => ({
            src: i.src,
            variants: i.variant_ids?.length,
            first_variant: i.variant_ids?.[0],
            position: i.position,
            is_default: i.is_default,
          })),
        });
      }

      case "publish": {
        const product = id(q.get("product"));
        if (!product || !APPROVED.has(product)) break;
        const r = await call("POST", `/shops/${TIKTOK_SHOP}/products/${product}/publish.json`, {
          title: true,
          description: true,
          images: true,
          variants: true,
          tags: true,
          keyFeatures: true,
          shipping_template: true,
        });
        return NextResponse.json({ status: r.status, product, data: r.data });
      }

      case "log": {
        // Read-only fulfillment log: one row per product in the TikTok-linked shop.
        const list = await call("GET", `/shops/${TIKTOK_SHOP}/products.json?limit=50`);
        const items = (((list.data as any)?.data ?? []) as any[]);
        const prov = new Map<string, any>();
        const rows: any[] = [];
        for (const it of items) {
          const pr = await call("GET", `/shops/${TIKTOK_SHOP}/products/${it.id}.json`);
          const d = pr.data as any;
          const key = `${d.blueprint_id}/${d.print_provider_id}`;
          if (!prov.has(key)) {
            const pp = await call("GET", `/catalog/blueprints/${d.blueprint_id}/print_providers/${d.print_provider_id}.json`);
            const sh = await call("GET", `/catalog/blueprints/${d.blueprint_id}/print_providers/${d.print_provider_id}/shipping.json`);
            const loc = (pp.data as any)?.location ?? {};
            prov.set(key, {
              provider: (pp.data as any)?.title ?? null,
              location: [loc.city, loc.region, loc.country].filter(Boolean).join(", ") || null,
              handling: (sh.data as any)?.handling_time ?? null,
            });
          }
          const en = (d.variants ?? []).filter((v: any) => v.is_enabled);
          rows.push({
            id: d.id,
            title: d.title,
            created: d.created_at,
            external: d.external?.id ?? null,
            blueprint: d.blueprint_id,
            provider_id: d.print_provider_id,
            ...prov.get(key),
            prices: [...new Set(en.map((v: any) => v.price))],
            variants: en.map((v: any) => [v.sku, v.title, v.is_available ? 1 : 0]),
          });
        }
        return NextResponse.json({ status: list.status, count: rows.length, rows });
      }

      case "lead": {
        // Put one color's mockups first so it becomes the listing's main photo.
        const product = id(q.get("product"));
        const lead = Number(q.get("variant"));
        if (!product || !APPROVED.has(product) || !Number.isInteger(lead)) break;
        const cur = await call("GET", `/shops/${TIKTOK_SHOP}/products/${product}.json`);
        if (cur.status !== 200) return NextResponse.json(cur);
        const imgs = ((cur.data as any)?.images ?? []) as any[];
        const groups = new Map<string, { variant_ids: number[]; imgs: any[] }>();
        for (const i of imgs) {
          if (!i.mockup_id || !Array.isArray(i.variant_ids)) continue;
          const k = i.variant_ids.join(",");
          if (!groups.has(k)) groups.set(k, { variant_ids: i.variant_ids, imgs: [] });
          groups.get(k)!.imgs.push(i);
        }
        const list = [...groups.values()];
        if (!list.some((g) => g.variant_ids.includes(lead))) {
          return NextResponse.json({ status: 400, error: "no mockups for that variant" });
        }
        list.sort((a, b) => Number(b.variant_ids.includes(lead)) - Number(a.variant_ids.includes(lead)));
        const rank = (i: any) => (i.position === "front" ? 0 : 1);
        for (const g of list) g.imgs.sort((a, b) => rank(a) - rank(b));
        const body = {
          groups: list.map((g) => ({ variant_ids: g.variant_ids, mockup_ids: g.imgs.map((i) => i.mockup_id) })),
          selected_mockups: list.flatMap((g) => g.imgs.map((i) => ({ id: i.mockup_id, src: i.src, type: "GENERATED" }))),
        };
        const r = await call("PATCH", `/shops/${TIKTOK_SHOP}/products/${product}/mockup-selection.json`, body);
        return NextResponse.json({ status: r.status, product, groups: body.groups.length, data: r.data });
      }

      case "status": {
        const product = id(q.get("product"));
        if (!product || !APPROVED.has(product)) break;
        const r = await call("GET", `/shops/${TIKTOK_SHOP}/products/${product}.json`);
        const d = r.data as any;
        if (r.status !== 200) return NextResponse.json(r);
        return NextResponse.json({
          status: r.status,
          id: d.id,
          title: d.title,
          visible: d.visible,
          is_locked: d.is_locked,
          external: d.external ?? null,
          publishing_status: d.publishing_status ?? null,
          sales_channel_properties: d.sales_channel_properties ?? null,
          updated_at: d.updated_at,
        });
      }

      case "mockup": {
        const url = new URL(q.get("url") ?? "");
        if (url.protocol !== "https:" || !MOCKUP_HOSTS.includes(url.hostname)) break;
        const res = await fetch(url.toString());
        const bytes = Buffer.from(await res.arrayBuffer());
        if (q.get("b64") === "1") {
          return new NextResponse(bytes.toString("base64"), {
            status: res.status,
            headers: { "Content-Type": "text/plain" },
          });
        }
        return new NextResponse(bytes, {
          status: res.status,
          headers: { "Content-Type": res.headers.get("content-type") ?? "image/jpeg" },
        });
      }
    }
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error." },
      { status: 500 }
    );
  }
}
