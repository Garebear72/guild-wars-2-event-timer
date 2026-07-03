const WIKI_DATA_URL = "https://wiki.guildwars2.com/api.php?action=query&format=json&origin=*&titles=Widget:Event_timer/data.json&prop=revisions&rvprop=content&rvslots=main";
const WIKI_PAGE_BASE = "https://wiki.guildwars2.com/wiki/";
const REMINDER_MINUTES = [10, 5, 1];
const REMINDER_CHECK_GRACE_MS = 70 * 1000;
const ACTIVE_LOOKBACK_MINUTES = 30;
const ACTIVE_MIN_WIDTH_PERCENT = 8;
const JOIN_BEFORE_MINUTES = 10;
const JOIN_AFTER_MINUTES = 2;

const fallbackData = {
  events: {
    "core-wb": {
      category: "Core Tyria",
      name: "World bosses",
      link: "World boss",
      segments: {
        1: { name: "Admiral Taidha Covington", link: "Kill Admiral Taidha Covington", chatlink: "[&BKgBAAA=]", bg: [215, 100, 100] },
        2: { name: "Svanir Shaman Chief", link: "Kill the Svanir shaman chief to break his control over the ice elemental", chatlink: "[&BMIDAAA=]", bg: [236, 128, 128] },
        3: { name: "Megadestroyer", link: "Kill the megadestroyer before it blows everyone up", chatlink: "[&BM0CAAA=]", bg: [215, 100, 100] },
        4: { name: "Fire Elemental", link: "Destroy the fire elemental created from chaotic energy fusing with the C.L.E.A.N. 5000's energy core", chatlink: "[&BEcAAAA=]", bg: [236, 128, 128] },
        5: { name: "The Shatterer", link: "Slay the Shatterer", chatlink: "[&BE4DAAA=]", bg: [215, 100, 100] },
        6: { name: "Great Jungle Wurm", link: "Defeat the great jungle wurm", chatlink: "[&BEEFAAA=]", bg: [236, 128, 128] },
        7: { name: "Modniir Ulgoth", link: "Defeat Ulgoth the Modniir and his minions", chatlink: "[&BLAAAAA=]", bg: [215, 100, 100] },
        8: { name: "Shadow Behemoth", link: "Defeat the shadow behemoth", chatlink: "[&BPcAAAA=]", bg: [236, 128, 128] },
        9: { name: "Claw of Jormag", link: "Defeat the Claw of Jormag", chatlink: "[&BHoCAAA=]", bg: [215, 100, 100] },
        10: { name: "Golem Mark II", link: "Defeat the Inquest's golem Mark II", chatlink: "[&BNQCAAA=]", bg: [215, 100, 100] }
      },
      sequences: { partial: [], pattern: [1,2,3,4,5,6,7,8,10,2,9,4,1,6,3,8,5,2,7,4,10,6,9,8].map((r) => ({ r, d: 15 })) }
    },
    "hot-ab": {
      category: "Heart of Thorns",
      name: "Auric Basin",
      segments: {
        1: { name: "Pylons", link: "Defending Tarir", chatlink: "[&BN0HAAA=]", bg: [231, 251, 132] },
        2: { name: "Challenges", link: "Battle in Tarir", chatlink: "[&BGwIAAA=]", bg: [211, 234, 98] },
        3: { name: "Octovine", link: "Battle in Tarir", chatlink: "[&BAIIAAA=]", bg: [190, 215, 66] },
        4: { name: "Reset", link: "A Moment's Rest", bg: [211, 234, 98] }
      },
      sequences: { partial: [{ r: 1, d: 45 }, { r: 2, d: 15 }, { r: 3, d: 20 }, { r: 4, d: 10 }], pattern: [{ r: 1, d: 75 }, { r: 2, d: 15 }, { r: 3, d: 20 }, { r: 4, d: 10 }] }
    }
  }
};

const state = {
  data: null,
  rows: [],
  categories: [],
  reminders: normalizeReminderSettings(),
  notified: new Set(),
  openReminderKey: null,
  windowMinutes: Number(localStorage.getItem("gw2WindowMinutes") || 120),
  futureMinutes: 15,
  category: localStorage.getItem("gw2Category") || "All",
  search: localStorage.getItem("gw2Search") || "",
  activeOnly: localStorage.getItem("gw2ActiveOnly") === "true"
};

const els = {
  clockLine: document.querySelector("#clockLine"),
  notifyButton: document.querySelector("#notifyButton"),
  refreshButton: document.querySelector("#refreshButton"),
  categoryFilter: document.querySelector("#categoryFilter"),
  searchInput: document.querySelector("#searchInput"),
  windowSelect: document.querySelector("#windowSelect"),
  activeOnly: document.querySelector("#activeOnly"),
  nowLabel: document.querySelector("#nowLabel"),
  nextEventLabel: document.querySelector("#nextEventLabel"),
  dataStatus: document.querySelector("#dataStatus"),
  activeSummary: document.querySelector("#activeSummary"),
  eventBriefing: document.querySelector(".event-briefing"),
  activeNowList: document.querySelector("#activeNowList"),
  soonList: document.querySelector("#soonList"),
  reminderSummary: document.querySelector("#reminderSummary"),
  reminderHealth: document.querySelector("#reminderHealth"),
  markedList: document.querySelector("#markedList"),
  clearMarks: document.querySelector("#clearMarks"),
  timeHeader: document.querySelector("#timeHeader"),
  timerRows: document.querySelector("#timerRows"),
  toast: document.querySelector("#toast"),
  reminderPopover: document.querySelector("#reminderPopover")
};

let reminderAnchor = null;
let audioContext = null;
let bellAudio = null;
let bellDataUrl = null;
let reminderSetupStarted = false;

function rgb(bg, fallback = "rgb(238, 221, 221)") {
  if (!Array.isArray(bg)) return bg || fallback;
  if (Array.isArray(bg[0])) {
    const a = bg[0];
    const b = bg[1];
    return `linear-gradient(90deg, rgb(${a.join(",")}), rgb(${b.join(",")}))`;
  }
  return `rgb(${bg.join(",")})`;
}

function wikiLink(page) {
  return `${WIKI_PAGE_BASE}${encodeURIComponent(page || "Event_timers").replaceAll("%20", "_")}`;
}

function formatTime(date, withSeconds = false) {
  return new Intl.DateTimeFormat([], {
    hour: "numeric",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined
  }).format(date);
}

function formatMinutes(minutes) {
  if (minutes < 1) return "now";
  if (minutes === 1) return "1 min";
  return `${minutes} min`;
}

function eventTimeHint(item, now = new Date()) {
  if (item.start <= now && item.end > now) {
    return `Ends ${formatTime(item.end)} (${formatMinutes(Math.ceil((item.end - now) / 60000))})`;
  }
  return `Starts ${formatTime(item.start)} (${formatMinutes(Math.ceil((item.start - now) / 60000))})`;
}

function joinWindowHint(item, now = new Date()) {
  const minutesToStart = Math.ceil((item.start - now) / 60000);
  if (minutesToStart > 0) return `Starts ${formatTime(item.start)} (${formatMinutes(minutesToStart)})`;
  const minutesSinceStart = Math.floor((now - item.start) / 60000);
  if (minutesSinceStart <= 0) return `Starting now`;
  return `Started ${formatMinutes(minutesSinceStart)} ago`;
}

function minuteStart(date) {
  const copy = new Date(date);
  copy.setSeconds(0, 0);
  return copy;
}

function sequenceFor(row) {
  const partial = row.sequences?.partial || [];
  const pattern = row.sequences?.pattern || [];
  return pattern.length ? [...partial, ...pattern] : partial;
}

function buildOccurrences(row, startDate, endDate) {
  const sequence = sequenceFor(row);
  if (!sequence.length) return [];

  const cycleMinutes = sequence.reduce((sum, item) => sum + item.d, 0);
  const startMinutes = Math.floor(startDate.getTime() / 60000);
  const endMinutes = Math.ceil(endDate.getTime() / 60000);
  const cycleStart = Math.floor(startMinutes / cycleMinutes) * cycleMinutes - cycleMinutes;
  const occurrences = [];

  for (let base = cycleStart; base <= endMinutes + cycleMinutes; base += cycleMinutes) {
    let cursor = base;
    for (const item of sequence) {
      const segment = row.segments[String(item.r)];
      const itemStart = cursor;
      const itemEnd = cursor + item.d;
      if (itemEnd >= startMinutes && itemStart <= endMinutes && segment) {
        occurrences.push({
          row,
          segment,
          start: new Date(itemStart * 60000),
          end: new Date(itemEnd * 60000),
          duration: item.d,
          key: `${row.id}:${item.r}:${itemStart}`
        });
      }
      cursor = itemEnd;
    }
  }
  return occurrences;
}

function visibleRows() {
  const search = state.search.trim().toLowerCase();
  const now = new Date();
  const soonEnd = new Date(now.getTime() + 45 * 60000);
  return state.rows.filter((row) => {
    if (state.category !== "All" && row.category !== state.category) return false;
    if (search) {
      const haystack = [row.category, row.name, row.link, ...Object.values(row.segments).flatMap((seg) => [seg.name, seg.link, seg.chatlink])].join(" ").toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    if (state.activeOnly) {
      return buildOccurrences(row, now, soonEnd).some((item) => item.segment.name);
    }
    return true;
  });
}

function renderHeader(start, end) {
  const widthMinutes = (end - start) / 60000;
  const now = new Date();
  const nowPct = ((now - start) / (end - start)) * 100;
  const ticks = [];
  const first = minuteStart(start);
  first.setMinutes(Math.ceil(first.getMinutes() / 15) * 15);

  for (let tick = first; tick <= end; tick = new Date(tick.getTime() + 15 * 60000)) {
    const pct = ((tick - start) / (end - start)) * 100;
    ticks.push(`<div class="tick" style="left:${pct}%"><span>${formatTime(tick)}</span></div>`);
  }

  els.timeHeader.innerHTML = `
    <div></div>
    <div class="time-grid">
      ${ticks.join("")}
      <div class="now-line" style="left:${Math.max(0, Math.min(100, nowPct))}%"><span>${formatTime(now)} local</span></div>
    </div>
  `;
  els.nowLabel.textContent = `${formatTime(now, true)} (${Intl.DateTimeFormat().resolvedOptions().timeZone || "local"})`;
  els.clockLine.textContent = `Using your computer time: ${formatTime(now, true)} local`;
  return widthMinutes;
}

function segmentHtml(item, start, end) {
  const name = item.segment.name || "";
  if (!name) return "";
  const now = new Date();
  const active = item.start <= now && item.end > now;
  const originalLeft = Math.max(0, ((item.start - start) / (end - start)) * 100);
  const right = Math.min(100, ((item.end - start) / (end - start)) * 100);
  const left = active ? Math.max(0, Math.min(originalLeft, right - ACTIVE_MIN_WIDTH_PERCENT)) : originalLeft;
  const width = Math.max(0.6, right - left);
  const repeatKey = markKey(item.row, item.segment);
  const occurrenceKey = item.key;
  const marked = hasReminder(item);
  const link = wikiLink(item.segment.link || item.row.link || item.segment.name || item.row.name);
  const chat = item.segment.chatlink ? item.segment.chatlink.trim() : "";
  return `
    <div class="segment${active ? " active" : ""}${marked ? " reminded" : ""}" data-reminder-card="${escapeAttr(occurrenceKey)}" data-reminder-repeat-card="${escapeAttr(repeatKey)}" style="left:${left}%;width:${width}%;background:${rgb(item.segment.bg)}">
      ${name ? `<a class="event-name" href="${link}" target="_blank" rel="noreferrer">${name}</a>` : ""}
      <span class="event-time-hint">${eventTimeHint(item, now)}</span>
      ${name ? `<div class="event-meta">
        ${chat ? `<span class="chatlink">${chat}</span><button class="mini-button" type="button" data-copy="${escapeAttr(chat)}">Copy</button>` : ""}
        <button class="mini-button" type="button" data-reminder-occurrence="${escapeAttr(occurrenceKey)}" data-reminder-repeat="${escapeAttr(repeatKey)}" data-reminder-name="${escapeAttr(name)}">${marked ? "Marked" : "Remind"}</button>
      </div>` : ""}
    </div>
  `;
}

function escapeAttr(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function markKey(row, segment) {
  return `${row.id}::${segment.name}`;
}

function normalizeReminderSettings() {
  const emptySettings = { occurrences: {}, repeats: {} };
  try {
    const saved = JSON.parse(localStorage.getItem("gw2ReminderSettingsV2") || "{}");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      const settings = { occurrences: {}, repeats: {} };
      Object.entries(saved.occurrences || {}).forEach(([key, minutes]) => {
        const clean = cleanReminderMinutes(minutes);
        if (clean.length) settings.occurrences[key] = clean;
      });
      Object.entries(saved.repeats || {}).forEach(([key, minutes]) => {
        const clean = cleanReminderMinutes(minutes);
        if (clean.length) settings.repeats[key] = clean;
      });
      return settings;
    }
  } catch {
    localStorage.removeItem("gw2ReminderSettingsV2");
  }
  return emptySettings;
}

function cleanReminderMinutes(minutes) {
  if (!Array.isArray(minutes)) return [];
  return REMINDER_MINUTES.filter((minute) => minutes.includes(minute));
}

function occurrenceReminderMinutes(key) {
  return state.reminders.occurrences[key] || [];
}

function repeatReminderMinutes(key) {
  return state.reminders.repeats[key] || [];
}

function reminderMinutes(item) {
  const repeatKey = markKey(item.row, item.segment);
  return cleanReminderMinutes([...new Set([...occurrenceReminderMinutes(item.key), ...repeatReminderMinutes(repeatKey)])]);
}

function hasReminder(item) {
  return reminderMinutes(item).length > 0;
}

function setOccurrenceReminderMinutes(key, minutes) {
  const clean = cleanReminderMinutes(minutes);
  if (clean.length) state.reminders.occurrences[key] = clean;
  else delete state.reminders.occurrences[key];
  persistReminders();
}

function setRepeatReminderMinutes(key, minutes) {
  const clean = cleanReminderMinutes(minutes);
  if (clean.length) state.reminders.repeats[key] = clean;
  else delete state.reminders.repeats[key];
  persistReminders();
}

function toggleReminderMinute(key, minute) {
  const current = new Set(occurrenceReminderMinutes(key));
  if (current.has(minute)) current.delete(minute);
  else current.add(minute);
  setOccurrenceReminderMinutes(key, [...current]);
}

function renderReminderPopover(anchor) {
  const occurrenceKey = anchor.dataset.reminderOccurrence;
  const repeatKey = anchor.dataset.reminderRepeat;
  const name = anchor.dataset.reminderName || "Event";
  const selected = new Set(occurrenceReminderMinutes(occurrenceKey));
  const repeatSelected = repeatReminderMinutes(repeatKey).includes(5);
  state.openReminderKey = occurrenceKey;
  reminderAnchor = anchor;

  els.reminderPopover.innerHTML = `
    <div class="reminder-title">${name}</div>
    <div class="reminder-options" role="group" aria-label="Reminder times">
      ${REMINDER_MINUTES.slice().reverse().map((minute) => `
        <button class="reminder-option${selected.has(minute) ? " selected" : ""}" type="button" data-reminder-minute="${minute}">
          <span>${minute} minute${minute === 1 ? "" : "s"}</span>
          <span>${selected.has(minute) ? "On" : "Off"}</span>
        </button>
      `).join("")}
      <button class="reminder-option reminder-option-wide${repeatSelected ? " selected" : ""}" type="button" data-reminder-all-five>
        Mark this and future repeats for 5 minutes
      </button>
    </div>
  `;

  els.reminderPopover.hidden = false;
  positionReminderPopover(anchor);
}

function positionReminderPopover(anchor) {
  if (els.reminderPopover.hidden || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const popoverRect = els.reminderPopover.getBoundingClientRect();
  const gap = 8;
  const left = Math.min(window.innerWidth - popoverRect.width - gap, Math.max(gap, rect.left));
  const preferredTop = rect.bottom + popoverRect.height + gap > window.innerHeight
    ? Math.max(gap, rect.top - popoverRect.height - gap)
    : rect.bottom + gap;
  const top = Math.min(window.innerHeight - popoverRect.height - gap, Math.max(gap, preferredTop));
  els.reminderPopover.style.left = `${left}px`;
  els.reminderPopover.style.top = `${top}px`;
}

function hideReminderPopover() {
  state.openReminderKey = null;
  reminderAnchor = null;
  els.reminderPopover.hidden = true;
}

function reopenReminderPopover(occurrenceKey) {
  requestAnimationFrame(() => {
    const anchor = els.timerRows.querySelector(`[data-reminder-occurrence="${CSS.escape(occurrenceKey)}"]`);
    if (anchor) renderReminderPopover(anchor);
    else hideReminderPopover();
  });
}

function refreshReminderButtons(key) {
  const marked = occurrenceReminderMinutes(key).length > 0;
  els.timerRows.querySelectorAll(`[data-reminder-occurrence="${CSS.escape(key)}"]`).forEach((button) => {
    button.textContent = marked ? "Marked" : "Remind";
  });
  els.timerRows.querySelectorAll(`[data-reminder-card="${CSS.escape(key)}"]`).forEach((card) => {
    card.classList.toggle("reminded", marked);
  });
}

function renderRows() {
  const now = new Date();
  const currentMinute = minuteStart(now);
  const start = new Date(currentMinute.getTime() - ACTIVE_LOOKBACK_MINUTES * 60000);
  const end = new Date(currentMinute.getTime() + (state.windowMinutes + state.futureMinutes) * 60000);
  const nowPct = ((now - start) / (end - start)) * 100;
  renderHeader(start, end);

  const rows = visibleRows();
  const grouped = new Map();
  rows.forEach((row) => {
    if (!grouped.has(row.category)) grouped.set(row.category, []);
    grouped.get(row.category).push(row);
  });

  const html = [];
  for (const [category, categoryRows] of grouped) {
    html.push(`<div class="category-title">${category || "Other"}</div>`);
    for (const row of categoryRows) {
      const occurrences = buildOccurrences(row, start, end);
      html.push(`
        <div class="event-row">
          <div class="row-label">${row.name}</div>
          <div class="bar">
            ${occurrences.filter((item) => item.end > now).map((item) => segmentHtml(item, start, end)).join("")}
          </div>
        </div>
      `);
    }
  }

  els.timerRows.innerHTML = html.length
    ? `<div class="timeline-now-layer"><div></div><div class="timeline-now-track"><div class="timeline-now-line" style="left:${Math.max(0, Math.min(100, nowPct))}%"></div></div></div>${html.join("")}`
    : `<div class="empty-state">No events match the current filters.</div>`;
  requestAnimationFrame(fitRowsToContents);
  updateNextEvent();
  renderEventBriefing();
  renderMarked();
  checkReminders();
}

function fitRowsToContents() {
  const rows = Array.from(els.timerRows.querySelectorAll(".event-row"));
  rows.forEach((row) => {
    const bar = row.querySelector(".bar");
    const label = row.querySelector(".row-label");
    if (!bar) return;

    row.style.height = "";
    bar.style.height = "";

    const segments = Array.from(bar.querySelectorAll(".segment"));
    const tallestSegmentContent = segments.reduce((height, segment) => {
      const segmentRect = segment.getBoundingClientRect();
      const visibleChildren = Array.from(segment.children).filter((child) => getComputedStyle(child).display !== "none");
      const contentBottom = visibleChildren.reduce((bottom, child) => {
        const childRect = child.getBoundingClientRect();
        return Math.max(bottom, childRect.bottom - segmentRect.top);
      }, 0);
      const style = getComputedStyle(segment);
      const paddingBottom = parseFloat(style.paddingBottom) || 0;
      return Math.max(height, Math.ceil(contentBottom + paddingBottom + 8));
    }, 0);
    const labelHeight = label ? label.scrollHeight + 18 : 0;
    const nextHeight = Math.max(76, tallestSegmentContent, labelHeight);

    row.style.height = `${nextHeight}px`;
    bar.style.height = `${nextHeight}px`;
  });
}

function updateNextEvent() {
  const now = new Date();
  const end = new Date(now.getTime() + 8 * 60 * 60000);
  const next = state.rows
    .flatMap((row) => buildOccurrences(row, now, end))
    .filter((item) => item.segment.name && item.start >= now)
    .sort((a, b) => a.start - b.start)[0];

  els.nextEventLabel.textContent = next ? `${next.segment.name} at ${formatTime(next.start)}` : "None found soon";
}

function renderEventBriefing() {
  if (!state.rows.length) return;
  const now = new Date();
  const soonEnd = new Date(now.getTime() + 30 * 60000);
  const joinStart = new Date(now.getTime() - JOIN_AFTER_MINUTES * 60000);
  const joinEnd = new Date(now.getTime() + JOIN_BEFORE_MINUTES * 60000);
  const rows = visibleRows();
  const occurrences = rows
    .flatMap((row) => buildOccurrences(row, now, soonEnd))
    .filter((item) => item.segment.name && item.end > now);
  const joinable = rows
    .flatMap((row) => buildOccurrences(row, joinStart, joinEnd))
    .filter((item) => item.segment.name && item.start >= joinStart && item.start <= joinEnd)
    .sort((a, b) => Math.abs(a.start - now) - Math.abs(b.start - now))
    .slice(0, 5);
  const soon = occurrences
    .filter((item) => item.start > new Date(now.getTime() + JOIN_BEFORE_MINUTES * 60000))
    .sort((a, b) => a.start - b.start)
    .slice(0, 5);

  els.activeSummary.textContent = `${JOIN_BEFORE_MINUTES} before / ${JOIN_AFTER_MINUTES} after`;
  els.activeNowList.innerHTML = joinable.length
    ? joinable.map((item) => briefingItemHtml(item, "join")).join("")
    : `<div class="empty-state">Nothing is in the fresh-start window right now.</div>`;
  els.soonList.innerHTML = soon.length
    ? soon.map((item) => briefingItemHtml(item, "soon")).join("")
    : `<div class="empty-state">Nothing else starts in the next 30 minutes for these filters.</div>`;
  renderReminderHealth();
}

function briefingItemHtml(item, status) {
  const chat = item.segment.chatlink ? item.segment.chatlink.trim() : "";
  const repeatKey = markKey(item.row, item.segment);
  const marked = hasReminder(item);
  return `
    <div class="briefing-item ${status}">
      <div>
        <a href="${wikiLink(item.segment.link || item.row.link || item.segment.name)}" target="_blank" rel="noreferrer">${item.segment.name}</a>
        <span>${item.row.category} / ${item.row.name} - ${status === "join" ? joinWindowHint(item) : eventTimeHint(item)}</span>
      </div>
      <div class="briefing-actions">
        ${chat ? `<button class="mini-button" type="button" data-copy="${escapeAttr(chat)}">Copy</button>` : ""}
        <button class="mini-button" type="button" data-reminder-occurrence="${escapeAttr(item.key)}" data-reminder-repeat="${escapeAttr(repeatKey)}" data-reminder-name="${escapeAttr(item.segment.name)}">${marked ? "Marked" : "Remind"}</button>
      </div>
    </div>
  `;
}

function renderReminderHealth() {
  const reminderCount = state.rows
    .flatMap((row) => buildOccurrences(row, new Date(), new Date(Date.now() + 24 * 60 * 60000)))
    .filter((item) => item.segment.name && hasReminder(item) && item.start >= new Date())
    .length;
  const audioReady = audioContext?.state === "running" || !!bellAudio;
  const notificationState = "Notification" in window ? Notification.permission : "unsupported";
  els.reminderSummary.textContent = reminderCount ? `${reminderCount} queued` : "None set";
  updateReminderButton(audioReady, notificationState);
  const popupLabel = notificationState === "denied" ? "Blocked by browser" : notificationState;
  els.reminderHealth.innerHTML = `
    <div class="health-row"><span>Bell sound</span><strong>${audioReady ? "Ready" : "Click enable"}</strong></div>
    <div class="health-row"><span>Desktop popups</span><strong>${popupLabel}</strong></div>
    <div class="health-row"><span>Checks</span><strong>Every 15 sec</strong></div>
  `;
}

function updateReminderButton(audioReady = audioContext?.state === "running" || !!bellAudio, notificationState = "Notification" in window ? Notification.permission : "unsupported") {
  if (audioReady && notificationState === "granted") {
    els.notifyButton.textContent = "Reminders ready";
  } else if (audioReady) {
    els.notifyButton.textContent = "Sound ready";
  } else {
    els.notifyButton.textContent = "Enable reminders + sound";
  }
}

function renderMarked() {
  const now = new Date();
  const end = new Date(now.getTime() + 24 * 60 * 60000);
  const markedEvents = state.rows
    .flatMap((row) => buildOccurrences(row, now, end))
    .filter((item) => item.segment.name && hasReminder(item) && item.start >= now)
    .sort((a, b) => a.start - b.start)
    .slice(0, 12);

  if (!markedEvents.length) {
    els.markedList.innerHTML = `<div class="empty-state">Mark an event with Remind and choose whether you want 10, 5, or 1 minute alerts.</div>`;
    return;
  }

  els.markedList.innerHTML = markedEvents.map((item) => `
    <div class="marked-item">
      <div><strong>${item.segment.name}</strong><br><span>${item.row.category} / ${item.row.name} at ${formatTime(item.start)} - ${reminderMinutes(item).join(", ")} min</span></div>
      <button type="button" data-unmark-occurrence="${escapeAttr(item.key)}" data-unmark-repeat="${escapeAttr(markKey(item.row, item.segment))}">Unmark</button>
    </div>
  `).join("");
}

function checkReminders() {
  const now = new Date();
  const end = new Date(now.getTime() + 11 * 60000);
  const markedEvents = state.rows
    .flatMap((row) => buildOccurrences(row, now, end))
    .filter((item) => item.segment.name && hasReminder(item));

  markedEvents.forEach((item) => {
    const remainingMs = item.start - now;
    const minute = reminderMinutes(item).find((reminderMinute) => {
      const targetMs = reminderMinute * 60000;
      return remainingMs <= targetMs && remainingMs > targetMs - REMINDER_CHECK_GRACE_MS;
    });
    if (!minute) return;
    const noteKey = `${item.key}:${minute}`;
    if (state.notified.has(noteKey)) return;
    state.notified.add(noteKey);
    playBell();
    showToast(`${item.segment.name} starts in ${minute} minute${minute === 1 ? "" : "s"}.`);
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(`${item.segment.name} starts in ${minute} minute${minute === 1 ? "" : "s"}`, {
        body: `${item.row.category} / ${item.row.name}${item.segment.chatlink ? ` - ${item.segment.chatlink.trim()}` : ""}`
      });
    }
  });
}

function getAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioContext) audioContext = new AudioCtx();
  return audioContext;
}

async function unlockAudio() {
  const context = getAudioContext();
  if (context) {
    if (context.state === "suspended") await context.resume();
    if (context.state === "running") return true;
  }

  const audio = getBellAudio();
  if (!audio) return false;
  try {
    audio.muted = true;
    await audio.play();
    audio.pause();
    audio.currentTime = 0;
    audio.muted = false;
    return true;
  } catch {
    audio.muted = false;
    return false;
  }
}

async function prepareReminderAccess({ announce = false } = {}) {
  if (reminderSetupStarted && !announce) return;
  reminderSetupStarted = true;

  const audioReady = await unlockAudio();
  let notificationState = "unsupported";
  if ("Notification" in window) {
    notificationState = Notification.permission;
    if (notificationState === "default") {
      notificationState = await Notification.requestPermission();
    }
  }

  updateReminderButton(audioReady, notificationState);
  renderReminderHealth();

  if (!announce) return;
  if (audioReady && notificationState === "granted") showToast("Reminders are ready with sound and desktop popups.");
  else if (audioReady) showToast("Sound reminders are ready. Desktop popups were not enabled.");
  else if (notificationState === "granted") showToast("Desktop popups are ready. Sound may need another click.");
  else showToast("Reminders need browser permission or one more click.");
}

function playBell() {
  const context = getAudioContext();
  if (!context || context.state !== "running") {
    playBellFallback();
    return;
  }

  const now = context.currentTime;
  const master = context.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
  master.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
  master.connect(context.destination);

  [880, 1320].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, now + index * 0.04);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.82, now + 0.9);
    gain.gain.setValueAtTime(index === 0 ? 0.75 : 0.42, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(now + index * 0.04);
    oscillator.stop(now + 1.08);
  });
}

function getBellAudio() {
  if (!("Audio" in window)) return null;
  if (!bellAudio) {
    bellAudio = new Audio(getBellDataUrl());
    bellAudio.preload = "auto";
    bellAudio.volume = 0.75;
  }
  return bellAudio;
}

function playBellFallback() {
  const audio = getBellAudio();
  if (!audio) return;
  audio.pause();
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

function getBellDataUrl() {
  if (bellDataUrl) return bellDataUrl;

  const sampleRate = 16000;
  const duration = 0.85;
  const sampleCount = Math.floor(sampleRate * duration);
  const dataSize = sampleCount * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < sampleCount; i += 1) {
    const time = i / sampleRate;
    const envelope = Math.exp(-4.2 * time);
    const wave = Math.sin(2 * Math.PI * 880 * time) * 0.72 + Math.sin(2 * Math.PI * 1320 * time) * 0.28;
    const value = Math.max(-1, Math.min(1, wave * envelope * 0.65));
    view.setInt16(44 + i * 2, value * 32767, true);
  }

  let binary = "";
  const bytes = new Uint8Array(buffer);
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  bellDataUrl = `data:audio/wav;base64,${btoa(binary)}`;
  return bellDataUrl;
}

function writeString(view, offset, value) {
  for (let i = 0; i < value.length; i += 1) {
    view.setUint8(offset + i, value.charCodeAt(i));
  }
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("show");
  window.setTimeout(() => els.toast.classList.remove("show"), 1800);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${text}`);
  } catch {
    const box = document.createElement("textarea");
    box.value = text;
    document.body.appendChild(box);
    box.select();
    document.execCommand("copy");
    box.remove();
    showToast(`Copied ${text}`);
  }
}

async function loadData() {
  els.dataStatus.textContent = "Loading wiki timer data";
  try {
    const response = await fetch(`${WIKI_DATA_URL}&cacheBust=${Date.now()}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const page = Object.values(payload.query.pages)[0];
    const content = page.revisions[0].slots.main["*"];
    state.data = JSON.parse(content);
    els.dataStatus.textContent = "Live wiki data";
  } catch (error) {
    state.data = fallbackData;
    els.dataStatus.textContent = "Offline fallback";
    showToast("Could not reach the wiki, using the built-in fallback.");
  }

  state.rows = Object.entries(state.data.events)
    .filter(([id]) => id !== "t" && !id.endsWith("-dn"))
    .map(([id, row]) => ({ id, ...row }))
    .filter((row) => row.category && row.name);
  state.categories = ["All", ...new Set(state.rows.map((row) => row.category))];
  renderFilters();
  renderRows();
}

function renderFilters() {
  const selected = state.category;
  els.categoryFilter.innerHTML = state.categories.map((category) => `<option ${category === selected ? "selected" : ""}>${category}</option>`).join("");
  if (!state.categories.includes(state.category)) {
    state.category = "All";
    els.categoryFilter.value = "All";
  }
  els.searchInput.value = state.search;
  els.windowSelect.value = String(state.windowMinutes);
  els.activeOnly.checked = state.activeOnly;
}

function persistReminders() {
  localStorage.setItem("gw2ReminderSettingsV2", JSON.stringify(state.reminders));
}

function persistViewSettings() {
  localStorage.setItem("gw2Category", state.category);
  localStorage.setItem("gw2Search", state.search);
  localStorage.setItem("gw2WindowMinutes", String(state.windowMinutes));
  localStorage.setItem("gw2ActiveOnly", String(state.activeOnly));
}

els.timerRows.addEventListener("click", (event) => {
  const copy = event.target.closest("[data-copy]");
  const reminder = event.target.closest("[data-reminder-occurrence]");
  if (copy) {
    hideReminderPopover();
    copyText(copy.dataset.copy);
  }
  if (reminder) {
    event.stopPropagation();
    prepareReminderAccess();
    renderReminderPopover(reminder);
  }
});

els.eventBriefing.addEventListener("click", (event) => {
  const copy = event.target.closest("[data-copy]");
  const reminder = event.target.closest("[data-reminder-occurrence]");
  if (copy) {
    hideReminderPopover();
    copyText(copy.dataset.copy);
  }
  if (reminder) {
    event.stopPropagation();
    prepareReminderAccess();
    renderReminderPopover(reminder);
  }
});

els.reminderPopover.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!state.openReminderKey) return;

  const minuteButton = event.target.closest("[data-reminder-minute]");
  const allFiveButton = event.target.closest("[data-reminder-all-five]");
  if (minuteButton) {
    const occurrenceKey = state.openReminderKey;
    toggleReminderMinute(state.openReminderKey, Number(minuteButton.dataset.reminderMinute));
    renderRows();
    reopenReminderPopover(occurrenceKey);
  }
  if (allFiveButton) {
    const occurrenceKey = state.openReminderKey;
    setRepeatReminderMinutes(reminderAnchor.dataset.reminderRepeat, [5]);
    renderRows();
    reopenReminderPopover(occurrenceKey);
    showToast("Future repeats will remind you 5 minutes before they start.");
  }
});

els.markedList.addEventListener("click", (event) => {
  const unmark = event.target.closest("[data-unmark-occurrence]");
  if (!unmark) return;
  setOccurrenceReminderMinutes(unmark.dataset.unmarkOccurrence, []);
  setRepeatReminderMinutes(unmark.dataset.unmarkRepeat, []);
  renderRows();
});

els.notifyButton.addEventListener("click", () => prepareReminderAccess({ announce: true }));

els.refreshButton.addEventListener("click", loadData);
els.categoryFilter.addEventListener("change", () => {
  state.category = els.categoryFilter.value;
  persistViewSettings();
  renderRows();
});
els.searchInput.addEventListener("input", () => {
  state.search = els.searchInput.value;
  persistViewSettings();
  renderRows();
});
els.windowSelect.addEventListener("change", () => {
  state.windowMinutes = Number(els.windowSelect.value);
  persistViewSettings();
  renderRows();
});
els.activeOnly.addEventListener("change", () => {
  state.activeOnly = els.activeOnly.checked;
  persistViewSettings();
  renderRows();
});
els.clearMarks.addEventListener("click", () => {
  state.reminders = { occurrences: {}, repeats: {} };
  persistReminders();
  hideReminderPopover();
  renderRows();
});
document.addEventListener("click", hideReminderPopover);
window.addEventListener("resize", () => {
  requestAnimationFrame(fitRowsToContents);
  positionReminderPopover(reminderAnchor);
});
window.addEventListener("scroll", () => positionReminderPopover(reminderAnchor), true);
window.addEventListener("pointerdown", () => prepareReminderAccess(), { once: true, capture: true });
window.addEventListener("keydown", () => prepareReminderAccess(), { once: true, capture: true });

loadData();
window.setInterval(renderRows, 60 * 1000);
window.setInterval(checkReminders, 15 * 1000);
