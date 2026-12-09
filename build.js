// Generador de la web de Kapeís. Sin dependencias: `node build.js` crea /dist.
// Lee los artículos de content/articulos/*.md y los ajustes de content/ajustes.json.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'dist');
const SITE_URL = 'https://kapeis.es';

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rmrf = (p) => fs.rmSync(p, { recursive: true, force: true });
// Las imágenes de /uploads llevan ?v=<huella> en la URL. Si se sube otra foto con el mismo nombre
// (p. ej. «banner-1-.png»), cambia la huella y nadie ve la foto vieja guardada en caché.
const huellas = new Map();
const huella = (ruta) => {
  if (!huellas.has(ruta)) {
    let h = '';
    try { h = require('crypto').createHash('md5').update(fs.readFileSync(path.join(ROOT, 'static', decodeURI(ruta)))).digest('hex').slice(0, 8); } catch (e) {}
    huellas.set(ruta, h);
  }
  return huellas.get(ruta);
};
const versionarFotos = (html) => html.replace(/\/uploads\/[^"'\s)<>?#&]+(?![?\w])/g, (u) => { const h = huella(u); return h ? `${u}?v=${h}` : u; });
const write = (rel, content) => {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, /\.(html|json)$/.test(rel) ? versionarFotos(content) : content);
};
const copyDir = (from, to) => {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    e.isDirectory() ? copyDir(a, b) : fs.copyFileSync(a, b);
  }
};
const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// Las fechas del panel son hora de Madrid; Cloudflare compila en UTC, así que se convierten aquí.
function fechaMadrid(v) {
  const t = String(v || '').trim().replace(' ', 'T');
  if (!t) return new Date(NaN);
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(t)) return new Date(t);
  const comoUtc = new Date(t + 'Z');
  if (isNaN(comoUtc)) return comoUtc;
  const enMadrid = new Date(comoUtc.toLocaleString('en-US', { timeZone: 'Europe/Madrid' }) + ' UTC');
  return new Date(comoUtc.getTime() - (enMadrid.getTime() - comoUtc.getTime()));
}
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const enMadrid = (d) => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
// Desde el 1/12/2026 las fotos dentro del texto van pequeñas y con el texto alrededor.
const FOTOS_PEQUENAS_DESDE = new Date('2026-11-30T23:00:00Z');
// Pone cada foto antes del párrafo que la precede, para que quede a su lado y no junto al siguiente.
const fotoJuntoAlParrafo = (html) => html.replace(/(<p>(?:(?!<p>)[\s\S])*?<\/p>)\s*(<figure class="body-figure">[\s\S]*?<\/figure>)/g, '$2\n$1');
const fechaLarga = (d) => { const m = enMadrid(d); return `${m.getDate()} de ${MESES[m.getMonth()]} de ${m.getFullYear()}`; };
const fechaCorta = (d) => { const m = enMadrid(d); return `${m.getDate()} de ${MESES[m.getMonth()]}`; };

// ---------- frontmatter (YAML sencillo, el que escribe el panel) ----------
function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: raw };
  const lines = m[1].split(/\r?\n/);
  const data = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2];
    if (/^[>|][-+]?$/.test(val)) {
      const folded = val[0] === '>';
      const block = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1] === '')) block.push(lines[++i].replace(/^\s{2}/, ''));
      val = folded ? block.join(' ').replace(/\s+/g, ' ').trim() : block.join('\n').trim();
    } else if (val !== '' && !/^["']/.test(val) && i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
      // texto largo sin comillas partido en varias líneas (así lo guarda el panel)
      const parts = [val];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      val = parts.join(' ');
    } else if (/^["']/.test(val) && !new RegExp(val[0] + '\\s*$').test(val.slice(1))) {
      // texto entre comillas partido en varias líneas (también lo guarda así el panel)
      const q = val[0];
      const parts = [val.slice(1)];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
        const nxt = lines[++i].trim();
        parts.push(nxt);
        if (new RegExp(q + '\\s*$').test(nxt)) break;
      }
      val = parts.join(' ').replace(new RegExp(q + '\\s*$'), '');
      val = q === '"' ? val.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : val.replace(/''/g, "'");
    } else if (/^".*"$/.test(val)) {
      val = val.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    } else if (/^'.*'$/.test(val)) {
      val = val.slice(1, -1).replace(/''/g, "'");
    } else if (val === 'true' || val === 'false') {
      val = val === 'true';
    } else if (/^-?\d+(\.\d+)?$/.test(val)) {
      val = Number(val);
    }
    data[key] = typeof val === 'string' ? val.trim() : val;
  }
  return { data, body: m[2] };
}

// ---------- markdown mínimo ----------
function inline(s) {
  let t = esc(s);
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^)]*&quot;)?\)/g, '<img src="$2" alt="$1" loading="lazy">');
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, txt, url) => {
    const ext = /^https?:/.test(url) && !url.startsWith(SITE_URL);
    return `<a href="${url}"${ext ? ' target="_blank" rel="noopener"' : ''}>${txt}</a>`;
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  t = t.replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<em>$2</em>');
  return t;
}
function markdown(md) {
  const blocks = String(md || '').replace(/\r/g, '').split(/\n{2,}/);
  return blocks.map((b) => {
    b = b.trim();
    if (!b) return '';
    const foto = b.match(/^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)$/);
    const lineas = b.split('\n');
    if (lineas.length > 1 && lineas.every((l) => /^!\[[^\]]*\]\(\S+?(?:\s+"[^"]*")?\)$/.test(l.trim()))) {
      let pie = '';
      const imgs = lineas.map((l) => { const m = l.trim().match(/^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]*)")?\)$/); if (m[3]) pie = m[3]; return `<img src="${esc(m[2])}" alt="${esc(m[1])}" loading="lazy" decoding="async">`; }).join('');
      const primera = (lineas[0].trim().match(/\]\((\S+?)[\s)]/) || [])[1]; const sz = primera ? imgSize(primera) : null; const ar = sz ? `;--ar:${sz.w}/${sz.h}` : '';
      return `<figure class="body-gallery" style="--n:${lineas.length}${ar}">${imgs}${pie ? `<figcaption>${esc(pie)}</figcaption>` : ''}</figure>`;
    }
    if (foto) return `<figure class="body-figure"><img src="${esc(foto[2])}" alt="${esc(foto[1])}" loading="lazy" decoding="async">${foto[3] ? `<figcaption>${esc(foto[3])}</figcaption>` : ''}</figure>`;
    let h = b.match(/^(#{2,4})\s+(.*)$/);
    if (h) { const n = Math.max(2, h[1].length); return `<h${n}>${inline(h[2])}</h${n}>`; }
    if (/^>\s?/.test(b)) return `<blockquote><p>${inline(b.replace(/^>\s?/gm, ''))}</p></blockquote>`;
    if (/^[-*]\s+/.test(b)) return '<ul>' + b.split('\n').map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ''))}</li>`).join('') + '</ul>';
    if (/^\d+\.\s+/.test(b)) return '<ol>' + b.split('\n').map((l) => `<li>${inline(l.replace(/^\d+\.\s+/, ''))}</li>`).join('') + '</ol>';
    return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
}

// ---------- contenido ----------
const ajustes = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/ajustes.json'), 'utf8'));
const SECCIONES = { Marketing: 'marketing', Digital: 'digital', Retail: 'retail', Entrevistas: 'entrevistas' };
const ZONAS = { 'España': 'espana', 'Internacional': 'internacional' };

const artDir = path.join(ROOT, 'content/articulos');
const articulos = fs.readdirSync(artDir).filter((f) => f.endsWith('.md')).map((f) => {
  const { data, body } = parseFrontmatter(fs.readFileSync(path.join(artDir, f), 'utf8'));
  const fecha = fechaMadrid(data.fecha);
  const slug = data.slug ? slugify(data.slug) : slugify(f.replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, ''));
  const palabras = String(body).split(/\s+/).filter(Boolean).length;
  return {
    ...data,
    slug,
    fecha: isNaN(fecha) ? new Date() : fecha,
    body,
    html: markdown(body),
    archivo: path.join(artDir, f),
    url: `/articulos/${slug}/`,
    lectura: Number(data.lectura) || Math.max(1, Math.round(palabras / 200)),
    seccionSlug: SECCIONES[data.seccion] || 'marketing',
    zonaSlug: ZONAS[data.zona] || 'espana',
  };
}).filter((a) => a.borrador !== true).sort((a, b) => b.fecha - a.fecha);

// ---------- fechas reales de publicación y de última modificación ----------
// Se calculan con el historial de Git y nunca con la hora de la compilación: recompilar no cambia nada.
// · Publicación: la del campo «fecha». Si una edición la cambió sola a la hora de ese guardado
//   (el panel la pone a «ahora»), se ignora ese cambio y se mantiene la fecha anterior.
// · Modificación: el último guardado, más de 1 hora después de publicar, que cambie el titular,
//   la entradilla, la foto principal, al menos 20 palabras del texto, o cualquier dato concreto
//   (cifras, precios, fechas, meses, nombres propios). Si «actualizado» está relleno, manda la más reciente.
// Lo calculado se guarda en content/modificaciones.json para compilar igual si no hay historial.
const MOD_FILE = path.join(ROOT, 'content/modificaciones.json');
const MIN_PALABRAS = 20, MARGEN_MS = 3600 * 1000, AHORA_MS = 10 * 60 * 1000;
const PALABRAS_DATO = new Set([...MESES, 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo', 'hoy', 'mañana', 'ayer', 'gratis', 'agotado', 'agotada', 'cancelado', 'cancelada', 'retrasa', 'adelanta', 'no']);
let HISTORIAL = 'sin comprobar';
function historialGit() {
  const { execFileSync } = require('child_process');
  const git = (...args) => execFileSync('git', ['-C', ROOT, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  try {
    if (git('rev-parse', '--is-shallow-repository').trim() === 'true') {
      try { git('fetch', '--quiet', '--unshallow'); HISTORIAL = 'completado con git fetch --unshallow'; } catch (e) { HISTORIAL = 'copia parcial y no se pudo completar'; return null; }
    } else HISTORIAL = 'completo';
    return git;
  } catch (e) { HISTORIAL = 'no disponible'; return null; }
}
const tokens = (t) => String(t || '').replace(/\]\([^)]*\)/g, ']').replace(/[#*_>!\[\]()«»"“”]/g, ' ').split(/\s+/).map((w) => w.replace(/^[¿¡.,;:]+|[.,;:!?]+$/g, '')).filter(Boolean);
function cambioSignificativo(a, b) {
  const x = tokens(a), y = tokens(b);
  if (x.join(' ') === y.join(' ')) return false;
  // palabras que sobran en un lado o en el otro (multiconjuntos)
  const cuenta = new Map();
  for (const w of x) cuenta.set(w, (cuenta.get(w) || 0) + 1);
  for (const w of y) cuenta.set(w, (cuenta.get(w) || 0) - 1);
  const distintas = [...cuenta].filter(([, n]) => n !== 0);
  const total = distintas.reduce((s, [, n]) => s + Math.abs(n), 0);
  if (total >= MIN_PALABRAS) return true;
  return distintas.some(([w]) => /\d|[€$%£]/.test(w) || /^[A-ZÁÉÍÓÚÑ]/.test(w) || PALABRAS_DATO.has(w.toLowerCase()));
}
function calcularFechas(lista) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(MOD_FILE, 'utf8')); } catch (e) {}
  const git = historialGit();
  console.log(`Fechas: historial de Git ${HISTORIAL}${git ? '' : '; se usan las fechas guardadas en content/modificaciones.json'}.`);
  if (!git) return cache;
  const out = {};
  for (const a of lista) {
    const rel = path.relative(ROOT, a.archivo);
    let commits;
    try { commits = git('log', '--format=%H %aI', '--', rel).trim().split('\n').filter(Boolean).map((l) => l.split(' ')).reverse(); } catch (e) { commits = []; }
    if (!commits.length) { if (cache[a.slug]) out[a.slug] = cache[a.slug]; continue; }
    const versiones = [];
    for (const [h, fechaCommit] of commits) {
      let raw; try { raw = git('show', `${h}:${rel}`); } catch (e) { continue; }
      const { data, body } = parseFrontmatter(raw);
      versiones.push({ t: new Date(fechaCommit), fecha: fechaMadrid(data.fecha), titulo: String(data.titulo || ''), entradilla: String(data.entradilla || ''), imagen: String(data.imagen || ''), body: String(body || '') });
    }
    // fecha de publicación protegida
    let publicado = null;
    for (const v of versiones) {
      if (isNaN(v.fecha)) continue;
      if (!publicado) { publicado = v.fecha; continue; }
      if (v.fecha.getTime() === publicado.getTime()) continue;
      const puestaAhora = Math.abs(v.fecha - v.t) <= AHORA_MS && v.fecha - publicado > MARGEN_MS;
      if (!puestaAhora) publicado = v.fecha;
    }
    // última modificación significativa
    let modificado = null;
    for (let i = 1; i < versiones.length; i++) {
      const p = versiones[i - 1], v = versiones[i];
      const sig = v.titulo !== p.titulo || v.entradilla !== p.entradilla || v.imagen !== p.imagen || cambioSignificativo(p.body, v.body);
      if (sig && publicado && v.t - publicado > MARGEN_MS) modificado = v.t;
    }
    const r = {};
    if (publicado) r.publicado = publicado.toISOString();
    if (modificado) r.modificado = modificado.toISOString();
    if (Object.keys(r).length) out[a.slug] = r;
  }
  try { const txt = JSON.stringify(out, Object.keys(out).sort().flatMap((k) => [k, 'publicado', 'modificado']), 1) + '\n'; if (txt !== fs.readFileSync(MOD_FILE, 'utf8')) fs.writeFileSync(MOD_FILE, txt); } catch (e) { try { fs.writeFileSync(MOD_FILE, JSON.stringify(out, null, 1) + '\n'); } catch (e2) {} }
  return out;
}
const FECHAS = calcularFechas(articulos);
for (const a of articulos) {
  const f = FECHAS[a.slug] || {};
  const prot = typeof f === 'object' && f.publicado ? new Date(f.publicado) : null;
  if (prot && !isNaN(prot) && prot.getTime() !== a.fecha.getTime()) {
    console.warn(`AVISO: ${path.basename(a.archivo)} → el campo «fecha» (${a.fecha.toISOString()}) se cambió al guardar; se mantiene la publicación original ${prot.toISOString()}.`);
    a.fecha = prot;
  }
  const manual = a.actualizado ? fechaMadrid(a.actualizado) : null;
  const autoStr = typeof f === 'string' ? f : f.modificado;
  const auto = autoStr ? new Date(autoStr) : null;
  const cands = [manual, auto].filter((d) => d && !isNaN(d) && d > a.fecha);
  a.modificado = cands.length ? new Date(Math.max(...cands)) : a.fecha;
}
articulos.sort((a, b) => b.fecha - a.fecha);

// ---------- fotos: ninguna rota y avisos de calidad ----------
// Si un artículo usa una foto de /uploads que no existe, la compilación se detiene y Cloudflare
// mantiene publicada la versión anterior. Además avisa de fotos principales que faltan o son estrechas.
function revisarFotos(lista) {
  const existe = (u) => { try { return fs.statSync(path.join(ROOT, 'static', decodeURIComponent(u))).isFile(); } catch (e) { return false; } };
  const rotas = [], avisos = [];
  for (const a of lista) {
    const refs = [a.imagen, ...[...String(a.body || '').matchAll(/!\[[^\]]*\]\((\S+?)(?:\s+"[^"]*")?\)/g)].map((m) => m[1])].filter(Boolean);
    for (const u of refs) if (String(u).startsWith('/uploads/') && !existe(u)) rotas.push(`  ${path.basename(a.archivo)} → ${u}`);
    if (!a.imagen) avisos.push(`  ${path.basename(a.archivo)} → no tiene foto principal`);
    else { const sz = imgSize(a.imagen); if (sz && sz.w < 1200) avisos.push(`  ${path.basename(a.archivo)} → foto principal de ${sz.w} px de ancho (mínimo recomendado 1.200)`); }
  }
  if (avisos.length) console.warn(`AVISO: ${avisos.length} foto(s) principal(es) mejorables:\n${avisos.join('\n')}`);
  if (rotas.length) { console.error(`ERROR: hay artículos que usan fotos que no existen. No se publica esta versión.\n${rotas.join('\n')}`); process.exit(1); }
}

// ---------- «Sigue leyendo»: artículos de verdad relacionados ----------
// Se puntúa cada pareja por lo que comparten (marca, palabras clave, nombres propios del titular,
// sección y zona); las palabras que salen en muchos artículos cuentan menos. Después se reparte para
// que no salgan siempre los mismos y para que todos los artículos reciban al menos un enlace.
const N_REL = 3;
const VACIAS = new Set('para como cómo donde dónde cuando cuándo sobre entre desde hasta tras pero porque este esta estos estas ese esa eso aquel todo toda todos todas otro otra otros otras mismo misma muy más menos años año nuevo nueva nuevos nuevas ahora sale salen llega llegan lanza lanzan precio precios fecha fechas cuánto cuesta comprar españa 2025 2026 2027 marca marcas campaña campañas anuncio anuncios colección colaboración colaboraciones edición limitada todo the and with for que con del las los una uno unos unas por sus son ser han hay qué'.split(' '));
const fichas = (txt) => String(txt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !VACIAS.has(w) && !/^\d+$/.test(w));
const propias = (txt) => (String(txt || '').match(/\b[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ&'.-]*(?:\s+(?:x\s+)?[A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ&'.-]*)*/g) || [])
  .flatMap(fichas);
function rasgos(a) {
  const fuertes = new Set([...fichas(a.marca), ...String(a.palabras_clave || '').split(',').flatMap((k) => fichas(k).slice(0, 2)), ...propias(a.titulo)]);
  const suaves = new Set([...fichas(a.palabras_clave), ...fichas(a.titulo), ...fichas(a.entradilla)]);
  const enlaza = new Set([...String(a.body || '').matchAll(/\]\((?:https:\/\/kapeis\.es)?\/articulos\/([^/)]+)\/?\)/g)].map((m) => m[1]));
  return { fuertes, suaves, enlaza };
}
function calcularRelacionados(lista) {
  const R = new Map(lista.map((a) => [a, rasgos(a)]));
  const df = new Map();
  for (const r of R.values()) for (const w of new Set([...r.fuertes, ...r.suaves])) df.set(w, (df.get(w) || 0) + 1);
  const idf = (w) => Math.log((lista.length + 1) / ((df.get(w) || 0) + 1));
  const puntos = (a, b) => {
    const ra = R.get(a), rb = R.get(b);
    let p = 0;
    for (const w of ra.fuertes) if (rb.fuertes.has(w)) p += 2 * idf(w); else if (rb.suaves.has(w)) p += idf(w);
    for (const w of ra.suaves) if (!ra.fuertes.has(w) && rb.suaves.has(w)) p += 0.5 * idf(w);
    if (ra.enlaza.has(b.slug) || rb.enlaza.has(a.slug)) p += 4;
    if (a.seccion === b.seccion) p += 1;
    if (a.zona === b.zona) p += 0.5;
    return p;
  };
  const S = new Map(lista.map((a) => [a, new Map(lista.filter((b) => b !== a).map((b) => [b, puntos(a, b)]))]));
  const entrantes = new Map(lista.map((a) => [a, 0]));
  const elegidos = new Map();
  // Primero los artículos más antiguos, para que los nuevos no acaparen todas las recomendaciones.
  for (const a of [...lista].reverse()) {
    const cand = [...S.get(a)].map(([b, p]) => [b, p - 0.6 * entrantes.get(b), p])
      .sort((x, y) => y[1] - x[1] || y[2] - x[2] || y[0].fecha - x[0].fecha);
    const sel = cand.slice(0, N_REL).map((c) => c[0]);
    sel.forEach((b) => entrantes.set(b, entrantes.get(b) + 1));
    elegidos.set(a, sel);
  }
  // Ningún artículo sin enlaces desde «Sigue leyendo»: entra en la lista del artículo que más se le parece,
  // en el hueco de la recomendación más débil que tenga ya otros enlaces.
  for (const b of lista) {
    if (entrantes.get(b) > 0) continue;
    const donantes = [...S.get(b)].sort((x, y) => y[1] - x[1]).map((x) => x[0]);
    for (const a of donantes) {
      const sel = elegidos.get(a);
      const i = sel.map((c, k) => [k, S.get(a).get(c), entrantes.get(c)]).filter((x) => x[2] > 1).sort((x, y) => x[1] - y[1])[0];
      if (!i) continue;
      entrantes.set(sel[i[0]], entrantes.get(sel[i[0]]) - 1);
      sel[i[0]] = b; entrantes.set(b, 1);
      break;
    }
  }
  // Orden final de cada lista: el más parecido primero.
  for (const [a, sel] of elegidos) sel.sort((x, y) => S.get(a).get(y) - S.get(a).get(x));
  return elegidos;
}
const RELACIONADOS = calcularRelacionados(articulos);

// ---------- piezas comunes ----------
const TT_ICON = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 3c.3 2.2 1.6 3.7 3.9 3.9v3.2c-1.4.1-2.6-.3-3.9-1.1v5.6c0 3.5-2.5 6.1-6 6.1a5.8 5.8 0 0 1-5.9-5.9c0-3.6 3.1-6.3 6.8-5.8v3.3c-1.7-.4-3.4.7-3.4 2.5 0 1.5 1.1 2.6 2.6 2.6 1.6 0 2.6-1.1 2.6-3V3h3.3z"/></svg>`;
const IG_ICON = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor"/></svg>`;
const LOGO = (size = 'lg') => `<span class="logo logo-${size}"><span class="logo-hash" aria-hidden="true">#</span>kapeís</span>`;

function thumb(a, variant = 'm') {
  if (a.imagen) return `<img class="thumb thumb-${variant}" src="${esc(a.imagen)}" alt="${esc(a.alt_imagen || a.titulo)}" loading="lazy">`;
  const etiqueta = a.marca || a.titulo.split(/[:,]/)[0].split(' ').slice(0, 3).join(' ');
  return `<div class="thumb thumb-${variant} thumb-type ${a.tono === 'fosforito' ? 'is-accent' : ''}" role="img" aria-label="${esc(etiqueta)}"><span>${esc(etiqueta)}</span></div>`;
}

const tags = (a) => `<span class="tags-row"><a class="tag tag-sec" href="/${a.seccionSlug}/">${esc(a.seccion)}</a><a class="tag tag-zone" href="/${a.zonaSlug}/">${esc(a.zona)}</a></span>`;
const meta = (a, extra = []) => `<p class="meta">${tags(a)}${extra.map((e) => `<span>${esc(e)}</span>`).join('')}</p>`;

const btnHash = (href, label) => `<a class="btn btn-hash" href="${href}"><span class="hash" aria-hidden="true">#</span>${esc(label)}</a>`;

const SEARCH_ICON = (w = 18) => `<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>`;
const searchForm = (id, autofocus = false) => `<form class="search-form" action="/buscar/" method="get" role="search" data-search>
<label class="sr" for="${id}">Buscar artículos</label>
${SEARCH_ICON(22)}
<input id="${id}" name="q" type="search" placeholder="Busca marcas, campañas o temas…" autocomplete="off" enterkeyhint="search"${autofocus ? ' autofocus' : ''}>
</form>
<p class="search-status" aria-live="polite"></p>
<ol class="search-results"></ol>`;

function header(active = '') {
  const link = (href, label, key) => `<li><a href="${href}"${active === key ? ' aria-current="page"' : ''}>${label}</a></li>`;
  const buscador = (id, cls) => `<div class="hsearch ${cls}">
<form class="hsearch-form" action="/buscar/" method="get" role="search" data-search>
<label class="sr" for="${id}">Buscar artículos</label>
${SEARCH_ICON(16)}
<input id="${id}" name="q" type="search" placeholder="Buscar" autocomplete="off" enterkeyhint="search">
</form>
<div class="hsearch-drop"><p class="search-status" aria-live="polite"></p><ol class="search-results"></ol></div>
</div>`;
  return `<header class="site-header">
<div class="topbar"><div class="wrap topbar-row">
<span class="topbar-links"><a href="mailto:${esc(ajustes.email_info)}">${esc(ajustes.email_info)}</a>${ajustes.telefono ? `<a href="https://wa.me/34${esc(ajustes.telefono.replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp ${esc(ajustes.telefono)}</a>` : ''}${ajustes.email_colaboracion ? `<a href="mailto:${esc(ajustes.email_colaboracion)}">${esc(ajustes.email_colaboracion)}</a>` : ''}${ajustes.instagram ? `<span class="tb-redes"><span class="tb-obra">Redes en construcción <span class="tb-emoji" aria-hidden="true">🚧</span></span><a class="topbar-ig" href="${esc(ajustes.instagram)}" target="_blank" rel="noopener">Síguenos y ayúdanos a levantarlas</a></span>` : ''}</span>
</div></div>
<div class="wrap header-row">
<a class="logo-link" href="/" aria-label="Kapeís, ir a la portada">${LOGO('sm')}</a>
<nav id="menu" class="nav" aria-label="Secciones">
${buscador('q-menu', 'hsearch-menu')}
<ul class="nav-list">
${link('/marketing/', 'Marketing', 'marketing')}
${link('/digital/', 'Digital', 'digital')}
${link('/retail/', 'Retail', 'retail')}
${link('/entrevistas/', 'Entrevistas', 'entrevistas')}
${link('/trendencias/', 'Trendencias', 'trendencias')}
</ul>
<span class="nav-sep" aria-hidden="true"></span>
<ul class="nav-list" aria-label="Zona">
${link('/espana/', 'España', 'espana')}
${link('/internacional/', 'Internacional', 'internacional')}
</ul>
<a class="btn btn-dark btn-sm nav-sub" href="/#newsletter">Suscríbete</a>
</nav>
<div class="header-tools">
${buscador('q-cabecera', 'hsearch-bar')}
<a class="btn btn-dark btn-sm head-sub" href="/#newsletter">Suscríbete</a>
<button class="burger" type="button" aria-label="Menú" aria-expanded="false" aria-controls="menu"><svg class="i-open" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></svg><svg class="i-close" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg></button>
</div>
</div>
</header>`;
}

let newsCount = 0;
function newsletter(titulo = '¿Te avisamos de lo importante?', texto = 'Solo te escribimos cuando hay algo que de verdad merece la pena. Pocas veces y sin relleno.') {
  const n = ++newsCount;
  const form = ajustes.newsletter_activa !== false
    ? `<form class="news-form" action="/api/suscribir" method="post" data-news novalidate>
<label for="email-${n}">Tu email</label>
<div class="news-row">
<input id="email-${n}" name="email" type="email" required placeholder="nombre@correo.com" autocomplete="email">
<button class="btn btn-dark btn-lg" type="submit">Suscribirme</button>
</div>
<label class="news-check"><input type="checkbox" name="acepto" required><span>Acepto la <a href="/legal/#privacidad">política de privacidad</a>.</span></label>
<input class="news-trap" type="text" name="web" tabindex="-1" autocomplete="off" aria-hidden="true">
<p class="news-msg" role="status" aria-live="polite"></p>
</form>`
    : `<div class="news-form"><p class="news-soon">La newsletter arranca muy pronto. Mientras, escríbenos a <a href="mailto:${esc(ajustes.email_info)}">${esc(ajustes.email_info)}</a> y te avisamos.</p></div>`;
  return `<section id="newsletter" class="wrap news-wrap" aria-labelledby="news-h">
<div class="news">
<div class="news-text"><h2 id="news-h">${titulo}</h2><p>${texto}</p></div>
${form}
</div>
</section>`;
}

function footer() {
  return `<footer class="site-footer">
<div class="wrap footer-row">
${LOGO('sm')}
<nav aria-label="Legal"><ul>
<li><a href="/articulos/">Todas las noticias</a></li>
<li><a href="/sobre/">Sobre Kapeís</a></li>
<li><a href="/sobre/#contacto">Contacto</a></li>
<li><a href="/legal/#aviso">Aviso legal</a></li>
<li><a href="/legal/#privacidad">Privacidad</a></li>
<li><a href="/legal/#cookies">Cookies</a></li>
${ajustes.instagram ? `<li><a class="ig" href="${esc(ajustes.instagram)}" target="_blank" rel="noopener" aria-label="Instagram de Kapeís">${IG_ICON}Instagram</a></li>` : ''}
${ajustes.tiktok ? `<li><a class="ig" href="${esc(ajustes.tiktok)}" target="_blank" rel="noopener" aria-label="TikTok de Kapeís">${TT_ICON}TikTok</a></li>` : ''}
</ul></nav>
<p class="copy">© ${new Date().getFullYear()} Kapeís · Revista de marketing</p>
</div>
</footer>`;
}

// Versión de los archivos estáticos: cambia cuando cambian, para que nadie vea estilos viejos en caché.
const ASSET_V = require('crypto').createHash('md5').update(['static/estilos.css', 'static/kapeis.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('')).digest('hex').slice(0, 8);

const LOGO_PNG = SITE_URL + '/logo-kapeis.png';
const absUrl = (u) => (String(u).startsWith('http') ? u : SITE_URL + u);
const ldScript = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
const TEL = ajustes.telefono || ''; const TEL_HREF = TEL ? 'tel:+34' + TEL.replace(/\D/g, '') : '';
// Autora de Kapeís: la firma «Por D.N.» de cada artículo enlaza a su página.
const AUTORA = { nombre: 'Nair da Silva', firma: 'D.N.', url: '/autora/nair-da-silva/', linkedin: 'https://www.linkedin.com/in/nairdasilva/' };
const AUTORA_LD = { '@type': 'Person', '@id': SITE_URL + AUTORA.url + '#persona', name: AUTORA.nombre, alternateName: AUTORA.firma, url: SITE_URL + AUTORA.url, jobTitle: 'Fundadora y editora de Kapeís', sameAs: [AUTORA.linkedin] };
const ORG = { '@type': 'NewsMediaOrganization', '@id': SITE_URL + '/#organizacion', name: 'Kapeís', url: SITE_URL + '/', logo: { '@type': 'ImageObject', url: LOGO_PNG, width: 512, height: 512 }, founder: { '@id': AUTORA_LD['@id'] }, email: ajustes.email_info, ...(TEL ? { telephone: '+34 ' + TEL } : {}), ...([ajustes.instagram, ajustes.tiktok].filter(Boolean).length ? { sameAs: [ajustes.instagram, ajustes.tiktok].filter(Boolean) } : {}) };
const migas = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + url })) });

// ---------- medidas de imágenes (para que la página no «salte» al cargar: mejora Core Web Vitals) ----------
function imgSize(src) {
  const _sizes = imgSize._c || (imgSize._c = {});
  if (!src || !src.startsWith('/uploads/')) return null;
  if (src in _sizes) return _sizes[src];
  let out = null;
  try {
    const b = fs.readFileSync(path.join(ROOT, 'static', decodeURIComponent(src)));
    if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') out = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    else if (b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1], len = b.readUInt16BE(i + 2);
        if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) { out = { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; break; }
        i += 2 + len;
      }
    } else if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
      const t = b.toString('ascii', 12, 16);
      if (t === 'VP8 ') out = { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      else if (t === 'VP8L') { const n = b.readUInt32LE(21); out = { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
      else if (t === 'VP8X') out = { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    } else if (b.toString('ascii', 0, 3) === 'GIF') out = { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  } catch (e) { out = null; }
  return (_sizes[src] = out);
}
const conMedidas = (html) => html.replace(/<img\b(?![^>]*\swidth=)([^>]*?)\ssrc="([^"]+)"([^>]*)>/g, (m, a, src, b) => {
  const sz = imgSize(src);
  return sz ? `<img${a} src="${src}" width="${sz.w}" height="${sz.h}"${b}>` : m;
});

function page({ title, seoTitle, description, body, active = '', canonical = '/', og = {}, head = '', noindex = false }) {
  let fullTitle = seoTitle ? seoTitle : title ? `${title} – Kapeís` : 'Kapeís – Revista de marketing, marketing digital y retail';
  // Google corta hacia los 60 caracteres: si el nombre de la revista no cabe, se quita para que se lea la noticia entera.
  if (fullTitle.length > 62) fullTitle = fullTitle.replace(/\s[|–]\s*Kapeís$/, '');
  body = conMedidas(body);
  const ogSz = og.image ? imgSize(og.image) : null;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description || ajustes.descripcion)}">
<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'}">
<link rel="canonical" href="${SITE_URL}${canonical}">
<meta property="og:site_name" content="Kapeís">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(title || fullTitle)}">
<meta property="og:description" content="${esc(description || ajustes.descripcion)}">
<meta property="og:type" content="${og.type || 'website'}">
<meta property="og:url" content="${SITE_URL}${canonical}">
<meta property="og:image" content="${esc(absUrl(og.image || '/logo-kapeis.png'))}">
${ogSz ? `<meta property="og:image:width" content="${ogSz.w}">\n<meta property="og:image:height" content="${ogSz.h}">` : (og.image ? '' : '<meta property="og:image:width" content="512">\n<meta property="og:image:height" content="512">')}
<meta name="twitter:card" content="${og.image ? 'summary_large_image' : 'summary'}">
${head}
<meta name="theme-color" content="#FFFFFF">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="application/rss+xml" title="Kapeís" href="/rss.xml">
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/estilos.css?v=${ASSET_V}">
</head>
<body>
<a class="skip" href="#contenido">Saltar al contenido</a>
${header(active)}
<main id="contenido">
${body}
</main>
<section class="contact-band" aria-label="Contacto">
<div class="wrap contact-band-row">
<p class="contact-band-title">¿Tienes algo que contarnos?</p>
<p class="contact-band-item"><span>Escríbenos</span><a href="mailto:${esc(ajustes.email_info)}">${esc(ajustes.email_info)}</a></p>
${ajustes.telefono ? `<p class="contact-band-item"><span>Llámanos o escríbenos por WhatsApp</span><a href="https://wa.me/34${esc(ajustes.telefono.replace(/\D/g, ''))}" target="_blank" rel="noopener">${esc(ajustes.telefono)}</a></p>` : ''}
${ajustes.email_colaboracion ? `<p class="contact-band-item"><span>Colaboraciones y prensa</span><a href="mailto:${esc(ajustes.email_colaboracion)}">${esc(ajustes.email_colaboracion)}</a></p>` : ''}
${ajustes.instagram ? `<p class="contact-band-item"><span>Síguenos en Instagram</span><a class="ig" href="${esc(ajustes.instagram)}" target="_blank" rel="noopener">${IG_ICON}@kapeis.es</a></p>` : ''}
${ajustes.tiktok ? `<p class="contact-band-item"><span>Síguenos en TikTok</span><a class="ig" href="${esc(ajustes.tiktok)}" target="_blank" rel="noopener">${TT_ICON}@kapeis.es</a></p>` : ''}
</div>
</section>
${footer()}
<script src="/kapeis.js?v=${ASSET_V}" defer></script>
</body>
</html>
`;
}

// ---------- portada ----------
function portada() {
  const lista = [...articulos];
  const hero = lista.find((a) => a.portada === true) || lista[0];
  const resto = lista.filter((a) => a !== hero);
  const marcadas = resto.filter((a) => a.destacada === true);
  const destacadas = [...marcadas, ...resto.filter((a) => !marcadas.includes(a))].slice(0, 2);
  const hoy = resto.filter((a) => !destacadas.includes(a)).slice(0, 4);
  const [big, m1, m2, side] = hoy;

  const heroImg = hero.imagen
    ? `<img class="hero-img" src="${esc(hero.imagen)}" alt="${esc(hero.alt_imagen || hero.titulo)}">`
    : `<div class="hero-img thumb-type" role="img" aria-label="${esc(hero.marca || hero.titulo)}"><span>${esc(hero.marca || hero.titulo)}</span></div>`;

  // Parrilla de destacadas: la principal y dos más (las marcadas como «destacada» o, si no, las más recientes).
  const featCard = (a) => `<article class="feat-card">
<a class="feat-media" href="${a.url}" tabindex="-1" aria-hidden="true">${a.imagen ? `<img src="${esc(a.imagen)}" alt="" loading="lazy">` : `<span class="feat-type${a.tono === 'fosforito' ? ' is-accent' : ''}">${esc(a.marca || a.titulo)}</span>`}</a>
<div class="feat-body">
<p class="meta">${tags(a)}</p>
<h2><a href="${a.url}">${esc(a.titulo)}</a></h2>
<span class="feat-read">${a.lectura} min de lectura</span>
</div>
</article>`;
  const heroHtml = `<section class="wrap feat feat-b" aria-label="Destacadas">
<article class="feat-main" aria-labelledby="h-portada">
<p class="meta">${tags(hero)}</p>
<h1 id="h-portada"><a href="${hero.url}">${esc(hero.titulo)}</a></h1>
<a class="feat-main-media" href="${hero.url}" tabindex="-1" aria-hidden="true">${heroImg}</a>
<p class="lede">${esc(hero.entradilla)}</p>
<div class="feat-main-foot">
<span class="muted">${hero.lectura} min de lectura</span>
<a class="leer" href="${hero.url}"><span>Leer el artículo</span><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg></a>
</div>
</article>
${destacadas.map(featCard).join('\n')}
</section>`;

  const ultimas = resto.filter((a) => !destacadas.includes(a)).slice(0, 3);
  const tickerHtml = ultimas.length ? `<section class="ticker" aria-label="Últimas noticias">
<div class="wrap ticker-row">
<ul class="ticker-list">${ultimas.map((a) => `<li><a href="${a.url}">${esc(a.titulo)}</a></li>`).join('')}</ul>
</div>
</section>` : '';

  const card = (a, size) => !a ? '' : `<article class="card card-${size}">
${thumb(a, size === 'xl' ? 'wide' : size === 'side' ? 'tall' : 'm')}
${meta(a)}
<h3><a class="t" href="${a.url}">${esc(a.titulo)}</a></h3>
<p>${esc(a.entradilla)}</p>
${a.fuente_nombre ? `<p class="via">Vía ${esc(a.fuente_nombre)}</p>` : ''}
</article>`;

  const hoyHtml = hoy.length ? `<section class="wrap block" aria-labelledby="h-hoy">
<div class="block-head"><h2 id="h-hoy" class="h-hoy">Hoy en <span class="sr">Kapeís</span>${LOGO('h').replace('class="logo', 'aria-hidden="true" class="logo')}</h2>${btnHash('/articulos/', 'Todos los artículos')}</div>
<div class="today">
<div class="col col-big">${card(big, 'xl')}</div>
<div class="col col-mid">${card(m1, 'm')}${card(m2, 'm')}</div>
<div class="col col-side">${card(side, 'side')}</div>
</div>
</section>` : '';

  const zonaLista = (nombre, slug) => {
    const items = lista.filter((a) => a.zona === nombre).slice(0, 4);
    return `<div class="zone-col">
<div class="zone-head"><h2>${nombre}</h2>${btnHash(`/${slug}/`, `Todo ${nombre}`)}</div>
<ul class="title-list">${items.map((a) => `<li><a class="t" href="${a.url}">${esc(a.titulo)}</a></li>`).join('') || '<li class="muted">Muy pronto.</li>'}</ul>
</div>`;
  };
  const zonasHtml = `<section class="zones" aria-label="España e Internacional"><div class="wrap zones-row">${zonaLista('España', 'espana')}${zonaLista('Internacional', 'internacional')}</div></section>`;

  const frase = hero.frase_destacada ? `<section class="quote" aria-labelledby="h-idea"><div class="wrap">
<figure>
<p class="quote-label" id="h-idea">La idea de hoy</p>
<span class="quote-mark" aria-hidden="true">“</span>
<blockquote>${esc(hero.frase_destacada)}</blockquote>
<figcaption>De <a href="${hero.url}">${esc(hero.titulo)}</a></figcaption>
</figure>
</div></section>` : '';

  const retail = lista.find((a) => a.seccion === 'Retail');
  const retailHtml = `<section id="retail" class="wrap retail" aria-labelledby="h-retail">
<div class="retail-intro">
<h2 id="h-retail">Retail</h2>
<span class="bar" aria-hidden="true"></span>
<p>Tiendas, escaparates y todo lo que pasa entre que alguien entra por la puerta y sale con una bolsa.</p>
<div>${btnHash('/retail/', 'Todo sobre retail')}</div>
</div>
${retail ? `<article class="retail-feature">
${thumb(retail, 'retail')}
<div>
${meta(retail)}
<h3><a class="t" href="${retail.url}">${esc(retail.titulo)}</a></h3>
<p>${esc(retail.entradilla)}</p>
${retail.fuente_nombre ? `<p class="via">Vía ${esc(retail.fuente_nombre)}</p>` : ''}
</div>
</article>` : ''}
</section>`;

  // Disposición tipo «columna + lateral»: principal, destacado en caja, parrilla y lateral con lo último.
  const img = (x, cls = '', lcp = false) => x.imagen ? `<img class="${cls}" src="${esc(x.imagen)}" alt="${esc(x.alt_imagen || '')}"${lcp ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}>` : `<span class="pmk-type${x.tono === 'fosforito' ? ' is-accent' : ''}">${esc(x.marca || x.titulo)}</span>`;
  const [box, g1, g2, ...mas] = resto;
  const lat = resto.slice(0, 7);
  const pmkHtml = `<section class="wrap pmk" aria-label="Portada">
<div class="pmk-main">
<article class="pmk-lead" aria-labelledby="h-portada">
<a class="pmk-media pmk-media-lead" href="${hero.url}" tabindex="-1" aria-hidden="true">${img(hero, '', true)}</a>
<p class="meta">${tags(hero)}</p>
<h1 id="h-portada"><a href="${hero.url}">${esc(hero.titulo)}</a></h1>
<p class="lede">${esc(hero.entradilla)}</p>
<p class="pmk-by">${fechaCorta(hero.fecha)} · ${hero.lectura} min de lectura</p>
</article>
${box ? `<article class="pmk-box">
<a class="pmk-media" href="${box.url}" tabindex="-1" aria-hidden="true">${img(box)}</a>
<div><p class="meta">${tags(box)}</p><h2><a href="${box.url}">${esc(box.titulo)}</a></h2><p>${esc(box.entradilla)}</p></div>
</article>` : ''}
<div class="pmk-grid">
${[g1, g2].filter(Boolean).map((x, i) => `<article class="pmk-card${i === 0 ? ' is-big' : ''}">
<a class="pmk-media" href="${x.url}" tabindex="-1" aria-hidden="true">${img(x)}</a>
<p class="meta">${tags(x)}</p><h3><a href="${x.url}">${esc(x.titulo)}</a></h3>
</article>`).join('')}
</div>
<div class="pmk-more">
${mas.slice(0, 4).map((x) => `<article class="pmk-row">
<a class="pmk-media" href="${x.url}" tabindex="-1" aria-hidden="true">${img(x)}</a>
<div><p class="meta">${tags(x)}</p><h3><a href="${x.url}">${esc(x.titulo)}</a></h3><p>${esc(x.entradilla)}</p></div>
</article>`).join('')}
</div>
</div>
<aside class="pmk-side" aria-label="Lateral">
<div class="pmk-nl" id="newsletter">
<span class="pmk-nl-hash" aria-hidden="true">#</span>
<h2>La newsletter de Kapeís</h2>
<p>Solo lo más interesante, cuando merece la pena.</p>
${ajustes.newsletter_activa !== false ? `<form class="news-form pmk-nl-form" action="/api/suscribir" method="post" data-news novalidate>
<label class="sr" for="email-lateral">Tu email</label>
<input id="email-lateral" name="email" type="email" required placeholder="nombre@correo.com" autocomplete="email">
<label class="news-check"><input type="checkbox" name="acepto" required><span>Acepto la <a href="/legal/#privacidad">política de privacidad</a>.</span></label>
<input class="news-trap" type="text" name="web" tabindex="-1" autocomplete="off" aria-hidden="true">
<button class="pmk-nl-btn" type="submit">Apúntate</button>
<p class="news-msg" role="status" aria-live="polite"></p>
</form>` : ''}
</div>
<div class="pmk-latest">
<h2 class="pmk-side-title">Lo último</h2>
<ol>
${lat.map((x, i) => i === 0 ? `<li class="is-first"><p class="meta">${tags(x)}</p><a href="${x.url}">${esc(x.titulo)}</a><span>${fechaCorta(x.fecha)}</span></li>` : `<li><a href="${x.url}">${esc(x.titulo)}</a></li>`).join('')}
</ol>
</div>
</aside>
</section>`;
  const ldHome = { '@context': 'https://schema.org', '@graph': [ORG, { '@type': 'WebSite', '@id': SITE_URL + '/#web', name: 'Kapeís', url: SITE_URL + '/', inLanguage: 'es-ES', publisher: { '@id': ORG['@id'] }, potentialAction: { '@type': 'SearchAction', target: SITE_URL + '/buscar/?q={search_term_string}', 'query-input': 'required name=search_term_string' } }] };
  return page({ seoTitle: 'Kapeís – Noticias de marketing, publicidad, marcas y retail', body: pmkHtml + zonasHtml + retailHtml, canonical: '/', og: { image: hero.imagen }, head: ldScript(ldHome) });
}

// Fuente del artículo: acepta texto libre y, si hay un enlace de verdad (http/https), lo enlaza.
function fuenteHtml(a) {
  const nombre = String(a.fuente_nombre || '').trim();
  const url = String(a.fuente_url || '').trim();
  const esEnlace = /^https?:\/\/\S+$/i.test(url);
  if (!nombre && !url) return '';
  const texto = esEnlace
    ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(nombre || 'la fuente original')}</a>`
    : esc([nombre, url].filter(Boolean).join(', '));
  return `<p class="source">Fuente: ${texto.replace(/\.$/, '')}.</p>`;
}

// ---------- listados ----------
function listado({ titulo, seoTitle, descripcion, items, active, ruta }) {
  const body = `<section class="wrap list-head">
<h1 class="list-title">${esc(titulo)}</h1>
</section>
<section class="wrap block">
<div class="grid-list">
${items.map((a) => `<article class="card card-m">
${thumb(a, 'm')}
<p class="meta">${tags(a)}<span>${fechaCorta(a.fecha)}</span></p>
<h3><a class="t" href="${a.url}">${esc(a.titulo)}</a></h3>
<p>${esc(a.entradilla)}</p>
</article>`).join('\n') || `<p class="muted">${active === 'entrevistas' ? 'Muy pronto, las primeras entrevistas.' : 'Todavía no hay artículos aquí. Vuelve mañana.'}</p>`}
</div>
</section>
${newsletter()}`;
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'CollectionPage', name: seoTitle || titulo, description: descripcion, url: SITE_URL + ruta, inLanguage: 'es-ES', isPartOf: { '@id': SITE_URL + '/#web' },
      mainEntity: { '@type': 'ItemList', itemListElement: items.slice(0, 20).map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE_URL + a.url })) } },
    { ...migas([['Portada', '/'], [titulo, ruta]]), '@context': undefined },
  ] };
  return page({ title: titulo, seoTitle: seoTitle ? `${seoTitle} – Kapeís` : undefined, description: descripcion, body, active, canonical: ruta, head: ldScript(ld), noindex: items.length < 3 });
}

// ---------- artículo ----------
function articuloPage(a) {
  const relacionados = RELACIONADOS.get(a) || [];
  const share = (u, t) => {
    const url = encodeURIComponent(SITE_URL + a.url), tit = encodeURIComponent(a.titulo);
    return {
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
      x: `https://x.com/intent/post?url=${url}&text=${tit}`,
      whatsapp: `https://wa.me/?text=${tit}%20${url}`,
    };
  };
  const s = share();
  const img = a.imagen
    ? `<figure class="art-figure"><img src="${esc(a.imagen)}" alt="${esc(a.alt_imagen || a.titulo)}" fetchpriority="high" decoding="async">${a.pie_imagen ? `<figcaption>${esc(a.pie_imagen)}</figcaption>` : ''}</figure>`
    : '';
  const body = `<article class="art" aria-labelledby="h-art">
<div class="art-col">
<p class="meta"><a href="/">Portada</a><strong><a href="/${a.seccionSlug}/">${esc(a.seccion)}</a></strong><a href="/${a.zonaSlug}/">${esc(a.zona)}</a></p>
<h1 id="h-art">${esc(a.titulo)}</h1>
<p class="lede">${esc(a.entradilla)}</p>
<div class="art-meta">
<span class="meta"><span>${a.autor ? esc(a.autor) : `Por <a href="${AUTORA.url}" rel="author">${esc(AUTORA.firma)}</a>`}</span><span><time datetime="${a.fecha.toISOString()}">${fechaLarga(a.fecha)}</time></span><span>${a.lectura} min de lectura</span></span>
<span class="share">
<a class="pill" href="${s.linkedin}" target="_blank" rel="noopener">LinkedIn</a>
<a class="pill" href="${s.x}" target="_blank" rel="noopener">X</a>
<a class="pill" href="${s.whatsapp}" target="_blank" rel="noopener">WhatsApp</a>
<button class="pill" type="button" data-copy="${SITE_URL}${a.url}">Copiar enlace</button>
</span>
</div>
</div>
${img ? `<div class="art-col">${img}</div>` : ''}
<div class="art-col art-body${a.fecha >= FOTOS_PEQUENAS_DESDE ? ' fotos-texto' : ''}">
${a.fecha >= FOTOS_PEQUENAS_DESDE ? fotoJuntoAlParrafo(a.html) : a.html}
${a.frase_destacada ? `<aside class="callout"><p>${esc(a.frase_destacada)}</p></aside>` : ''}
${fuenteHtml(a)}
<p class="tags"><a class="pill" href="/${a.seccionSlug}/">${esc(a.seccion)}</a><a class="pill" href="/${a.zonaSlug}/">${esc(a.zona)}</a></p>
</div>
</article>
<section class="wrap block" aria-labelledby="h-sigue">
<div class="block-head"><h2 id="h-sigue">Sigue leyendo</h2>${btnHash('/', 'Volver a la portada')}</div>
<div class="grid-list">
${relacionados.map((r) => `<article class="card card-m">${meta(r)}<h3><a class="t" href="${r.url}">${esc(r.titulo)}</a></h3></article>`).join('')}
</div>
</section>
${newsletter('¿Te ha gustado? Te avisamos solo de lo importante.', 'Publicamos cada día. A tu correo solo llega lo que de verdad merece la pena.')}`;
  const imgAbs = a.imagen ? absUrl(a.imagen) : undefined;
  const modificado = a.modificado;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: String(a.titulo_seo || a.titulo).slice(0, 110),
    description: a.descripcion_seo || a.entradilla,
    datePublished: a.fecha.toISOString(),
    dateModified: modificado.toISOString(),
    url: SITE_URL + a.url,
    articleSection: a.seccion,
    inLanguage: 'es-ES',
    mainEntityOfPage: SITE_URL + a.url,
    ...(imgAbs ? { image: [imgAbs] } : {}),
    ...(a.palabras_clave ? { keywords: String(a.palabras_clave) } : {}),
    author: a.autor ? { '@type': 'Person', name: a.autor } : AUTORA_LD,
    publisher: { '@type': 'NewsMediaOrganization', '@id': ORG['@id'], name: 'Kapeís', url: SITE_URL + '/', logo: ORG.logo },
    isAccessibleForFree: true,
  };
  const head = `<meta property="article:published_time" content="${a.fecha.toISOString()}">
<meta property="article:modified_time" content="${modificado.toISOString()}">
<meta property="article:section" content="${esc(a.seccion)}">
${String(a.palabras_clave || '').split(',').map((k) => k.trim()).filter(Boolean).map((k) => `<meta property="article:tag" content="${esc(k)}">`).join('\n')}
${a.alt_imagen ? `<meta property="og:image:alt" content="${esc(a.alt_imagen)}">` : ''}
${ldScript(ld)}
${ldScript(migas([['Portada', '/'], [a.seccion, '/' + a.seccionSlug + '/'], [a.titulo, a.url]]))}`;
  return page({ title: a.titulo, seoTitle: a.titulo_seo ? `${a.titulo_seo} | Kapeís` : undefined, description: a.descripcion_seo || a.entradilla, body, active: a.seccionSlug, canonical: a.url, og: { type: 'article', image: a.imagen }, head });
}

// ---------- páginas fijas ----------
function sobre() {
  const body = fs.readFileSync(path.join(ROOT, 'src/sobre.html'), 'utf8')
    .replace(/\{\{email_info\}\}/g, esc(ajustes.email_info))
    .replace(/\{\{email_colaboracion\}\}/g, esc(ajustes.email_colaboracion))
    .replace(/\{\{telefono\}\}/g, esc(ajustes.telefono || ''))
    .replace(/\{\{telefono_href\}\}/g, 'tel:+34' + (ajustes.telefono || '').replace(/\D/g, ''))
    .replace(/\{\{whatsapp_href\}\}/g, 'https://wa.me/34' + (ajustes.telefono || '').replace(/\D/g, ''));
  return page({ title: 'Sobre Kapeís', seoTitle: 'Quiénes somos y contacto – Kapeís', description: 'Kapeís es una revista de marketing, publicidad y retail. Te contamos qué publicamos, cómo trabajamos y cómo escribirnos para enviar notas de prensa o colaborar.', body, canonical: '/sobre/' });
}
function autora() {
  const suyos = articulos.filter((a) => !a.autor);
  const body = `<section class="wrap about" aria-labelledby="h-autora">
<div class="about-title">
<p class="meta"><strong>Autora</strong></p>
<h1 id="h-autora">Nair da Silva</h1>
<p class="lede">Fundadora y editora de Kapeís. Escribe sobre marketing, marcas, redes sociales e influencer marketing desde Málaga y firma sus artículos como D.N.</p>
</div>
<div class="about-text">
<p class="big">Nair se mueve entre el marketing, las redes sociales y el derecho, y nunca se le ha dado bien quedarse en una sola cosa.</p>
<p>Antes de crear Kapeís pasó casi tres años en Perfumerías Primor como especialista en marketing. Allí llevó las redes sociales de Primor Portugal en TikTok e Instagram y el influencer marketing del área de Portugal, y la comunidad pasó de 54.000 a 179.000 seguidores.</p>
<p>Hoy es gestora de cuentas clave y de marketing en oGov, una empresa govtech de Málaga que trabaja con administraciones públicas en transparencia, gobierno abierto y protección de datos. Además está terminando el grado en Derecho en la UNED, lo que le da una mirada propia sobre la parte legal de la publicidad y de las colaboraciones con creadores.</p>
<p>En noviembre de 2026 lanzó Kapeís, una revista para contar lo que hacen las marcas, sobre todo las colaboraciones y activaciones internacionales, antes de que lleguen a todas partes. Curiosa y siempre con algún proyecto entre manos, este es el último.</p>
<p class="tags"><a class="pill" href="${AUTORA.linkedin}" target="_blank" rel="noopener me">LinkedIn</a><a class="pill" href="mailto:${esc(ajustes.email_info)}">Escríbele a ${esc(ajustes.email_info)}</a><a class="pill" href="/sobre/">Sobre Kapeís</a></p>
</div>
</section>
<section class="wrap block" aria-labelledby="h-autora-art">
<div class="block-head"><h2 id="h-autora-art">Artículos de Nair da Silva</h2></div>
<div class="grid-list">
${suyos.slice(0, 24).map((r) => `<article class="card card-m">${meta(r)}<h3><a class="t" href="${r.url}">${esc(r.titulo)}</a></h3></article>`).join('')}
</div>
${suyos.length > 24 ? `<p>${btnHash('/articulos/', 'Ver todos los artículos')}</p>` : ''}
</section>`;
  const ld = { '@context': 'https://schema.org', '@type': 'ProfilePage', url: SITE_URL + AUTORA.url, inLanguage: 'es-ES',
    mainEntity: { ...AUTORA_LD, description: 'Fundadora y editora de Kapeís. Escribe sobre marketing, marcas, redes sociales e influencer marketing.', homeLocation: { '@type': 'Place', name: 'Málaga, España' }, worksFor: { '@id': ORG['@id'] }, knowsAbout: ['Marketing', 'Redes sociales', 'Influencer marketing', 'Branding', 'Derecho de la publicidad'] } };
  return page({ title: 'Nair da Silva', seoTitle: 'Nair da Silva, fundadora y editora de Kapeís', description: 'Nair da Silva es la fundadora y editora de Kapeís. Especialista en marketing, redes sociales e influencer marketing en Málaga, con experiencia en Primor Portugal.', body, canonical: AUTORA.url, head: ldScript(ld) + '\n' + ldScript(migas([['Portada', '/'], ['Nair da Silva', AUTORA.url]])) });
}
function trendencias() {
  const v = require('crypto').createHash('md5').update(fs.readFileSync(path.join(ROOT, 'static/trendencias.js'), 'utf8')).digest('hex').slice(0, 8);
  const body = fs.readFileSync(path.join(ROOT, 'src/trendencias.html'), 'utf8') + `\n<script src="/trendencias.js?v=${v}" defer></script>`;
  return page({ title: 'Trendencias', seoTitle: 'Tendencias de redes sociales y cambios de algoritmo – Kapeís', description: 'Qué tendencias de TikTok e Instagram compensan esta semana y qué ha cambiado en los algoritmos de Instagram, TikTok, YouTube y LinkedIn, con tips para marcas.', body, active: 'trendencias', canonical: '/trendencias/' });
}
function legal() {
  const body = fs.readFileSync(path.join(ROOT, 'src/legal.html'), 'utf8')
    .replace(/\{\{responsable\}\}/g, esc(ajustes.responsable))
    .replace(/\{\{email_info\}\}/g, esc(ajustes.email_info))
    .replace(/\{\{actualizado\}\}/g, esc(ajustes.legal_actualizado))
    .replace(/\{\{telefono\}\}/g, esc(ajustes.telefono || ''))
    .replace(/\{\{telefono_href\}\}/g, 'tel:+34' + (ajustes.telefono || '').replace(/\D/g, ''));
  return page({ title: 'Información legal', seoTitle: 'Aviso legal, privacidad y cookies – Kapeís', description: 'Aviso legal, política de privacidad y política de cookies de Kapeís: quién es la responsable, qué datos se tratan en la newsletter y cómo ejercer tus derechos.', body, canonical: '/legal/' });
}
function suscripcion() {
  return page({ title: 'Suscripción', body: `<section class="wrap list-head" data-sus>
<h1 data-ok>¡Listo!</h1>
<p class="lede" data-ok-text>Ya te has apuntado a la newsletter de Kapeís. Te escribiremos solo cuando haya algo que merezca la pena.</p>
<p>${btnHash('/', 'Volver a la portada')}</p>
</section>`, canonical: '/suscripcion/', noindex: true });
}
function buscar() {
  const body = `<section class="wrap list-head search-page">
<h1>Buscar</h1>
${searchForm('q-pagina', true)}
</section>`;
  return page({ title: 'Buscar', description: 'Busca entre todos los artículos de Kapeís.', body, canonical: '/buscar/', noindex: true });
}
function indiceBusqueda() {
  const plano = (md) => String(md || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#>*_`]/g, ' ').replace(/\s+/g, ' ').trim();
  return JSON.stringify(articulos.map((a) => ({
    t: a.titulo, e: a.entradilla || '', u: a.url, s: a.seccion, z: a.zona, f: fechaCorta(a.fecha), m: a.marca || '',
    k: String(a.palabras_clave || ''), x: plano(a.body),
  })));
}
function noEncontrada() {
  return page({ title: 'Página no encontrada', body: `<section class="wrap list-head"><h1>Aquí no hay nada</h1><p class="lede">La página que buscas no existe o ha cambiado de sitio.</p><p>${btnHash('/', 'Volver a la portada')}</p></section>`, canonical: '/404/', noindex: true });
}

// ---------- fuentes (se descargan al compilar para no depender de Google) ----------
async function fuentes() {
  const dir = path.join(OUT, 'fonts');
  fs.mkdirSync(dir, { recursive: true });
  const fallback = '/* sin conexión al compilar: se usan las fuentes del sistema */\n';
  try {
    const cssUrl = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Inter+Tight:wght@500;600;700&family=Instrument+Serif:ital@0;1&display=swap';
    const res = await fetch(cssUrl, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' } });
    if (!res.ok) throw new Error('css ' + res.status);
    let css = await res.text();
    const urls = [...new Set([...css.matchAll(/url\((https:[^)]+\.woff2)\)/g)].map((m) => m[1]))];
    let n = 0;
    for (const u of urls) {
      const name = `f${n++}.woff2`;
      const r = await fetch(u);
      if (!r.ok) throw new Error('font ' + r.status);
      fs.writeFileSync(path.join(dir, name), Buffer.from(await r.arrayBuffer()));
      css = css.split(u).join(`/fonts/${name}`);
    }
    fs.writeFileSync(path.join(dir, 'fonts.css'), css);
    console.log(`Fuentes: ${urls.length} archivos alojados en la propia web.`);
  } catch (e) {
    fs.writeFileSync(path.join(dir, 'fonts.css'), fallback);
    console.log('Fuentes: no se pudieron descargar (' + e.message + '); se usa la fuente del sistema.');
  }
}

// ---------- rss y sitemap ----------
function rss() {
  const items = articulos.slice(0, 30).map((a) => `<item><title>${esc(a.titulo)}</title><link>${SITE_URL}${a.url}</link><guid>${SITE_URL}${a.url}</guid><pubDate>${a.fecha.toUTCString()}</pubDate><description>${esc(a.entradilla)}</description></item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Kapeís</title><link>${SITE_URL}</link><description>${esc(ajustes.descripcion)}</description><language>es</language>${items}</channel></rss>`;
}
function sitemap(rutas) {
  const fechas = new Map(articulos.map((a) => [a.url, a.modificado]));
  const ultima = articulos[0] ? articulos[0].fecha : new Date();
  const lastmod = (r) => (fechas.get(r) || (r.startsWith('/sobre') || r.startsWith('/legal') ? null : ultima));
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${rutas.map((r) => {
    const a = articulos.find((x) => x.url === r);
    const lm = lastmod(r);
    return `<url><loc>${SITE_URL}${encodeURI(r)}</loc>${lm && !isNaN(lm) ? `<lastmod>${lm.toISOString()}</lastmod>` : ''}${a ? [a.imagen, ...[...String(a.body || '').matchAll(/!\[[^\]]*\]\((\S+?)(?:\s+"[^"]*")?\)/g)].map((x) => x[1])].filter(Boolean).map((im) => `<image:image><image:loc>${esc(encodeURI(absUrl(im)))}</image:loc></image:image>`).join('') : ''}</url>`;
  }).join('')}</urlset>`;
}
// Google News solo quiere lo publicado en los últimos 2 días.
function sitemapNoticias() {
  const limite = Date.now() - 2 * 24 * 3600 * 1000;
  const recientes = articulos.filter((a) => a.fecha.getTime() >= limite);
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">${recientes.map((a) => `<url><loc>${SITE_URL}${a.url}</loc><news:news><news:publication><news:name>Kapeís</news:name><news:language>es</news:language></news:publication><news:publication_date>${a.fecha.toISOString()}</news:publication_date><news:title>${esc(a.titulo)}</news:title></news:news></url>`).join('')}</urlset>`;
}

// ---------- compilar ----------
(async () => {
  revisarFotos(articulos);
  rmrf(OUT);
  copyDir(path.join(ROOT, 'static'), OUT);
  await fuentes();
  const rutas = ['/', '/articulos/', '/sobre/', '/legal/'];

  write('index.html', portada());
  write('articulos/index.html', listado({ titulo: 'Todos los artículos', seoTitle: 'Últimas noticias de marketing y publicidad', descripcion: 'Todas las noticias de marketing, publicidad, marcas y retail publicadas en Kapeís, de la más reciente a la más antigua, con análisis y claves para aplicar.', items: articulos, ruta: '/articulos/' }));

  const descS = { Marketing: 'Noticias de marketing y publicidad: las campañas, anuncios y colaboraciones de marcas que dan que hablar, explicadas con claves para aplicar.', Digital: 'Noticias de marketing digital: redes sociales, buscadores, streaming, plataformas y medios. Qué cambia, a quién afecta y qué pueden hacer las marcas.', Retail: 'Noticias de retail: tiendas, escaparates, lanzamientos de producto, colaboraciones y experiencia de compra, en la calle y en internet, con precios y fechas.', Entrevistas: 'Entrevistas con las personas que hacen el marketing, la publicidad y el retail: cómo empezaron, qué les funciona y qué consejos dan a quien empieza.' };
  const seoS = { Marketing: 'Noticias de marketing, campañas y publicidad', Digital: 'Noticias de marketing digital y redes sociales', Retail: 'Noticias de retail y tiendas', Entrevistas: 'Entrevistas a profesionales del marketing' };
  for (const [nombre, slug] of Object.entries(SECCIONES)) {
    write(`${slug}/index.html`, listado({ titulo: nombre, seoTitle: seoS[nombre], descripcion: descS[nombre], items: articulos.filter((a) => a.seccion === nombre), active: slug, ruta: `/${slug}/` }));
    rutas.push(`/${slug}/`);
  }
  const descZ = { 'España': 'Noticias de marketing en España: campañas, anuncios, marcas y publicidad de aquí, con lo que pasa, por qué funciona y qué puedes aplicar en tu marca.', 'Internacional': 'Noticias de marketing internacional: campañas, marcas, lanzamientos y tendencias de fuera de España que conviene conocer, contadas claro y sin humo.' };
  for (const [nombre, slug] of Object.entries(ZONAS)) {
    write(`${slug}/index.html`, listado({ titulo: nombre, seoTitle: nombre === 'España' ? 'Noticias de marketing en España' : 'Noticias de marketing internacional', descripcion: descZ[nombre], items: articulos.filter((a) => a.zona === nombre), active: slug, ruta: `/${slug}/` }));
    rutas.push(`/${slug}/`);
  }
  for (const a of articulos) { write(`articulos/${a.slug}/index.html`, articuloPage(a)); rutas.push(a.url); }
  write('sobre/index.html', sobre());
  write('autora/nair-da-silva/index.html', autora()); rutas.push(AUTORA.url);
  write('trendencias/index.html', trendencias()); rutas.push('/trendencias/');
  write('legal/index.html', legal());
  write('suscripcion/index.html', suscripcion());
  write('buscar/index.html', buscar());
  write('buscar.json', indiceBusqueda());
  write('404.html', noEncontrada());
  write('rss.xml', rss());
  // Fuera del sitemap solo las páginas cuya meta robots dice noindex (no basta con que el texto contenga la palabra).
  const esNoindex = (r) => { try { const m = fs.readFileSync(path.join(OUT, r, 'index.html'), 'utf8').match(/<meta\s+name="robots"\s+content="([^"]*)"/i); return !!m && /(^|[\s,])noindex([\s,]|$)/i.test(m[1]); } catch { return false; } };
  write('sitemap.xml', sitemap(rutas.filter((r) => !esNoindex(r))));
  write('sitemap-noticias.xml', sitemapNoticias());
  write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /buscar/\nSitemap: ${SITE_URL}/sitemap.xml\nSitemap: ${SITE_URL}/sitemap-noticias.xml\n`);
  console.log(`Kapeís compilada: ${articulos.length} artículos, ${rutas.length} páginas.`);
})();
