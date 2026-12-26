'use strict';
/**
 * The adapters of Belgium, Ireland, Poland, Hungary, Finland and the Netherlands, on what their sources
 * really answered on 27 Nov 2026 (test/fixtures/live/*-2026-11-27.json: the answers as recorded on
 * GitHub Actions, cut to fewer notices and to the part of a page the adapter reads). Hungary's office
 * replaced its list on 11 Dec 2026: its answers are those of 13 Dec (…/nebih-2026-12-13.json). And what
 * each does when its source answers something else: it stops with a message — it never publishes a guess.
 */
const { verify } = require('./no-network');   // first: no test may touch the network
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../lib/contract');
const BE = require('../sources/favv');
const IE = require('../sources/fsai');
const PL = require('../sources/gis');
const HU = require('../sources/nebih');
const FI = require('../sources/ruokavirasto');
const NL = require('../sources/nvwa');

const live = (name) => require(`./fixtures/live/${name}-2026-11-27.json`);
/** A fetch that answers from recorded pages (404 for anything else) and remembers what it was asked. */
function server(pages) {
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(String(url));
    const body = pages[url];
    if (body === undefined) return { ok: false, status: 404, text: async () => 'not found', json: async () => { throw new SyntaxError('Unexpected token n'); } };
    return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
  };
  return { fetchImpl, asked };
}
const byId = (notices) => Object.fromEntries(notices.map((n) => [n.id, n]));
/** Every notice: the format's checks, the adapter's prefix and country, an id only once. */
function sound(adapter, notices) {
  const ids = new Set();
  for (const n of notices) {
    const c = C.checkNotice(n);
    assert.equal(c.ok, true, `${n.id}: ${c.why}`);
    assert.ok(n.id.startsWith(adapter.prefix), n.id);
    assert.equal(n.country, adapter.country, n.id);
    assert.equal(ids.has(n.id), false, `${n.id} twice`);
    ids.add(n.id);
  }
}
/** The recorded answers with every page whose address matches `re` replaced by `body`. */
const replacing = (pages, re, body) => Object.fromEntries(Object.entries(pages).map(([u, b]) => [u, re.test(u) ? body : b]));
const MAINTENANCE = '<html><body><h1>Onderhoud — maintenance</h1></body></html>';

// ── Belgium ──────────────────────────────────────────────────────────────────────────────────────────
test('BE: the list and each recall\'s page — product, brand, batches and dates as the description labels them', async () => {
  const { fetchImpl } = server(live('favv'));
  const got = await BE.fetchNotices({ fetchImpl, since: '2026-10-28' });
  sound(BE, got.notices);
  assert.equal(got.notices.length, 15);
  assert.deepEqual(got.skipped, { 'starije od prozora': 7, 'nije hrana (hrana za životinje, posuđe)': 2 });
  const n = byId(got.notices);
  assert.deepEqual(n['be-favv-terugroeping-van-coprospect-srl'], {
    id: 'be-favv-terugroeping-van-coprospect-srl', country: 'BE', published: '2026-11-26', category: 'food', hazard: 'microbe',
    name: 'Eieren vrije uitloop', brand: 'Othentique', reason: 'Mogelijke aanwezigheid van Salmonella',
    details: 'Naam van het product: Eieren vrije uitloop; Merk: Othentique; Houdbaarheidsdata (Ten minste houdbaar tot): vanaf 07-12-26 tot 13-12-26; Lotnummers: 07/12 – 08/12 – 09/12 – 10/12 – 11/12 – 12/12 – 13/12; Periode van verkoop: vanaf 10/11 tot 20/11; Aard van de verpakking: dozen van 6 eieren en van 1kg',
    lots: '07/12, 08/12, 09/12, 10/12, 11/12, 12/12, 13/12', bestBefore: '07-12-26 – 13-12-26',
    action: 'Coprospect SRLvraagt haar klanten om dit product niet te consumeren en het terug te brengen naar het verkooppunt waar het is gekocht, waar ze een terugbetaling zullen ontvangen.',
    source: 'FAVV', url: 'https://favv-afsca.be/nl/producten/terugroeping-van-coprospect-srl', gtins: [],
  });
  // the barcode the description labels ("EAN: …"); the shops the product was sold in are not details
  assert.deepEqual(n['be-favv-terugroeping-van-carrefour-37'].gtins, ['3560071221058']);
  assert.equal(n['be-favv-terugroeping-van-carrefour-37'].brand, 'Carrefour Classic');
  assert.ok(got.notices.every((x) => !/verkooppunt|Delhaize Hannut/.test(x.details ?? '')));
});

test('BE: a recall read before is not read again; a list that is not the list stops the source', async () => {
  const first = await BE.fetchNotices({ fetchImpl: server(live('favv')).fetchImpl, since: '2026-10-28' });
  const { fetchImpl, asked } = server(live('favv'));
  const again = await BE.fetchNotices({ fetchImpl, since: '2026-10-28', known: new Map(first.notices.map((x) => [x.id, x])) });
  assert.deepEqual(again.notices, first.notices);
  const read = new Set(first.notices.map((x) => x.url));
  assert.ok(asked.every((u) => !read.has(u)), asked.join('\n'));   // the list, and only pages that gave no notice
  await assert.rejects(BE.fetchNotices({ fetchImpl: server(replacing(live('favv'), /\?/, MAINTENANCE)).fetchImpl, since: '2026-10-28' }), /format se promijenio/);
});

// ── Ireland ──────────────────────────────────────────────────────────────────────────────────────────
test('IE: food alerts and allergen alerts — the summary, the products table, the consumers\' section', async () => {
  const { fetchImpl } = server(live('fsai'));
  const got = await IE.fetchNotices({ fetchImpl, since: '2026-10-13' });
  sound(IE, got.notices);
  assert.equal(got.notices.length, 13);
  const n = byId(got.notices);
  // a products table read as "Header: value" lines: batches ("Lot") and dates ("Best Before") as labeled
  assert.deepEqual(n['ie-fsai-update-to-recall-of-a-batch-of-bialetti-perfetto-m'], {
    id: 'ie-fsai-update-to-recall-of-a-batch-of-bialetti-perfetto-m', country: 'IE', published: '2026-11-23', category: 'food', hazard: 'toxin',
    name: 'Perfetto Moka Ground Coffee Flavoured with Hazelnut, Multipack Perfetto Moka Ground Coffee flavoured with Hazelnut, Universal Grind Ground Coffee Flavoured…',
    reason: 'Elevated level of Ochratoxin A',
    details: 'The implicated batches contain Ochratoxin A above the legal maximum level. Ochratoxin A is a naturally occurring toxin produced by certain moulds. Ochratoxin A mainly forms after harvest during the storage of crops and foodstuffs. Although the consumption of the contaminated product does not pose an immediate risk to health, continuous consumption over a long period of time may pose a potential risk to health. Therefore, exposure to Ochratoxin A needs to be minimised.',
    lots: 'BD160B, BD161B', bestBefore: '09.06.2027, 10.06.2027, 29.05.2027',
    action: 'Consumers are advised not to use the implicated batches.',
    source: 'FSAI', url: 'https://www.fsai.ie/news-and-alerts/food-alerts/update-to-recall-of-a-batch-of-bialetti-perfetto-m', gtins: [],
  });
  // an allergen alert: every product of "Product Identification", the allergen in the reason
  const celery = n['ie-fsai-a-incorrectly-declared-celery-in-aneto-natural-chick'];
  assert.equal(celery.name, 'Aneto Natural Chicken Broth, Aneto Natural Fish Broth');
  assert.equal(celery.reason, 'Incorrectly declared celery');
  assert.equal(celery.hazard, 'allergen');
  assert.equal(celery.lots, undefined);                                        // "All batches …" is not a batch
  // "Batch Code: Use-by-date: 04/11/2026" — a date, no batch
  const lasagne = n['ie-fsai-a-undeclared-milk-and-egg-in-a-batch-carroll-s-of-tu'];
  assert.equal(lasagne.lots, undefined);
  assert.equal(lasagne.bestBefore, '04/11/2026');
  // "4245 THT:06-2027; best-before end date: 06-2027 and / 4343 THT:07-2027 …" — one batch a line
  assert.equal(n['ie-fsai-a-presence-of-peanut-in-specific-batches-of-healthyf'].lots, '4245, 4343');
  // the Listeria warning for "pregnant women and infants" does not make smoked salmon baby food
  assert.ok(got.notices.every((x) => x.category === 'food'));
});

test('IE: pages are read until a whole list page is older than the window; a changed page stops the source', async () => {
  const { fetchImpl, asked } = server(live('fsai'));
  await IE.fetchNotices({ fetchImpl, since: '2026-11-20' });
  // page 2 is all older than the window: page 3 is not asked for
  assert.deepEqual(asked.filter((u) => /all-alerts/.test(u)), ['https://www.fsai.ie/news-alert/all-alerts', 'https://www.fsai.ie/news-alert/all-alerts?page=2']);
  await assert.rejects(IE.fetchNotices({ fetchImpl: server(replacing(live('fsai'), /all-alerts/, MAINTENANCE)).fetchImpl, since: '2026-10-13' }), /format se promijenio/);
  const odd = replacing(live('fsai'), /alerts\/[a-z]/, MAINTENANCE);
  await assert.rejects(IE.fetchNotices({ fetchImpl: server(odd).fetchImpl, since: '2026-10-13' }), /nijedna pročitana stranica/);
});

// ── Poland ───────────────────────────────────────────────────────────────────────────────────────────
test('PL: warnings about food — kitchenware left out, updates kept, batches and dates as labeled', async () => {
  const { fetchImpl } = server(live('gis'));
  const got = await PL.fetchNotices({ fetchImpl, since: '2026-09-28' });
  sound(PL, got.notices);
  assert.equal(got.notices.length, 10);
  assert.deepEqual(got.skipped, { 'nije hrana (posuđe, druge obavijesti)': 2, 'starije od prozora': 4 });
  const n = byId(got.notices);
  assert.deepEqual(n['pl-gis-wykrycie-obecnosci-bakterii-listeria-monocytogenes-w-filetach-sle-0ewgcgs'], {
    id: 'pl-gis-wykrycie-obecnosci-bakterii-listeria-monocytogenes-w-filetach-sle-0ewgcgs', country: 'PL', published: '2026-11-26', category: 'food', hazard: 'microbe',
    name: "K-Classic a'la Matjas Filety śledziowe solone w oleju", brand: undefined,
    reason: 'Wykrycie obecności bakterii Listeria monocytogenes w filetach śledziowych w oleju',
    details: 'Główny Inspektorat Sanitarny został poinformowany o prowadzonym przez producenta SEKO S.A. wycofaniu dwóch partii filetów śledziowych w oleju ze względu na wykrycie Listeria monocytogenes w badaniach właścicielskich. Produkt objęty wycofaniem był sprzedawany w sklepach Kaufland. Spożycie żywności zanieczyszczonej Listeria monocytogenes może prowadzić do choroby zwanej listeriozą.',
    lots: '264WO, 265KE', bestBefore: '05.12.2026, 06.12.2026',
    action: 'Nie należy spożywać partii produktu wskazanych w komunikacie',
    source: 'Główny Inspektorat Sanitarny', url: 'https://www.gov.pl/web/gis/ostrzezenie-publiczne-dotyczace-zywnosci-wykrycie-obecnosci-bakterii-listeria-monocytogenes-w-filetach-sledziowych-w-oleju', gtins: [],
  });
  const update = got.notices.find((x) => x.id.startsWith('pl-gis-aktualizacja-'));
  assert.equal(update.category, 'supplement');
  assert.equal(update.reason, 'Stwierdzenie substancji psychoaktywnej w suplemencie diety');
  await assert.rejects(PL.fetchNotices({ fetchImpl: server(replacing(live('gis'), /ostrzezenia\?/, MAINTENANCE)).fetchImpl, since: '2026-09-28' }), /format se promijenio/);
});

/** A list with this one warning on top of the recorded ones, and its page. */
function withWarning(title, details) {
  const list = 'https://www.gov.pl/web/gis/ostrzezenia?page=1&size=10';
  const address = '/web/gis/ostrzezenie-publiczne-dotyczace-zywnosci-wysoki-poziom-cyjanowodoru-w-okreslonych-partiach-gorzkich-pestek-moreli';
  const row = `<li><span class="date">\n22.12.2026\n</span>\n</div>\n<div class="title">\n<a href="${address}"> ${title} </a></div></li>`;
  const pages = live('gis');
  return {
    ...pages,
    [list]: pages[list].replace('<ul>', `<ul>${row}`),
    [`https://www.gov.pl${address}`]: `<article class="article-area__article " id="main-content"><h2>${title}</h2><p class="event-date">22.12.2026</p><div class="editor-content"><div>
<h3>Zagrożenie:</h3><p>Przekroczenie dopuszczalnego poziomu cyjanowodoru.</p>${details}
<h3>Działania podjęte przez przedsiębiorc&oacute;w i organy urzędowej kontroli:</h3><p>Firma wycofuje produkt.</p>
<h3>Zalecenia dla konsument&oacute;w:</h3><p>Nie należy spożywać wskazanych partii.</p></div></div></article>`,
  };
}
const APRICOT = 'Ostrzeżenie publiczne dotyczące żywności: wysoki poziom cyjanowodoru w określonych partiach gorzkich pestek moreli';

test('PL: a warning that names its product under "Produkt:" is published — with its dates and barcodes', async () => {
  // The warning of 22 Dec 2026 that was read and left out on 23 Dec ("bez naziva proizvoda"). Its own page could not be
  // recorded — gov.pl answers no one outside since that evening; the lines are those quoted by tvn24.pl and WP abcZdrowie.
  const { fetchImpl } = server(withWarning(APRICOT, `<h3>Szczeg&oacute;ły dotyczące produktu:&nbsp;</h3>
<p>Produkt: <strong>Pestki moreli gorzkie Tola</strong></p><p>Kraj pochodzenia: Turcja</p>
<p>Numer partii i data minimalnej trwałości: <strong>31.12.2027</strong></p><p>opakowania:</p>
<ul><li>250 g, EAN 5906112473464</li><li>500 g, EAN 5906112473471</li><li>1 kg, EAN 5906112473488</li><li>2 kg, EAN 5906112473495</li><li>5 kg, EAN 5906112473501</li><li>10 kg, EAN 5906112473518</li></ul>
<p>Numer partii i data minimalnej trwałości: <strong>30.04.2027</strong></p><ul><li>250 g, EAN 5906112473464</li></ul>`));
  const got = await PL.fetchNotices({ fetchImpl, since: '2026-09-28' });
  sound(PL, got.notices);
  assert.equal(got.notices.length, 11);
  assert.deepEqual(got.skipped, { 'nije hrana (posuđe, druge obavijesti)': 2, 'starije od prozora': 4 });
  const n = got.notices.find((x) => x.published === '2026-12-22');
  assert.equal(n.name, 'Pestki moreli gorzkie Tola');
  assert.equal(n.reason, 'Wysoki poziom cyjanowodoru w określonych partiach gorzkich pestek moreli');
  assert.equal(n.bestBefore, '31.12.2027, 30.04.2027');
  assert.equal(n.lots, undefined);
  assert.deepEqual(n.gtins, ['5906112473464', '5906112473471', '5906112473488', '5906112473495', '5906112473501', '5906112473518']);
});

test('PL: a warning whose page names the product under no known label is published by the words of its title', async () => {
  const published = async (details) => {
    const got = await PL.fetchNotices({ fetchImpl: server(withWarning(APRICOT, details)).fetchImpl, since: '2026-09-28' });
    sound(PL, got.notices);
    return got.notices.find((x) => x.published === '2026-12-22');
  };
  const title = 'Wysoki poziom cyjanowodoru w określonych partiach gorzkich pestek moreli';
  for (const details of [
    '<h3>Szczeg&oacute;ły dotyczące produktu:</h3><p>Pestki moreli gorzkie Tola, 250 g</p><p>EAN: 5906112473464</p>',
    '<p>Dotyczy pestek moreli gorzkich.</p>',                                                                         // no such section at all
    `<h3>Szczeg&oacute;ły dotyczące produktu:</h3><p>Nazwa produktu: ${'bardzo długa nazwa '.repeat(12)}</p>`,       // longer than a name may be
    '<h3>Szczeg&oacute;ły dotyczące produktu:</h3><p>Wycofywany produkt: patrz zdjęcie</p>',                        // the word inside a line is no label
  ]) assert.equal((await published(details)).name, title, details);
  // the short labels: also in a list, also "Nazwa:"
  assert.equal((await published('<h3>Szczeg&oacute;ły dotyczące produktu:</h3><ul><li>Produkt: Pestki moreli</li></ul>')).name, 'Pestki moreli');
  assert.equal((await published('<h3>Szczeg&oacute;ły dotyczące produktu:</h3><p>- Nazwa: Pestki moreli Tola</p>')).name, 'Pestki moreli Tola');
  // the update of a warning too; the withdrawal of a warning is not turned into a warning
  const other = async (title) => PL.fetchNotices({ fetchImpl: server(withWarning(title, '<p>Bez nazwy.</p>')).fetchImpl, since: '2026-09-28' });
  assert.equal((await other(APRICOT.replace('Ostrzeżenie publiczne dotyczące żywności', 'Aktualizacja ostrzeżenia publicznego z dnia 22.12.2026 dotyczącego żywności'))).notices.length, 11);
  const withdrawn = await other(APRICOT.replace('Ostrzeżenie publiczne dotyczące żywności', 'Odwołanie ostrzeżenia publicznego dotyczącego żywności z dnia 22.12.2026'));
  assert.equal(withdrawn.notices.length, 10);
  assert.equal(withdrawn.skipped['bez naziva proizvoda'], 1);
  // the full label still comes first when both are there in that order
  assert.equal((await published('<h3>Szczeg&oacute;ły dotyczące produktu:</h3><p>Nazwa produktu: Pestki A</p><p>Produkt: B</p>')).name, 'Pestki A');
});

// ── Hungary ──────────────────────────────────────────────────────────────────────────────────────────
// The office replaced its list on 11 Dec 2026. These are the answers of 13 Dec, recorded in a browser: the
// list's page cut to the element the adapter reads, the service's answer cut to six of its 36 entries.
const liveHu = require('./fixtures/live/nebih-2026-12-13.json');
const HU_PAGE = 'https://portal.nebih.gov.hu/termekvisszahivas';
const huEntries = (page, site = 'https://portal.nebih.gov.hu') => `${site}/o/c/datalisttermekvisszahivases/?page=${page}&pageSize=100&sort=datum%3Adesc&fields=id%2Cdatum%2CtermekNeve%2CproblemaJellege%2Creszletek`;
/** The recorded answers with the service's answer changed by `change`. */
const huWith = (change) => ({ ...liveHu, [huEntries(1)]: JSON.stringify(change(JSON.parse(liveHu[huEntries(1)]))) });

test('HU: the page says where the entries are, one request gives them — pet food and kitchenware left out, the RASFF reference as the group', async () => {
  const { fetchImpl, asked } = server(liveHu);
  const got = await HU.fetchNotices({ fetchImpl, since: '2026-10-13' });
  sound(HU, got.notices);
  assert.deepEqual(asked, [HU_PAGE, huEntries(1)]);
  assert.equal(got.seen, 6);
  assert.deepEqual(got.notices.map((x) => x.id), ['hu-nebih-2879560784', 'hu-nebih-2879560284', 'hu-nebih-2879541775', 'hu-nebih-2879541771']);
  assert.deepEqual(got.skipped, { 'nije hrana (hrana za životinje, posuđe)': 2 });
  const n = byId(got.notices);
  // the recall as its own page gave it on 27 Nov, field for field — but for the number and the address, which the office changed
  assert.deepEqual(n['hu-nebih-2879541775'], {
    id: 'hu-nebih-2879541775', country: 'HU', published: '2026-11-26', category: 'food', hazard: 'allergen',
    name: 'Inglese gluténmentes natúr keksz, 200 g', brand: 'Inglese Glutenfree', reason: 'Nem jelölt allergén jelenléte (mandula)',
    details: undefined, lots: '260513050', bestBefore: '05.2027',
    action: 'A Nébih kéri a mandulára érzékeny vásárlókat, hogy az alábbi azonosító adatokkal megegyező terméket ne fogyasszák el!',
    source: 'Nébih', url: 'https://portal.nebih.gov.hu/e/termekvisszahivasok/2879539437/2879541775', gtins: [], group: 'rasff-2026-10359',
  });
  // "Frissítve:" (updated) is not part of the product's name
  assert.equal(n['hu-nebih-2879541771'].name, 'Tesco barna rizs főzőtasakban 4 x 125 g (500 g)');
  // a line break inside a paragraph ends a line: the dates under "… minőségmegőrzési idők:" stay in the notice,
  // and the label after a picture ("picture<br><br>Minőségmegőrzési idő: …") is read as a label
  assert.equal(n['hu-nebih-2879560284'].details, '• 02-02-2027; • 24-02-2027; • 19-03-2027; • 18-05-2027; • 05-06-2027; A Nébih felhívja a fogyasztók figyelmét, hogy amennyiben a fent megjelölt azonosító adatokkal rendelkező termékből vásárolt és a termék még a birtokában van, azt ne fogyassza el, javasoljuk vigyék vissza a terméket a vásárlás helyére. A probléma jellegéről bővebben itt olvashat.');
  assert.equal(n['hu-nebih-2879560284'].group, 'rasff-2026-9682');
  assert.deepEqual(n['hu-nebih-2879560784'], {
    id: 'hu-nebih-2879560784', country: 'HU', published: '2026-12-11', category: 'food', hazard: 'foreign',
    name: 'Culligan szűrt ivóvíz', brand: 'Culligan', reason: 'Idegen anyag esetleges jelenléte',
    details: undefined, lots: undefined, bestBefore: '2027.03.04',
    action: 'A Nébih kéri a vásárlókat, hogy az alábbi azonosító adatokkal megegyező terméket ne fogyasszák el!',
    source: 'Nébih', url: 'https://portal.nebih.gov.hu/e/termekvisszahivasok/2879539437/2879560784', gtins: [],
  });
  // the window
  const late = await HU.fetchNotices({ fetchImpl: server(liveHu).fetchImpl, since: '2026-12-01' });
  assert.deepEqual(late.notices.map((x) => x.id), ['hu-nebih-2879560784', 'hu-nebih-2879560284']);
  assert.deepEqual(late.skipped, { 'starije od prozora': 2, 'nije hrana (hrana za životinje, posuđe)': 2 });
  // what the servers are asked: the page as a page, the service as JSON, both under the job's name
  const sent = [];
  const noting = async (url, options) => { sent.push([url, options.headers['User-Agent'], options.headers.Accept.split(',')[0]]); return fetchImpl(url); };
  await HU.fetchNotices({ fetchImpl: noting, since: '2026-10-13', userAgent: 'lupa-recalls-test' });
  assert.deepEqual(sent, [[HU_PAGE, 'lupa-recalls-test', 'text/html'], [huEntries(1), 'lupa-recalls-test', 'application/json']]);
  // another address of the list (config.json → url): its site is the one that is asked and linked to
  const moved = { 'https://example.test/lista': liveHu[HU_PAGE], [huEntries(1, 'https://example.test')]: liveHu[huEntries(1)] };
  const there = await HU.fetchNotices({ fetchImpl: server(moved).fetchImpl, url: 'https://example.test/lista', since: '2026-10-13' });
  assert.equal(there.notices[0].url, 'https://example.test/e/termekvisszahivasok/2879539437/2879560784');
});

test('HU: a recall published before under another number keeps its id — it is known by its day and name', async () => {
  const was = (id, published, name) => ({ id, country: 'HU', published, category: 'food', hazard: 'other', name, reason: 'kako je objavljeno prije', source: 'Nébih', url: `https://portal.nebih.gov.hu/l/termekvisszahivas/${id.slice(9)}` });
  const knownOf = (list) => new Map(list.map((x) => [x.id, x]));
  const known = knownOf([
    was('hu-nebih-2829237189', '2026-11-26', 'Inglese gluténmentes natúr keksz, 200 g'),
    was('hu-nebih-2796296588', '2026-11-19', 'TESCO  barna rizs fozotasakban 4 x 125 g (500 g)'),   // the list says "Frissítve: Tesco …"; case, accents and spaces apart
    was('hu-nebih-2883756427', '2026-12-08', 'Golden Turtle Wasabi Crackers, 125 g'),              // the same name on another day: another recall
    was('hu-nebih-2763740284', '2026-11-11', 'Hőérzékelő kanál hot safe'),                           // kitchenware stays out
  ]);
  const got = await HU.fetchNotices({ fetchImpl: server(liveHu).fetchImpl, since: '2026-10-13', known });
  sound(HU, got.notices);
  assert.deepEqual(got.notices.map((x) => x.id), ['hu-nebih-2879560784', 'hu-nebih-2879560284', 'hu-nebih-2829237189', 'hu-nebih-2796296588']);
  // the id is all that is kept: the notice is what the office says today, with the address that opens today
  const biscuit = byId(got.notices)['hu-nebih-2829237189'];
  assert.equal(biscuit.reason, 'Nem jelölt allergén jelenléte (mandula)');
  assert.equal(biscuit.url, 'https://portal.nebih.gov.hu/e/termekvisszahivasok/2879539437/2879541775');
  assert.equal(byId(got.notices)['hu-nebih-2796296588'].name, 'Tesco barna rizs főzőtasakban 4 x 125 g (500 g)');
  // the next day it is known under the kept id: the same again
  const again = await HU.fetchNotices({ fetchImpl: server(liveHu).fetchImpl, since: '2026-10-13', known: knownOf(got.notices) });
  assert.deepEqual(again.notices, got.notices);
  // two entries of one day and name: one of them gets the id, the other keeps its own number
  const twice = huWith((a) => ({ ...a, items: [...a.items, { ...a.items[2], id: 2879999999 }] }));
  const both = await HU.fetchNotices({ fetchImpl: server(twice).fetchImpl, since: '2026-10-13', known });
  sound(HU, both.notices);
  assert.deepEqual(both.notices.filter((x) => x.name.startsWith('Inglese')).map((x) => x.id), ['hu-nebih-2829237189', 'hu-nebih-2879999999']);
  // an entry whose own number is known is that recall — an older twin's id is not put on it
  const own = knownOf([...known.values(), was('hu-nebih-2879541775', '2026-11-26', 'Inglese gluténmentes natúr keksz, 200 g')]);
  const kept = await HU.fetchNotices({ fetchImpl: server(liveHu).fetchImpl, since: '2026-10-13', known: own });
  assert.deepEqual(kept.notices.map((x) => x.id), ['hu-nebih-2879560784', 'hu-nebih-2879560284', 'hu-nebih-2879541775', 'hu-nebih-2796296588']);
  // an id that an entry of today has by its own number is never given to another one
  const taken = knownOf([was('hu-nebih-2879560784', '2026-11-26', 'Inglese gluténmentes natúr keksz, 200 g')]);
  const apart = await HU.fetchNotices({ fetchImpl: server(liveHu).fetchImpl, since: '2026-10-13', known: taken });
  sound(HU, apart.notices);
  assert.deepEqual(apart.notices.map((x) => x.id), ['hu-nebih-2879560784', 'hu-nebih-2879560284', 'hu-nebih-2879541775', 'hu-nebih-2879541771']);
  assert.equal(byId(apart.notices)['hu-nebih-2879560784'].name, 'Culligan szűrt ivóvíz');
  // … and the recall's own earlier id, listed after such a one, is still found
  const behind = knownOf([...taken.values(), was('hu-nebih-2829237189', '2026-11-26', 'Inglese gluténmentes natúr keksz, 200 g')]);
  const found = await HU.fetchNotices({ fetchImpl: server(liveHu).fetchImpl, since: '2026-10-13', known: behind });
  assert.deepEqual(found.notices.map((x) => x.id), ['hu-nebih-2879560784', 'hu-nebih-2879560284', 'hu-nebih-2829237189', 'hu-nebih-2879541771']);
});

test('HU: a page or a service in another form stops the adapter — nothing unknown goes into an address', async () => {
  const run = (pages) => HU.fetchNotices({ fetchImpl: server(pages).fetchImpl, since: '2026-10-13' });
  const page = liveHu[HU_PAGE];
  assert.deepEqual(HU.listPlace(page), { path: 'datalisttermekvisszahivases', classNameId: '2879539437', pattern: 'e/termekvisszahivasok/{classNameId}/{id}' });
  // inside a whole page, with the attributes in another order and other quotes, after an attribute with ">" in it
  assert.deepEqual(HU.listPlace('<html><body><div><nebih-datalist-table caption="a > b" CLASS-NAME-ID=\'7\' detail-url-pattern="e/x/{id}" object-path="abc"></nebih-datalist-table></div></body></html>'), { path: 'abc', classNameId: '7', pattern: 'e/x/{id}' });
  // an attribute is read once, under its whole name: the first of two, and not one of another name that ends the same
  assert.equal(HU.listPlace(page.replace(' object-path="', ' x:object-path="wrong" object-path="')).path, 'datalisttermekvisszahivases');
  assert.equal(HU.listPlace(page.replace(' class-name-id="', ' object-path="other" class-name-id="')).path, 'datalisttermekvisszahivases');
  // maintenance; the page as it was until 11 Dec; an element of another name
  for (const html of [MAINTENANCE, '<div id="ocerSearchContainer"><a href="/l/termekvisszahivas/2829237189">Megtekintés</a></div>', page.replace('<nebih-datalist-table ', '<nebih-datalist-tablet '), page.replace('<nebih-datalist-table ', '<nebih-datalist-table-head ')]) {
    await assert.rejects(run({ ...liveHu, [HU_PAGE]: html }), /stranica nije lista termékvisszahívás \(format se promijenio\?\)/);
  }
  for (const [what, html] of [
    ['no object-path', page.replace(/ object-path="[^"]*"/, '')],
    ['an object-path that is not a name', page.replace('object-path="datalisttermekvisszahivases"', 'object-path="../../api/jsonws"')],
    ['no class-name-id', page.replace(/ class-name-id="[^"]*"/, '')],
    ['a class-name-id that is not a number', page.replace('class-name-id="2879539437"', 'class-name-id="1/../2"')],
    ['no detail-url-pattern (admin-edit-url-pattern is not it)', page.replace(/ detail-url-pattern="[^"]*"/, '')],
    ['an address of another site', page.replace('detail-url-pattern="e/', 'detail-url-pattern="https://example.com/e/')],
    ['an address that climbs', page.replace('detail-url-pattern="e/', 'detail-url-pattern="../e/')],
    ['a place to fill that is not known', page.replace('{classNameId}/{id}"', '{externalReferenceCode}/{id}"')],
    ['no place for the number', page.replace('{classNameId}/{id}"', '{classNameId}"')],
    ['two places for the number', page.replace('{classNameId}/{id}"', '{id}/{id}"')],
    ['an address with a query', page.replace('{classNameId}/{id}"', '{classNameId}/{id}?x=1"')],
  ]) {
    assert.notEqual(html, page, what);
    await assert.rejects(run({ ...liveHu, [HU_PAGE]: html }), /ne kaže gdje su unosi ni kako glasi adresa opoziva \(format se promijenio\?\)/, what);
  }
  // the service
  const api = huEntries(1);
  await assert.rejects(run({ ...liveHu, [api]: MAINTENANCE }), /nije odgovorio JSON-om \(format se promijenio\?\)/);
  await assert.rejects(run({ ...liveHu, [api]: '{"status":"NOT_FOUND"}' }), /nije odgovorio listom „items” \(format se promijenio\?\)/);
  await assert.rejects(run({ ...liveHu, [api]: 'null' }), /nije odgovorio listom „items”/);
  await assert.rejects(run({ ...liveHu, [api]: '{"items":[],"lastPage":1,"page":1,"pageSize":100,"totalCount":0}' }), /lista termékvisszahívás je prazna \(format se promijenio\?\)/);
  await assert.rejects(run({ [HU_PAGE]: page }), /HTTP 404 \(portal\.nebih\.gov\.hu\/o\/c\/datalisttermekvisszahivases/);
  await assert.rejects(run({ [api]: liveHu[api] }), /HTTP 404 \(portal\.nebih\.gov\.hu\/termekvisszahivas\)/);
  // entries under other names: none is a recall
  await assert.rejects(run(huWith((a) => ({ ...a, items: a.items.map(({ datum, ...rest }) => ({ ...rest, date: datum })) }))), /nijedan unos nije u obliku visszahívás \(6\) — format se promijenio\?/);
  // one odd entry among the others is counted and left out
  const one = await run(huWith((a) => ({ ...a, items: [{ id: 'x' }, ...a.items] })));
  assert.equal(one.notices.length, 4);
  assert.equal(one.seen, 7);
  assert.deepEqual(one.skipped, { 'unos nije u obliku visszahívás': 1, 'nije hrana (hrana za životinje, posuđe)': 2 });
});

test('HU: the next hundred is asked for only while the one just read reaches into the window', async () => {
  const entry = (id, day) => ({ id, datum: `${day}T00:00:00.000Z`, termekNeve: `Termék ${id}`, problemaJellege: 'nem jelölt allergén jelenléte (mandula)', reszletek: '<p>A Nébih kéri a vásárlókat, hogy a terméket ne fogyasszák el!</p>' });
  const answer = (items, page, lastPage) => JSON.stringify({ items, lastPage, page, pageSize: 100, totalCount: 150 });
  const run = async (first, second, lastPage = 2) => {
    const s = server({ [HU_PAGE]: liveHu[HU_PAGE], [huEntries(1)]: answer(first, 1, lastPage), [huEntries(2)]: answer(second, 2, lastPage) });
    const got = await HU.fetchNotices({ fetchImpl: s.fetchImpl, since: '2026-11-01' });
    sound(HU, got.notices);
    return { asked: s.asked.length - 1, ids: got.notices.map((x) => x.id.slice(9)).join(' '), skipped: got.skipped, seen: got.seen };
  };
  // the first hundred ends inside the window (on its first day too): the second is read
  assert.deepEqual(await run([entry(4, '2026-12-10'), entry(3, '2026-12-01')], [entry(2, '2026-11-20'), entry(1, '2026-09-01')]), { asked: 2, ids: '4 3 2', skipped: { 'starije od prozora': 1 }, seen: 4 });
  assert.deepEqual(await run([entry(4, '2026-12-10'), entry(3, '2026-11-01')], [entry(2, '2026-09-01')]), { asked: 2, ids: '4 3', skipped: { 'starije od prozora': 1 }, seen: 3 });
  // it ends before the window: what follows is older still
  assert.deepEqual(await run([entry(4, '2026-12-10'), entry(3, '2026-10-31')], [entry(2, '2026-09-01')]), { asked: 1, ids: '4', skipped: { 'starije od prozora': 1 }, seen: 2 });
  assert.deepEqual(await run([entry(4, '2026-12-10'), entry(3, '2026-10-31'), entry(5, '2026-10-31')], [entry(2, '2026-09-01')]), { asked: 1, ids: '4', skipped: { 'starije od prozora': 2 }, seen: 3 });
  // not newest first (the service did not sort), or a day that cannot be read: the order says nothing, every hundred is read
  assert.deepEqual(await run([entry(1, '2026-09-01'), entry(2, '2026-10-01')], [entry(3, '2026-12-01'), entry(4, '2026-12-10')]), { asked: 2, ids: '3 4', skipped: { 'starije od prozora': 2 }, seen: 4 });
  assert.deepEqual(await run([entry(4, '2026-12-10'), { ...entry(9, '2026-12-01'), datum: 'tegnap' }, entry(3, '2026-10-31')], [entry(2, '2026-11-20')]), { asked: 2, ids: '4 2', skipped: { 'unos nije u obliku visszahívás': 1, 'starije od prozora': 1 }, seen: 4 });
  // the service names one hundred only, or the hundred is empty: nothing more is asked
  assert.deepEqual(await run([entry(4, '2026-12-10')], [entry(2, '2026-11-20')], 1), { asked: 1, ids: '4', skipped: {}, seen: 1 });
  assert.deepEqual(await run([entry(4, '2026-12-10')], [entry(2, '2026-11-20')], 'many'), { asked: 1, ids: '4', skipped: {}, seen: 1 });
  assert.deepEqual(await run([entry(4, '2026-12-10')], [], 3), { asked: 2, ids: '4', skipped: {}, seen: 1 });
  // an entry that moved into the next hundred between the two requests is one notice
  assert.deepEqual(await run([entry(4, '2026-12-10'), entry(3, '2026-12-01')], [entry(3, '2026-12-01'), entry(2, '2026-11-20')]), { asked: 2, ids: '4 3 2', skipped: {}, seen: 4 });
  // a service that never ends is left after MAX_LISTS hundreds
  const asked = [];
  const endless = async (url) => {
    asked.push(url);
    const page = Number((/[?&]page=(\d+)/.exec(url) ?? [])[1]);
    const body = url === HU_PAGE ? liveHu[HU_PAGE] : answer([entry(1000 - page, '2026-12-10')], page, 999);
    return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) };
  };
  const got = await HU.fetchNotices({ fetchImpl: endless, since: '2026-11-01' });
  assert.equal(HU.MAX_LISTS, 10);
  assert.deepEqual(asked, [HU_PAGE, ...Array.from({ length: 10 }, (_, i) => huEntries(i + 1))]);
  assert.equal(got.notices.length, 10);
});

test('HU: the day of a recall is the day in Hungary; an entry is read as a recall\'s own page was', () => {
  assert.equal(HU.dayOf('2026-11-26T00:00:00.000Z'), '2026-11-26');
  assert.equal(HU.dayOf('2026-11-25T23:00:00.000Z'), '2026-11-26');   // midnight in Budapest in winter
  assert.equal(HU.dayOf('2026-06-30T22:00:00Z'), '2026-07-01');        // … and in summer
  assert.equal(HU.dayOf('2026-11-26T00:30+01:00'), '2026-11-26');
  assert.equal(HU.dayOf(' 2026-11-26 '), '2026-11-26');
  for (const odd of ['2026-11-26T00:00:00', '26.11.2026', '2026-13-45', '2026-02-30', '2026-02-30T00:00:00Z', '2026-11-26T25:00:00Z', 'tegnap', '', null, undefined, 1795697449530, {}]) assert.equal(HU.dayOf(odd), null, String(odd));
  const item = JSON.parse(liveHu[huEntries(1)]).items[0];
  const parts = HU.entryParts(item);
  assert.equal(parts.key, '2879560784');
  assert.deepEqual(parts.fields, { datum: '2026-12-11', 'termek neve': 'Culligan szűrt ivóvíz', 'problema jellege': 'idegen anyag esetleges jelenléte' });
  // the picture's paragraph: nothing of the picture, the label after its line breaks as a line of its own
  assert.deepEqual(parts.paragraphs.slice(5, 8), ['Kép a termékről:', 'Minőségmegőrzési idő: 2027.03.04.', 'Tételszám: 04.03.2027 ÓÓ:PP 1234 (a ballon kupakján található)']);
  assert.equal(HU.entryParts({ ...item, id: '2879560784' }).key, '2879560784');   // the number as text
  for (const odd of [null, 'x', 7, [], {}, { ...item, id: undefined }, { ...item, id: '12a' }, { ...item, id: 1.5 }, { ...item, id: -3 }, { ...item, id: { n: 1 } }, { ...item, id: [12] }, { ...item, id: true }, { ...item, datum: '11.12.2026' }, { ...item, datum: undefined }, { ...item, termekNeve: null }]) {
    assert.equal(HU.entryParts(odd), null, JSON.stringify(odd).slice(0, 60));
  }
  // a name with breaks and spaces in it is one line; an entry without details or a reason is not published
  const bare = HU.entryParts({ ...item, termekNeve: '  Frissítve:  Culligan\n szűrt   ivóvíz ', reszletek: undefined, problemaJellege: undefined });
  assert.deepEqual(bare, { key: '2879560784', fields: { datum: '2026-12-11', 'termek neve': 'Frissítve: Culligan szűrt ivóvíz', 'problema jellege': '' }, paragraphs: [] });
  assert.deepEqual(HU.toNotice({ key: bare.key, url: 'https://portal.nebih.gov.hu/e/x/1' }, bare), { skip: 'bez razloga' });
  assert.equal(HU.toNotice({ key: parts.key, url: 'https://portal.nebih.gov.hu/e/x/1' }, { ...parts, fields: { ...parts.fields, 'termek neve': bare.fields['termek neve'] } }).notice.name, 'Culligan szűrt ivóvíz');
});

// ── Finland ──────────────────────────────────────────────────────────────────────────────────────────
test('FI: the product as the page names it — a list, "… -tuotetta", "nimellä …" — and kitchenware left out', async () => {
  const { fetchImpl } = server(live('ruokavirasto'));
  const got = await FI.fetchNotices({ fetchImpl, since: '2026-09-28' });
  sound(FI, got.notices);
  assert.equal(got.notices.length, 6);
  assert.deepEqual(got.skipped, { 'nije hrana (posuđe, kontaktni materijal)': 2 });
  const n = byId(got.notices);
  assert.deepEqual(n['fi-ruokavirasto-kahden-maapahkinavoituotteen-takaisinveto'], {
    id: 'fi-ruokavirasto-kahden-maapahkinavoituotteen-takaisinveto', country: 'FI', published: '2026-11-23', category: 'food', hazard: 'chemical',
    name: 'Urtekram Peanut Butter Crunchy 230 g, Urtekram Peanut Butter Smooth 230 g', reason: 'Kahden maapähkinävoituotteen takaisinveto',
    details: 'Midsona Finland Oy on ilmoittanut vetävänsä myynnistä yhden erän Urtekram Peanut Butter Crunchy 230 g -tuotetta siinä todetun torjunta-ainejäämän vuoksi. Lisäksi yksi erä Urtekram Peanut Butter Smooth 230 g -tuotetta vedetään myynnistä varotoimenpiteenä.',
    lots: undefined, bestBefore: '15.4.2027, 14.4.2027',
    action: 'Midsona Finland neuvoo kyseisiä tuote-eriä ostaneita kuluttajia olemaan käyttämättä tuotteita ja hävittämään ne sekajätteenä.',
    source: 'Ruokavirasto', url: 'https://www.ruokavirasto.fi/elintarvikkeet/ohjeita-kuluttajille/takaisinvedot-2023-/kahden-maapahkinavoituotteen-takaisinveto/', gtins: [],
  });
  assert.equal(n['fi-ruokavirasto-pakastetussa-chilissa-kadmiumylitys'].name, 'Coop Chopped Chili');
  assert.deepEqual(n['fi-ruokavirasto-valipalapatukoissa-metalliriski'].gtins, ['4011800429218']);
  assert.deepEqual(n['fi-ruokavirasto-kananmunien-takaisinveto2'].gtins, ['6415715101210', '6430017904017', '6430017900576', '6410405224316']);
  await assert.rejects(FI.fetchNotices({ fetchImpl: server(replacing(live('ruokavirasto'), /\/takaisinvedot\/$/, MAINTENANCE)).fetchImpl, since: '2026-09-28' }), /format se promijenio/);
});

// ── Netherlands ──────────────────────────────────────────────────────────────────────────────────────
test('NL: the site\'s search, the news sitemap and the latest warnings — food only, each product with its barcode and dates', async () => {
  const { fetchImpl, asked } = server(live('nvwa'));
  const got = await NL.fetchNotices({ fetchImpl, since: '2026-10-13' });
  sound(NL, got.notices);
  assert.equal(asked[0], NL.searchRequest(1).url);                  // the search, as the site's page posts it
  assert.deepEqual(got.skipped, { 'nije hrana (consumentenartikelen)': 4 });
  assert.deepEqual(got.notices.map((x) => x.id), ['nl-nvwa-diverse-salades-van-marqt-keuken', 'nl-nvwa-jumbo-kiprollade-rolletje-met-roomkaas-allergenen', 'nl-nvwa-healthyfit-vegan-protein-bar-hazelnut-nougat', 'nl-nvwa-ah-spinazie-a-la-creme-750-gram']);
  assert.deepEqual(got.notices[0], {
    id: 'nl-nvwa-diverse-salades-van-marqt-keuken', country: 'NL', published: '2026-11-26', category: 'food', hazard: 'foreign',
    name: 'Buddha bowl, Powerful pumpkin salade, Turmeric tango salade', brand: 'Marqt Keuken',
    reason: 'Er bestaat een kans dat deze producten witte harde plastic stukjes bevatten',
    details: 'Buddha bowl: Artikelnummer: 6001335, EAN: 8711521160525, Ten minste houdbaar tot (THT): 28-11-2026 & 29-11-2026; Powerful pumpkin salade: Artikelnummer: 6001337, EAN: 8711521160501, Ten minste houdbaar tot (THT): 27-11-2026 & 28-11-2026 & 29-11-2026; Turmeric tango salade: Artikelnummer: 6001338, EAN: 8711521160518, Ten minste houdbaar tot (THT): 27-11-2026 & 28-11-2026 & 29-11-2026',
    lots: undefined, bestBefore: '28-11-2026, 29-11-2026, 27-11-2026', action: 'Eet de salades niet.',
    source: 'NVWA', url: 'https://www.nvwa.nl/actueel/nieuws/2026/11/26/veiligheidswaarschuwing-diverse-salades-van-marqt-keuken',
    gtins: ['8711521160525', '8711521160501', '8711521160518'],
  });
  const kip = got.notices[1];
  assert.equal(kip.hazard, 'allergen');
  assert.equal(kip.bestBefore, '15-11-2026 – 11-12-2026');          // "van 15-11-2026 t/m 11-12-2026" stays a range
  assert.equal(got.notices[2].lots, '4245');                          // "(batch 4245)"
});

test('NL: without the search, the short lists — and a warning read before stays while it is in the window', async () => {
  const older = { id: 'nl-nvwa-kipfilet-van-voorbeeld', country: 'NL', published: '2026-11-10', category: 'food', hazard: 'microbe', name: 'Kipfilet', reason: 'Listeria', source: 'NVWA', url: 'https://www.nvwa.nl/actueel/nieuws/2026/11/10/veiligheidswaarschuwing-kipfilet-van-voorbeeld', gtins: [] };
  const tooOld = { ...older, id: 'nl-nvwa-oud', published: '2026-09-01' };
  const known = new Map([[older.id, older], [tooOld.id, tooOld]]);
  const noSearch = replacing(live('nvwa'), /\/api\/search/, '{"ok":false,"message":"Invalid search request"}');
  const got = await NL.fetchNotices({ fetchImpl: server(noSearch).fetchImpl, since: '2026-10-13', known });
  const ids = got.notices.map((x) => x.id);
  assert.ok(ids.includes('nl-nvwa-diverse-salades-van-marqt-keuken'));   // on the sitemap and the latest warnings
  assert.ok(ids.includes(older.id));
  assert.ok(!ids.includes(tooOld.id));
  assert.ok(Object.keys(got.skipped).some((k) => /^pretraga NVWA nije odgovorila/.test(k)));
  // with the search answering, what the search no longer finds is not kept
  const withSearch = await NL.fetchNotices({ fetchImpl: server(live('nvwa')).fetchImpl, since: '2026-10-13', known });
  assert.ok(!withSearch.notices.some((x) => x.id === older.id));
  await assert.rejects(NL.fetchNotices({ fetchImpl: server(replacing(live('nvwa'), /sitemap\.xml$/, MAINTENANCE)).fetchImpl, since: '2026-10-13' }), /format se promijenio/);
});

verify();
