"use strict";

(() => {
  const byId = (id) => document.getElementById(id);
  const query = new URLSearchParams(location.search);
  const pagesHost = location.hostname === "arondit87-lab.github.io";
  const testHost = ["localhost", "127.0.0.1"].includes(location.hostname) && query.get("remote-test") === "1";
  const remote = query.get("remote") === "1" && (testHost || (
    location.protocol === "https:" && pagesHost &&
    /^\/de2-dashboard\/linux\/site\/(?:index\.html)?$/.test(location.pathname)
  ));
  const live = ["http:", "https:"].includes(location.protocol) && !pagesHost && !remote && query.get("live") === "1";
  const interval = 60000;
  const maxFile = 1024 * 1024;
  const unknown = "확인 불가";
  const locale = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
  const timestamp = new Intl.DateTimeFormat("ko-KR", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  let sample = null;
  let source = "";
  let fileName = "";
  let stale = false;
  let automatic = live;
  let request = null;
  let timer = 0;
  let fileSequence = 0;
  let sortKey = "rssKiB";
  let direction = -1;

  function cleanSnapshot(raw) {
    function check(ok) {
      if (!ok) throw new Error("DE2 Linux 상태 파일 형식(de2-linux/v1)을 확인하세요.");
    }
    function object(o) {
      check(o !== null && typeof o === "object" && !Array.isArray(o));
      return o;
    }
    function string(s) {
      check(typeof s === "string" && s.length <= 1024);
      return s;
    }
    function metric(n) {
      check(n === null || (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER));
      return n;
    }
    function rows(items, max, convert) {
      check(Array.isArray(items) && items.length <= max);
      return items.map((item) => convert(object(item)));
    }
    function byte(n) {
      check(Number.isInteger(n) && n >= 0 && n <= 255);
      return n;
    }
    function usbDevice(u) {
      const entry = {id: string(u.id), vendorId: string(u.vendorId), productId: string(u.productId),
        product: string(u.product)};
      for (const name of ["deviceClass", "deviceSubclass", "deviceProtocol", "portCount"]) {
        if (u[name] != null) entry[name] = byte(u[name]);
      }
      if (u.interfaces != null) entry.interfaces = rows(u.interfaces, 255, (i) => ({
        class: byte(i.class), subclass: byte(i.subclass), protocol: byte(i.protocol),
      }));
      if (u.blockDevices != null) {
        check(Array.isArray(u.blockDevices) && u.blockDevices.length <= 256);
        entry.blockDevices = u.blockDevices.map(string);
      }
      return entry;
    }
    const o = object(raw);
    check(o.schema === "de2-linux/v1");
    check(typeof o.capturedAt === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(o.capturedAt)
      && Number.isFinite(Date.parse(o.capturedAt)));
    const sys = object(o.system);
    const mem = object(o.memory);
    check(o.load === null || (Array.isArray(o.load) && o.load.length === 3 && o.load.every((n) => n !== null && metric(n) === n)));
    function ioStats(value) {
      if (value == null) return null;
      const io = object(value);
      return {
        reads: metric(io.reads), writes: metric(io.writes),
        readBytes: metric(io.readBytes), writtenBytes: metric(io.writtenBytes),
      };
    }
    let cpu = null;
    if (o.cpu != null) {
      const c = object(o.cpu);
      cpu = {totalTicks: metric(c.totalTicks), idleTicks: metric(c.idleTicks)};
      if (c.usagePercent != null) {
        check(Number.isFinite(c.usagePercent) && c.usagePercent >= 0 && c.usagePercent <= 100);
        cpu.usagePercent = c.usagePercent;
      }
    }
    return {
      schema: o.schema, capturedAt: o.capturedAt,
      system: { kernel: string(sys.kernel), arch: string(sys.arch), uptimeSeconds: metric(sys.uptimeSeconds) },
      cpu,
      ...(o.sdCard ? {sdCard: {device: string(o.sdCard.device), cardType: o.sdCard.cardType == null ? null : string(o.sdCard.cardType),
        typeSource: o.sdCard.typeSource == null ? null : string(o.sdCard.typeSource), capacityBytes: metric(o.sdCard.capacityBytes)}} : {}),
      memory: { totalKiB: metric(mem.totalKiB), availableKiB: metric(mem.availableKiB), freeKiB: metric(mem.freeKiB) },
      load: o.load === null ? null : o.load.slice(),
      storage: rows(o.storage, 128, (s) => ({
        mount: string(s.mount), device: string(s.device), fs: string(s.fs),
        totalKiB: metric(s.totalKiB), availableKiB: metric(s.availableKiB), io: ioStats(s.io),
      })),
      usb: rows(o.usb, 256, usbDevice),
      network: rows(o.network, 128, (n) => ({
        name: string(n.name), state: string(n.state), rxBytes: metric(n.rxBytes), txBytes: metric(n.txBytes),
      })),
      processes: rows(o.processes, 4096, (p) => {
        check(Number.isSafeInteger(p.pid) && p.pid >= 0);
        return { pid: p.pid, name: string(p.name), rssKiB: metric(p.rssKiB), allocatedKiB: metric(p.allocatedKiB ?? null) };
      }),
    };
  }

  function element(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.className = css;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function bytes(value, startUnit = 0) {
    if (value === null) return [];
    const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
    let unit = startUnit;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
    return [locale.format(value), units[unit]];
  }
  function size(value, unit) {
    return bytes(value, unit).join(" ") || unknown;
  }
  function uptime(seconds) {
    if (seconds === null) return unknown;
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours >= 24) return Math.floor(hours / 24) + "일 " + hours % 24 + "시간";
    if (hours) return hours + "시간 " + minutes % 60 + "분";
    if (minutes) return minutes + "분 " + Math.floor(seconds % 60) + "초";
    return Math.floor(seconds) + "초";
  }
  function percent(part, total) {
    if (part === null || total === null || total <= 0 || part > total) return null;
    return part * 100 / total;
  }
  function cpuDelta(previous, current) {
    if (!previous?.cpu || !current.cpu || previous.system.kernel !== current.system.kernel
        || previous.system.arch !== current.system.arch || ![previous.cpu.totalTicks, current.cpu.totalTicks,
          previous.cpu.idleTicks, current.cpu.idleTicks, previous.system.uptimeSeconds, current.system.uptimeSeconds
        ].every(Number.isFinite)) return null;
    const elapsed = (Date.parse(current.capturedAt) - Date.parse(previous.capturedAt)) / 1000;
    const running = current.system.uptimeSeconds - previous.system.uptimeSeconds;
    if (elapsed <= 0 || running < 0 || Math.abs(elapsed - running) > Math.max(15, elapsed * .05)) return null;
    const ticks = current.cpu.totalTicks - previous.cpu.totalTicks;
    const idle = current.cpu.idleTicks - previous.cpu.idleTicks;
    return ticks > 0 && idle >= 0 && idle <= ticks ? (ticks - idle) * 100 / ticks : null;
  }
  function setError(message = "") {
    byId("error").textContent = message;
    byId("error").hidden = !message;
  }
  function status() {
    const at = sample ? timestamp.format(new Date(sample.capturedAt)) : "";
    let message = sample
      ? (source === "file" ? fileName + " · " : source === "cache" ? "최근 저장된 측정 · " : "보드 측정 · ") + at
      : live || remote ? "보드에서 첫 측정을 기다리는 중입니다." : "분석할 상태 파일을 선택하세요.";
    if (stale && sample) message += " · 이전 측정";
    if (request) message += " · 보드에서 읽는 중";
    byId("status").textContent = message;
    byId("refresh").disabled = Boolean(request);
    byId("poll").setAttribute("aria-pressed", String(automatic));
    byId("poll").textContent = automatic ? "자동 갱신 켜짐 · 60초" : "자동 갱신 꺼짐";
    byId("empty-title").textContent = live && request ? "보드 상태 읽는 중" : "상태 파일 열기";
    byId("empty-help").textContent = live && request
      ? "첫 SSH 연결에는 몇 분이 걸릴 수 있습니다. 저장해 둔 JSON 파일도 열 수 있습니다."
      : "DE2에서 수집한 JSON 파일을 여기에 놓거나 ‘JSON 열기’를 선택하세요.";
  }
  function list(id, entries, placeholder, draw) {
    const node = byId(id);
    node.replaceChildren();
    if (!entries.length) node.append(element("p", "empty-row", placeholder));
    else entries.forEach((entry) => node.append(draw(entry)));
  }
  function row(title, right, detail) {
    const item = element("div", "item");
    const head = element("div", "row-head");
    head.append(element("span", "row-title", title), element("span", "counter", right));
    item.append(head);
    if (detail) item.append(element("div", "row-detail", detail));
    return item;
  }
  function drawProcesses() {
    const items = sample.processes.slice();
    const hasRss = items.some((p) => p.rssKiB !== null);
    const memoryKey = hasRss ? "rssKiB" : "allocatedKiB";
    const hasMemory = items.some((p) => p[memoryKey] !== null);
    byId("no-process-memory").hidden = !items.length || hasMemory;
    byId("process-memory-head").hidden = !hasMemory;
    byId("process-table").classList.toggle("without-memory", !hasMemory);
    byId("process-memory-head").dataset.sort = memoryKey;
    byId("memory-label").textContent = hasRss ? "상주 메모리" : "할당 메모리";
    if (sortKey === "rssKiB" || sortKey === "allocatedKiB") {
      sortKey = hasMemory ? memoryKey : "pid";
      if (!hasMemory) direction = 1;
    }
    items.sort((a, b) => {
      const x = a[sortKey], y = b[sortKey];
      if (x === null && y !== null) return 1;
      if (y === null && x !== null) return -1;
      const cmp = sortKey === "name" ? x.localeCompare(y, "ko") : (x ?? 0) - (y ?? 0);
      return direction * cmp || a.pid - b.pid;
    });
    const tbody = document.querySelector("#process-table tbody");
    tbody.replaceChildren();
    const block = document.createDocumentFragment();
    for (const p of items) {
      const tr = element("tr");
      tr.append(element("td", "mono-cell", p.pid), element("td", "", p.name || unknown));
      if (hasMemory) tr.append(element("td", "mono-cell", size(p[memoryKey], 1)));
      block.append(tr);
    }
    tbody.append(block);
    byId("process-count").textContent = items.length + "개";
    byId("no-processes").hidden = items.length > 0;
    document.querySelectorAll("th[data-sort]").forEach((th) => {
      const active = th.dataset.sort === sortKey;
      th.setAttribute("aria-sort", active ? direction === 1 ? "ascending" : "descending" : "none");
      th.querySelector("span").textContent = active ? direction === 1 ? "▴" : "▾" : "";
    });
  }
  function render() {
    const { system, memory, load, storage, usb, network } = sample;
    byId("empty").hidden = true;
    byId("dashboard").hidden = byId("nav").hidden = byId("save").disabled = false;
    const metric = bytes(memory.availableKiB, 1);
    byId("available").replaceChildren(...(metric.length
      ? [document.createTextNode(metric[0]), element("small", "", metric[1])]
      : [element("span", "unknown", unknown)]));
    const avail = percent(memory.availableKiB, memory.totalKiB);
    byId("memory-bar").hidden = avail === null;
    byId("memory-bar").firstElementChild.style.width = (avail ?? 0) + "%";
    byId("total").textContent = "전체 " + size(memory.totalKiB, 1);
    byId("free").textContent = "미사용 " + size(memory.freeKiB, 1);
    byId("kernel").textContent = system.kernel || unknown;
    byId("arch").textContent = system.arch || unknown;
    byId("uptime").textContent = uptime(system.uptimeSeconds);
    byId("cpu").textContent = sample.cpu?.usagePercent != null ? locale.format(sample.cpu.usagePercent) + "%"
      : sample.cpu ? "연속 측정 2회 필요" : unknown;
    byId("load").textContent = load === null ? unknown : load.map((n) => n.toFixed(2)).join(" / ");
    list("storage", storage, "수집된 저장장치 마운트가 없습니다.", (s) => {
      const item = row(s.mount, s.fs, s.device);
      const avail = percent(s.availableKiB, s.totalKiB);
      if (avail !== null) {
        const track = element("div", "track");
        const fill = element("span");
        fill.style.width = (100 - avail) + "%";
        track.title = "사용률 " + Math.round(100 - avail) + "%";
        track.append(fill); item.append(track);
      }
      item.append(element("div", "row-detail", "사용 가능 " + size(s.availableKiB, 1) + " / 전체 " + size(s.totalKiB, 1)));
      if (s.io) item.append(element("div", "row-detail", "누적 읽기 " + size(s.io.readBytes, 0) + " · 쓰기 " + size(s.io.writtenBytes, 0)));
      return item;
    });
    if (sample.sdCard) {
      const card = sample.sdCard;
      byId("storage").prepend(row(card.cardType || "SD 카드", size(card.capacityBytes, 0),
        card.device + " · 카드 전체 용량 기준"));
    }
    const usbPaths = new Set(usb.map(device => device.id));
    list("usb", usb, "수집된 USB 장치가 없습니다.", (u) => {
      const child = /^(\d+-\d+(?:\.\d+)*)\.(\d+)$/.exec(u.id);
      const detail = [child ? u.id + " · 허브 " + child[1] + " 논리 포트 " + child[2] : u.id];
      if (u.portCount > 0 && /^\d+-/.test(u.id)) {
        const unreported = Array.from({length: u.portCount}, (_, index) => index + 1)
          .filter(port => !usbPaths.has(u.id + "." + port));
        if (unreported.length) detail.push("USB 데이터 장치 미검출 · 논리 포트 " + unreported.join(", "));
      }
      if (u.blockDevices?.length) detail.push(u.blockDevices.map(name => "/dev/" + name).join(", "));
      const bluetooth = u.interfaces?.some(i => i.class === 224 && i.subclass === 1 && i.protocol === 1);
      const title = u.product || (bluetooth ? "Bluetooth Programming Interface" : "제품명 미제공");
      return row(title, u.vendorId && u.productId ? u.vendorId + ":" + u.productId : unknown, detail.join(" · "));
    });
    const stateNames = new Map([["up", "활성"], ["down", "비활성"], ["unknown", "상태 미확인"]]);
    list("network", network, "수집된 네트워크 인터페이스가 없습니다.", (n) =>
      row(n.name, stateNames.get(n.state) || n.state || unknown,
        "누적 수신 " + size(n.rxBytes, 0) + " · 송신 " + size(n.txBytes, 0)));
    drawProcesses(); status();
  }

  function schedule() {
    clearTimeout(timer);
    if (automatic && !document.hidden && !request) timer = setTimeout(() => collect(false), interval);
  }
  async function collect(cached) {
    if (!live || request) return;
    clearTimeout(timer);
    const controller = new AbortController();
    request = controller;
    setError();
    status();
    let needsFresh = false;
    try {
      const response = await fetch(cached ? "./api/snapshot?cached=1" : "./api/snapshot", {
        signal: controller.signal, cache: "no-store", credentials: "same-origin", redirect: "error",
        headers: { Accept: "application/json" },
      });
      if (cached && response.status === 404) {
        needsFresh = true;
        return;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      const text = await response.text();
      if (text.length > maxFile) throw new Error("응답이 너무 큽니다.");
      const parsed = cleanSnapshot(JSON.parse(text));
      if (request !== controller) return;
      const measuredUsage = source !== "file" && !cached ? cpuDelta(sample, parsed) : null;
      if (measuredUsage !== null) parsed.cpu.usagePercent = measuredUsage;
      sample = parsed;
      source = cached ? "cache" : "board";
      stale = false;
      needsFresh = cached && Date.now() - Date.parse(sample.capturedAt) >= interval;
      render();
    } catch (e) {
      if (request !== controller || controller.signal.aborted) return;
      if (cached) needsFresh = true;
      else {
        stale = Boolean(sample);
        setError("보드 상태를 읽지 못했습니다. 보드와 수집기의 연결을 확인한 뒤 다시 시도하세요.");
      }
    } finally {
      if (request === controller) {
        request = null;
        status();
        if (needsFresh && automatic && !document.hidden) collect(false);
        else schedule();
      }
    }
  }
  async function openFile(file) {
    if (!file) return;
    const id = ++fileSequence;
    try {
      if (file.size > maxFile) throw new Error("1 MiB 이하의 상태 파일을 선택하세요.");
      const parsed = cleanSnapshot(JSON.parse(await file.text()));
      if (id !== fileSequence) return;
      clearTimeout(timer);
      automatic = false;
      if (request) request.abort();
      request = null;
      sample = parsed; source = "file"; fileName = file.name; stale = false;
      setError(); render();
    } catch (e) {
      if (id === fileSequence) setError(e instanceof SyntaxError ? "JSON 파일을 해석할 수 없습니다. 파일 형식을 확인하세요." : e.message);
    }
  }
  byId("open").addEventListener("click", () => byId("file").click());
  byId("file").addEventListener("change", (event) => {
    openFile(event.target.files[0]); event.target.value = "";
  });
  byId("save").addEventListener("click", () => {
    if (!sample) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(sample, null, 2) + "\n"], {type:"application/json"}));
    const a = element("a");
    a.href = url; a.download = "de2-linux-" + sample.capturedAt.replace(/[:.]/g, "-") + ".json";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
  byId("refresh").addEventListener("click", () => collect(false));
  byId("poll").addEventListener("click", () => {
    automatic = !automatic;
    if (automatic) collect(false);
    else clearTimeout(timer);
    status();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTimeout(timer);
    else if (automatic && !request && (!sample || Date.now() - Date.parse(sample.capturedAt) >= interval)) collect(false);
    else schedule();
  });
  document.querySelectorAll("th[data-sort] button").forEach((button) => button.addEventListener("click", () => {
    const key = button.closest("th").dataset.sort;
    direction = key === sortKey ? -direction : key === "rssKiB" || key === "allocatedKiB" ? -1 : 1;
    sortKey = key; drawProcesses();
  }));
  for (const type of ["dragenter", "dragover", "dragleave", "drop"]) {
    document.addEventListener(type, (event) => {
      if (!event.dataTransfer || !Array.from(event.dataTransfer.types).includes("Files")) return;
      event.preventDefault();
      byId("empty").classList.toggle("dragging", type === "dragenter" || type === "dragover");
      if (type === "drop") openFile(event.dataTransfer.files[0]);
    });
  }
  if (remote) {
    let initialKey = null;
    if (location.hash.startsWith("#de2-key=")) {
      initialKey = new URLSearchParams(location.hash.slice(1)).get("de2-key");
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    byId("empty").hidden = true;
    status();
    document.addEventListener("de2-remote-reading", ({ detail }) => {
      if (source === "file" || detail.visibility !== "private") return;
      if (!detail.reading.snapshot) {
        stale = true;
        status();
        if (!sample) byId("status").textContent = "보드 연결 실패 · 아직 수집된 측정이 없습니다.";
        return;
      }
      try {
        sample = cleanSnapshot(detail.reading.snapshot);
        source = "remote";
        stale = detail.stale || detail.reading.status !== "online";
        setError();
        render();
      } catch (error) {
        stale = true;
        status();
        setError(error.message);
      }
    });
    document.addEventListener("de2-remote-message", ({ detail }) => {
      if (source === "file") return;
      if (detail.locked && sample) {
        sample = null;
        source = "";
        for (const id of ["available", "total", "free", "kernel", "arch", "uptime", "cpu", "load",
                          "storage", "usb", "network", "process-count"]) byId(id).replaceChildren();
        byId("process-table").tBodies[0].replaceChildren();
        byId("memory-bar").firstElementChild.style.width = "0";
        byId("dashboard").hidden = byId("nav").hidden = byId("save").disabled = true;
        setError();
      }
      stale = Boolean(sample);
      status();
      if (!sample) byId("status").textContent = detail.message;
    });
    import("../../remote-status.js")
      .then(({ mountRemoteStatus }) => mountRemoteStatus(byId("remote-status"), initialKey))
      .catch(() => setError("원격 상태 화면을 열지 못했습니다. 페이지를 새로 고쳐 주세요."));
  } else if (live) {
    byId("refresh").hidden = byId("poll").hidden = false;
    if (!document.hidden) collect(true);
  } else if (byId("saved-snapshot")) {
    try {
      sample = cleanSnapshot(JSON.parse(byId("saved-snapshot").textContent));
      source = "file";
      fileName = "저장한 보드 측정";
      render();
    } catch (error) {
      setError("이 HTML에 저장된 측정을 읽을 수 없습니다. JSON 파일을 선택하세요.");
    }
  }
})();
