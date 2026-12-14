// GET /api/admin/tiktok-drafts — builds UNPUBLISHED Printify draft products for
// the VibeFlex TikTok Shop rebuild, and returns their mockups for review.
//
// Scope is deliberately narrow:
//  - It can read shops, catalog blueprints/providers/variants and products,
//    upload the approved artwork files, create draft products and adjust a
//    draft's placement/prices/images. That is all.
//  - It never publishes, never deletes, never touches orders.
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

import { NextRequest, NextResponse } from "next/server";
import { createDecipheriv, createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const API = "https://api.printify.com/v1";
const MOCKUP_HOSTS = ["images-api.printify.com", "images.printify.com"];

function authorized(supplied: string | null): boolean {
  const expected = process.env.TIKTOK_DRAFTS_TOKEN?.trim();
  if (!expected || !supplied) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function call(method: "GET" | "POST" | "PUT", path: string, body?: unknown) {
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
