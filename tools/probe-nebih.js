'use strict';
// Development only (probe branch): Hungary's new list read live from here — every answer recorded, and each
// notice set against what is published now (public/v2/hu.json): is the id kept, are the fields the same?
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('../lib/contract');
const HU = require('../sources/nebih');
const config = require('../config.json');
const out = process.argv[2] || 'probe-out/nebih';
fs.mkdirSync(path.join(out, 'raw'), { recursive: true });
const requests = [];
const recording = async (url, options) => {
  const started = Date.now();
  const r = await fetch(url, options);
  const body = Buffer.from(await r.arrayBuffer());
  const file = `${crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 12)}.txt`;
  fs.writeFileSync(path.join(out, 'raw', file), body);
  requests.push({ url: String(url), status: r.status, type: r.headers.get('content-type'), bytes: body.length, ms: Date.now() - started, file });
  return { ok: r.ok, status: r.status, headers: r.headers, text: async () => body.toString('utf8'), json: async () => JSON.parse(body.toString('utf8')) };
};
(async () => {
  const settings = (config.sources && config.sources.nebih) || {};
  const since = new Date(Date.now() - (settings.windowDays ?? 45) * 86400000).toISOString().slice(0, 10);
  const published = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'v2', 'hu.json'), 'utf8')).recalls.filter((n) => n.id.startsWith(HU.prefix));
  const known = new Map(published.map((n) => [n.id, n]));
  const summary = { at: new Date().toISOString(), since, node: process.version, publishedBefore: published.length };
  try {
    const got = await HU.fetchNotices({ fetchImpl: recording, since, userAgent: config.userAgent, known });
    const ids = new Set();
    const rows = [];
    const notices = [];
    for (const raw of got.notices) {
      const c = C.checkNotice(raw, C.COUNTRIES_V2);
      if (!c.ok) { rows.push({ id: raw.id, result: 'REFUSED BY THE CONTRACT', why: c.why }); continue; }
      const n = c.notice;
      notices.push(n);
      const twice = ids.has(n.id);
      ids.add(n.id);
      const was = known.get(n.id);
      const differs = was ? [...new Set([...Object.keys(was), ...Object.keys(n)])].filter((k) => k !== 'url' && k !== 'group' && JSON.stringify(was[k]) !== JSON.stringify(n[k])) : [];
      rows.push({
        id: n.id, published: n.published, name: n.name, url: n.url,
        result: twice ? 'TWICE' : !was ? 'NEW' : differs.length === 0 ? 'SAME' : 'DIFFERENT',
        ...(differs.length ? { differs: Object.fromEntries(differs.map((k) => [k, { was: was[k], now: n[k] }])) } : {}),
      });
    }
    summary.seen = got.seen;
    summary.skipped = got.skipped;
    summary.notices = notices.length;
    summary.same = rows.filter((r) => r.result === 'SAME').length;
    summary.different = rows.filter((r) => r.result === 'DIFFERENT').length;
    summary.new = rows.filter((r) => r.result === 'NEW').length;
    summary.other = rows.filter((r) => !['SAME', 'DIFFERENT', 'NEW'].includes(r.result)).length;
    summary.missing = published.filter((p) => !ids.has(p.id)).map((p) => `${p.id} ${p.published} ${p.name}`);
    summary.rows = rows;
    fs.writeFileSync(path.join(out, 'notices.json'), JSON.stringify(notices, null, 1));
  } catch (e) {
    summary.error = String((e && e.stack) || e);
    if (e && e.cause) summary.cause = String((e.cause && e.cause.stack) || e.cause);
    process.exitCode = 1;
  }
  summary.requests = requests;
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  console.log(JSON.stringify(summary, null, 1));
})();
