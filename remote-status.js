const base = new URL(".", import.meta.url);
const storageName = "de2-reading-key:" + base.pathname;
const encoder = new TextEncoder();
const number = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 1});
const clock = new Intl.DateTimeFormat("ko-KR", {
  dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Seoul",
});

function decode64(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]+$/.test(text)) throw new Error("base64");
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
}

function isKey(text) {
  return typeof text === "string" && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(text);
}

function kib(value) {
  if (!Number.isFinite(value) || value < 0) return "확인 불가";
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
  return number.format(value) + " " + units[index];
}

function uptime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "확인 불가";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return Math.floor(seconds) + "초";
  if (minutes < 60) return minutes + "분";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "시간 " + minutes % 60 + "분";
  return Math.floor(hours / 24) + "일 " + hours % 24 + "시간";
}

class PairingError extends Error {}

async function openEnvelope(data, visibility, key) {
  if (data?.schema !== "de2-feed/v1" || data.visibility !== visibility) throw new Error("feed");
  let reading;
  if (visibility === "private") {
    const iv = decode64(data.iv);
    const ciphertext = decode64(data.ciphertext);
    if (iv.length !== 12 || ciphertext.length < 16) throw new Error("envelope");
    const secret = await crypto.subtle.importKey("raw", decode64(key), "AES-GCM", false, ["decrypt"]);
    let bytes;
    try {
      bytes = await crypto.subtle.decrypt({
        name: "AES-GCM", iv, additionalData: encoder.encode("de2-dashboard/live-v1"),
      }, secret, ciphertext);
    } catch {
      throw new PairingError();
    }
    reading = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes));
  } else {
    reading = data.reading;
  }
  if (!["online", "unreachable"].includes(reading?.status) ||
      !Number.isFinite(Date.parse(reading.checkedAt)) ||
      (reading.status === "online" && !reading.snapshot)) throw new Error("reading");
  if (reading.snapshot !== null) {
    const sample = reading.snapshot;
    if (!Number.isFinite(Date.parse(sample?.capturedAt)) || !sample.system || !sample.memory ||
        !Array.isArray(sample.storage) || (visibility === "private" && sample.schema !== "de2-linux/v1")) {
      throw new Error("snapshot");
    }
  }
  return reading;
}

async function readJson(url, signal) {
  const accept = url.hostname === "api.github.com" ? "application/vnd.github.raw+json" : "application/json";
  const response = await fetch(url, {
    signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
    headers: {Accept: accept},
  });
  if (!response.ok) {
    const err = new Error("HTTP " + response.status);
    if ([403, 429].includes(response.status)) {
      const after = Number(response.headers.get("Retry-After")) || 0;
      const reset = Number(response.headers.get("X-RateLimit-Reset")) || 0;
      err.wait = Math.min(3600000, Math.max(after * 1000, reset * 1000 - Date.now(), 0));
    }
    throw err;
  }
  const text = await response.text();
  if (text.length > 1024 * 1024) throw new Error("oversize");
  return JSON.parse(text);
}

export function mountRemoteStatus(panel, initialKey = null) {
  if (panel.dataset.mounted) return;
  panel.dataset.mounted = "1";
  const css = document.createElement("link");
  css.rel = "stylesheet"; css.href = new URL("remote-status.css", base).href;
  document.head.append(css);
  panel.hidden = false;
  panel.innerHTML = `
    <div class="remote-head">
      <h2>DE2 실시간 상태</h2><strong class="remote-state" role="status">연결 중</strong>
      <a class="remote-detail" hidden>Linux 상태 자세히 보기</a>
    </div>
    <p class="remote-note"></p>
    <dl class="remote-metrics" hidden></dl>
    <form class="remote-pair" hidden>
      <label>기기 연결 키 <input name="key" type="password" autocapitalize="none" spellcheck="false" autocomplete="off" required></label>
      <label><input name="remember" type="checkbox" checked> 이 기기에 기억</label>
      <button type="submit">연결</button>
    </form>
    <button class="remote-forget" type="button" hidden>이 기기 연결 해제</button>`;
  const find = name => panel.querySelector(".remote-" + name);
  const state = find("state"), note = find("note"), metrics = find("metrics");
  const form = find("pair"), forget = find("forget"), detail = find("detail");
  // On the published Workbench, Refresh reads the latest encrypted measurement.
  // Hardware commands remain available on the home Workbench only.
  const refresh = document.getElementById("remote-status") === panel && document.getElementById("commands")
    ? document.getElementById("refresh") : null;
  let config, savedKey, key, needsPairing = false;
  let reading = null, controller = null, timer = 0, expiry = 0, retryAt = 0, nextPoll = 0;
  let persistent, session;
  try { persistent = localStorage.getItem(storageName); } catch { /* storage is optional */ }
  try { session = sessionStorage.getItem(storageName); } catch { /* storage is optional */ }
  savedKey = session || persistent;
  let remember = Boolean(initialKey) || !session;
  key = initialKey ?? savedKey;
  const detailUrl = new URL("linux/site/index.html?remote=1", base);
  if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
      new URLSearchParams(location.search).get("remote-test") === "1") {
    detailUrl.searchParams.set("remote-test", "1");
  }
  const onDetail = location.pathname === detailUrl.pathname;
  detail.href = detailUrl.href;

  function tell(message, locked = false) {
    document.dispatchEvent(new CustomEvent("de2-remote-message", {detail: {message, stale: true, locked}}));
  }
  function storageValue(mount) {
    const entry = reading.snapshot.storage.find(row => row.mount === mount);
    return entry ? kib(entry.availableKiB) : "미마운트";
  }
  function showMetrics() {
    const s = reading?.snapshot;
    metrics.hidden = !s;
    metrics.replaceChildren();
    if (!s) return;
    const used = s.cpu?.usagePercent;
    const rows = [
      ["가동 시간", uptime(s.system.uptimeSeconds)],
      ["CPU 사용률", Number.isFinite(used) && used >= 0 && used <= 100 ? number.format(used) + "%" : "확인 불가"],
      ["가용 메모리", kib(s.memory.availableKiB)],
      ["SD 여유 공간", storageValue("/media/sd")], ["USB 여유 공간", storageValue("/media/usb")],
    ];
    for (const [label, value] of rows) {
      const metric = document.createElement("div");
      const dt = document.createElement("dt"); dt.textContent = label;
      const dd = document.createElement("dd"); dd.textContent = value;
      metric.append(dt, dd); metrics.append(metric);
    }
  }
  function draw() {
    clearTimeout(expiry);
    const checked = Date.parse(reading.checkedAt);
    const captured = reading.snapshot ? Date.parse(reading.snapshot.capturedAt) : null;
    const validUntil = Math.min(checked, captured ?? checked) + config.staleAfterSeconds * 1000;
    const now = Date.now();
    const late = now >= validUntil || checked > now + 60000 || (captured !== null && captured > now + 60000);
    const stale = late || reading.status !== "online";
    panel.dataset.fresh = String(!stale);
    state.textContent = late ? "갱신 지연" : reading.status === "online" ? "최신 측정" : "보드 연결 실패";
    const parts = [];
    if (captured !== null) parts.push("마지막 측정 " + clock.format(captured) + " KST");
    if (reading.status === "unreachable") parts.push("연결 실패 확인 " + clock.format(checked) + " KST");
    if (stale && captured !== null) parts.push("이전 측정값");
    if (onDetail && config.visibility === "public") parts.push("공개된 시스템 요약만 표시합니다.");
    note.textContent = parts.join(" · ");
    showMetrics();
    document.dispatchEvent(new CustomEvent("de2-remote-reading", {detail: {
      visibility: config.visibility, reading, stale,
    }}));
    if (!late) expiry = setTimeout(draw, validUntil - now + 50);
  }
  function promptKey(message) {
    needsPairing = true;
    reading = null;
    clearTimeout(expiry);
    showMetrics();
    form.hidden = false;
    detail.hidden = true;
    forget.hidden = !savedKey;
    state.textContent = "기기 연결 필요";
    panel.dataset.fresh = "false";
    note.textContent = message;
    tell(message, true);
  }
  async function poll() {
    clearTimeout(timer);
    if (document.hidden || controller) return;
    const due = Math.max(retryAt, nextPoll);
    if (Date.now() < due) {
      timer = setTimeout(poll, due - Date.now());
      return;
    }
    const active = new AbortController();
    controller = active;
    if (refresh) refresh.disabled = true;
    const timeout = setTimeout(() => active.abort(), 20000);
    try {
      if (!config) {
        const c = await readJson(new URL("remote-config.json", base), active.signal);
        if (!["private", "public"].includes(c.visibility) || !Number.isFinite(c.intervalSeconds) ||
            c.intervalSeconds < 10 || c.intervalSeconds > 3600 ||
            !Number.isFinite(c.staleAfterSeconds) || c.staleAfterSeconds < c.intervalSeconds ||
            c.staleAfterSeconds > 86400) throw new Error("config");
        const url = new URL(c.url);
        if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("endpoint");
        config = {...c, url};
        const linuxLink = document.getElementById("linux-dashboard");
        if (linuxLink) {
          if (config.visibility === "private") linuxLink.href = detailUrl.href;
          else linuxLink.textContent = "Linux JSON 분석";
        }
      }
      if (config.visibility === "private" && !isKey(key)) {
        promptKey("처음 한 번 연결 링크를 열거나 개인 연결 키를 입력하세요.");
        return;
      }
      const feedUrl = new URL(config.url);
      if (feedUrl.hostname === "raw.githubusercontent.com") {
        feedUrl.searchParams.set("period", Math.floor(Date.now() / (config.intervalSeconds * 1000)));
      }
      const data = await readJson(feedUrl, active.signal);
      const result = await openEnvelope(data, config.visibility, key);
      if (controller !== active) return;
      reading = result;
      needsPairing = false;
      form.hidden = true;
      if (config.visibility === "private") {
        try {
          if (remember) {
            localStorage.setItem(storageName, key);
            sessionStorage.removeItem(storageName);
          } else {
            sessionStorage.setItem(storageName, key);
            localStorage.removeItem(storageName);
          }
          savedKey = key;
        } catch { /* current tab still has the key */ }
        forget.hidden = false;
        detail.hidden = onDetail || !savedKey;
      }
      draw();
    } catch (error) {
      if (controller !== active) return;
      if (error instanceof PairingError) {
        promptKey("연결 키로 측정값을 열 수 없습니다. 키를 확인하고 다시 입력하세요.");
      } else {
        clearTimeout(expiry);
        panel.dataset.fresh = "false";
        state.textContent = "중계 연결 실패";
        const message = config ? "최신 상태를 가져올 수 없습니다. 잠시 후 자동으로 다시 확인합니다."
          : "실시간 연결 설정을 읽을 수 없습니다. 잠시 후 자동으로 다시 확인합니다.";
        note.textContent = reading?.snapshot
          ? message + " 마지막 측정 " + clock.format(Date.parse(reading.snapshot.capturedAt)) + " KST"
          : message;
        tell(note.textContent);
        retryAt = Date.now() + (error.wait || 0);
      }
    } finally {
      clearTimeout(timeout);
      if (controller === active) {
        controller = null;
        if (refresh) refresh.disabled = false;
        if (!document.hidden && !needsPairing) {
          nextPoll = Date.now() + (config?.intervalSeconds ?? 60) * 1000;
          timer = setTimeout(poll, Math.max(nextPoll, retryAt) - Date.now());
        }
      }
    }
  }
  function cancel() {
    clearTimeout(timer);
    controller?.abort(); controller = null;
    if (refresh) refresh.disabled = false;
  }
  if (refresh) {
    refresh.textContent = "Refresh · 최신 Linux 측정";
    refresh.disabled = false;
    refresh.addEventListener("click", () => {
      panel.scrollIntoView({block: "start"});
      if (needsPairing) { form.elements.key.focus(); return; }
      if (Date.now() < retryAt) {
        note.textContent = "중계 요청 제한 · " + clock.format(retryAt) + " KST부터 다시 확인할 수 있습니다.";
        return;
      }
      nextPoll = 0;
      state.textContent = "최신 측정 확인 중";
      poll();
    });
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    cancel();
    key = form.elements.key.value.trim();
    remember = form.elements.remember.checked;
    form.elements.key.value = "";
    if (!isKey(key)) {
      promptKey("43자리 연결 키를 확인해 주세요.");
      return;
    }
    needsPairing = false;
    state.textContent = "연결 중";
    nextPoll = 0;
    poll();
  });
  forget.addEventListener("click", () => {
    cancel();
    key = savedKey = null;
    try { localStorage.removeItem(storageName); } catch { /* no stored key */ }
    try { sessionStorage.removeItem(storageName); } catch { /* no stored key */ }
    promptKey("기기 연결을 해제했습니다.");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { clearTimeout(timer); return; }
    if (!needsPairing) poll();
  });
  poll();
}
