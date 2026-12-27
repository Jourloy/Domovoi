// Reads pages of the web for agents that write articles: they see the text a visitor gets, and a quote counts only when
// the app has found it there itself. Only public addresses: a page must not lead an agent into the owner's own network.
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');
const zlib = require('zlib');

const TIMEOUT = 25_000;
const MOVES = 5;
const MAX_BYTES = 8 * 1024 ** 2;
const LEAST = 400; // signs: a page with less has not opened: it is drawn by a script, asks to sign in or for a captcha

const closed = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) closed.addSubnet(address, bits, 'ipv4');
const open6 = new net.BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
// These carry an IPv4 address inside, or lead nowhere public.
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) closed.addSubnet(address, bits, 'ipv6');

const isPublic = (address) => (net.isIPv4(address) ? !closed.check(address, 'ipv4') : open6.check(address, 'ipv6') && !closed.check(address, 'ipv6'));

// The address is checked as the connection is made, so a name cannot lead elsewhere the second time.
function lookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found.every((a) => module.exports.isPublic(a.address))) return done(new Error('the address is not public'));
    if (options.all) return done(null, found);
    done(null, found[0].address, found[0].family);
  });
}

function get(url, signal) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(url.protocol) || (net.isIP(host) && !module.exports.isPublic(host))) return reject(new Error('the address is not public'));
    const request = (url.protocol === 'https:' ? https : http).get(url, {
      lookup, signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Domovoi)', Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5', 'Accept-Encoding': 'gzip, deflate, br' },
    }, (res) => {
      const { statusCode: status, headers } = res;
      if (status >= 300 && status < 400 && headers.location) {
        res.destroy();
        return resolve({ to: new URL(headers.location, url) });
      }
      const unpack = { gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[headers['content-encoding']]?.();
      const body = unpack ? res.pipe(unpack) : res;
      const chunks = [];
      let size = 0;
      res.on('error', reject);
      body.on('error', reject);
      body.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_BYTES) return res.destroy(new Error('the page is too large'));
        chunks.push(chunk);
      });
      body.on('end', () => resolve({ status, type: headers['content-type'] ?? '', body: Buffer.concat(chunks) }));
    });
    request.on('error', reject);
  });
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bdquo: '„', shy: '', copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', times: '×', middot: '·', bull: '•', euro: '€', pound: '£', thinsp: ' ', ensp: ' ', emsp: ' ', zwnj: '', zwj: '', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ouml: 'ö', uuml: 'ü', auml: 'ä', szlig: 'ß', Ouml: 'Ö', Uuml: 'Ü', Auml: 'Ä', ntilde: 'ñ' };
const decode = (text) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
  if (name) return NAMED[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const plain = (html) => decode(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

function parse(html) {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => {
    const of = (name) => decode(tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((x) => x !== undefined) ?? '');
    return [(of('property') || of('name') || of('itemprop')).toLowerCase(), of('content')];
  });
  const meta = (...names) => metas.find(([name, content]) => names.includes(name) && content)?.[1] ?? '';
  const title = plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') || meta('og:title');
  const published = (meta('article:published_time', 'datepublished', 'date', 'citation_publication_date', 'dc.date') || html.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1] || '').slice(0, 10);
  const text = decode(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level) => `\n\n${'#'.repeat(level)} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<(?:br|\/?(?:p|div|section|article|main|header|footer|nav|aside|ul|ol|table|tr|blockquote|pre|figure|figcaption|dl|dt|dd|h[1-6]|form))\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ''))
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, published, text };
}

function charsetOf(type, body) {
  const name = (type.match(/charset=["']?([\w-]+)/i) ?? body.subarray(0, 2048).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(name);
  } catch {
    return new TextDecoder();
  }
}

// Whatever is at a public address, after its redirects.
async function open(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    throw new Error(`"${address}" is not an address of a page.`);
  }
  const shut = (why) => new Error(`${url.href} would not open: ${why}.`);
  const signal = AbortSignal.timeout(TIMEOUT);
  for (let moves = 0; ; moves++) {
    const answer = await get(url, signal).catch((e) => {
      throw shut(signal.aborted ? 'it took too long' : e.message);
    });
    if (!answer.to) return { url, shut, ...answer };
    if (moves === MOVES) throw shut('it sends from address to address');
    url = answer.to;
  }
}

// The text of a page with its title and, where it is given, the day it was published. Rejects when it would not open.
async function read(address) {
  const { url, shut, status, type, body } = await open(address);
  if (status !== 200) throw shut(`the site answered ${status}`);
  if (!/^(text\/|application\/(xhtml|json|xml))/i.test(type || 'text/html')) throw shut(`it is a file (${type.split(';')[0]}), not a page`);
  const source = charsetOf(type, body).decode(body);
  const page = /html/i.test(type) || /^\s*<(!doctype|html)/i.test(source) ? parse(source) : { title: '', published: '', text: source.trim() };
  if (page.text.length < LEAST) throw shut('there is almost no text without a browser');
  return { url: url.href, ...page };
}

// Quotes are compared by their letters and numbers: a page has its own quotation marks, dashes, spaces and footnotes in them.
const letters = (text) => text.normalize('NFKC').toLowerCase().replace(/\[\d+\]/g, '').replace(/[^\p{L}\p{N}%$€£]+/gu, '');
// "…" in a quote stands for what was left out: its parts have to come in the same order.
function has(text, quote) {
  const parts = quote.split(/\[?(?:…|\.{3})\]?/).map(letters).filter(Boolean);
  const all = letters(text);
  let from = 0;
  return parts.length > 0 && parts.every((part) => {
    const at = all.indexOf(part, from);
    from = at + part.length;
    return at >= 0;
  });
}

module.exports = { open, read, has, parse, plain, isPublic };
