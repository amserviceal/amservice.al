import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";

export const config = { path: "/api/*" };

const DEFAULTS = {
  services: [
    { id: "s1", title: "Asistencë në distancë", text: "Zgjidhim problemin nga larg, pa ardhur ju te ne." },
    { id: "s2", title: "Riparime", text: "Diagnostikim dhe riparim i kompjuterëve dhe laptopëve." },
    { id: "s3", title: "Instalim sistemi ose Office", text: "Windows, Office dhe programet që ju duhen, të instaluara si duhet." },
    { id: "s4", title: "Produkte", text: "Pjesë dhe pajisje në shitje, të testuara." }
  ],
  products: [
    { id: "p1", title: "DVD Writer Hitachi-LG GSA-H31N", text: "DVD/CD-RW drive për kompjuter desktop, i testuar.", price: "", image: "/dvd-1.jpg" },
    { id: "p2", title: "DVD Writer GSA-H31N (etiketa)", text: "Model GSA-H31N, 5V/12V, prodhuar në vitin 2007.", price: "", image: "/dvd-2.jpg" }
  ]
};

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

const sign = (exp) =>
  crypto.createHmac("sha256", process.env.ADMIN_PASSWORD || "").update(String(exp)).digest("hex");

function authed(req) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const a = Buffer.from(sig), b = Buffer.from(sign(exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const newId = (p) => p + crypto.randomBytes(6).toString("hex");

export default async (req) => {
  const path = new URL(req.url).pathname.replace(/^\/api/, "");
  const site = getStore("site");
  const images = getStore("images");
  const load = async () => (await site.get("data", { type: "json" })) || structuredClone(DEFAULTS);

  try {
    if (req.method === "GET" && path === "/data") return json(await load());

    if (req.method === "GET" && path.startsWith("/img/")) {
      const id = path.slice(5);
      if (!/^[a-z0-9]+$/i.test(id)) return new Response("Not found", { status: 404 });
      const r = await images.getWithMetadata(id, { type: "arrayBuffer" });
      if (!r) return new Response("Not found", { status: 404 });
      return new Response(r.data, {
        headers: { "content-type": r.metadata?.type || "image/jpeg", "cache-control": "public, max-age=31536000, immutable" }
      });
    }

    if (req.method !== "POST") return json({ error: "Metodë e pavlefshme" }, 405);
    const body = await req.json().catch(() => ({}));

    if (path === "/login") {
      const pw = process.env.ADMIN_PASSWORD || "";
      const a = Buffer.from(String(body.password ?? "")), b = Buffer.from(pw);
      const ok = pw && a.length === b.length && crypto.timingSafeEqual(a, b);
      if (!ok) { await new Promise((r) => setTimeout(r, 1000)); return json({ error: "Fjalëkalimi nuk është i saktë." }, 401); }
      const exp = Date.now() + 12 * 3600 * 1000;
      return json({ token: `${exp}.${sign(exp)}` });
    }

    if (!authed(req)) return json({ error: "Duhet të hysh përsëri." }, 401);
    const data = await load();

    if (path === "/service") {
      const title = clean(body.title, 80);
      if (!title) return json({ error: "Shkruaj emrin." }, 400);
      data.services.push({ id: newId("s"), title, text: clean(body.text, 300) });
    } else if (path === "/product") {
      const title = clean(body.title, 80);
      if (!title) return json({ error: "Shkruaj emrin." }, 400);
      let image = "";
      if (body.image) {
        const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(body.image));
        if (!m) return json({ error: "Foto duhet të jetë JPG, PNG ose WEBP." }, 400);
        const buf = Buffer.from(m[2], "base64");
        if (buf.length > 2 * 1024 * 1024) return json({ error: "Foto është shumë e madhe." }, 400);
        const id = newId("i");
        await images.set(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { metadata: { type: `image/${m[1]}` } });
        image = `/api/img/${id}`;
      }
      data.products.push({ id: newId("p"), title, text: clean(body.text, 400), price: clean(body.price, 40), image });
    } else if (path === "/delete") {
      if (body.type === "service") data.services = data.services.filter((s) => s.id !== body.id);
      else if (body.type === "product") {
        const p = data.products.find((x) => x.id === body.id);
        if (p?.image?.startsWith("/api/img/")) await images.delete(p.image.slice(9)).catch(() => {});
        data.products = data.products.filter((x) => x.id !== body.id);
      } else return json({ error: "Kërkesë e pavlefshme." }, 400);
    } else return json({ error: "Nuk u gjet" }, 404);

    await site.setJSON("data", data);
    return json(data);
  } catch (err) {
    console.error(err);
    return json({ error: "Gabim në server." }, 500);
  }
};
