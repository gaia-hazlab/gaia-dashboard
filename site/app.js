// GAIA dashboard: a 2D map built from a static STAC catalog (stac/catalog.json, built by build_catalog.py).
// Sections, in order: helpers · popups · markers · styles and legend · STAC item -> Leaflet layer ·
// sidebar menu · overview (project footprints) · one project · boot. No build step, no framework.

const ROOT = new URL("stac/catalog.json", location.href).href;
const TITILER = "https://titiler.xyz/cog/tiles/WebMercatorQuad/{z}/{x}/{y}";
const COG = "image/tiff; application=geotiff; profile=cloud-optimized";
const STAC = "application/json";   // asset that is a remote STAC catalog of Zarr stores (gaia-cli)
const ZARR_VIEWER = "https://source-cooperative.github.io/zarr-viewer/";
const STAC_BROWSER = "https://browser.moregeo.it/external/";
const OVERVIEW_INTRO = "Each project publishes a STAC collection. Click a footprint for its 3D viewer, "
    + "or overlay who and what is exposed.";
const esc = v => String(v).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
const cache = new Map();   // url → Promise<json>: several NRI layers share one request
const getJSON = url => { if (!cache.has(url)) cache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.json(); }));
    return cache.get(url); };
const abs = (href, base) => new URL(href, base).href;
const money = v => v >= 1e9 ? `${+(v/1e9).toPrecision(2)} B` : v >= 1e6 ? `${+(v/1e6).toPrecision(2)} M`
    : v >= 1e3 ? `${+(v/1e3).toPrecision(2)} k` : `${+v.toPrecision(2)}`;

const map = L.map("map", { zoomControl:true, minZoom:4, preferCanvas:true }).setView([46.5, -123], 6);
// Esri light gray: the CARTO default of the live page needs an API key since 2026.
L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    { maxNativeZoom:16, maxZoom:19, attribution:"Esri" }).addTo(map);
const legend = L.control({ position:"bottomleft" });
legend.onAdd = () => { const d = L.DomUtil.create("div", "legend"); d.id = "legend"; return d; };
legend.addTo(map);

let projects = [], contexts = [];    // collections: projects get footprints; context layers show everywhere
let active = [];                      // { item, layer } currently on the map
let footprints = null;

// ---- popups: same table as the live dashboard, plus links to the project's 3D viewers ----
// A property becomes a link only if it is, or wraps, an http(s) URL; javascript:, data: and the rest stay
// text (tests/test_popup_links.mjs).
const extractUrl = v => { if (typeof v !== "string") return null; const t = v.trim();
    const m = t.match(/href=["']([^"']+)["']/i), u = /^https?:\/\//i.test(t) ? t : m && m[1];
    return u && /^https?:\/\//i.test(u) ? u : null; };
const alternates = c => (c ? c.links.filter(l => l.rel === "alternate") : []);
const links3d = c => alternates(c).map(l => `<a href="${esc(l.href)}" target="_blank" rel="noopener">Open ${esc(l.title)} ↗</a>`).join("");
// the curated data behind a project: its repository and published dataset (rel via), its DOI (rel cite-as)
const dataLinks = c => c.links.filter(l => l.rel === "via" || l.rel === "cite-as")
    .map(l => `<a href="${esc(l.href)}" target="_blank" rel="noopener">${esc(l.title)} ↗</a>`).join(" · ");
function popupHtml(p, project) {
    const name = p.station ? `${p.network||""}.${p.station}` : (p.name || p.Plant_Name || p.event_id || p.point_id
        || p.FACILITY_CARRIED_007 || (p.TRACTFIPS ? `Tract ${p.TRACTFIPS}, ${p.COUNTY}` : "") || p.stid || p.FIRENAME || "Feature");
    let rows = "";
    for (const [k, v] of Object.entries(p)) {
        if (v == null || v === "" || k.startsWith("marker-")) continue;
        const url = extractUrl(v);
        const val = typeof v === "number" && /VALUE|EAL/.test(k) ? `$${money(v)}` : String(v).replace(/<[^>]*>/g, "");
        rows += `<tr><th>${esc(k)}</th><td>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">link ↗</a>` : esc(val)}</td></tr>`;
    }
    const foot = project && alternates(project).length ? `<div class="pop-3d">${links3d(project)}</div>` : "";
    return `<div class="pop-title">${esc(name)}</div><div class="pop-table-wrap"><table class="pop-table">${rows}</table></div>${foot}`;
}

// ---- GAIA atlas markers (same in every atlas, 2D and 3D; see README, "Markers"):
//      seismometer = upright triangle, infrasound = inverted triangle, other point sensors = circle;
//      black 1 px edge; triangles 12 px, circles 8 px, fixed on screen.
const MARKER_PATHS = { "triangle-up": "M6 0.8 L11.3 10.4 L0.7 10.4 Z", "triangle-down": "M0.7 1.6 L11.3 1.6 L6 11.2 Z" };
const markerSvg = (symbol, fill, px = 12) => MARKER_PATHS[symbol]
    ? `<svg width="${px}" height="${px}" viewBox="0 0 12 12" style="overflow:visible;display:block"><path d="${MARKER_PATHS[symbol]}" fill="${fill}" stroke="#000" stroke-width="1" stroke-linejoin="round"/></svg>`
    : `<svg width="${px}" height="${px}" viewBox="0 0 12 12" style="display:block"><circle cx="6" cy="6" r="4" fill="${fill}" stroke="#000" stroke-width="1"/></svg>`;
const markerIcon = (symbol, fill) => L.divIcon({ className:"gm", html:markerSvg(symbol, fill), iconSize:[12, 12], iconAnchor:[6, 6] });
const symbolFor = (st, p) => st.symbol || (st.symbols && p && st.symbols[p[st.property]]) || null;

// ---- styles: points, sized events, lines, choropleth, categorical ----
function fillFor(st, p) {
    if (st.kind === "choropleth") { const v = p[st.property]; if (v == null) return null;
        let i = 0; while (i < st.breaks.length && v >= st.breaks[i]) i++; return st.colors[i]; }
    if (st.kind === "categorical") return st.values[p[st.property]] || null;
    return st.color;
}
function legendFor(item) {
    const st = item.properties["gaia:style"] || {}, t = item.properties.title;
    if (st.kind === "choropleth") {
        const b = st.breaks, u = st.unit || "", f = x => (u.startsWith("$") ? "$" : "") + money(x) + (u === "$/yr" ? "/yr" : "");
        const lab = st.colors.map((c, i) => i === 0 ? `< ${f(b[0])}` : i === b.length ? `≥ ${f(b[i-1])}` : `${f(b[i-1])} to ${f(b[i])}`);
        return `<b>${esc(t)}</b>` + st.colors.map((c, i) => `<div class="row"><span class="sw" style="background:${c}"></span>${lab[i]}</div>`).join("");
    }
    if (st.kind === "categorical")
        return `<b>${esc(t)}</b>` + Object.entries(st.values).map(([k, c]) => {
            const sym = st.symbols && st.symbols[k];
            return `<div class="row">${sym ? `<span style="margin-right:2px">${markerSvg(sym, c)}</span>` : `<span class="sw" style="background:${c}"></span>`}${esc((st.labels||{})[k] || k)}</div>`; }).join("");
    return "";
}
function refreshLegend() {
    const html = active.map(a => legendFor(a.item)).filter(Boolean);
    document.getElementById("legend").innerHTML = html.slice(-2).join("<div style='height:6px'></div>");
}

// ---- one STAC item → one Leaflet layer ----
function layerFor(item, row, project) {
    const P = item.properties, st = P["gaia:style"] || {};
    const links = item.links || [];
    const xyz = links.find(l => l.rel === "xyz"), wms = links.find(l => l.rel === "wms");
    if (xyz) return L.tileLayer(xyz.href, { opacity:0.7, maxZoom:19, attribution:xyz.title });
    if (wms) return L.tileLayer.wms(wms.href, Object.assign({ layers:wms["wms:layers"].join(","), format:"image/png",
                      transparent:true, opacity:0.75 }, wms["wms:dimensions"] || {}));
    const a = item.assets.data;
    if (a.type === COG) {
        const r = (P.renders || {}).default || {};
        const q = new URLSearchParams({ url:a.href });
        (r.rescale || []).forEach(x => q.append("rescale", x.join(",")));
        if (r.colormap_name) q.set("colormap_name", r.colormap_name);
        if (r.nodata) q.set("nodata", r.nodata);
        return L.tileLayer(`${TITILER}?${q}`, { opacity:0.7, maxNativeZoom:(r.minmax_zoom||[0,18])[1], maxZoom:19 });
    }
    const radius = p => { if (st.kind !== "events") return st.radius || 4;
        const v = p[st.size_by] ?? 1;
        const r = st.size_scale === "sqrt" ? Math.sqrt(Math.max(v, 0)) * (st.size_k || 1) : (v - (st.size_offset || 0)) * 3;
        return Math.max(3, Math.min(18, r)); };
    const g = L.geoJSON(null, {
        pointToLayer: (f, ll) => {
            const c = fillFor(st, f.properties) || st.color || "#888";
            const sym = symbolFor(st, f.properties);
            if (sym) return L.marker(ll, { icon:markerIcon(sym, c), riseOnHover:true });
            if (st.kind === "events") return L.circleMarker(ll, { radius:radius(f.properties), color:"#333", weight:0.5, fillColor:c, fillOpacity:0.8 });
            if (st.kind === "markers" || st.kind === "categorical") return L.circleMarker(ll, { radius:radius(f.properties), color:"#000", weight:1, fillColor:c, fillOpacity:0.9 });
            return L.circleMarker(ll, { radius:4, color:"#000", weight:1, fillColor:c, fillOpacity:0.9 });   // other point sensors: 8 px circle
        },
        style: f => {
            if (f.geometry.type === "Point") return {};
            const fill = fillFor(st, f.properties);
            if (st.kind === "choropleth" || st.kind === "categorical")
                return { color:"#fff", weight:0.3, fillColor:fill || "transparent", fillOpacity:fill ? (st.fillOpacity ?? 0.6) : 0 };
            return { color:st.color, weight:st.weight ?? 1.5, dashArray:st.dash, fill:st.fill ?? (st.kind !== "lines"), fillOpacity:st.fillOpacity ?? 0.1 };
        },
        onEachFeature: (f, l) => l.bindPopup(() => popupHtml(f.properties || {}, project), { maxWidth:340, minWidth:220 }),
    });
    const small = row.querySelector("small"), base = small.textContent;
    small.textContent = "loading…";
    (a.type === STAC ? stacFootprints(a.href) : getJSON(a.href)).then(d => { g.addData(d); small.textContent = `${(d.features||[]).length.toLocaleString()} features · ${base}`; })
        .catch(() => { small.textContent = "failed to load"; });
    return g;
}

// A remote STAC catalog of Zarr stores (gaia-cli) → one footprint per store. The popup links to the store in
// zarr-viewer and to its STAC item, so a newly staged store shows up without a change here.
async function stacFootprints(url) {
    const cat = await getJSON(url);
    const items = await Promise.all(cat.links.filter(l => l.rel === "item").map(l => {
        const u = abs(l.href, url); return getJSON(u).then(it => ({ it, u })); }));
    // assets, bbox and properties are optional in STAC: an item without a data asset or a footprint is skipped
    const ok = it => it && it.geometry && it.assets?.data?.href && Array.isArray(it.bbox) && it.bbox.length >= 4;
    return { type:"FeatureCollection", features:items.filter(({ it }) => ok(it)).map(({ it, u }) => {
        const P = it.properties || {}, [w, s, e, n] = it.bbox.length === 6 ? [it.bbox[0], it.bbox[1], it.bbox[3], it.bbox[4]] : it.bbox, day = d => (d || "").slice(0, 10);
        const q = new URLSearchParams({ url:abs(it.assets.data.href, u), min_zoom:"0", lng:((w + e) / 2).toFixed(4), lat:((s + n) / 2).toFixed(4),
            zoom:Math.min(12, Math.log2(360 / Math.max(e - w, 0.01))).toFixed(1), panel:"open", basemap:"satellite" });
        return { type:"Feature", geometry:it.geometry, properties:{ name:P.title || it.id,
            period:`${day(P.start_datetime || P.datetime)} to ${day(P.end_datetime)}`, description:P.description,
            "open in zarr-viewer":`${ZARR_VIEWER}?${q}`, "STAC browser":STAC_BROWSER + u.replace(/^https?:\/\//, ""), "STAC item":u } };
    }) };
}

// ---- sidebar menu: group → subgroup → items ----
function renderMenu(items, { project = null, honorDefaults = true, openFirst = true } = {}) {
    const groups = new Map();
    items.forEach(it => { const g = it.properties["gaia:group"], sg = it.properties["gaia:subgroup"];
        if (!groups.has(g)) groups.set(g, new Map()); const m = groups.get(g);
        if (!m.has(sg)) m.set(sg, []); m.get(sg).push(it); });
    const menu = document.getElementById("menu"); let first = openFirst;
    for (const [g, subs] of groups) {
        const box = document.createElement("div"); box.className = "group" + (first ? " open" : ""); first = false;
        box.innerHTML = `<button class="ghead"><span class="gtitle">${esc(g)}</span><span class="chev">▶</span></button><div class="gbody"></div>`;
        box.querySelector(".ghead").onclick = () => box.classList.toggle("open");
        const body = box.querySelector(".gbody");
        for (const [sg, its] of subs) {
            body.insertAdjacentHTML("beforeend", `<div class="subhead">${esc(sg)}</div>`);
            its.forEach(it => body.appendChild(row(it, project, honorDefaults)));
        }
        menu.appendChild(box);
    }
}
const wantOn = new Set((new URLSearchParams(location.search).get("on") || "").split(",").filter(Boolean));
function row(it, project, honorDefaults) {
    const P = it.properties, st = P["gaia:style"] || {}, off = P["gaia:status"];
    const ras = !(it.assets && it.assets.data && it.assets.data.type.includes("json")) || st.kind === "choropleth";
    const swatch = st.colors ? st.colors[3] : st.values ? Object.values(st.values)[2] : st.color;
    const b = document.createElement("button");
    b.className = "item" + (ras ? " ras" : "") + (off ? " disabled" : "");
    b.innerHTML = `${st.symbol ? `<span style="flex:0 0 auto">${markerSvg(st.symbol, swatch)}</span>` : `<span class="dot" style="background:${swatch || 'rgba(195,184,240,0.5)'}"></span>`}
        <span class="ilabel">${esc(P.title)}<small>${esc(off || (P.providers ? P.providers[0].name : ""))}</small></span><span class="chk"></span>`;
    if (off) return b;
    let layer = null;
    const set = on => { b.classList.toggle("on", on);
        if (on) { layer = layer || layerFor(it, b, project); layer.addTo(map); active.push({ item:it, layer }); }
        else if (layer) { map.removeLayer(layer); active = active.filter(a => a.layer !== layer); }
        refreshLegend(); };
    b.onclick = () => set(!b.classList.contains("on"));
    if (wantOn.size ? wantOn.has(it.id) : (honorDefaults && P["gaia:on"])) set(true);
    return b;
}
async function loadItems(c) {
    if (!c._items) c._items = await Promise.all(c.links.filter(l => l.rel === "item").map(l => {
        const u = abs(l.href, c._href);
        return getJSON(u).then(it => { it = structuredClone(it);
            Object.values(it.assets || {}).forEach(a => a.href = abs(a.href, u)); return it; }); }));
    return c._items;
}
function clearAll() {
    active.forEach(a => map.removeLayer(a.layer)); active = []; refreshLegend();
    if (footprints) { map.removeLayer(footprints); footprints = null; }
    map.closePopup(); document.getElementById("menu").innerHTML = "";
}

// ---- overview: project footprints (click → card with 3D links) + exposure layers ----
function cardHtml(c) {
    const n = c.links.filter(l => l.rel === "item").length;
    return `<div class="card"><div class="pop-title">${esc(c.title)}</div><p>${esc(c.description)}</p>
        <div class="meta">${n} layers in its STAC collection</div>
        ${dataLinks(c) ? `<div class="meta">Data: ${dataLinks(c)}</div>` : ""}
        <div class="pop-3d">${links3d(c)}<button data-open="${esc(c.id)}">Show its 2D layers here</button></div></div>`;
}
async function overview() {
    clearAll(); markActive("all");
    document.getElementById("kicker").textContent = "GAIA projects";
    document.getElementById("title").textContent = "Where our data live";
    document.getElementById("intro").textContent = OVERVIEW_INTRO;
    document.getElementById("actions").innerHTML = `<a href="stac/catalog.json" target="_blank">STAC catalog ↗</a>`;
    // Rectangles are outline-only (not clickable) so the exposure layers under them stay clickable;
    // the project's label (and Rainier's small marker) opens the card.
    // Each label hangs off its footprint's north-west corner, so overlapping footprints keep separate labels.
    const byId = {}, parts = [];
    projects.forEach(c => {
        const [w, s, e, n] = c.extent.spatial.bbox[0];
        const small = (e - w) < 1;   // a footprint of a few km vanishes at regional zoom: draw a marker
        if (!small) parts.push(L.rectangle([[s, w], [n, e]], { color:"#4b2e83", weight:2, dashArray:"6 4", fill:false, interactive:false }));
        const ne = (c["gaia:view"] || {}).label === "ne";   // optional per-collection hint when corners collide
        const anchor = small ? L.circleMarker([(s + n) / 2, (w + e) / 2], { radius:8, color:"#4b2e83", weight:2, fillColor:"#6d5bd0", fillOpacity:0.9 })
                             : L.circleMarker([n, ne ? e : w], { radius:1, opacity:0, fillOpacity:0, interactive:false });
        anchor.bindTooltip(`${esc(c.title)} ▸`, { permanent:true, interactive:true, direction:"right",
                                                 offset:small ? [10, 0] : [2, 12], className:"fp-label" })
              .bindPopup(cardHtml(c), { maxWidth:300, minWidth:240, autoPanPadding:[20, 20] });
        parts.push(anchor); byId[c.id] = anchor;
    });
    footprints = L.featureGroup(parts).addTo(map);
    Object.values(byId).forEach(l => L.DomEvent.on(l.getTooltip().getElement(), "click", ev => { L.DomEvent.stop(ev); l.openPopup(); }));
    map.setMaxBounds(null); map.fitBounds(footprints.getBounds(), { padding:[30, 30], animate:false });
    const card = new URLSearchParams(location.search).get("card");
    if (byId[card]) setTimeout(() => byId[card].openPopup(), 300);
    history.replaceState(null, "", location.pathname + (wantOn.size ? `?on=${[...wantOn].join(",")}` : ""));
    for (const c of contexts) renderMenu(await loadItems(c), { honorDefaults:true, openFirst:c === contexts[0] });
}
map.on("popupopen", e => {
    const btn = e.popup.getElement().querySelector("button[data-open]");
    if (btn) btn.onclick = () => openProject(btn.dataset.open);
});

// ---- one project: its layers, then the shared context layers (off by default) ----
async function openProject(id) {
    const c = projects.find(x => x.id === id); if (!c) return overview();
    clearAll(); markActive(id);
    history.replaceState(null, "", `?project=${encodeURIComponent(id)}` + (wantOn.size ? `&on=${[...wantOn].join(",")}` : ""));
    document.getElementById("kicker").textContent = "Project";
    document.getElementById("title").textContent = c.title;
    document.getElementById("intro").textContent = c.description;
    document.getElementById("actions").innerHTML =
        alternates(c).map(l => `<a class="primary" href="${esc(l.href)}" target="_blank" rel="noopener">Open ${esc(l.title)} ↗</a>`).join("") +
        `<a href="${esc(c._href)}" target="_blank">STAC collection ↗</a>` +
        (dataLinks(c) ? `<div class="meta">Data: ${dataLinks(c)}</div>` : "");
    const [w, s, e, n] = c.extent.spatial.bbox[0];
    map.setMaxBounds(null);
    map.setView(c["gaia:view"].center, c["gaia:view"].zoom);
    map.setMaxBounds([[s - 2, w - 2], [n + 2, e + 2]]);
    renderMenu(await loadItems(c), { project:c });
    for (const c of contexts) renderMenu(await loadItems(c), { honorDefaults:false, openFirst:false });
}
function markActive(id) {
    document.querySelectorAll("#projects button").forEach(b => b.classList.toggle("on", b.dataset.id === id));
}

// ---- boot: read the root catalog, list its children ----
(async () => {
    const root = await getJSON(ROOT);
    const cols = await Promise.all(root.links.filter(l => l.rel === "child").map(async l => {
        const href = abs(l.href, ROOT); const c = structuredClone(await getJSON(href)); c._href = href; return c; }));
    projects = cols.filter(c => c["gaia:role"] !== "context");
    contexts = cols.filter(c => c["gaia:role"] === "context");
    const box = document.getElementById("projects");
    box.innerHTML = `<button data-id="all">All projects <small>${projects.length} collections</small></button>` +
        projects.map(c => `<button data-id="${esc(c.id)}">${esc(c.title)} <small>${alternates(c).length ? "2D + 3D" : "2D"}</small></button>`).join("");
    box.onclick = e => { const b = e.target.closest("button"); if (!b) return; b.dataset.id === "all" ? overview() : openProject(b.dataset.id); };
    const want = new URLSearchParams(location.search).get("project");
    want ? openProject(want) : overview();
})();
