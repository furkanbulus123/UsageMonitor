let els;
let statusState = {};
let translations = {};
let textTimerId = null;
let popupPinned = false;
let compactHide = [];
let lastData = null;
let openingId = null;
let refreshPending = false;
let renderPin;
let providerOrder = ['claude', 'codex', 'gemini'];

function arrangeProviders(order) {
    providerOrder = order;
    const anchor = document.getElementById('resets');
    for (const key of order) {
        const section = document.querySelector('[data-provider="' + key + '"]');
        anchor.before(section);
    }
}

function setupCollapse(section, toggle, name) {
    function render(collapsed) {
        section.classList.toggle('collapsed', collapsed);
        toggle.textContent = collapsed ? '+' : '−';
        toggle.setAttribute('aria-expanded', String(!collapsed));
        toggle.title = (collapsed ? 'Expand ' : 'Collapse ') + name;
        toggle.setAttribute('aria-label', toggle.title);
    }
    render(false);
    toggle.addEventListener('click', () => {
        render(!section.classList.contains('collapsed'));
        reapplyData();
    });
}

function setupProviderDrag() {
    let saving = false;
    for (const section of document.querySelectorAll('[data-provider]')) {
        const heading = section.querySelector('h2');
        const name = heading.textContent;
        heading.title = 'Drag to reorder';
        const summary = document.createElement('span');
        summary.className = 'quota-summary';
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'quota-toggle';
        heading.append(summary, toggle);
        setupCollapse(section, toggle, name);
        heading.addEventListener('pointerdown', event => {
            if (event.target === toggle || saving || !event.isPrimary || event.button !== 0) return;
            event.preventDefault();
            const start = event.clientY;
            const items = [...document.querySelectorAll('[data-provider]')];
            const from = items.indexOf(section);
            const bounds = items.map(item => item.getBoundingClientRect());
            let to = from;
            heading.setPointerCapture(event.pointerId);
            section.classList.add('moving');

            function move(e) {
                if (e.pointerId !== event.pointerId) return;
                const offset = e.clientY - start;
                section.style.transform = 'translateY(' + offset + 'px)';
                const center = bounds[from].top + bounds[from].height / 2 + offset;
                to = bounds.filter((box, i) => i !== from && center > box.top + box.height / 2).length;
                items.forEach((item, i) => {
                    if (i === from) return;
                    const shift = i >= to && i < from ? 1 : i <= to && i > from ? -1 : 0;
                    item.style.transform = 'translateY(' + shift * (bounds[from].height + 12) + 'px)';
                });
            }

            async function finish(e) {
                if (e.pointerId !== event.pointerId) return;
                heading.removeEventListener('pointermove', move);
                heading.removeEventListener('pointerup', finish);
                heading.removeEventListener('lostpointercapture', finish);
                section.classList.remove('moving');
                for (const item of items) item.style.transform = '';
                if (e.type !== 'pointerup' || from === to) return;
                const previous = providerOrder;
                const next = previous.slice();
                next.splice(to, 0, next.splice(from, 1)[0]);
                saving = true;
                arrangeProviders(next);
                reapplyData();
                try {
                    if (!await pywebview.api.set_provider_order(next)) throw new Error();
                } catch {
                    arrangeProviders(previous);
                    reapplyData();
                    els.statusText.textContent = 'Could not save service order';
                } finally {
                    saving = false;
                }
            }
            heading.addEventListener('pointermove', move);
            heading.addEventListener('pointerup', finish);
            heading.addEventListener('lostpointercapture', finish);
        });
    }
}

/**
 * Set CSS custom properties for theme colors and inject translation strings.
 *
 * Called by Python on each opening.  Translations are set as
 * textContent on heading elements so the HTML file stays language-neutral.
 *
 * @param {object} config - { colors, t (translations), app_version, data (initial snapshot), opening_id }
 * @param {number} config.opening_id - Identifies this opening in resize reports.
 */
function init(config) {
    openingId = config.opening_id;
    arrangeProviders(config.provider_order || providerOrder);
    if (els) {
        popupPinned = false;
        renderPin();
        updateData(config.data);
        return;
    }
    const s = document.documentElement.style;
    for (const [key, value] of Object.entries(config.colors)) {
        s.setProperty(`--${key.replaceAll('_', '-')}`, value);
    }

    translations = config.t;
    compactHide = config.compact_hide || [];
    document.getElementById('headingExtraUsage').textContent = 'Claude · Extra usage';
    document.getElementById('closeBtn').addEventListener('click', () => pywebview.api.close());
    setupRefreshButton();
    setupLogButton();
    setupPinButton();
    setupPinnedDrag();
    setupProviderDrag();

    els = {
        ...Object.fromEntries(['usageBars', 'resets', 'codexBars', 'claudeMessage', 'codexMessage', 'geminiBars', 'geminiMessage', 'otherBars', 'otherSection']
            .map(id => [id, document.getElementById(id)])),
        usageSection: document.getElementById('usageSection'),
        extraSection: document.getElementById('extraSection'),
        extraSpent: document.getElementById('extraSpent'),
        extraPct: document.getElementById('extraPct'),
        extraBarContainer: document.getElementById('extraBarContainer'),
        extraFill: document.getElementById('extraFill'),
        extraBalance: document.getElementById('extraBalance'),
        statusSection: document.getElementById('statusSection'),
        statusText: document.getElementById('statusText'),
    };

    setupCollapse(els.resets, document.querySelector('#resetHeading .quota-toggle'), 'resets');
    setupCollapse(els.statusSection, document.querySelector('#statusSection .quota-toggle'), 'refresh details');
    updateData(config.data);
}

function setupRefreshButton() {
    const refreshBtn = document.getElementById('refreshBtn');
    refreshBtn.setAttribute('aria-label', translations.refresh);

    refreshBtn.addEventListener('click', async () => {
        if (refreshBtn.disabled) {
            return;
        }

        refreshPending = true;
        renderRefreshButton();
        try {
            await pywebview.api.refresh();
        } catch (_error) {
            // The existing snapshot stays visible when a manual refresh fails.
        } finally {
            refreshPending = false;
            renderRefreshButton();
        }
    });
    renderRefreshButton();
}

/** Reading new session files can take a few seconds, so the button waits visibly. */
function setupLogButton() {
    const logBtn = document.getElementById('logBtn');
    const title = logBtn.title;
    logBtn.addEventListener('click', async () => {
        logBtn.disabled = true;
        logBtn.textContent = 'Log…';
        let opened = false;
        try {
            opened = await pywebview.api.open_log();
        } catch (_error) {
            // Reported through the title below.
        }
        logBtn.disabled = false;
        logBtn.textContent = opened ? 'Log' : 'Log !';
        logBtn.title = opened ? title : 'Could not open the usage log. Click to try again.';
    });
}

/** Return the localized reason a manual refresh must wait. */
function refreshWaitText() {
    const seconds = Math.ceil((statusState.manualRefreshRetryAt || 0) - Date.now() / 1000);
    if (seconds <= 0) {
        return '';
    }
    const messages = {
        reset: translations.refresh_deferred_reset,
        cooldown: translations.refresh_cooldown,
        backoff: translations.refresh_backoff,
    };
    const message = messages[statusState.manualRefreshReason];
    return message ? message.replace('{duration}', formatCountdown(seconds)) : '';
}

/** Keep popup and tray refresh state consistent with the latest snapshot. */
function renderRefreshButton() {
    const refreshBtn = document.getElementById('refreshBtn');
    if (!refreshBtn) {
        return;
    }
    const loading = refreshPending || !!statusState.refreshing;
    const waiting = (statusState.manualRefreshRetryAt || 0) > Date.now() / 1000;
    refreshBtn.disabled = loading || waiting;
    refreshBtn.classList.toggle('refreshing', loading);
    document.getElementById('refreshControl').title = refreshWaitText() || (loading ? translations.status_refreshing : translations.refresh);
}

function setupPinButton() {
    const pinBtn = document.getElementById('pinBtn');

    function render() {
        document.body.classList.toggle('pinned', popupPinned);
        pinBtn.classList.toggle('pinned', popupPinned);
        pinBtn.setAttribute('aria-pressed', popupPinned ? 'true' : 'false');
        pinBtn.setAttribute('aria-label', popupPinned ? translations.unpin_popup : translations.pin_popup);
        pinBtn.title = popupPinned ? translations.unpin_popup : translations.pin_popup;
    }

    pinBtn.addEventListener('click', () => {
        const nextPinned = !popupPinned;
        popupPinned = nextPinned;
        render();
        reapplyData();
        pywebview.api.set_pinned(nextPinned).then((applied) => {
            popupPinned = !!applied;
            render();
            reapplyData();
        }).catch(() => {
            popupPinned = !nextPinned;
            render();
            reapplyData();
        });
    });

    renderPin = render;
    render();
}

/**
 * Return true if a section or usage bar is hidden by the pinned compact view.
 *
 * Hiding only applies while the popup is pinned; unpinned it always shows
 * everything.  `key` is a section key (account, extra_usage, claude_code,
 * status) or a usage field name (e.g. seven_day_opus).
 */
function compactHidden(key) {
    return popupPinned && compactHide.includes(key);
}

// Re-render the last snapshot so compact hiding takes effect on pin toggle.
function reapplyData() {
    if (lastData) {
        updateData(lastData);
    }
}

function setupPinnedDrag() {
    const header = document.querySelector('header');
    let dragging = false;

    function setDragging(active) {
        dragging = active;
        header.classList.toggle('dragging', active);
    }

    header.addEventListener('mousedown', (event) => {
        if (!popupPinned || event.button !== 0 || event.target.closest('button')) {
            return;
        }
        event.preventDefault();
        setDragging(true);
        pywebview.api.begin_drag().then((started) => {
            setDragging(!!started);
        }).catch(() => {
            setDragging(false);
        });
    });

    document.addEventListener('mousemove', (event) => {
        if (!dragging) {
            return;
        }
        // No button held (e.g. released outside the window): stop dragging.
        if (event.buttons === 0) {
            setDragging(false);
            pywebview.api.end_drag();
            return;
        }
        pywebview.api.drag().catch(() => {});
    });

    document.addEventListener('mouseup', () => {
        if (!dragging) {
            return;
        }
        setDragging(false);
        pywebview.api.end_drag();
    });
}

/**
 * Update all popup sections with fresh data from Python.
 *
 * @param {object} data - Pre-formatted snapshot from _snapshot_to_dict().
 */
function updateData(data) {
    lastData = data;

    const claude = (data.usage || []).filter(entry => !compactHidden(entry.key));
    const codex = data.codex?.bars || [];
    const resets = els.resets;
    const grid = document.getElementById('resetGrid');
    grid.replaceChildren();
    const labels = {five_hour: '5 hours', seven_day: '1 week'};
    const clock = new Intl.DateTimeFormat('en-GB', {hour:'2-digit', minute:'2-digit'});
    const day = new Intl.DateTimeFormat('en-GB', {weekday:'short', hour:'2-digit', minute:'2-digit'});
    const rows = [];
    const services = {
        claude: ['usageBars', 'Claude', claude, 'claudeMessage'],
        codex: ['codexBars', 'Codex', codex, 'codexMessage'],
        gemini: ['geminiBars', 'Gemini', data.gemini?.bars || [], 'geminiMessage'],
    };
    for (const key of providerOrder) {
        const [id, name, bars, message] = services[key];
        const periods = Object.keys(labels).map(key => bars.find(bar => bar.key === key));
        const entries = periods.filter(Boolean).map(entry => ({
            ...entry, label: labels[entry.key], reset_text: '', chart: null,
        }));
        updateUsageBars(entries, els[id]);
        const section = els[id].closest('[data-provider]');
        section.querySelector('.quota-summary').textContent = entries.map(entry =>
            (entry.key === 'five_hour' ? '5h ' : '1w ') + entry.pct_text
        ).join('  ·  ') || '—';
        els[message].textContent = entries.length ? '' :
            (name === 'Claude' ? data.status?.text : data[name.toLowerCase()]?.message) || 'No data';
        if (section.classList.contains('collapsed')) continue;
        const times = periods.map((entry, i) => {
            const date = new Date(entry?.reset_at || '');
            return Number.isNaN(date.getTime()) ? '—' : (i ? day : clock).format(date);
        });
        if (times.some(value => value !== '—')) rows.push([name, ...times]);
    }
    resets.classList.toggle('visible', !!rows.length);
    if (rows.length) {
        for (const row of rows) {
            for (const value of row) {
                const cell = document.createElement('span');
                cell.textContent = value;
                grid.append(cell);
            }
        }
    }
    const other = claude.filter(entry => !Object.hasOwn(labels, entry.key));
    updateUsageBars(other, els.otherBars);
    const claudeExpanded = !els.usageSection.classList.contains('collapsed');
    els.otherSection.classList.toggle('visible', claudeExpanded && !!other.length);

    const hasExtra = !!data.extra;
    const extraVisible = claudeExpanded && hasExtra && !compactHidden('extra_usage');
    els.extraSection.classList.toggle('visible', extraVisible);
    if (hasExtra) {
        els.extraSpent.textContent = data.extra.spent_text;
        els.extraPct.style.display = data.extra.has_limit ? '' : 'none';
        els.extraPct.textContent = data.extra.pct_text;
        els.extraBarContainer.style.display = data.extra.has_limit ? '' : 'none';
        els.extraFill.style.width = `${data.extra.fill_pct * 100}%`;
        els.extraBalance.textContent = data.extra.balance_text || '';
        els.extraBalance.style.display = data.extra.balance_text ? '' : 'none';
    }

    updateStatus(data.status);
    const footer = els.statusSection;
    const compact = rows.length && footer.classList.contains('collapsed') && resets.classList.contains('collapsed');
    const parent = compact ? document.getElementById('resetHeading') : document.body;
    if (footer.parentNode !== parent) parent.append(footer);
}

/**
 * Update the status footer with live timer data or static text.
 *
 * A 1-second interval updates the last-success counter and the refresh
 * tooltip when their timestamps are available.
 */
function updateStatus(status) {
    if (textTimerId) {
        clearInterval(textTimerId);
        textTimerId = null;
    }

    if (!status) {
        statusState = {};
        renderRefreshButton();
        els.statusSection.classList.remove('visible');
        return;
    }

    // Keep the live timer running even when the footer is hidden in compact
    // view, so the stale-dimming of the usage bars still updates.
    els.statusSection.classList.add('visible');

    statusState = {
        lastSuccessTime: status.last_success_time,
        nextPollTime: status.next_poll_time,
        refreshing: status.refreshing,
        error: status.error,
        text: status.text,
        isError: status.is_error,
        manualRefreshReason: status.manual_refresh_reason,
        manualRefreshRetryAt: status.manual_refresh_retry_at,
    };
    els.statusSection.classList.toggle('error', !!(status.error || status.is_error));
    tickStatusText();
    if (status.last_success_time || lastData?.codex?.updated || lastData?.gemini?.updated || status.manual_refresh_retry_at) {
        textTimerId = setInterval(tickStatusText, 1000);
    }
}

/**
 * Build and display the status text from current state.
 *
 * < 60s:  "Updated Xs ago"
 * >= 60s: "Updated Xm ago · Next update in Ym"
 * + refreshing or error appended with · separator
 */
function tickStatusText() {
    renderRefreshButton();
    if (!lastData?.codex) {
        els.statusText.textContent = statusState.lastSuccessTime
            ? formatDuration(Math.floor(Date.now() / 1000 - statusState.lastSuccessTime)) : statusState.text || '';
        els.statusText.title = statusState.isError ? els.statusText.textContent : '';
        return;
    }
    const now = Date.now() / 1000;
    const stale = !!statusState.nextPollTime && now > statusState.nextPollTime + 30;
    els.usageSection.classList.toggle('stale', stale);
    els.extraSection.classList.toggle('stale', stale);
    const age = stamp => {
        if (!stamp) return '—';
        const seconds = Math.max(0, Math.floor(now - stamp));
        if (seconds < 60) return seconds + 's';
        if (seconds < 3600) return Math.floor(seconds / 60) + 'm';
        return Math.floor(seconds / 3600) + 'h';
    };
    const claude = statusState.refreshing ? '…' : age(statusState.lastSuccessTime);
    const codex = age(lastData?.codex?.updated);
    els.statusText.textContent = 'Claude ' + claude + ' · Codex ' + codex + ' · Gemini ' + age(lastData.gemini?.updated);
    els.statusText.title = statusState.error || statusState.text || '';
}

/**
 * Format seconds into a localized "Updated Xs ago" / "Updated Xm ago" string.
 */
function formatDuration(totalSeconds) {
    if (totalSeconds < 60) {
        return translations.status_updated_s.replace('{s}', totalSeconds);
    }

    const totalMin = Math.floor(totalSeconds / 60);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;

    let duration;
    if (hours > 0) {
        duration = translations.duration_hm.replace('{h}', hours).replace('{m}', mins);
    } else {
        duration = translations.duration_m.replace('{m}', totalMin);
    }
    return translations.status_updated.replace('{duration}', duration);
}

/**
 * Format a countdown in seconds into a localized duration string.
 */
function formatCountdown(totalSeconds) {
    if (totalSeconds < 60) {
        return translations.duration_s.replace('{s}', totalSeconds);
    }

    const totalMin = Math.ceil(totalSeconds / 60);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;

    if (hours > 0) {
        return translations.duration_hm.replace('{h}', hours).replace('{m}', mins);
    }
    return translations.duration_m.replace('{m}', totalMin);
}

function updateUsageBars(entries, target = els.usageBars) {
    // Rebuild whenever the field set changes, not only the count - after an
    // account switch the same number of bars can carry different quotas, and
    // an in-place update would show the new values under the old labels.
    const bars = target.children;
    const sameFields = entries.length === bars.length
        && entries.every((entry, i) => bars[i].dataset.key === entry.key && bars[i].classList.contains('chart-entry') === !!entry.chart);

    if (!sameFields) {
        target.replaceChildren(...entries.map((entry) => (entry.chart ? createChartElement(entry) : createBarElement(entry))));
    } else {
        for (let i = 0; i < entries.length; i++) {
            if (entries[i].chart) {
                updateChartElement(target.children[i], entries[i]);
            } else {
                updateBarElement(target.children[i], entries[i]);
            }
        }
    }
}

function createEntryHeader(entry) {
    const header = document.createElement('div');
    header.className = 'bar-header';
    const label = document.createElement('span');
    label.textContent = entry.label;
    const pct = document.createElement('span');
    pct.className = 'bar-pct';
    pct.textContent = entry.pct_text;
    header.append(label, pct);

    return header;
}

function createBarElement(entry) {
    const div = document.createElement('div');
    div.className = 'usage-entry';
    div.dataset.key = entry.key;

    const header = createEntryHeader(entry);

    const container = document.createElement('div');
    container.className = 'bar-container';
    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.classList.toggle('warn', entry.warn);
    fill.style.width = String(entry.fill_pct * 100) + '%';
    container.appendChild(fill);

    for (const pos of entry.dividers) {
        const d = document.createElement('div');
        d.className = 'bar-divider';
        d.style.left = `calc(${pos * 100}% - 1px)`;
        container.appendChild(d);
    }

    if (entry.marker_rel !== null) {
        const marker = document.createElement('div');
        marker.className = 'bar-marker';
        marker.style.left = `calc(${entry.marker_rel * 100}% - 1px)`;
        container.appendChild(marker);
    }

    div.append(header, container);

    if (entry.reset_text) {
        const reset = document.createElement('div');
        reset.className = 'reset-text';
        reset.textContent = entry.reset_text;
        div.appendChild(reset);
    }

    return div;
}

function updateBarElement(div, entry) {
    div.querySelector('.bar-pct').textContent = entry.pct_text;

    const fill = div.querySelector('.bar-fill');
    fill.style.width = `${entry.fill_pct * 100}%`;
    fill.classList.toggle('warn', entry.warn);

    const container = div.querySelector('.bar-container');
    let marker = container.querySelector('.bar-marker');
    if (entry.marker_rel !== null) {
        if (!marker) {
            marker = document.createElement('div');
            marker.className = 'bar-marker';
            container.appendChild(marker);
        }
        marker.style.left = `calc(${entry.marker_rel * 100}% - 1px)`;
    } else if (marker) {
        marker.remove();
    }

    for (const d of container.querySelectorAll('.bar-divider')) d.remove();
    for (const pos of entry.dividers) {
        const d = document.createElement('div');
        d.className = 'bar-divider';
        d.style.left = `calc(${pos * 100}% - 1px)`;
        container.appendChild(d);
    }

    let resetEl = div.querySelector('.reset-text');
    if (entry.reset_text) {
        if (!resetEl) {
            resetEl = document.createElement('div');
            resetEl.className = 'reset-text';
            div.appendChild(resetEl);
        }
        resetEl.textContent = entry.reset_text;
    } else if (resetEl) {
        resetEl.remove();
    }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement(tag, attributes) {
    const element = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) {
        element.setAttribute(name, value);
    }
    return element;
}

/**
 * Create a usage entry that shows a forecast chart in place of the bar.
 *
 * @param {object} entry - Usage entry whose `chart` is the payload from forecast.usage_forecast().
 */
function createChartElement(entry) {
    const div = document.createElement('div');
    div.className = 'usage-entry chart-entry';
    div.dataset.key = entry.key;

    const chart = svgElement('svg', { class: 'forecast-chart', 'aria-hidden': 'true' });
    const footer = document.createElement('div');
    footer.className = 'chart-footer';
    const reset = document.createElement('span');
    reset.className = 'reset-text';
    const summary = document.createElement('span');
    summary.className = 'forecast-summary';
    footer.append(reset, summary);
    div.append(createEntryHeader(entry), chart, footer);

    // The chart is drawn in CSS pixels, so redraw it whenever its width settles or changes.
    new ResizeObserver(() => drawChart(chart, div.chartData)).observe(chart);

    updateChartElement(div, entry);

    return div;
}

function updateChartElement(div, entry) {
    div.chartData = entry.chart;
    div.querySelector('.bar-pct').textContent = entry.pct_text;
    div.querySelector('.reset-text').textContent = entry.reset_text;
    div.querySelector('.forecast-summary').textContent = entry.chart.summary;
    drawChart(div.querySelector('.forecast-chart'), entry.chart);
}

/**
 * Draw the forecast chart: x is the wall-clock share of the quota window,
 * y the utilization.  The line is measured from the first reading this
 * session saw (dotted before it, where only the 0% window start is known);
 * the dashed line projects the current pace to the reset or to 100%.
 *
 * @param {SVGElement} svg - Chart element to draw into.
 * @param {object} forecast - Payload from forecast.usage_forecast().
 */
function drawChart(svg, forecast) {
    const width = svg.clientWidth || 308;
    const height = svg.clientHeight || 80;
    const left = 30;
    const top = 4;
    const bottom = height - 16;
    const plotWidth = width - left;
    const plotHeight = bottom - top;
    const px = (x) => left + x * plotWidth;
    const py = (y) => bottom - (y / 100) * plotHeight;
    const path = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${px(x).toFixed(1)},${py(y).toFixed(1)}`).join(' ');

    const children = [];
    children.push(svgElement('rect', {
        class: forecast.runs_out ? 'ahead warn' : 'ahead',
        x: px(forecast.now_x), y: top, width: Math.max(0, plotWidth * (1 - forecast.now_x)), height: plotHeight,
    }));

    for (const pct of [0, 50]) {
        children.push(svgElement('line', { class: 'grid', x1: left, x2: width, y1: py(pct), y2: py(pct) }));
    }
    children.push(svgElement('line', { class: 'limit', x1: left, x2: width, y1: py(100), y2: py(100) }));
    for (const pct of [0, 50, 100]) {
        const label = svgElement('text', { class: 'axis-text', x: left - 5, y: py(pct) + 3.5, 'text-anchor': 'end' });
        label.textContent = `${pct}%`;
        children.push(label);
    }

    const nowX = px(forecast.now_x);
    const dayWidth = forecast.ticks.length > 1 ? (forecast.ticks[1].x - forecast.ticks[0].x) * plotWidth : 0;
    for (const tick of forecast.ticks) {
        const x = px(tick.x);
        children.push(svgElement('line', { class: 'grid', x1: x, x2: x, y1: top, y2: bottom }));
        // Centre each day label in its day, and keep clear of the "Now" label.
        const labelX = x + dayWidth / 2;
        if (tick.label && Math.abs(labelX - nowX) > 26 && labelX < width - 8) {
            const label = svgElement('text', { class: 'axis-text', x: labelX, y: height - 3, 'text-anchor': 'middle' });
            label.textContent = tick.label;
            children.push(label);
        }
    }

    children.push(svgElement('line', { class: 'now', x1: nowX, x2: nowX, y1: top, y2: bottom }));
    const nowLabel = svgElement('text', { class: 'axis-text', x: nowX, y: height - 3, 'text-anchor': 'middle' });
    nowLabel.textContent = translations.forecast_now;
    children.push(nowLabel);

    const firstMeasured = forecast.actual.findIndex(([x]) => x >= forecast.measured_from);
    children.push(svgElement('path', { class: 'assumed', d: path(forecast.actual.slice(0, firstMeasured + 1)) }));
    if (forecast.actual.length - firstMeasured > 1) {
        children.push(svgElement('path', { class: 'actual', d: path(forecast.actual.slice(firstMeasured)) }));
    }

    if (forecast.projection.length) {
        const warnClass = forecast.runs_out ? ' warn' : '';
        children.push(svgElement('path', { class: `projection${warnClass}`, d: path(forecast.projection) }));
        const [endX, endY] = forecast.projection[forecast.projection.length - 1];
        children.push(svgElement('circle', { class: `end-dot${warnClass}`, cx: px(endX), cy: py(endY), r: 3 }));
    }

    svg.replaceChildren(...children);
}

// Report content height changes to the host (pywebview or dev.html iframe parent).
new ResizeObserver(() => {
    const height = document.body.scrollHeight;
    if (window.pywebview?.api?.report_height) {
        pywebview.api.report_height(height, openingId);
    }
}).observe(document.body);
