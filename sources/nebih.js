'use strict';
/**
 * Hungary — Nébih (Nemzeti Élelmiszerlánc-biztonsági Hivatal, the national food chain safety office),
 * "Termékvisszahívás": the product recalls the office publishes.
 *
 * Seen on the live data (13 Dec 2026 — the office replaced its list on 11 Dec): the page of the list has
 * no rows in it any more, a script draws them. The page carries one element,
 *   <nebih-datalist-table object-path="datalisttermekvisszahivases" class-name-id="2879539437"
 *                         detail-url-pattern="e/termekvisszahivasok/{classNameId}/{id}" …>
 * and the script asks the site's own JSON service for the entries: /o/c/<object-path>/?page=1&pageSize=100
 * → { items: [{ id, datum, termekNeve, problemaJellege, reszletek }], lastPage, page, pageSize, totalCount }.
 * `datum` is "2026-11-26T00:00:00.000Z"; `reszletek` is the HTML a recall's page shows — a request to the
 * buyers ("A Nébih kéri … ne fogyasszák el!") and labeled lines: "RASFF referencia szám:", "Márka:",
 * "Minőségmegőrzési idő:", "Tételszám:" … So the page is read for where the entries are and how a
 * recall's address is made, and the entries are asked for once — no page per recall.
 *
 * The office gave every recall a new number on 11 Dec (an old address, /l/termekvisszahivas/<number>,
 * now opens its home page). A recall that was published before keeps the id it was published with: it
 * is known by its day and name, so the app does not show it as a new one.
 *
 * A recall with a RASFF reference gets the group of that RASFF notification (`rasff-<ref>`), so the app
 * shows it together with the EU's notice of the same product. Feed, pet food and kitchenware are left out.
 */
const { decodeEntities, htmlToText, oneLine, idOf, cut, dayIn, labeledGtins, labeledLots, labeledDates, labeledValue, alignedFold } = require('../lib/text');
const { getText, getJson } = require('../lib/http');
const { hazardOf } = require('../lib/classify');

const NAME = 'nebih';
const PREFIX = 'hu-nebih-';
const COUNTRY = 'HU';
const SOURCE = 'Nébih';
const LIST = 'https://portal.nebih.gov.hu/termekvisszahivas';
const ZONE = 'Europe/Budapest';
const PAGE_SIZE = 100;
const MAX_LISTS = 10;

/**
 * The list's page → where its entries are and how a recall's address is made: { path, classNameId, pattern }.
 * Throws when the page is not the list, or when it names them in a way not seen above — nothing else goes into an address.
 */
function listPlace(html) {
  const tag = /<nebih-datalist-table(?=[\s>])((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(String(html ?? ''));
  if (!tag) throw new Error('stranica nije lista termékvisszahívás (format se promijenio?)');
  const attrs = {};
  for (const m of tag[1].matchAll(/(?<=\s)([a-z][a-z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const key = m[1].toLowerCase();
    if (!(key in attrs)) attrs[key] = decodeEntities(m[2] ?? m[3]).trim();
  }
  const path = attrs['object-path'] ?? '';
  const classNameId = attrs['class-name-id'] ?? '';
  const pattern = attrs['detail-url-pattern'] ?? '';
  const filled = pattern.replace(/\{classNameId\}/g, '0').replace(/\{id\}/g, '0');
  const fits = /^[a-z0-9_-]{3,80}$/i.test(path) && /^\d{1,20}$/.test(classNameId)
    && pattern.length <= 120 && pattern.split('{id}').length === 2 && /^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(filled);
  if (!fits) throw new Error('lista termékvisszahívás ne kaže gdje su unosi ni kako glasi adresa opoziva (format se promijenio?)');
  return { path, classNameId, pattern };
}

/** The address of a hundred entries, newest first — the fields the page itself shows, nothing more. */
const entriesUrl = (site, path, page) => `${site}/o/c/${path}/?page=${page}&pageSize=${PAGE_SIZE}&sort=datum%3Adesc&fields=id%2Cdatum%2CtermekNeve%2CproblemaJellege%2Creszletek`;
/** The address of a recall's page, as the list's own script makes it. */
const recallUrl = (site, place, key) => `${site}/${place.pattern.replace(/\{classNameId\}/g, () => place.classNameId).replace(/\{id\}/g, () => key)}`;

/** One answer of the service: { items, lastPage, … }. Throws when it is not a list of entries. */
async function entries(fetchImpl, url, userAgent) {
  let answer;
  try {
    answer = await getJson(fetchImpl, url, { userAgent });
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error('servis liste termékvisszahívás nije odgovorio JSON-om (format se promijenio?)');
    throw e;
  }
  if (!answer || !Array.isArray(answer.items)) throw new Error('servis liste termékvisszahívás nije odgovorio listom „items” (format se promijenio?)');
  return answer;
}

/** "2026-11-26T00:00:00.000Z" → "2026-11-26": the day it is in Hungary at that instant; a bare day as it is; anything else → null. */
function dayOf(datum) {
  const s = typeof datum === 'string' ? datum.trim() : '';
  const m = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.exec(s);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== m[1]) return null;   // "2026-02-30" is no day
  return m[2] ? dayIn(s, ZONE) : m[1];
}

const idOfKey = (key) => idOf(PREFIX, key);
const plain = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** An entry of the service → { key, fields, paragraphs } or null when it is not a recall. */
function entryParts(item) {
  if (!item || typeof item !== 'object') return null;
  const key = typeof item.id === 'number' || typeof item.id === 'string' ? String(item.id) : '';
  const day = dayOf(item.datum);
  if (!/^\d{1,20}$/.test(key) || day === null || typeof item.termekNeve !== 'string') return null;
  const fields = { datum: day, 'termek neve': plain(item.termekNeve), 'problema jellege': plain(item.problemaJellege) };
  // "reszletek": one line each — "Label: value" lines and the office's own sentences. A line break inside a
  // paragraph ends a line too: the office writes "Label:<br>• value<br>• value" and "picture<br><br>Label: value".
  const paragraphs = [];
  for (const p of (typeof item.reszletek === 'string' ? item.reszletek : '').matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) {
    for (const line of p[1].split(/<br\b[^>]*>/i)) {
      const text = oneLine(htmlToText(line).replace(/\s+/g, ' '));
      if (text) paragraphs.push(text);
    }
  }
  return { key, fields, paragraphs };
}

/** Feed and pet food ("… ne adják kedvencüknek!" — do not give it to your pet), kitchenware (folded). */
const NOT_FOOD = /takarmany|allateledel|kutya|macska|kisallat|haziallat|kedvenc(?:uknek|enek|uk)|petfood|pet food|tiernahrung|elelmiszerrel erintkez|konyhai eszkoz|(?<![a-z])(?:kanal|kanalak|bogre|bogrek|tanyer|tanyerok|pohar|poharak|cumisuveg|edeny|edenyek|evoeszkoz[a-z]*)(?![a-z])|melamin|biszfenol/;

function categoryOf(text) {
  const f = alignedFold(text ?? '');
  if (/csecsemo|bebietel|anyatej-helyettesit|tapszer|kisgyermek/.test(f)) return 'baby';
  if (/etrend-kiegeszito|etrendkiegeszito/.test(f)) return 'supplement';
  return 'food';
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const LABELED = /^[^:]{2,60}:\s*\S/;
const BOILERPLATE = /kizarolag a fenti adatokkal|bovebben ide kattintva|ide kattintva olvashat/;

/** One recall → a notice (unchecked), or { skip }. */
function toNotice(row, parts) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(parts.fields.datum) ? parts.fields.datum : null;
  if (!day) return { skip: 'bez datuma' };
  const lines = parts.paragraphs.filter((p) => LABELED.test(p));
  const prose = parts.paragraphs.filter((p) => !LABELED.test(p) && !/:$/.test(p) && !BOILERPLATE.test(alignedFold(p)));
  const labeled = lines.join('\n');
  const name = cut((parts.fields['termek neve'] || labeledValue(labeled, 'termek megnevezese', 160) || '').replace(/^friss[ií]tve\s*:\s*/i, ''), 160);
  if (name.length < 2) return { skip: 'bez naziva' };
  const everything = `${name}\n${parts.fields['problema jellege'] ?? ''}\n${parts.paragraphs.join('\n')}`;
  if (NOT_FOOD.test(alignedFold(`${name}\n${parts.fields['problema jellege'] ?? ''}\n${prose.join('\n')}`))) return { skip: 'nije hrana (hrana za životinje, posuđe)' };
  const reason = cut(capital(parts.fields['problema jellege'] ?? ''), 160);
  if (!reason) return { skip: 'bez razloga' };
  const action = prose.find((p) => /kéri|kerjuk|ne fogyassz|ne hasznalj|ne fogyasszak/i.test(alignedFold(p)) || /kéri/.test(p));
  const rasff = (/rasff[^:\n]{0,30}:\s*(\d{4}\.\d{3,5})/i.exec(labeled) ?? [])[1];
  const lots = labeledLots(labeled);
  const dates = labeledDates(labeled);
  const more = prose.filter((p) => p !== action);
  return {
    notice: {
      id: idOfKey(row.key), country: COUNTRY, published: day, category: categoryOf(everything),
      hazard: hazardOf(reason, everything),
      name, brand: labeledValue(labeled, 'marka', 60) ?? undefined, reason,
      details: more.length ? cut(more.join(' '), 800) : undefined,
      lots: lots.length ? cut(lots.join(', '), 300) : undefined,
      bestBefore: dates.length ? cut(dates.join(', '), 120) : undefined,
      action: action ? cut(action, 500) : undefined,
      source: SOURCE, url: row.url, gtins: labeledGtins(labeled).slice(0, 50),
      ...(rasff ? { group: idOf('rasff-', rasff) } : {}),
    },
  };
}

/** What makes two notices the same recall when their numbers differ: the day and the name. */
const sameRecall = (n) => `${n.published}\n${alignedFold(n.name ?? '').replace(/\s+/g, ' ').trim()}`;

/** Reads the list. Resolves to { notices, seen, skipped }; throws when the page or the service is not as described above. */
async function fetchNotices({ fetchImpl = fetch, url = LIST, since = '2000-01-01', userAgent, known = new Map() } = {}) {
  const skipped = {};
  const count = (why) => { skipped[why] = (skipped[why] ?? 0) + 1; };
  const place = listPlace(await getText(fetchImpl, url, { userAgent }));
  const site = new URL(url).origin;
  // newest first: the next hundred is asked for only while the hundred just read reaches into the window
  const items = [];
  for (let page = 1; page <= MAX_LISTS; page++) {
    const answer = await entries(fetchImpl, entriesUrl(site, place.path, page), userAgent);
    items.push(...answer.items);
    if (answer.items.length === 0 || !(answer.lastPage > page)) break;
    // (a day that cannot be read is neither before nor after another: the order then says nothing, and the next hundred is read)
    const days = answer.items.map((item) => dayOf(item && item.datum));
    const newestFirst = days.every((d, i) => i === 0 || days[i - 1] >= d);
    if (newestFirst && days[days.length - 1] < since) break;
  }
  if (items.length === 0) throw new Error('lista termékvisszahívás je prazna (format se promijenio?)');
  const notices = [];
  const keys = new Set();
  let odd = 0;
  let read = 0;
  for (const item of items) {
    const parts = entryParts(item);
    if (parts === null) { odd += 1; count('unos nije u obliku visszahívás'); continue; }
    if (keys.has(parts.key)) continue;   // an entry that moved into the next hundred between two requests
    keys.add(parts.key);
    read += 1;
    const out = toNotice({ key: parts.key, url: recallUrl(site, place, parts.key) }, parts);
    if (out.skip) { count(out.skip); continue; }
    if (out.notice.published < since) { count('starije od prozora'); continue; }
    notices.push(out.notice);
  }
  if (odd > 0 && read === 0) throw new Error(`nijedan unos nije u obliku visszahívás (${odd}) — format se promijenio?`);
  // a recall published before under another number keeps that id; one id is never given to two notices
  const ids = new Set(notices.map((n) => n.id));
  const before = new Map();
  for (const k of known.values()) {
    if (!ids.has(k.id) && !before.has(sameRecall(k))) before.set(sameRecall(k), k.id);
  }
  for (const n of notices) {
    const id = known.has(n.id) ? undefined : before.get(sameRecall(n));
    if (id === undefined || ids.has(id)) continue;
    ids.delete(n.id);
    n.id = id;
    ids.add(id);
  }
  return { notices, seen: items.length, skipped };
}

module.exports = { name: NAME, prefix: PREFIX, country: COUNTRY, source: SOURCE, defaultUrl: LIST, fetchNotices, listPlace, entryParts, toNotice, dayOf, PAGE_SIZE, MAX_LISTS };
