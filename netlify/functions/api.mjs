import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
export const config = { path: "/api/*" };

const DEFAULTS = {
  settings: { name: "AM TECH", logo: "", tagline: "Një hap afër zgjidhjes së problemit tuaj", whatsapp: "0693721237", phone: "0693721237", email: "am.service@gmail.com", tiktok: "am.service.al", instagram: "amservice.al" },
  categories: ["Motherboard", "CPU", "Paste termike", "CPU Cooler", "RAM", "SSD/HDD", "Case", "Fans", "Graphics Card", "Power Supply", "DVD Writer", "Kabllo"],
  services: [
    { id: "s1", title: "Servis", text: "Diagnozë dhe riparim për kompjuterë, laptopë dhe pajisje." },
    { id: "s2", title: "Instalim Office", text: "Instalim dhe aktivizim i paketës Office." },
    { id: "s3", title: "Instalim Windows", text: "Instalim i pastër i Windows me drajverat e duhur." },
    { id: "s4", title: "Instalim lojërash", text: "Instalojmë lojërat dhe i përgatisim për performancë të mirë." }
  ],
  products: [
    { id: "p1", title: "DVD Writer Hitachi-LG GSA-H31N", text: "DVD/CD-RW drive për kompjuter desktop, i testuar.", price: "", image: "/dvd-1.jpg", category: "DVD Writer" }
  ]
};

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const sign = (exp) => crypto.createHmac("sha256", process.env.ADMIN_PASSWORD || "").update(String(exp)).digest("hex");
function authed(req) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const [exp, sig] = (req.headers.get("authorization") || "").replace(/^Bearer /, "").split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const a = Buffer.from(sig), b = Buffer.from(sign(exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const clean = (v, max) => String(v ?? "").trim().slice(0, max);
const newId = (p) => p + crypto.randomBytes(6).toString("hex");
const bad = (user) => { throw { user }; };

export default async (req) => {
  const path = new URL(req.url).pathname.replace(/^\/api/, "");
  const site = getStore("site"), images = getStore("images");
  const load = async () => {
    const d = await site.get("data", { type: "json" });
    if (!d) return structuredClone(DEFAULTS);
    return { settings: { ...DEFAULTS.settings, ...d.settings }, categories: d.categories || DEFAULTS.categories, services: d.services || [], products: d.products || [] };
  };
  const saveImg = async (dataUrl) => {
    const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(dataUrl));
    if (!m) bad("Foto duhet të jetë JPG, PNG ose WEBP.");
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 2 * 1024 * 1024) bad("Foto është shumë e madhe.");
    const id = newId("i");
    await images.set(id, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), { metadata: { type: `image/${m[1]}` } });
    return `/api/img/${id}`;
  };
  const drop = async (u) => { if (u?.startsWith("/api/img/")) await images.delete(u.slice(9)).catch(() => {}); };

  try {
    if (req.method === "GET" && path === "/data") return json(await load());
    if (req.method === "GET" && path.startsWith("/img/")) {
      const id = path.slice(5);
      if (!/^[a-z0-9]+$/i.test(id)) return new Response("Not found", { status: 404 });
      const r = await images.getWithMetadata(id, { type: "arrayBuffer" });
      if (!r) return new Response("Not found", { status: 404 });
      return new Response(r.data, { headers: { "content-type": r.metadata?.type || "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
    }
    if (req.method !== "POST") return json({ error: "Metodë e pavlefshme" }, 405);
    const b = await req.json().catch(() => ({}));

    if (path === "/login") {
      const pw = process.env.ADMIN_PASSWORD || "";
      const x = Buffer.from(String(b.password ?? "")), y = Buffer.from(pw);
      if (!(pw && x.length === y.length && crypto.timingSafeEqual(x, y))) { await new Promise((r) => setTimeout(r, 1000)); return json({ error: "Fjalëkalimi nuk është i saktë." }, 401); }
      const exp = Date.now() + 12 * 3600 * 1000;
      return json({ token: `${exp}.${sign(exp)}` });
    }
    if (path !== "/admin") return json({ error: "Nuk u gjet" }, 404);
    if (!authed(req)) return json({ error: "Duhet të hysh përsëri." }, 401);

    const d = await load();
    const find = (arr) => arr.find((x) => x.id === b.id) || bad("Nuk u gjet.");
    const cat = (c) => (d.categories.includes(c) ? c : "");
    switch (b.op) {
      case "addService": { const title = clean(b.title, 80) || bad("Shkruaj emrin."); d.services.push({ id: newId("s"), title, text: clean(b.text, 300) }); break; }
      case "updateService": { const s = find(d.services); s.title = clean(b.title, 80) || s.title; s.text = clean(b.text, 300); break; }
      case "delService": d.services = d.services.filter((x) => x.id !== b.id); break;
      case "addProduct": {
        const title = clean(b.title, 80) || bad("Shkruaj emrin.");
        d.products.push({ id: newId("p"), title, text: clean(b.text, 400), price: clean(b.price, 40), category: cat(b.category), image: b.image ? await saveImg(b.image) : "" });
        break;
      }
      case "updateProduct": {
        const p = find(d.products);
        p.title = clean(b.title, 80) || p.title; p.text = clean(b.text ?? p.text, 400); p.price = clean(b.price, 40); p.category = cat(b.category);
        if (b.image) { await drop(p.image); p.image = await saveImg(b.image); }
        break;
      }
      case "delProduct": { const p = d.products.find((x) => x.id === b.id); if (p) await drop(p.image); d.products = d.products.filter((x) => x.id !== b.id); break; }
      case "addCategory": { const n = clean(b.name, 40) || bad("Shkruaj emrin."); if (!d.categories.includes(n)) d.categories.push(n); break; }
      case "delCategory": d.categories = d.categories.filter((c) => c !== b.name); d.products.forEach((p) => { if (p.category === b.name) p.category = ""; }); break;
      case "settings": {
        const s = d.settings;
        for (const [k, n] of [["name", 40], ["tagline", 120], ["whatsapp", 30], ["phone", 30], ["email", 80], ["tiktok", 60], ["instagram", 60]]) if (k in b) s[k] = clean(b[k], n);
        if (b.removeLogo) { await drop(s.logo); s.logo = ""; }
        if (b.logo) { await drop(s.logo); s.logo = await saveImg(b.logo); }
        break;
      }
      default: bad("Veprim i panjohur.");
    }
    await site.setJSON("data", d);
    return json(d);
  } catch (err) {
    if (err?.user) return json({ error: err.user }, 400);
    console.error(err);
    return json({ error: "Gabim në server." }, 500);
  }
};
