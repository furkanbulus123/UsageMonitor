'use strict';
/* LOG holds the rows that usage_log.py embeds in the page. Nothing is loaded or sent over the network. */

// ---------- helpers ----------
function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'style') node.style.cssText = v;
        else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
    }
    node.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
    return node;
}
const HOUR = 36e5, DAY = 24 * HOUR;
const DOW = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const pad = n => String(n).padStart(2, '0');
const midnight = t => new Date(t).setHours(0, 0, 0, 0);
/** Add 36 hours first so a daylight saving change cannot skip or repeat a day. */
const nextDay = t => midnight(t + 1.5 * DAY);
const dow = t => (new Date(t).getDay() + 6) % 7;
const isoDay = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayLabel = (t, month = 'long') => new Date(t).toLocaleDateString('tr-TR', { day: 'numeric', month });
const hourLabel = h => pad(h) + ':00–' + pad((h + 1) % 24) + ':00';
const full = n => Math.round(n).toLocaleString('tr-TR');
function short(n) {
    const [div, unit] = n >= 1e9 ? [1e9, 'mr'] : n >= 1e6 ? [1e6, 'mn'] : n >= 1e4 ? [1e3, 'bin'] : [1, ''];
    const v = n / div;
    return [v.toLocaleString('tr-TR', { maximumFractionDigits: div === 1 || v >= 100 ? 0 : 1 }), unit];
}
const shortText = n => short(n).join(' ').trim();

// ---------- data ----------
const NOW = LOG.now;
/** Shorten Claude ids to the names people use. Other models keep their real id. */
function modelName(id) {
    const parts = /^claude-([a-z]+)-(\d+(?:-\d{1,2})?)(?:-\d{8})?$/.exec(id);
    return parts ? parts[1][0].toUpperCase() + parts[1].slice(1) + ' ' + parts[2].replace('-', '.') : id;
}
const MODELS = LOG.models.map(modelName);
const ROWS = LOG.rows.map(([t, svc, model, input, out, cw, cr]) =>
    ({ t, svc: LOG.services[svc], model: MODELS[model], in: input, out, cw, cr }));
const FIRST = midnight(ROWS.length ? ROWS[0].t : NOW);

// ---------- state ----------
const S = {
    range: '7', from: null, to: null, day: null, svc: 'all', cache: true,
    cell: null, mode: 'hour', sort: 't', dir: -1, shown: 25, theme: 'dark',
};
try { if (localStorage.getItem('usage-log-theme') === 'light') S.theme = 'light'; } catch { /* Keep the dark default. */ }
for (const [k, v] of new URLSearchParams(location.hash.slice(1))) if (k in S) S[k] = k === 'cache' ? v === '1' : v;
const SVC = { claude: 'Claude', codex: 'Codex' };
const value = r => r.in + r.out + r.cw + (S.cache ? r.cr : 0);
const sum = (rows, f = value) => rows.reduce((a, r) => a + f(r), 0);
function set(patch) { Object.assign(S, patch); render(); }
/** Changing the slice clears the table's cell filter, which may no longer exist. */
const slice = patch => set({ cell: null, day: null, shown: 25, ...patch });

function bounds() {
    const today = midnight(NOW);
    if (S.range === 'custom') return [S.from, Math.min(nextDay(S.to), NOW)];
    if (S.range === 'all') return [FIRST, NOW];
    return [S.range === '1' ? today : midnight(today + DAY / 2 - (S.range - 1) * DAY), NOW];
}
const within = (a, b) => ROWS.filter(r => r.t >= a && r.t < b && (S.svc === 'all' || r.svc === S.svc));
const services = () => S.svc === 'all' ? ['claude', 'codex'] : [S.svc];

// ---------- tooltip ----------
const tip = el('div', { id: 'tip', hidden: true });
function hover(title, lines) {
    const show = e => {
        tip.replaceChildren(title, ...lines().map(([color, name, v]) =>
            el('div', {}, color && el('i', { style: 'background:' + color }), name, el('b', {}, v))));
        tip.hidden = false;
        const box = e.currentTarget.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
        const x = e.clientX ?? box.left + box.width / 2, y = e.clientY ?? box.top;
        tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + 'px';
        tip.style.top = Math.max(8, y - h - 12) + 'px';
    };
    const hide = () => { tip.hidden = true; };
    return { onpointermove: show, onfocus: show, onpointerleave: hide, onblur: hide };
}
const splitLines = rows => () => [
    ...services().map(s => ['var(--' + s + ')', SVC[s], shortText(sum(rows.filter(r => r.svc === s)))]),
    [null, 'İstek', full(rows.length)],
];

// ---------- sections ----------
function seg(label, options, current, choose) {
    return el('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, text]) =>
        el('button', { type: 'button', 'data-k': label + v, 'aria-pressed': String(v === current), onclick: () => choose(v) }, text)));
}
const THEME_KEY = 'usage-log-theme';
function switchTheme() {
    const theme = S.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* The choice then lasts until the page closes. */ }
    set({ theme });
}
/** Sun in the dark theme, moon in the light one: the icon shows what a click switches to. */
function themeIcon() {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', S.theme === 'dark'
        ? 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'
        : 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5');
    svg.append(path);
    return svg;
}
function header() {
    return el('header', { class: 'top' }, el('h1', {}, 'Kullanım günlüğü'),
        el('button', { class: 'theme', type: 'button', 'data-k': 'theme', title: S.theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç',
            'aria-label': S.theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç', onclick: switchTheme }, themeIcon()));
}
function filters([a, b]) {
    const date = (label, t, apply) => el('input', {
        type: 'date', 'aria-label': label, 'data-k': label, value: isoDay(t), min: isoDay(FIRST), max: isoDay(NOW),
        onchange: e => e.target.value && apply(fromIso(e.target.value)),
    });
    const lastDay = midnight(b - 1);
    const custom = (from, to) => slice({ range: 'custom', from: Math.min(from, to), to: Math.max(from, to) });
    return el('div', { class: 'filters' },
        seg('Dönem', [['1', 'Bugün'], ['7', '7 gün'], ['30', '30 gün'], ['all', 'Tümü']], S.range, v => slice({ range: v })),
        el('div', { class: 'dates' }, date('Başlangıç', a, t => custom(t, lastDay)), '–', date('Bitiş', lastDay, t => custom(midnight(a), t))),
        seg('Servis', [['all', 'Hepsi'], ['claude', 'Claude'], ['codex', 'Codex']], S.svc, v => slice({ svc: v })),
        el('label', { class: 'switch' }, el('input', { type: 'checkbox', 'data-k': 'cache', checked: S.cache, onchange: e => set({ cache: e.target.checked }) }),
            'Önbellek okumasını da say',
            el('span', { class: 'explain', role: 'note' }, el('b', {}, 'Önbellek okuması nedir?'),
                'Model her istekte konuşmanın tamamını yeniden alır. Daha önce işlediği kısmı sıfırdan işlemez, sunucuda saklanan hazır hâlini okur. Bu sayı o tekrar okunan metindir.',
                el('br'), 'Uzun konuşmalarda çok büyür. Yalnızca yeni token\'ları görmek için işareti kaldır.')));
}
function lead(rows, [a, b]) {
    const total = sum(rows), [num, unit] = short(total);
    const len = S.day ? DAY : S.range === 'custom' ? S.to + DAY - S.from : S.range === 'all' ? 0 : S.range * DAY;
    let delta = 'Kayıtların başından beri';
    if (len && a - len >= FIRST) {
        const before = sum(within(a - len, b - len));
        const pct = before ? Math.round((total / before - 1) * 100) : null;
        const period = len === DAY ? (b === NOW ? 'Önceki günün aynı saatlerine' : 'Önceki güne') : 'Önceki ' + Math.round(len / DAY) + ' güne';
        delta = pct === null ? 'Önceki dönemde kayıt yok'
            : pct === 0 ? period + ' göre değişmedi' : period + ' göre %' + full(Math.abs(pct)) + (pct > 0 ? ' fazla' : ' az');
    } else if (len) delta = 'Karşılaştıracak kadar eski kayıt yok';
    const hours = new Map();
    for (const r of rows) { const h = Math.floor(r.t / HOUR) * HOUR; hours.set(h, (hours.get(h) || 0) + value(r)); }
    const top = [...hours].sort((x, y) => y[1] - x[1])[0];
    const types = [['Girdi', 'in', 1], ['Çıktı', 'out', 2], ['Önbellek yazma', 'cw', 3], ['Önbellek okuma', 'cr', 4]]
        .map(([name, k, c]) => [name, sum(rows, r => r[k]), 'var(--t' + c + ')', k !== 'cr' || S.cache]);
    return el('section', { class: 'lead', 'aria-label': 'Özet' },
        el('div', {}, S.day && el('p', { class: 'picked' }, dayLabel(S.day) + ' ' + DOW[dow(S.day)]), el('div', { class: 'total', title: full(total) }, num, el('small', {}, (unit + ' token').trim())),
            el('p', { class: 'delta' }, delta),
            top && el('p', { class: 'peak' }, 'En yoğun saat ', el('b', {}, dayLabel(top[0]) + ', ' + hourLabel(new Date(top[0]).getHours())),
                '. O saatte ' + shortText(top[1]) + ' token kullanıldı.')),
        el('div', {}, el('div', { class: 'parts', 'aria-hidden': 'true' }, types.filter(t => t[3] && t[1]).map(t => el('i', { style: 'background:' + t[2] + ';flex:' + t[1] / total }))),
            types.map(([name, v, color, on]) => el('div', { class: on ? 'row' : 'row off' }, el('i', { style: 'background:' + color }),
                on ? name : name + ' (toplama dahil değil)', el('b', {}, shortText(v))))),
        el('div', {}, services().map(s => el('div', { class: 'row' }, el('i', { style: 'background:var(--' + s + ')' }), SVC[s],
                el('b', {}, shortText(sum(rows.filter(r => r.svc === s)))))),
            el('div', { class: 'row' }, el('span'), 'İstek sayısı', el('b', {}, full(rows.length))),
            el('div', { class: 'row' }, el('span'), 'Kullanılan gün', el('b', {}, full(new Set(rows.map(r => midnight(r.t))).size)))));
}
function niceStep(max) {
    const raw = max / 4 || 1, p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].find(m => m * p >= raw) * p;
}
const WD = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
/** Draw one stacked column chart. Bins carry a day only when a click should select it. */
function columns(bins) {
    const max = Math.max(...bins.map(x => sum(x.rows))), step = niceStep(max), top = Math.max(step, Math.ceil(max / step) * step);
    const width = (Math.min(innerWidth, 1240) - (innerWidth > 900 ? 158 : 134)) / bins.length;
    const every = Math.ceil((bins[0].day ? 52 : 24) / width);
    const weekday = (x, i) => !x.day ? '' : width >= 74 ? DOW[dow(x.day)] : width >= 27 || i % every === 0 ? WD[dow(x.day)] : '';
    const ticks = [];
    for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
    return [
        el('div', { class: 'plot' }, ticks.map(v => el('div', { class: 'grid', style: 'bottom:' + v / top * 100 + '%' }, el('span', {}, shortText(v)))),
            el('div', { class: 'cols' }, bins.map(x => el(x.day ? 'button' : 'div', {
                class: x.day && x.day === S.day ? 'col on' : 'col', type: x.day ? 'button' : null, tabindex: 0, role: x.day ? null : 'img',
                'aria-pressed': x.day ? String(x.day === S.day) : null, 'data-k': x.day ? 'd' + x.day : null,
                'aria-label': x.title + ', ' + full(sum(x.rows)) + ' token', ...hover(x.title, splitLines(x.rows)),
                onclick: x.day ? () => slice({ day: x.day === S.day ? null : x.day }) : null,
            }, services().map(s => [s, sum(x.rows.filter(r => r.svc === s))]).filter(p => p[1]).map(([s, v]) =>
                el('i', { style: 'background:var(--' + s + ');height:' + v / top * 100 + '%' })))))),
        el('div', { class: 'axis', 'aria-hidden': 'true' }, bins.map((x, i) => el('span', { class: x.day && x.day === S.day ? 'on' : null },
            el('div', {}, i % every ? '\u00a0' : x.label), x.day && el('div', { class: 'wd' }, weekday(x, i))))),
    ];
}
function hourBins(rows, day) {
    const bins = Array.from({ length: 24 }, (_, h) => ({ label: pad(h), title: dayLabel(day) + ' ' + hourLabel(h), rows: [] }));
    for (const r of rows) if (midnight(r.t) === day) bins[new Date(r.t).getHours()].rows.push(r);
    return bins;
}
function timeline(rows, [a, b]) {
    const start = midnight(a), single = start === midnight(b - 1), name = t => dayLabel(t) + ' ' + DOW[dow(t)];
    const legend = services().length > 1 && el('div', { class: 'legend push' }, services().map(s => el('span', {}, el('i', { style: 'background:var(--' + s + ')' }), SVC[s])));
    if (single) return el('section', { class: 'main' }, el('div', { class: 'head' }, el('h2', {}, name(start) + ', saat saat'), legend), columns(hourBins(rows, start)));
    const bins = [];
    for (let d = start; d < b; d = nextDay(d)) bins.push({ day: d, label: dayLabel(d, 'short'), title: name(d), rows: [] });
    for (const r of rows) bins[Math.round((midnight(r.t) - start) / DAY)].rows.push(r);
    return el('section', { class: 'main' },
        el('div', { class: 'head' }, el('h2', {}, 'Gün gün kullanım'), !S.day && el('span', { class: 'hint' }, 'Saatlerini görmek için bir güne tıkla'), legend),
        columns(bins),
        S.day && el('div', { class: 'hours' }, el('div', { class: 'head' }, el('h2', {}, name(S.day) + ', saat saat'),
            el('button', { class: 'plain push', type: 'button', 'data-k': 'close', onclick: () => slice({}) }, 'Gün seçimini kaldır')),
            rows.some(r => midnight(r.t) === S.day) ? columns(hourBins(rows, S.day)) : el('p', { class: 'nothing' }, 'Bu gün kullanım yok.')));
}
function heatmap(rows, [a, b]) {
    const days = Math.round((midnight(b - 1) - midnight(a)) / DAY) + 1;
    const byDate = days <= 14, lines = [];
    if (byDate) for (let d = midnight(a); d < b; d = nextDay(d)) lines.push({ id: d, name: dayLabel(d, 'short') + ' ' + WD[dow(d)], title: dayLabel(d) + ' ' + DOW[dow(d)], n: 1 });
    else DOW.forEach((name, i) => lines.push({ id: i, name, title: name, n: 0 }));
    if (!byDate) for (let d = midnight(a); d < b; d = nextDay(d)) lines[dow(d)].n++;
    const cells = new Map();
    for (const r of rows) {
        const k = (byDate ? midnight(r.t) : dow(r.t)) + '|' + new Date(r.t).getHours();
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(r);
    }
    const avg = (l, h) => sum(cells.get(l.id + '|' + h) || []) / l.n;
    const max = Math.max(1, ...lines.flatMap(l => Array.from({ length: 24 }, (_, h) => avg(l, h))));
    const shade = f => f ? 'background:rgb(var(--heat) / ' + (.12 + .83 * f ** .7).toFixed(2) + ')' : '';
    return el('section', {}, el('div', { class: 'head' }, el('h2', {}, 'Hangi saatlerde?'),
            el('span', { class: 'hint' }, byDate ? 'Bir kutuya tıkla, tablo o saati göstersin' : 'Haftanın günlerine göre saatlik ortalama')),
        el('div', { class: 'heat' }, el('span'), Array.from({ length: 24 }, (_, h) => el('span', { class: 'h' }, h % 3 ? '' : pad(h))),
            lines.map(l => [el('label', { class: S.day && (byDate ? l.id === S.day : l.id === dow(S.day)) ? 'on' : null }, l.name), Array.from({ length: 24 }, (_, h) => {
                const v = avg(l, h), on = S.cell && S.cell.id === l.id && S.cell.h === h;
                return el('button', { type: 'button', class: on ? 'on' : null, style: shade(v / max), 'data-k': 'c' + l.id + '|' + h,
                    'aria-label': l.title + ' ' + hourLabel(h) + ', ' + full(v) + ' token',
                    ...hover(l.title + ' ' + hourLabel(h), () => [[null, byDate ? 'Token' : 'Ortalama', shortText(v)]]),
                    onclick: () => set({ shown: 25, cell: on ? null : { id: l.id, h, byDate, text: l.title + ' ' + hourLabel(h) } }) });
            })])),
        el('div', { class: 'scale', 'aria-hidden': 'true' }, 'Az', [0, .1, .35, .65, 1].map(f => el('i', { style: shade(f) || 'background:var(--empty)' })), 'Çok'));
}
function models(rows) {
    const map = new Map();
    for (const r of rows) { const m = map.get(r.model) || { svc: r.svc, v: 0 }; m.v += value(r); map.set(r.model, m); }
    const list = [...map].sort((x, y) => y[1].v - x[1].v), total = sum(rows);
    return el('section', {}, el('div', { class: 'head' }, el('h2', {}, 'Modeller')), list.map(([name, m]) => el('div', { class: 'model' },
        el('div', {}, name, el('span', {}, m.v / total < .005 ? '%1\'den az' : '%' + Math.round(m.v / total * 100), el('b', {}, shortText(m.v)))),
        el('div', { class: 'track' }, el('i', { style: 'width:' + m.v / list[0][1].v * 100 + '%;background:var(--' + m.svc + ')' })))));
}
function tableRows(rows) {
    if (S.cell) rows = rows.filter(r => new Date(r.t).getHours() === S.cell.h && (S.cell.byDate ? midnight(r.t) : dow(r.t)) === S.cell.id);
    let list = rows.map(r => ({ ...r, n: 1 }));
    if (S.mode === 'hour') {
        const map = new Map();
        for (const r of list) {
            const t = Math.floor(r.t / HOUR) * HOUR, k = t + '|' + r.model, g = map.get(k);
            if (!g) map.set(k, { ...r, t });
            else for (const f of ['in', 'out', 'cw', 'cr', 'n']) g[f] += r[f];
        }
        list = [...map.values()];
    }
    for (const r of list) r.total = value(r);
    const k = S.sort;
    return list.sort((x, y) => (typeof x[k] === 'string' ? x[k].localeCompare(y[k], 'tr') : x[k] - y[k]) * S.dir || y.t - x.t);
}
const when = r => {
    const d = new Date(r.t);
    return dayLabel(r.t, 'short') + ' ' + (S.mode === 'hour' ? hourLabel(d.getHours()) : pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()));
};
function table(rows) {
    const list = tableRows(rows);
    const cols = [['t', 'Zaman'], ['svc', 'Servis'], ['model', 'Model'], S.mode === 'hour' && ['n', 'İstek', 1], ['in', 'Girdi', 1], ['out', 'Çıktı', 1],
        ['cw', 'Önbellek yazma', 1], ['cr', 'Önbellek okuma', 1], ['total', 'Toplam', 1]].filter(Boolean);
    const cell = (r, k, num) => k === 't' ? when(r) : k === 'svc' ? el('span', { class: 'svc' }, el('i', { style: 'background:var(--' + r.svc + ')' }), SVC[r.svc]) : num ? full(r[k]) : r[k];
    const download = () => {
        const text = '\ufeff' + [cols.map(c => c[1]), ...list.map(r => cols.map(([k]) => k === 't' ? isoDay(r.t) + ' ' + new Date(r.t).toTimeString().slice(0, 8) : k === 'svc' ? SVC[r.svc] : r[k]))]
            .map(line => line.join(';')).join('\r\n');
        const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
        el('a', { href: url, download: 'kullanim-gunlugu.csv' }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    return el('section', {}, el('div', { class: 'head' }, el('h2', {}, 'Kayıtlar'),
            seg('Satırlar', [['hour', 'Saatlik özet'], ['req', 'Tek tek istek']], S.mode, v => set({ mode: v, shown: 25, sort: S.sort === 'n' ? 't' : S.sort })),
            S.cell && el('button', { class: 'chip', type: 'button', 'data-k': 'chip', onclick: () => set({ cell: null }) }, S.cell.text + ' filtresini kaldır'),
            el('button', { class: 'plain push', type: 'button', 'data-k': 'csv', onclick: download }, 'CSV indir')),
        list.length ? el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, cols.map(([k, name, num]) =>
            el('th', { class: num ? 'n' : null, 'aria-sort': S.sort === k ? (S.dir > 0 ? 'ascending' : 'descending') : null },
                el('button', { type: 'button', 'data-k': 'th' + k, onclick: () => set({ sort: k, dir: S.sort === k ? -S.dir : num || k === 't' ? -1 : 1 }) },
                    name + (S.sort === k ? (S.dir > 0 ? ' ▲' : ' ▼') : '')))))),
            el('tbody', {}, list.slice(0, S.shown).map(r => el('tr', {}, cols.map(([k, , num]) => el('td', { class: num ? 'n' : null }, cell(r, k, num)))))))) : el('p', { class: 'nothing' }, 'Bu seçimde kayıt yok. Başka bir gün veya saat seç.'),
        S.shown < list.length && el('div', { class: 'more' },
            el('button', { class: 'plain', type: 'button', 'data-k': 'more', onclick: () => set({ shown: S.shown + 50 }) }, '50 satır daha göster')));
}

// ---------- render ----------
const app = document.getElementById('app');
function render() {
    document.documentElement.dataset.theme = S.theme;
    tip.hidden = true;
    const focus = document.activeElement?.dataset?.k, scroll = scrollY;
    const span = bounds(), rows = within(...span);
    // A picked day narrows the summary, models and table. The charts keep the whole period in view.
    const picked = S.day ? rows.filter(r => midnight(r.t) === S.day) : rows;
    const pickedSpan = S.day ? [S.day, Math.min(nextDay(S.day), NOW)] : span;
    app.replaceChildren(header(), filters(span), ...(rows.length
        ? [lead(picked, pickedSpan), timeline(rows, span), el('div', { class: 'pair' }, heatmap(rows, span), models(picked)), table(S.cell ? rows : picked)]
        : [el('p', { class: 'nothing' }, (ROWS.length ? 'Bu seçimde kayıt yok. Daha uzun bir dönem veya başka bir servis seç.' : 'Henüz kayıt yok. Claude Code veya Codex kullandıktan sonra Log düğmesine yeniden bas.'))]));
    if (focus) [...app.querySelectorAll('[data-k]')].find(n => n.dataset.k === focus)?.focus({ preventScroll: true });
    scrollTo(0, scroll);
}
document.body.append(tip);
let wait;
addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(render, 150); });
render();
