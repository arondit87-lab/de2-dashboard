"use strict";
const element = id => document.getElementById(id);
const liveServer = document.body.hasAttribute("data-live-workbench");
const publishedPage = !liveServer && document.documentElement.dataset.publishedWorkbench === "true";
const linuxMode = liveServer && new URLSearchParams(location.search).get("transport") !== "usb";
const apiBase = linuxMode ? "./api/linux/" : "./api/";
let linuxActions = [];
const hardwareControls = ["connect", "refresh", "ping", "ports", "run"].map(element);
let hardwareReady = false;
hardwareControls.forEach(control => { control.disabled = true; });
element("open").disabled = true;
if (liveServer) {
  const dashboard = new URL("/", location.href);
  dashboard.port = "8766";
  element("linux-dashboard").href = dashboard.href;
  element("ssh-terminal").href = new URL("terminal.html", dashboard).href;
  const transport = element("transport");
  transport.hidden = false;
  transport.value = linuxMode ? "linux" : "usb";
  transport.addEventListener("change", () => {
    const target = new URL(location.href);
    target.searchParams.set("transport", transport.value);
    location.href = target.href;
  });
  if (linuxMode) {
    element("mode").textContent = "Linux SSH";
    element("connect").hidden = true;
    element("connection").textContent = "Linux SSH · Refresh를 누르면 DE2의 장치 목록을 읽습니다.";
    document.querySelector(".scope").textContent = "USB 경로와 논리 포트는 Linux 열거 결과를 따릅니다. 전원만 사용하는 기기는 이 목록에서 식별할 수 없습니다.";
  }
} else {
  element("mode").textContent = publishedPage ? "측정 대기" : "OFFLINE";
  element("connection").textContent = publishedPage ? "등록 기기의 보드 측정을 기다리는 중입니다." : "Open Results…에서 저장한 결과를 여세요.";
  document.querySelector(".scope").textContent = publishedPage
    ? "USB 경로와 논리 포트는 Linux 열거 결과를 따릅니다. 전원만 사용하는 기기는 이 목록에서 식별할 수 없습니다."
    : "Device Explorer에는 선택한 결과에 기록된 장치가 표시됩니다.";
  if (location.protocol === "file:" && element("connection").dataset.liveUrl) {
    const link = document.createElement("a");
    link.href = element("connection").dataset.liveUrl;
    link.textContent = "실시간 Workbench 열기";
    element("connection").append(" · ", link);
  }
}
const commands = {
  identify: "Identify (cached for SD)", cmd6: "CMD6 (SWITCH_FUNC) · Mode 0",
  cmd13: "CMD13 (SEND_STATUS)",
  scr: "ACMD51 (SEND_SCR)", "sd-status": "ACMD13 (SD_STATUS)",
  "sd-written-blocks": "ACMD22 (SEND_NUM_WR_BLOCKS)",
  "sd-write": "CMD24 (WRITE_BLOCK)",
  "read-block": "CMD17 (READ_SINGLE_BLOCK)", "read-check": "Read Check", scan: "Range Scan",
  "multi-read": "CMD18 (READ_MULTIPLE_BLOCK)", probe: "Probe (SD 초기화)",
  trace: "Command Trace (stored)",
  statistics: "Timing / Error Statistics (stored)", "last-error": "Last Error (stored)",
  "usb-info": "USB Info (cached)", "usb-rescan": "Rescan USB Host",
  "wifi-scan": "주변 SSID 스캔", "wifi-results": "Wi-Fi 스캔 결과",
  "bluetooth-scan": "주변 Bluetooth 장치 검색", "bluetooth-results": "Bluetooth 검색 결과",
  "keyboard-register": "키보드 등록", "keyboard-reconnect": "키보드 다시 연결", "keyboard-forget": "키보드 등록 해제", "keyboard-disconnect": "키보드 연결 해제",
  "bluetooth-register": "기기 등록", "bluetooth-reconnect": "다시 연결", "bluetooth-forget": "등록 해제", "bluetooth-bonds": "등록된 장치",
  "usb-test-ready": "0x00 (TEST UNIT READY)", "usb-sense": "0x03 (REQUEST SENSE)",
  "usb-inquiry": "0x12 (INQUIRY)", "usb-vpd-pages": "0x12 (INQUIRY · VPD page 0x00)",
  "usb-mode-sense": "0x1A (MODE SENSE(6))", "usb-format-capacities": "0x23 (READ FORMAT CAPACITIES)",
  "usb-capacity": "0x25 (READ CAPACITY(10))", "usb-read": "0x28 (READ(10))",
  "usb-write": "0x2A (WRITE(10))",
  "usb-read-check": "USB Read Check", "usb-sat": "Check SAT",
  "usb-ata-identify": "ATA IDENTIFY", "usb-smart": "SMART READ DATA",
  "usb-smart-status": "SMART RETURN STATUS",
  "wave-sd-status": "CMD13 (SEND_STATUS)", "wave-sd-read": "CMD17 (READ_SINGLE_BLOCK)",
  "wave-usb-read": "READ(10) (Read Block)",
  waveform: "파형", ping: "PING", refresh: "Refresh", ports: "Port Status"
};
const sdActions = { CMD6: "cmd6", CMD13: "cmd13", ACMD13: "sd-status", CMD17: "read-block",
  CMD18: "multi-read", ACMD22: "sd-written-blocks", CMD24: "sd-write", ACMD51: "scr" };
const sdTools = ["probe", "identify", "read-check", "scan", "trace", "statistics", "last-error"];
const lbaActions = new Set(["read-block", "sd-cmd17", "multi-read", "read-check", "scan", "usb-read", "usb-read-check",
  "sd-write", "usb-write", "wave-sd-read", "wave-usb-read"]);
const countActions = new Set(["read-check", "scan", "usb-read-check"]);
const hostCommands = ["usb-info", "usb-rescan"];
const usbCommands = ["usb-test-ready", "usb-sense", "usb-inquiry", "usb-vpd-pages", "usb-mode-sense",
  "usb-format-capacities", "usb-capacity", "usb-read", "usb-write", "usb-info", "usb-read-check", "usb-rescan"];
const extendedCommands = new Set(["sd-written-blocks", "usb-vpd-pages", "usb-mode-sense", "usb-format-capacities"]);
const writeActions = new Set(["sd-write", "usb-write"]);
let observedBuild = null;
const radios = {wifi: {key: "wlan", tab: "Wi-Fi"}, bluetooth: {key: "bluetooth", tab: "Bluetooth"}};
const tabs = ["Overview", "Registers", "Fields", "Raw Data", "Trace", "Statistics", "SD Command Workbench", "Ports", "Wi-Fi", "Bluetooth", "Waveform"];
let definitions = {};
let sdCatalog = [];
let usbNameCatalog = { classes: {}, protocols: {}, models: {} };
let current = null;
let waveformCapture = null;
let tab = "Overview";
let register = "";
let selectedField = "";
let search = "";
let busy = false;
let selectedCommand = "cmd13";
let deviceSelection = "sd0";
let sdDevice = null;
let usb = null;
let mediaStamp = "";
let mediaRequest = null;
let portCapture = null;
let followedRadio = null;
let showingPublished = publishedPage;
let publishedCapture = null;
let publishedMessage = "등록 기기의 보드 측정을 기다리는 중입니다.";
let publishedStale = true;
let history = [];
const historyKey = linuxMode ? "de2-linux-workbench-captures" : liveServer ? "de2-captures" : "de2-offline-captures";
try {
  const stored = JSON.parse(sessionStorage.getItem(historyKey) || "[]");
  if (Array.isArray(stored)) history = stored.filter(item => item && typeof item.action === "string" &&
    item.example !== true && item.source !== "PUBLISHED");
}
catch { /* Capture history also works without browser storage. */ }
const comparison = { A: null, B: null };
const defaultTab = action => action.startsWith("keyboard-") ? "Bluetooth" : radios[action.split("-")[0]]?.tab || (action === "waveform" || action.startsWith("wave-") ? "Waveform" : action === "ports" ? "Ports" : action === "trace" ? "Trace" :
  ["statistics", "scan", "read-check", "usb-read-check"].includes(action) ? "Statistics" :
  ["cmd6", "cmd13", "identify", "probe", "scr", "sd-status", "refresh", "usb-info", "usb-read", "usb-inquiry",
    "usb-capacity", "usb-sense", "usb-sat", "usb-ata-identify", "usb-smart"].includes(action) ? "Registers" :
  ["read-block", "multi-read"].includes(action) ? "Raw Data" : "Overview");

const capacity = bytes => Number.isFinite(bytes) ? (bytes / (1024 * 1024)).toFixed(2) + " MiB" : "N/A";
const display = value => value === null || value === undefined ? "N/A" :
  Array.isArray(value) || typeof value === "object" ? JSON.stringify(value) : String(value);
const hex = value => "0x" + value.toString(16).toUpperCase();
const linuxLabels = { identify: "SD 장치와 마운트 정보", "usb-info": "USB 장치 목록",
  "sd-registers": "SD 레지스터", "sd-block-stats": "SD 카드 I/O 통계",
  "sd-card-status": "CMD13 (SEND_STATUS)", cmd13: "CMD13 + CMD17 · 상태·CRC 진단",
  "sd-cmd17": "CMD17 (READ_SINGLE_BLOCK) · 카드 직접 읽기",
  "read-block": "SD 블록 읽기 · SHA-256", "usb-read": "USB 블록 읽기 · SHA-256",
  "usb-capacity": "USB 블록 장치 용량", ping: "PING · SSH 응답 확인" };
const linuxSdActions = ["identify", "sd-registers", "sd-card-status", "cmd13", "sd-cmd17", "read-block", "sd-block-stats"];
const isLinuxCapture = capture => ["Linux SSH", "GitHub Pages"].includes(capture?.transport);
function commandLabel(action, linux = linuxMode) {
  if (showingPublished && action === "read-block") return "SD 블록 읽기 · CMD17 진단";
  return (linux && linuxLabels[action]) || commands[action] || action;
}

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}

function button(label, onClick, className) {
  const result = node("button", label, className);
  result.type = "button";
  result.addEventListener("click", onClick);
  return result;
}

function announce(message, error = false) {
  element("notice").textContent = message;
  element("notice").dataset.error = String(error);
}

function makeTable(labels, rows) {
  const table = node("table");
  const header = table.createTHead().insertRow();
  labels.forEach(label => header.append(node("th", label)));
  const body = table.createTBody();
  rows.forEach(({ values, selected }) => {
    const row = body.insertRow();
    if (selected) row.className = "selected";
    values.forEach(value => {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = display(value);
    });
  });
  const wrap = node("div", undefined, "table-wrap");
  wrap.append(table);
  return wrap;
}

function pairs(data) {
  return makeTable(["항목", "값 / 근거"],
    Object.entries(data).map(entry => ({ values: entry })));
}

function filesystemSummary(device) {
  if (!device || device.present === false) return "";
  if (device.filesystem_error) return "파일시스템 조회 오류 · " + device.filesystem_error;
  if (device.filesystem) return device.filesystem.summary;
  return device.filesystem_supported === false ? "파일시스템 조회 미지원" : "";
}

function appendFilesystem(control, device) {
  const summary = filesystemSummary(device);
  if (summary) control.append(node("span", summary, "filesystem-label"));
}

function updateDevice(device) {
  if (!device) return;
  sdDevice = device;
  const card = [device.id, device.product_name].filter(Boolean).join(" · ");
  const size = Number.isFinite(device.capacity_bytes) && device.capacity_bytes > 0
    ? " · " + capacity(device.capacity_bytes) : "";
  element("device-name").textContent = device.present
    ? card + " / " + (device.card_type || "SD") + size : device.id;
  appendFilesystem(element("device-name"), device);
  element("device-state").textContent = device.busy ? "Busy" :
    device.ready ? "Initialized" : device.present ? "확인됨" : "미확인";
}

function selectDevice(id) {
  const changed = id !== deviceSelection;
  deviceSelection = id;
  if (changed) selectedCommand = id === "sd0" ? "cmd13" : radios[id] ? id + "-scan" : "usb-info";
  if (radios[id]) { followedRadio = id; tab = radios[id].tab; render(); watchMedia(); }
  renderDevices();
  renderCommands();
}

function updateUsb(registry, device) {
  if (registry) usb = registry;
  else if (usb && device) usb = { ...usb, devices: usb.devices.map(entry => entry.id === device.id ? device : entry) };
  const radio = radios[deviceSelection];
  if (radio && (!usb?.[radio.key] || usb[radio.key].state === "absent")) selectDevice("usb-host");
  else if (deviceSelection.startsWith("usb0:") &&
      !usb?.devices?.some(entry => entry.id === deviceSelection)) selectDevice("usb-host");
  else { renderDevices(); renderCommands(); }
}

function renderDevices() {
  const sd = deviceSelection === "sd0";
  const host = deviceSelection === "usb-host";
  element("sd-row").classList.toggle("selected", sd);
  element("device-name").setAttribute("aria-pressed", String(sd));
  element("usb-root").classList.toggle("selected", host);
  element("usb-host").setAttribute("aria-pressed", String(host));
  const hub = usb?.hub;
  const kernelUsb = showingPublished || linuxMode || ["Linux SSH", "GitHub Pages"].includes(current?.transport);
  const peripherals = namedUsbPeripherals(usb);
  const rootHub = peripherals.find(item => item.kind === "hub" && item.port === 0);
  element("usb-host").textContent = rootHub ? "▾ USB Host · " + rootHub.display_name : "▾ USB Host";
  element("usb-state").textContent = hub?.port_count ? hub.port_count + "포트" : usb?.state || "미확인";
  const results = (usb?.devices || []).map(device => {
    const row = node("tr");
    const storage = device.usb_path ? peripherals.find(item => item.path === device.usb_path)
      : kernelUsb ? null : peripherals.find(item => item.kind === "storage" && item.port === (hub?.storage_port || 0));
    row.dataset.port = storage?.port ?? (kernelUsb ? 0 : hub?.storage_port || 0);
    row.dataset.path = storage?.path || "";
    const location = storage ? usbLocation(storage) + " · " :
      !kernelUsb && hub?.storage_port ? "포트 " + hub.storage_port + " · " : "";
    const size = Number.isFinite(device.capacity_bytes) && device.capacity_bytes > 0 ? " / " + capacity(device.capacity_bytes) : "";
    const control = button(location + device.id + " · " + (storage?.display_name || device.product || device.vendor || "Mass Storage") +
      size, () => selectDevice(device.id), "row-button");
    appendFilesystem(control, device);
    const active = deviceSelection === device.id;
    row.classList.toggle("selected", active);
    control.setAttribute("aria-pressed", String(active));
    row.insertCell().append(control);
    row.insertCell().textContent = device.ready ? "Ready" : "Cached";
    return row;
  });
  for (const item of peripherals) {
    if (item.kind === "hub" && (!kernelUsb || item === rootHub)) continue;
    if ((!kernelUsb && item.kind === "storage") || (kernelUsb && item.path && usb?.devices?.some(device => device.usb_path === item.path))) continue;
    const row = node("tr");
    row.dataset.port = item.port;
    row.dataset.path = item.path || "";
    const cell = row.insertCell();
    const name = usbLocation(item) + " · " + item.display_name;
    const scan = usb?.[radios[item.kind]?.key];
    if (scan && scan.state !== "absent" && item.port === scan.port) {
      const control = button(name, () => selectDevice(item.kind), "row-button");
      control.setAttribute("aria-pressed", String(deviceSelection === item.kind));
      row.classList.toggle("selected", deviceSelection === item.kind);
      cell.append(control);
    } else cell.textContent = name;
    const detail = [item.model_name, item.class_name, item.protocol_name].filter(name => name && name !== item.display_name);
    if (detail.length) cell.append(node("small", detail.join(" · "), "usb-identity"));
    cell.append(node("small", item.vid + " / " + item.pid, "usb-identity"));
    row.insertCell().textContent = kernelUsb ? (item.kind === "storage" ? "블록 장치 미확인" : "열거됨") :
      item.kind === "keyboard" ? "HID 연결됨" :
      item.kind === "bluetooth" && usb?.bluetooth_keyboard?.state === "connected" ? "HID 키보드 연결됨" : "식별됨";
    results.push(row);
  }
  if (kernelUsb) {
    const paths = new Set(peripherals.map(item => item.path));
    for (const item of peripherals.filter(entry => entry.kind === "hub" && entry.path)) {
      const count = item.port_count ?? (item === rootHub ? hub?.port_count : null);
      if (!Number.isInteger(count) || count > 255) continue;
      for (let port = 1; port <= count; port++) {
        const path = item.path + "." + port;
        if (paths.has(path)) continue;
        const row = node("tr");
        row.dataset.port = port;
        row.dataset.path = path;
        row.insertCell().textContent = usbLocation({path, port});
        row.insertCell().textContent = "USB 데이터 장치 미열거";
        results.push(row);
      }
    }
  }
  if (hub) {
    const keyboard = usb.keyboard_device;
    if (keyboard && !peripherals.some(item => item.kind === "keyboard")) {
      const row = node("tr");
      row.dataset.port = keyboard.port;
      const name = usbNameCatalog.models[keyboard.vid + ":" + keyboard.pid] || "Boot Keyboard";
      row.insertCell().textContent = "포트 " + keyboard.port + " · " + name;
      row.insertCell().textContent = "HID 연결됨";
      results.unshift(row);
    }
    for (const [port, error] of Object.entries(hub.port_errors || {})) {
      const row = node("tr");
      row.dataset.port = port;
      row.insertCell().textContent = "포트 " + port;
      row.insertCell().textContent = "오류 " + error;
      results.push(row);
    }
  }
  element("usb-devices").replaceChildren(...results.sort((a,b) => kernelUsb && a.dataset.path && b.dataset.path
    ? a.dataset.path.localeCompare(b.dataset.path, "en", {numeric: true}) : Number(a.dataset.port) - Number(b.dataset.port)));
}

function usbLocation(item) {
  if (item.path) {
    const hops = item.path.split(".").slice(1);
    return hops.length ? "논리 포트 " + hops.join(".") + " (" + item.path + ")" : "USB 경로 " + item.path;
  }
  return item.port ? "포트 " + item.port : "직결";
}

function namedUsbPeripherals(host) {
  // Old exported captures contain USB codes and iProduct but no resolved names.
  return (host?.peripherals || []).map(item => {
    if (item.display_name) return item;
    const device = [item.device_class, item.device_subclass, item.device_protocol];
    const iface = [item.interface_class, item.interface_subclass, item.interface_protocol];
    const useDevice = device[0] === 9 || device.join("/") === "224/1/1" || !iface[0];
    const triple = useDevice ? device : iface;
    const className = usbNameCatalog.classes[triple[0]];
    const protocolName = usbNameCatalog.protocols[triple.join("/")];
    return { ...item, class_name: className, protocol_name: protocolName,
      class_descriptor: useDevice ? "device" : "interface",
      display_name: item.product || protocolName || className || usbNameCatalog.models[item.vid + ":" + item.pid] || item.label,
      model_name: usbNameCatalog.models[item.vid + ":" + item.pid],
      product_at_limit: !item.path && item.product?.length === 12 };
  });
}

function appendUsbIdentities(panel, host) {
  if (!host?.peripherals?.length) return;
  const formatByte = value => Number(value).toString(16).toUpperCase().padStart(2, "0");
  const rows = namedUsbPeripherals(host).map(item => {
    const product = node("span", item.product || "—");
    if (item.product_at_limit) product.title = "보드에서 읽은 USB 제품명 앞 12자";
    if (item.model_name) product.append(node("small", item.model_name, "usb-identity"));
    const classification = node("span", item.class_name || "—");
    const descriptor = item.class_descriptor;
    const codes = ["class", "subclass", "protocol"].map(key => item[descriptor + "_" + key]);
    if (codes.every(Number.isInteger)) classification.append(node("small",
      (descriptor === "device" ? "Device " : "Interface ") + codes.map(formatByte).join("/"), "usb-identity"));
    return { values: [usbLocation(item), product, classification, item.protocol_name || "—", item.vid + " / " + item.pid] };
  });
  panel.append(node("h2", "USB 장치 식별"), makeTable(
    ["연결 위치", "USB 제품명 (iProduct)", "USB 클래스", "프로토콜", "VID / PID"], rows));
}

function renderCommands() {
  const device = usb?.devices?.find(entry => entry.id === deviceSelection);
  const isSD = deviceSelection === "sd0";
  const allowedBuild = action => writeActions.has(action) ? observedBuild === "0x260B1403" :
    !extendedCommands.has(action) || ["0x260B1402", "0x260B1403"].includes(observedBuild);
  const linux = linuxMode || isLinuxCapture(current);
  const supported = linuxMode ? linuxActions : current?.linux_actions || [];
  const options = (!current && !liveServer) ? [] : linux ? (isSD ? linuxSdActions :
    deviceSelection === "usb-host" ? ["usb-info"] : ["usb-info", "usb-capacity", "usb-read"])
    .filter(action => supported.includes(action)) : (isSD ? [...Object.values(sdActions), ...sdTools] :
    radios[deviceSelection] ? [deviceSelection + "-scan", deviceSelection + "-results"] :
    deviceSelection === "usb-host" ? hostCommands : [...usbCommands, ...(device?.health?.commands || [])]).filter(allowedBuild);
  if (!options.includes(selectedCommand)) selectedCommand = options.includes("cmd13") ? "cmd13" : options[0];
  const list = element("commands");
  const scroll = list.scrollTop;
  const showCatalog = !linux && (liveServer || current) && isSD;
  const controls = (showCatalog && sdCatalog.length ? sdTools : options).map(action => commandButton(action));
  const catalog = showCatalog ? sdCatalog.map(([code, name, status]) => {
    const action = sdActions[code];
    if (action && allowedBuild(action)) return commandButton(action);
    return node("div", code + " (" + name + ") · " + (action ?
      "빌드 " + (writeActions.has(action) ? "0x260B1403" : "0x260B1402") + " 필요" : status || "웹 실행 미구현"),
      "command-reference");
  }) : [];
  list.replaceChildren(...catalog, ...controls);
  if (!controls.length && !catalog.length && showingPublished) {
    list.append(node("p", current ? "이 장치에서 확인된 명령이 없습니다." : publishedMessage, "command-reference"));
  }
  list.scrollTop = scroll;
  renderParameters();
  element("run").disabled = (!hardwareReady && !showingPublished) || busy || !selectedCommand;

  function commandButton(action) {
    const control = button(commandLabel(action, linux), () => {
      selectedCommand = action;
      renderCommands();
      if (showingPublished) inspectPublishedCommand();
    });
    control.setAttribute("aria-pressed", String(action === selectedCommand));
    control.disabled = (!liveServer && !showingPublished) || busy;
    return control;
  }
}

function renderParameters() {
  const action = selectedCommand;
  const linux = linuxMode || isLinuxCapture(current);
  const setVisible = (id, visible) => {
    element(id).hidden = !visible;
    element(id).labels[0].hidden = !visible;
  };
  setVisible("lba", !showingPublished && lbaActions.has(action));
  if (linux && ["read-block", "sd-cmd17"].includes(action)) element("lba").max = linuxSdMaxLba();
  else if (linux && action === "usb-read") {
    const device = usb?.devices?.find(d => d.id === deviceSelection);
    element("lba").max = Math.floor(0x7fffffff / (device?.logical_block_size || 512));
  } else element("lba").max = 0xffffffff;
  setVisible("blocks", action === "multi-read");
  setVisible("count", countActions.has(action));
  setVisible("stats", action === "statistics");
  setVisible("write-pattern", writeActions.has(action));
  element("run").textContent = showingPublished ? "측정 결과 보기" : writeActions.has(action) ? "선택 LBA 쓰기" : "Run selected";
  const rca = sdDevice?.rca;
  const rcaArg = rca ? rca + "0000" : "카드에서 자동 확인";
  const args = { cmd6: "0x00FFFFFF", cmd13: rcaArg, scr: "0x00000000", "sd-status": "0x00000000",
    "sd-written-blocks": "0x00000000" };
  if (!linux && ["read-block", "multi-read", "sd-write"].includes(action)) {
    const lba = element("lba").valueAsNumber;
    const address = lba * (sdDevice?.addressing === "byte" ? 512 : 1);
    args[action] = !sdDevice?.addressing ? "카드에서 주소 모드 확인"
      : Number.isInteger(address) && address >= 0 && address <= 0xFFFFFFFF
        ? "0x" + address.toString(16).toUpperCase().padStart(8, "0") : "LBA 범위 확인";
  }
  setVisible("sd-argument", !linux && Object.hasOwn(args, action));
  element("sd-argument").value = args[action] || "";
  const notes = {
    cmd6: "Mode 0 · 기능 설정 조회. ACMD51을 먼저 실행하세요.",
    cmd13: "RCA는 카드 초기화 결과에서 가져옵니다.",
    scr: "CMD55 인자는 " + rcaArg + "입니다.",
    "sd-status": "CMD55 인자는 " + rcaArg + "입니다.",
    "sd-written-blocks": "CMD55 인자는 " + rcaArg + "입니다. 카드에서 기록 블록 수를 읽습니다.",
    "usb-vpd-pages": "EVPD=1 · 페이지 0x00 · 할당 길이 64바이트",
    "usb-mode-sense": "DBD=1 · 현재 값 · 페이지 0x3F · 할당 길이 64바이트",
    "usb-format-capacities": "할당 길이 64바이트",
    "sd-write": "선택한 LBA의 512바이트를 같은 값으로 채운 뒤 읽어 비교합니다.",
    "usb-write": "선택한 LBA의 512바이트를 같은 값으로 채운 뒤 읽어 비교합니다.",
    "read-block": "512바이트 한 블록을 읽습니다.",
    "multi-read": "연속 512바이트 블록 1~2개를 읽고 CMD12로 종료합니다.",
    probe: "카드 초기화 시퀀스를 실행합니다."
  };
  element("parameter-note").textContent = showingPublished ? (action ? "선택하면 최근 측정 결과를 엽니다. 새 명령은 집 Workbench에서 실행하세요." : "") :
    !liveServer ? "보드 명령은 집의 실시간 Workbench에서 실행할 수 있습니다." :
    linuxMode && action === "sd-cmd17" ? "카드에 CMD17을 전송해 지정한 LBA의 512바이트를 읽고 SHA-256을 표시합니다. 최대 LBA " + element("lba").max :
    linuxMode && ["read-block", "usb-read"].includes(action) ? "논리 블록 하나를 읽고 SHA-256을 표시합니다. 최대 LBA " + element("lba").max :
    linuxMode && action === "cmd13" ? "Linux SD 진단 드라이버가 CMD13 상태와 CMD17 LBA 0의 CRC를 확인합니다." :
    linuxMode && !action ? "Refresh로 사용 가능한 장치를 확인하세요." : notes[action] || "";
}

function linuxSdMaxLba() {
  if (Number.isSafeInteger(sdDevice?.max_read_lba) && sdDevice.max_read_lba >= 0) return sdDevice.max_read_lba;
  const size = sdDevice?.logical_block_size || 512;
  const blocks = Math.floor((sdDevice?.capacity_bytes || Infinity) / size);
  return Math.min(blocks - 1, Math.floor(0x7fffffff / size));
}

function captureName(capture) {
  return capture.waveform?.command_label || commandLabel(capture.action, capture.transport === "Linux SSH") || "Snapshot";
}

function inspectPublishedCommand() {
  if (!current || !selectedCommand) return;
  if (["cmd13", "sd-card-status"].includes(selectedCommand) && current.registers?.CARD_STATUS) {
    tab = "Registers";
    register = "CARD_STATUS";
    selectedField = defaultField(register);
  } else if (selectedCommand === "sd-registers" && (current.sd_controller || current.registers?.CID)) {
    tab = "Registers";
    if (current.registers?.CID) {
      register = "CID";
      selectedField = defaultField(register);
    }
  } else if (selectedCommand === "sd-block-stats" && current.sd_block_stats) {
    tab = "Statistics";
  } else if (deviceSelection === "sd0") {
    tab = "SD Command Workbench";
  } else {
    tab = selectedCommand === "usb-read" ? "Raw Data" : "Ports";
  }
  render();
}

function captureTab(capture) {
  if (isLinuxCapture(capture) && capture.action === "sd-block-stats") return "Statistics";
  if (isLinuxCapture(capture) && capture.action === "sd-registers") return "Registers";
  if (isLinuxCapture(capture) && capture.action === "sd-card-status") return "Registers";
  if (isLinuxCapture(capture) && !Object.keys(capture.registers || {}).length) {
    if (capture.raw_hex) return "Raw Data";
    return capture.action === "ports" ? "Ports" : "Overview";
  }
  return defaultTab(capture.action);
}

function publishedInventory(sample) {
  const mount = path => sample.storage.find(entry => entry?.mount === path);
  const filesystem = entry => entry ? {summary: [entry.fs, entry.mount].filter(Boolean).join(" · ")} : null;
  const card = sample.sdCard;
  const sdMount = mount("/media/sd");
  // Older feeds only reported the size of the mounted filesystem, not the card.
  const present = Boolean(card || (!Object.hasOwn(sample, "sdCard") && sdMount));
  const device = {id: "sd0", present, ready: Boolean(sdMount && present), product_name: card?.device,
    capacity_bytes: card?.capacityBytes, card_type: card?.cardType || "SD (종류 미확인)",
    logical_block_size: card?.logicalBlockBytes, sd_cli: card?.sdCli === true,
    filesystem: present ? filesystem(sdMount) : null};

  const nodes = (Array.isArray(sample.usb) ? sample.usb : []).filter(entry =>
    /^\d+-\d+(?:\.\d+)*$/.test(entry?.id) &&
    /^[\da-f]{4}$/i.test(entry.vendorId) && /^[\da-f]{4}$/i.test(entry.productId));
  const peripherals = [], devices = [];
  const usbMount = mount("/media/usb");
  for (const entry of nodes) {
    const interfaces = Array.isArray(entry.interfaces) ? entry.interfaces.filter(Boolean) : [];
    const hubIface = interfaces.find(i => i.class === 9);
    const storageIface = interfaces.find(i => i.class === 8);
    const iface = hubIface || storageIface || interfaces[0] || {};
    const isHub = hubIface || entry.deviceClass === 9 || entry.portCount > 0 || nodes.some(child => child.id.startsWith(entry.id + "."));
    const blocks = Array.isArray(entry.blockDevices) ? entry.blockDevices.filter(block => /^sd[a-z]+$/.test(block)) : [];
    const item = {path: entry.id, port: entry.id.includes(".") ? Number(entry.id.split(".").at(-1)) : 0,
      kind: isHub ? "hub" : blocks.length || storageIface || entry.deviceClass === 8 ? "storage" : "generic",
      port_count: entry.portCount, label: "USB 장치", product: entry.product,
      vid: "0x" + String(entry.vendorId).toUpperCase(), pid: "0x" + String(entry.productId).toUpperCase(),
      device_class: entry.deviceClass, device_subclass: entry.deviceSubclass, device_protocol: entry.deviceProtocol,
      interface_class: iface.class, interface_subclass: iface.subclass, interface_protocol: iface.protocol};
    peripherals.push(item);
    for (const block of blocks) {
      const blockPath = "/dev/" + block;
      const mounted = usbMount?.device?.replace(/\d+$/, "") === blockPath;
      devices.push({id: blockPath, ready: true, present: true, product: entry.product, usb_path: entry.id,
        filesystem: mounted ? filesystem(usbMount) : null});
    }
  }
  // A mount in an older sample proves storage existed, but does not identify a hub port.
  if (usbMount && !devices.some(entry => entry.filesystem)) {
    devices.push({id: usbMount.device, present: true, ready: true, product: "USB 저장장치 (경로 미확인)", filesystem: filesystem(usbMount)});
  }
  const rootHub = peripherals.find(item => item.kind === "hub" && item.port === 0);
  const usb = {state: "Linux USB", peripherals, devices,
    hub: rootHub ? {path: rootHub.path, port_count: rootHub.port_count} : null};
  const decoded = {"Linux": [sample.system.kernel, sample.system.arch].filter(Boolean).join(" "),
    "SD 규격 (전체 용량 기준)": card?.cardType || "미확인", "USB 데이터 장치": nodes.length};
  if (card) decoded["SD 전체 용량 (bytes)"] = card.capacityBytes;
  if (device.filesystem) decoded["SD 파일시스템"] = device.filesystem.summary;
  const diagnostics = sample.workbench || {};
  // Older readings prove the mounted devices but carry no SD diagnostic-driver capability.
  const legacyActions = ["usb-info", ...(device.present ? ["identify", "read-block"] : []),
    ...(devices.length ? ["usb-capacity", "usb-read"] : [])];
  return {source: "PUBLISHED", transport: "GitHub Pages", action: "refresh", captured_at: sample.capturedAt, device, usb, decoded,
    linux_actions: Array.isArray(diagnostics.linux_actions) ? diagnostics.linux_actions : legacyActions,
    registers: diagnostics.registers || {}, registerValidity: diagnostics.registerValidity || {},
    sd_controller: diagnostics.sd_controller, sd_block_stats: diagnostics.sd_block_stats,
    sd_diagnostic: diagnostics.decoded || {}, port_status: diagnostics.ports || {},
    storage: sample.storage, network: sample.network || []};
}

function showPublished() {
  const switching = !showingPublished;
  showingPublished = true;
  current = publishedCapture;
  waveformCapture = portCapture = null;
  if (switching || !current) {
    tab = "Overview";
    search = "";
  }
  if (switching || !register || !Object.hasOwn(current?.registers || {}, register)) {
    register = Object.keys(current?.registers || {})[0] || "";
    selectedField = defaultField(register);
  } else if (!selectedField) selectedField = defaultField(register);
  usb = current?.usb || null;
  updateDevice(current?.device || {id: "sd0"});
  if (!current || (deviceSelection !== "usb-host" && !usb?.devices.some(item => item.id === deviceSelection))) {
    deviceSelection = "sd0";
  }
  element("inventory-source").textContent = current ? publishedStale ? "이전 측정" : "보드 측정" : "미확인";
  element("mode").textContent = current ? publishedStale ? "이전 측정" : "Linux 측정" : "측정 대기";
  element("connection").textContent = publishedMessage;
  element("export").disabled = !current;
  renderDevices();
  renderCommands();
  render();
}

if (publishedPage) {
  document.addEventListener("de2-remote-reading", ({detail}) => {
    const sample = detail.reading.snapshot;
    publishedStale = detail.stale || !sample;
    if (detail.visibility !== "private") {
      publishedCapture = null;
      publishedMessage = "이 피드는 시스템 요약만 제공합니다.";
    } else {
      if (sample) publishedCapture = publishedInventory(sample);
      publishedMessage = publishedCapture ? (publishedStale ? "이전 보드 측정 · " : "보드 측정 · ") +
        new Date(publishedCapture.captured_at).toLocaleString("ko-KR") : "아직 보드 측정값이 없습니다.";
    }
    if (showingPublished) showPublished();
  });
  document.addEventListener("de2-remote-message", ({detail}) => {
    if (detail.locked) {
      publishedCapture = null;
      for (const side of ["A", "B"]) if (comparison[side]?.source === "PUBLISHED") comparison[side] = null;
    }
    publishedMessage = detail.message;
    publishedStale = true;
    if (showingPublished) showPublished();
  });
  element("refresh").addEventListener("click", showPublished);
}

function choose(capture, { preferredTab } = {}) {
  showingPublished = false;
  current = capture;
  waveformCapture = validWaveform(capture.waveform) ? capture.waveform : null;
  if (!liveServer) {
    observedBuild = capture.build || null;
    portCapture = null;
    updateDevice(capture.device || { id: "sd0" });
    usb = capture.usb || (capture.usb_device ? { devices: [capture.usb_device] } : null);
    selectDevice(capture.usb_device?.id || "sd0");
    if (isLinuxCapture(capture) && linuxSdActions.includes(capture.action)) {
      selectedCommand = capture.action;
      renderCommands();
    }
    const connection = element("connection");
    element("inventory-source").textContent = capture.example === true ? "예시" : "저장된 측정";
    connection.textContent = capture.example === true
      ? "장치와 레지스터의 표시 예시입니다. 저장한 측정값은 Open Results…에서 열 수 있습니다."
      : "저장한 측정 결과 · " + new Date(capture.captured_at).toLocaleString("ko-KR");
    if (location.protocol === "file:" && connection.dataset.liveUrl) {
      const link = node("a", "실시간 Workbench 열기");
      link.href = connection.dataset.liveUrl;
      connection.append(" · ", link);
    }
  }
  if (capture.action === "ports") portCapture = capture;
  register = Object.keys(capture.registers || {})[0] || "";
  selectedField = defaultField(register);
  search = "";
  if (preferredTab) tab = preferredTab;
  element("mode").textContent = capture.example === true ? "OFFLINE · 예시" :
    liveServer && capture.source === "LIVE" ? (linuxMode ? "Linux SSH" : "LIVE") : "OFFLINE";
  element("export").disabled = false;
  render();
}

function addCapture(capture, preferredTab) {
  history = [capture, ...history.filter(item => !(item.captured_at === capture.captured_at &&
    item.action === capture.action && item.source === capture.source &&
    (item.example === true) === (capture.example === true)))].slice(0, 30);
  try { sessionStorage.setItem(historyKey, JSON.stringify(history)); }
  catch { /* The current capture remains in memory. */ }
  choose(capture, { preferredTab });
}

function numericRegister(id) {
  const raw = current?.registers?.[id];
  const definition = definitions[id];
  if (!definition || typeof raw !== "string" || !/^0x[0-9a-f]+$/i.test(raw)) return null;
  const length = Math.ceil(definition.bit_width / 8);
  const encoded = raw.slice(2);
  if (encoded.length > length * 2 ||
      (definition.byte_order === "little" && encoded.length !== length * 2)) return null;
  const bytes = encoded.padStart(length * 2, "0").match(/../g);
  const ordered = definition.byte_order === "little" ? [...bytes].reverse() : bytes;
  return { definition, bytes, value: BigInt("0x" + ordered.join("")) };
}

function fieldInterpretation(field, value, bytes, order) {
  const kind = field.value_encoding;
  const code = value.toString();
  const shown = "0x" + value.toString(16).toUpperCase().padStart(Math.ceil(field.bit_width / 4), "0");
  if (kind === "enum") return field.enumerated_values?.[code] || "UNKNOWN / reserved";
  if (kind === "opaque") return "UNKNOWN / uninterpreted";
  if (kind === "hex") return shown;
  if (kind === "mask") {
    if (!field.bit_values) return shown;
    const active = Array.from({ length: field.bit_width }, (_, bit) => bit)
      .filter(bit => (value >> BigInt(bit)) & 1n)
      .map(bit => field.bit_values[bit] || "UNKNOWN bit" + bit);
    return shown + " · " + (active.join(", ") || "none reported");
  }
  if (kind === "sd_transfer_speed" || kind === "sd_taac") {
    const encoded = Number(value);
    const scale = field.multiplier_tenths[encoded >> 3 & 15];
    const unit = field.unit_values[encoded & 7];
    return !(encoded & 128) && scale && unit ? (scale * unit / 10) + " " + field.unit : "UNKNOWN / reserved";
  }
  if (kind === "sd_nsac") return (value * 100n) + " SD clock cycles";
  if (kind === "pow2") return value <= 31n ? (1n << value) + " bytes" : "UNKNOWN (exponent outside supported range)";
  if (kind === "revision") return (value >> 4n) + "." + (value & 15n);
  if (kind === "sd_date") {
    const month = Number(value & 15n);
    return month >= 1 && month <= 12
      ? (2000n + (value >> 4n)) + "-" + String(month).padStart(2, "0") : "UNKNOWN / invalid month";
  }
  if (kind === "ascii" || kind === "ata_string") {
    const count = Math.ceil(field.bit_width / 8);
    const offset = Math.floor(field.bit_offset / 8);
    const encoded = order === "big" ? shown.slice(2).padStart(count * 2, "0").match(/../g) :
      bytes.slice(offset, offset + count);
    return encoded.map((byte, index) => {
      const code = parseInt(kind === "ata_string" ? encoded[index ^ 1] : byte, 16);
      return code >= 32 && code <= 126 ? String.fromCharCode(code) : code === 0 ? "\0" : "�";
    }).join("").replace(/^[ \0]+|[ \0]+$/g, "");
  }
  return code;
}

function readFields(id) {
  const data = numericRegister(id);
  if (!data) return [];
  const { definition, value, bytes } = data;
  const values = Object.fromEntries(definition.fields.map(field => [field.field_name,
    (value >> BigInt(field.bit_offset)) & ((1n << BigInt(field.bit_width)) - 1n)]));
  const version = current.registerVersions?.[id];
  const supported = (!version || version === definition.register_version) && id !== "CSD_UNKNOWN" &&
    (id !== "CSD_V1" || value >> 126n === 0n) && (id !== "CSD_V2" || value >> 126n === 1n) &&
    (id !== "SCR" || value >> 60n === 0n) &&
    (id !== "CMD6_STATUS" || [0n, 1n].includes(values.DATA_STRUCTURE_VERSION));
  return definition.fields.map(field => {
    const bits = values[field.field_name];
    const high = field.bit_offset + field.bit_width - 1;
    const range = "[" + high + ":" + field.bit_offset + "]";
    const condition = field.condition;
    let known = supported || ["CSD_STRUCTURE", "SCR_STRUCTURE", "DATA_STRUCTURE_VERSION"].includes(field.field_name);
    if (condition) {
      const actual = values[condition.field];
      known = known && actual !== undefined && (condition.equals !== undefined
        ? actual === BigInt(condition.equals) : actual >= BigInt(condition.minimum));
    }
    if (field.minimum_encoding !== undefined) known = known && bits >= BigInt(field.minimum_encoding);
    if (field.maximum_encoding !== undefined) known = known && bits <= BigInt(field.maximum_encoding);
    const decoded = known ? fieldInterpretation(field, bits, bytes, definition.byte_order)
      : "UNKNOWN (unsupported structure/version)";
    return { field, range, decoded, raw: hex(bits), binary: bits.toString(2).padStart(field.bit_width, "0"), id };
  });
}

function visibleBits(bits) {
  return bits.length <= 64 ? bits : bits.slice(0, 32) + " … " + bits.slice(-32);
}

function defaultField(id) {
  const preferred = { CARD_STATUS: "CURRENT_STATE", USB_BOT_CSW: "STATUS",
    SCSI_READ_CAPACITY_10: "BLOCK_LENGTH", SCSI_INQUIRY: "RMB", SCSI_READ_10_CDB: "LBA",
    SCSI_SENSE_FIXED: "SENSE_KEY", SCSI_SENSE_DESCRIPTOR: "SENSE_KEY" };
  return preferred[id] || definitions[id]?.fields.find(field => field.value_encoding !== "opaque")?.field_name || "";
}

function describe(row) {
  if (!row) {
    element("description").replaceChildren(node("h3", "NO DATA"), node("p", "레지스터 필드를 선택하면 원본 비트와 해석을 확인할 수 있습니다."));
    return;
  }
  const { field, range } = row;
  const children = [
    node("h3", field.field_name), node("p", row.id + " · Bits " + range + " · " + field.bit_width + " bits"),
    node("p", "Raw: " + row.raw + " · Decoded: " + row.decoded),
    node("h4", "비트 해석 · MSB → LSB"), node("code", visibleBits(row.binary))
  ];
  if (field.unit) children.push(node("p", "단위 · " + field.unit));
  if (field.bit_width <= 32) {
    children.push(makeTable(["Bit", "값", "의미"], Array.from(row.binary, (bit, index) => {
      const relative = field.bit_width - 1 - index;
      return { values: [field.bit_offset + relative, bit,
        field.bit_width === 1 ? row.decoded : field.bit_values?.[relative] || ""] };
    })));
    const codes = Object.entries(field.enumerated_values || {});
    if (codes.length && field.bit_width > 1) {
      children.push(node("h4", "필드 인코딩"), makeTable(["비트열", "해석"], codes.map(([value, meaning]) => ({
        values: [BigInt(value).toString(2).padStart(field.bit_width, "0"), meaning],
        selected: BigInt(value) === BigInt(row.raw)
      }))));
    }
  }
  children.push(node("h4", "나타내는 정보"), node("p", field.description_ko || field.meaning_ko || "N/A"),
    node("h4", "유효 값과 예약 값"), node("p", (field.valid_values || "N/A") + " / " + (field.reserved_values || "N/A")),
    node("p", field.register_version || ""));
  const spec = field.specification_reference;
  if (spec?.url?.startsWith("https://")) {
    const link = node("a", spec.title);
    link.href = spec.url;
    link.target = "_blank";
    link.rel = "noopener";
    children.push(link, node("p", spec.section));
  }
  element("description").replaceChildren(...children);
}

function selectField(row) {
  register = row.id;
  selectedField = row.field.field_name;
  render();
}

const sdControllerLabels = {
  rca: "RCA", card_type: "카드 주소 지정 유형", sectors: "전체 섹터 수", write_protected: "쓰기 보호",
  flags: "카드 플래그", controller_status: "컨트롤러 상태", sequence: "작업 순번",
  last_cmd: "마지막 명령", arg: "마지막 명령 인자", response: "마지막 응답", response_crc: "명령 응답 CRC 상태",
  commands: "누적 명령 수", statuses: "누적 CMD13 수", data_cmd: "데이터 명령",
  data_arg: "데이터 명령 인자", data_bytes: "데이터 길이 (바이트)", data_crc: "데이터 CRC 레지스터",
  data_flags: "데이터 플래그", lba: "선택 LBA", staged_words: "준비된 쓰기 워드 수"
};
function controllerTable(controller) {
  const asHex = ["rca", "flags", "controller_status", "arg", "response", "data_arg", "data_crc", "data_flags"];
  return makeTable(["드라이버 필드", "항목", "측정값"], Object.entries(controller).map(([key, value]) => ({
    values: [key, sdControllerLabels[key] || key, asHex.includes(key) && Number.isInteger(value) ? hex(value) : value]
  })));
}

function registerPanel(all) {
  const ids = Object.keys(current.registers || {});
  const inner = node("div", undefined, "inner");
  if (!ids.length) {
    if (current.sd_controller) inner.append(node("h2", "SD 컨트롤러"), controllerTable(current.sd_controller));
    else inner.append(node("p", "이 결과에 레지스터 원본이 없습니다."));
    return inner;
  }
  let rows = all ? ids.flatMap(readFields) : readFields(register);
  if (all) {
    const input = node("input");
    input.type = "search";
    input.placeholder = "필드 이름 또는 한국어 설명 검색";
    input.setAttribute("aria-label", input.placeholder);
    input.value = search;
    input.addEventListener("input", () => {
      search = input.value;
      tableSlot.replaceChildren(fieldTable(rows.filter(({ id, field }) =>
        [id, field.field_name, field.description_ko].join(" ").toLowerCase().includes(search.toLowerCase())), all));
    });
    inner.append(input);
  } else {
    const select = node("select");
    select.setAttribute("aria-label", "레지스터");
    ids.forEach(id => select.add(new Option(id + " · " + (current.registerValidity?.[id] ||
    (current.example === true ? "예시" : current.source === "LIVE" ? "captured" : current.validity || "unknown")), id)));
    select.value = register;
    select.addEventListener("change", () => {
      register = select.value;
      selectedField = defaultField(register);
      render();
    });
    const raw = current.registers[register];
    const def = definitions[register];
    const picked = rows.find(row => row.field.field_name === selectedField);
    inner.append(select, node("p", register + " · " + (def?.bit_width || 0) + " bits · " +
      (def?.byte_order || "unknown") + "-endian · 원본 " + raw));
    const data = numericRegister(register);
    if (data) {
      const bits = data.value.toString(2).padStart(def.bit_width, "0");
      const binary = node("pre");
      if (picked) {
        const start = def.bit_width - picked.field.bit_offset - picked.field.bit_width;
        const end = start + picked.field.bit_width;
        binary.append(bits.slice(0, start), node("mark", bits.slice(start, end)), bits.slice(end));
      } else binary.textContent = bits;
      inner.append(binary);
    }
  }
  const tableSlot = node("div");
  if (all && search) rows = rows.filter(({ id, field }) =>
    [id, field.field_name, field.description_ko].join(" ").toLowerCase().includes(search.toLowerCase()));
  tableSlot.append(fieldTable(rows, all));
  inner.append(tableSlot);
  if (!all && current.sd_controller) inner.append(node("h2", "SD 컨트롤러"), controllerTable(current.sd_controller));
  return inner;
}

function fieldTable(rows, all) {
  return makeTable([all ? "Register / Field" : "Field", "Bits", "Width", "Raw", "Decoded", "Binary"], rows.map(row => {
    const name = row.field.field_name;
    const label = all ? row.id + " / " + name : name;
    return { values: [button(label, () => selectField(row), "row-button"),
      row.range, row.field.bit_width, row.raw, row.decoded, node("code", visibleBits(row.binary))],
      selected: register === row.id && selectedField === name };
  }));
}

function overview() {
  const device = current.usb_device || current.device;
  if (["Linux SSH", "GitHub Pages"].includes(current.transport)) {
    const panel = node("div", undefined, "inner");
    panel.append(pairs({"측정": showingPublished ? "보드 장치 목록" : captureName(current), "시각": current.captured_at,
      "연결": showingPublished ? "GitHub Pages" : current.transport,
      ...(current.lba != null ? {"LBA": current.lba} : {}),
      ...(current.bytes != null ? {"데이터 바이트": current.bytes} : {}), ...current.decoded}));
    appendUsbIdentities(panel, current.usb);
    return panel;
  }
  const data = {
    "Device": device?.id, "Mode / Source": current.source, "Command": captureName(current),
    "Generation / Session": device?.session ?? device?.generation, "Captured at": current.captured_at,
    "FPGA / Firmware": current.build, "PING": current.ping
  };
  if (current.usb) Object.assign(data, {
    "USB Host": current.usb.state, "USB LUNs": current.usb.devices.length,
    "USB Host error": current.usb.error_code
  });
  if (current.usb?.hub) {
    const hub = current.usb.hub;
    Object.assign(data, { "허브 VID / PID": hub.vid + " / " + hub.pid,
      "연결된 허브 포트": hub.connected_ports.join(", ") || "없음" });
  }
  if (current.usb?.keyboard_device) {
    const keyboard = current.usb.keyboard_device;
    Object.assign(data, { "키보드 VID / PID": keyboard.vid + " / " + keyboard.pid,
      "HID 폴링 횟수": keyboard.polls, "HID 입력 보고서 수": keyboard.reports });
  }
  if (current.usb_device) Object.assign(data, {
    "USB Host": current.usb_state || current.usb?.state, "Protocol": device.protocol,
    "Vendor": device.vendor, "Product": device.product, "Revision": device.revision,
    "VID / PID": device.vid + " / " + device.pid, "Speed": device.speed_mbps + " Mb/s",
    "Capacity": capacity(device.capacity_bytes), "Logical block size": device.logical_block_size,
    "Logical blocks": device.block_count, "Ready": device.ready, "Sense valid": device.sense_valid,
    "Sense key": device.sense_key, "ASC": device.asc, "ASCQ": device.ascq, "BOT status": current.bot_status,
    "BOT residue": current.bot_residue, "BOT error": current.bot_error, "SHA-256": current.sha256,
    "Storage protocol": device.health?.protocol, "Media": device.health?.media,
    "Bridge": device.health?.bridge, "SAT verified": device.health?.sat_verified,
    "SMART access": device.health?.health_access, "Health result": current.health_error,
    "NVMe vendor candidate": ["N/A", "ASMedia", "JMicron", "Realtek"][device.health?.nvme_vendor_candidate] || "N/A",
    "NVMe native diagnostics": "현재 펌웨어 미지원"
  });
  else if (device) Object.assign(data, { "Card type": device.card_type, "Product": device.product_name,
    "Capacity": capacity(device.capacity_bytes), "RCA": device.rca, "Ready": device.ready });
  for (const [name, label] of Object.entries({
    response_raw: "R1 · 원본", crc: "Response CRC", crc7_received: "CRC7 · 수신",
    crc7_calculated: "CRC7 · 계산", card_status: "Card Status", current_state: "CURRENT_STATE",
    ready_for_data: "READY_FOR_DATA", card_is_locked: "CARD_IS_LOCKED", error_bits: "오류 비트",
    argument: "Command argument", response_latency_us: "Response µs", lba: "LBA",
    bytes: "Data bytes", data_crc: "Data CRC16", error_code: "오류 코드",
    job_id: "Job ID", attempted: "시도", completed: "완료", requested: "요청", cancelled: "중단 요청"
  })) {
    if (Object.hasOwn(current, name) && current[name] !== null) data[label] = current[name];
  }
  const { attributes, raw_hex, ...details } = current.decoded || {};
  Object.assign(data, details);
  const devices = new Map();
  for (const entry of [current.device, ...(current.usb?.devices || []), current.usb_device]) {
    if (entry && filesystemSummary(entry)) devices.set(entry.id, entry);
  }
  if (!devices.size && !Array.isArray(attributes) && !current.usb?.peripherals?.length) return pairs(data);
  const panel = node("div", undefined, "inner");
  panel.append(pairs(data));
  appendUsbIdentities(panel, current.usb);
  if (devices.size) {
    const rows = [];
    for (const entry of devices.values()) {
      const info = entry.filesystem;
      rows.push({ values: [entry.id, filesystemSummary(entry), "", ""] });
      for (const volume of info?.volumes || []) {
        rows.push({ values: [info.scheme === "superfloppy" ? "전체 매체" : "P" + volume.index,
          volume.filesystem === "unknown" ? "미식별" : volume.filesystem, volume.start_lba, volume.block_count] });
      }
    }
    panel.append(node("h2", "파일시스템"), makeTable(["장치 / 파티션", "판별 결과", "시작 LBA", "블록 수"], rows));
  }
  if (Array.isArray(attributes)) panel.append(node("h2", "SMART Attributes"),
    makeTable(["ID", "Attribute", "Current", "Worst", "Raw"], attributes.map(attribute => ({
      values: [attribute.id, attribute.name, attribute.current, attribute.worst, attribute.raw_hex]
    }))));
  return panel;
}

function rawPanel() {
  const disk = current.usb?.devices?.find(d => d.id === deviceSelection);
  const payload = showingPublished && disk ? "" : rawPayload();
  if (!payload) return node("p", isLinuxCapture(current)
    ? "이 측정에는 원본 바이트가 없습니다. 집 웹의 블록 읽기는 LBA, 바이트 수와 SHA-256을 반환합니다."
    : "이 기록에 Raw Binary가 없습니다.", "inner");
  const bytes = payload.match(/../g);
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const slice = bytes.slice(i, i + 16);
    const chars = slice.map(byte => {
      const code = parseInt(byte, 16);
      return code >= 32 && code < 127 ? String.fromCharCode(code) : ".";
    });
    lines.push(i.toString(16).padStart(6, "0") + "  " +
      slice.join(" ").toUpperCase().padEnd(47) + "  " + chars.join(""));
  }
  const inner = node("div", undefined, "inner");
  if (current.raw_hex && current.sha256) inner.append(pairs({"LBA": current.lba, "SHA-256": current.sha256}));
  inner.append(node("p", (current.raw_hex ? "데이터" : register + " 레지스터") + " · " + bytes.length + " bytes · 원본 바이트 순서"), node("pre", lines.join("\n")));
  return inner;
}

function tracePanel() {
  const result = node("div", undefined, "inner");
  if (!Array.isArray(current.records)) {
    result.append(node("p", isLinuxCapture(current)
      ? "이 Linux 측정에는 SD 버스 이벤트 기록이 없습니다. Open Results…에서 Trace가 포함된 캡처를 열 수 있습니다."
      : "Supported Commands에서 Command Trace를 실행하세요."));
    return result;
  }
  result.append(node("p", "저장 " + current.retained + " / 전체 " + current.total + " · 드롭 " + current.dropped),
    makeTable(["Seq", "Event", "Command", "LBA", "FPGA ticks", "RCRC", "Error"],
      current.records.map(row => ({ values: [row.sequence_number, row.event_type,
        "CMD" + row.command_index, row.logical_lba, row.timestamp_ticks, row.response_crc, row.command_error] }))));
  return result;
}

const sdStatLabels = {
  read_ios: "완료한 읽기", read_merges: "병합된 읽기", read_sectors: "읽은 섹터 (512 B)",
  read_ms: "읽기 시간 (ms)", write_ios: "완료한 쓰기", write_merges: "병합된 쓰기",
  write_sectors: "쓴 섹터 (512 B)", write_ms: "쓰기 시간 (ms)", in_flight: "진행 중인 I/O",
  io_ms: "I/O 시간 (ms)", weighted_io_ms: "가중 I/O 시간 (ms)", discard_ios: "완료한 discard",
  discard_merges: "병합된 discard", discard_sectors: "discard 섹터 (512 B)", discard_ms: "discard 시간 (ms)",
  flush_ios: "완료한 flush", flush_ms: "flush 시간 (ms)"
};

function statisticsPanel() {
  if (isLinuxCapture(current) && !current.statistics) {
    const panel = node("div", undefined, "inner");
    if (current.sd_block_stats) {
      panel.append(node("h2", "SD 카드 전체 · /dev/de2sd0"), makeTable(["드라이버 필드", "항목", "값"],
        Object.entries(current.sd_block_stats).map(([key, value]) => ({values: [key, sdStatLabels[key] || key, value]}))));
    }
    const measured = (current.storage || []).filter(s => s.io);
    if (measured.length) panel.append(makeTable(["마운트", "누적 읽기", "읽은 바이트", "누적 쓰기", "쓴 바이트"],
      measured.map(s => ({values: [s.mount, s.io.reads, s.io.readBytes, s.io.writes, s.io.writtenBytes]}))));
    if (!panel.childElementCount) panel.append(node("p", "이 측정에는 저장장치 I/O 통계가 없습니다."));
    return panel;
  }
  if (["scan", "read-check", "usb-read-check"].includes(current.action)) {
    const { job_id, lba, requested, completed, attempted, error_code, range_summary: range } = current;
    return pairs({ "Job ID": job_id, "Start LBA": lba, "Requested": requested,
      "Completed": completed, "Attempted": attempted, "Error": error_code, ...range });
  }
  if (!current.statistics) return node("p", "Supported Commands에서 Timing / Error Statistics를 실행하세요.", "inner");
  const rows = { "Command": "CMD" + current.command_index, "Lost completions": current.lost_completions };
  for (const [key, stats] of Object.entries(current.statistics)) {
    if (stats && typeof stats === "object") {
      const rate = current.statistics.timer_hz;
      const us = ticks => ticks === null ? "N/A" : (ticks * 1000000 / rate).toFixed(3) + " µs";
      rows[key] = stats.valid_samples + " samples · " + [stats.min_ticks, stats.average_ticks, stats.max_ticks].map(us).join(" / ");
    } else rows[key] = stats;
  }
  return pairs(rows);
}

function workbench() {
  const panel = node("div", undefined, "inner");
  if (isLinuxCapture(current)) {
    const supported = (linuxMode ? linuxActions : current.linux_actions) || [];
    const options = linuxSdActions.filter(action => supported.includes(action));
    panel.append(node("h2", "SD 카드 명령"));
    if (!options.length) {
      panel.append(node("p", sdDevice?.present === false ? "보드에서 SD 카드를 감지하지 못했습니다." :
        "이 측정에서 지원을 확인한 SD 명령이 없습니다."));
    } else {
      const controls = node("div", undefined, "workbench-actions");
      for (const action of options) {
        const pick = button(commandLabel(action, true), () => {
          deviceSelection = "sd0";
          selectedCommand = action;
          renderDevices(); renderCommands(); render();
        });
        pick.setAttribute("aria-pressed", String(deviceSelection === "sd0" && selectedCommand === action));
        controls.append(pick);
      }
      panel.append(controls);
      if (deviceSelection === "sd0" && options.includes(selectedCommand)) {
        const diag = current.sd_diagnostic || (["cmd13", "sd-card-status"].includes(current.action) ? current.decoded : {});
        if (selectedCommand === "identify") {
          panel.append(pairs({"카드 규격": sdDevice?.card_type, "전체 용량 (bytes)": sdDevice?.capacity_bytes,
            "논리 블록 크기 (bytes)": sdDevice?.logical_block_size, "파일시스템": filesystemSummary(sdDevice) || "마운트 정보 없음"}));
        } else if (selectedCommand === "sd-registers") {
          if (current.sd_controller) {
            const rca = current.sd_controller.rca;
            panel.append(pairs({"CID (CMD2)": current.registers?.CID, "RCA (CMD3)": Number.isInteger(rca) ? hex(rca) : null}),
              button("레지스터와 컨트롤러 필드 보기", () => {
                register = current.registers?.CID ? "CID" : register;
                selectedField = defaultField(register); tab = "Registers"; render();
              }));
          } else panel.append(node("p", "이 측정에는 SD 레지스터 캡처가 없습니다."));
        } else if (selectedCommand === "sd-block-stats") {
          if (current.sd_block_stats) panel.append(statisticsPanel());
          else panel.append(node("p", "이 측정에는 SD 카드 전체의 I/O 통계가 없습니다."));
        } else if (["cmd13", "sd-card-status"].includes(selectedCommand)) {
          if (current.registers?.CARD_STATUS) {
            const status = {"CMD13 R1": current.registers.CARD_STATUS};
            if (diag["상태"]) status["상태"] = diag["상태"];
            if (diag.CURRENT_STATE != null) status.CURRENT_STATE = diag.CURRENT_STATE;
            if (diag.READY_FOR_DATA != null) status.READY_FOR_DATA = diag.READY_FOR_DATA;
            if (selectedCommand === "cmd13" && diag["CMD17 LBA"] != null) {
              Object.assign(status, {"CMD17 LBA": diag["CMD17 LBA"], "전송 (bytes)": diag["전송 (bytes)"], CRC16: diag.CRC16});
            }
            panel.append(pairs(status),
              button("레지스터 필드 보기", () => {
                register = "CARD_STATUS"; selectedField = defaultField(register); tab = "Registers"; render();
              }));
          } else panel.append(node("p", "이 측정에는 CMD13 R1 응답이 없습니다."));
        } else if (diag["CMD17 LBA"] != null) {
          panel.append(pairs({"CMD17 LBA": diag["CMD17 LBA"], "전송 (bytes)": diag["전송 (bytes)"],
            "CRC16": diag.CRC16, "Wire / software CRC": diag["Wire / software CRC"]}));
        } else if (current.action === selectedCommand && ["sd-cmd17", "read-block"].includes(selectedCommand) && current.bytes != null) {
          panel.append(pairs({"LBA": current.lba, "전송 (bytes)": current.bytes,
            "SHA-256": current.sha256 || current.decoded?.["SHA-256"]}));
        } else panel.append(node("p", "이 측정에는 SD 블록 읽기 결과가 없습니다."));
        if (linuxMode) {
          if (["sd-cmd17", "read-block"].includes(selectedCommand)) {
            const label = node("label", "LBA ");
            const lba = node("input");
            lba.type = "number"; lba.min = "0"; lba.max = String(linuxSdMaxLba());
            lba.value = element("lba").value;
            lba.addEventListener("input", () => { element("lba").value = lba.value; });
            label.append(lba); panel.append(label);
          }
          const execute = button("선택 명령 실행", () => run(selectedCommand));
          execute.disabled = busy || !hardwareReady;
          panel.append(execute);
        } else panel.append(node("p", "새 명령이나 다른 LBA 읽기는 집 Workbench에서 실행하세요."));
      }
      if (sdDevice?.sd_cli) {
        panel.append(node("p", "CMD24 (WRITE_BLOCK)는 SD 마운트를 모두 해제한 뒤 보드 셸의 de2-sd로 실행합니다."));
      }
    }
  }
  const actions = node("div", undefined, "workbench-actions");
  for (const side of ["A", "B"]) {
    actions.append(button("Set " + side, () => { comparison[side] = current; render(); }));
  }
  panel.append(node("p", showingPublished ? "현재 측정을 A/B에 지정해 이후 측정과 비교하세요." :
    "Capture History에서 결과를 선택해 A/B에 지정하세요."), actions);
  const { A, B } = comparison;
  const name = capture => capture ? captureName(capture) + " · " + capture.captured_at : "N/A";
  const rows = [{ values: ["Capture", name(A), name(B)] }];
  if (A && B) {
    const left = A.registers || {};
    const right = B.registers || {};
    for (const id of new Set([...Object.keys(left), ...Object.keys(right)])) {
      rows.push({ values: [id, left[id], right[id]], selected: left[id] !== right[id] });
    }
    for (const key of ["response_raw", "card_status", "data_crc", "bytes", "lba", "error_code"]) {
      if (key in A || key in B) rows.push({ values: [key, A[key], B[key]], selected: A[key] !== B[key] });
    }
  }
  panel.append(makeTable(["항목", "A", "B"], rows));
  return panel;
}

function portPanel() {
  const capture = portCapture;
  if (showingPublished && current) {
    const panel = node("div", undefined, "inner");
    panel.append(pairs({"측정 시각": current.captured_at, "SD 슬롯": current.device.present ? current.device.card_type : "미확인",
      ...current.port_status}));
    appendUsbIdentities(panel, current.usb);
    return panel;
  }
  if (capture?.transport === "Linux SSH") {
    const panel = node("div", undefined, "inner");
    panel.append(pairs({"측정 시각": capture.captured_at, ...capture.decoded}));
    appendUsbIdentities(panel, capture.usb);
    return panel;
  }
  if (linuxMode && !capture) return node("p", "Port Status를 눌러 보드의 포트 상태를 읽으세요.", "inner");
  const sd = capture?.device || (!liveServer && current?.device);
  const dev = capture?.usb_device_port;
  const host = capture?.usb || usb;
  const root = namedUsbPeripherals(host).find(item => item.port === 0);
  const status = [
    ["SD 슬롯", sd ? (sd.present ? sd.card_type + " · " + sd.product_name : "카드 없음") : "미조회", "네이티브 SD 읽기 및 진단"],
    ["USB Host · Type-A", host?.hub ? (root?.display_name || "Hub") + " · " + host.hub.port_count + "포트" : root?.display_name || host?.state || "미조회",
      "USB 장치 식별, 저장장치 및 HID 키보드 진단"],
    ["USB Device · Type-B", dev ? (dev.connected ? "연결됨 · " + dev.vid + "/" + dev.pid : "연결 없음") : "미조회", "Mac mini와 DE2 사이의 USB Bulk 진단 연결"],
    ["RS-232", "웹 전송 미연결", "펌웨어 UART 진단 전송용 · 시리얼 어댑터 연결 필요"],
    ["USB-Blaster · JTAG/AS", "웹에서 미사용", "FPGA 개발·프로그램용"],
    ["Ethernet · GPIO · PS/2 · AV", "M19 웹 진단 경로 없음", "별도 FPGA 로직 및 장치별 지원 필요"],
  ];
  const panel = node("div", undefined, "inner");
  panel.append(makeTable(["물리 포트", "관찰 상태", "역할"], status.map(values => ({ values }))));
  appendUsbIdentities(panel, host);
  if (dev) {
    panel.append(node("h2", "USB Device Link"), pairs({
      "조회 시각": capture.captured_at, "Configuration": dev.configuration,
      "Max packet": dev.max_packet, "Resets": dev.resets,
      "Controller errors": dev.controller_errors, "Bulk errors": dev.bulk_errors
    }));
  }
  return panel;
}

function keyboardPanel(panel, status, scan, actionable, directory) {
  const labels = {idle: status.bonded ? "등록됨 · 연결 대기" : "등록된 키보드 없음", connecting: "연결 중",
    authenticating: "인증 중", pin: "PIN 입력 대기", encrypting: "암호화 중", opening_hid: "HID 채널 연결 중",
    failed: "연결 실패", disconnecting: "연결 종료 중", connected: "연결됨", paired: "페어링 완료"};
  const target = scan.devices.find(peer => peer.address === status.address);
  panel.append(node("h3", "Bluetooth 키보드"), node("p", [
    status.available ? labels[status.state] : "어댑터 없음", target?.name, status.address,
    status.state === "failed" ? [status.error_text, "오류 " + hex(status.error)].filter(Boolean).join(" ") : "",
    status.state === "connected" ? "키 입력 " + status.key_presses + "회" : "",
    status.board_saved ? "DE2 NOR에 등록됨" : status.bonded ? ((status.controller_store_reported ?? status.persistent) ? "동글이 등록키 저장을 보고함" : "현재 세션에 등록됨") : ""
  ].filter(Boolean).join(" · ")));
  if (status.pin_prompt || status.state === "pin") {
    panel.append(node("p", "DE2 LCD에 표시된 6자리 PIN을 등록할 Bluetooth 키보드에서 입력하고 Enter를 누르세요."));
  } else if (!status.bonded && ["connecting", "authenticating"].includes(status.state)) {
    panel.append(node("p", "키보드를 페어링 모드로 유지하세요. DE2 LCD에 6자리 PIN이 나타나면 키보드에서 입력하고 Enter를 누르세요."));
  } else if (status.state === "connected") {
    panel.append(node("p", "키보드의 ↑·↓로 LCD 메뉴를 이동하고 Enter로 선택하세요."));
  }
  if (!actionable || !status.available || !status.address) return;
  const options = {address: status.address, expected: status.revision, generation: status.generation};
  if (!["idle", "failed", "disconnecting"].includes(status.state)) {
    const cancel = button(status.state === "connected" ? "연결 해제" : "연결 취소", () => run("keyboard-disconnect", false, options));
    cancel.disabled = busy;
    panel.append(cancel);
  }
  if (directory || !status.bonded) return;
  if (["failed", "idle"].includes(status.state)) {
    const reconnect = button(commands["keyboard-reconnect"], () => run("keyboard-reconnect", false, options));
    reconnect.disabled = busy;
    panel.append(reconnect);
  }
  if (["connected", "failed", "idle"].includes(status.state)) {
    const forget = button(commands["keyboard-forget"], () => {
      if (window.confirm((target?.name || status.address) + " 키보드의 등록 정보를 삭제할까요?")) run("keyboard-forget", false, options);
    });
    forget.disabled = busy;
    panel.append(forget);
  }
}

function bondPanel(panel, directory, scan, keyboard, actionable) {
  const flash = directory.board_storage;
  panel.append(node("h3", "등록된 장치"));
  const storage = flash.failed ? "DE2 NOR 저장 오류 " + hex(flash.error) :
    directory.saving ? "DE2 NOR에 저장 중" : directory.registry_ready ? "DE2 NOR 등록 목록" :
      flash.present ? "DE2 NOR 준비 대기" : "현재 세션 목록 · DE2 등록 저장소 미감지";
  panel.append(node("p", storage + " · " + directory.count + "개"));
  const idle = ["idle", "failed"].includes(directory.state);
  if (directory.role === "generic" && directory.address && directory.state !== "idle") {
    const names = {connecting:"연결 중", authenticating:"인증 중", pin:"PIN 입력 대기", encrypting:"암호화 중",
      disconnecting:"연결 종료 중", paired:"페어링 완료 · 암호화 연결됨", failed:"연결 실패"};
    const peer = scan.devices.find(entry => entry.address === directory.address);
    panel.append(node("p", [peer?.name, directory.address, names[directory.state], directory.error ?
      [directory.error_text, hex(directory.error)].filter(Boolean).join(" ") : ""].filter(Boolean).join(" · ")));
    if (directory.pin_prompt || directory.state === "pin") {
      panel.append(node("p", "장치 설명서에 지정된 PIN을 앞자리 0까지 DE2의 USB 키보드로 입력하고 Enter를 누르세요."));
      const help = node("details");
      help.append(node("summary", "DE2 보드 버튼으로 PIN 입력"), node("p", "KEY2·KEY3로 문자를 고르고 KEY1로 추가하세요. 초기 문자 0에서 ↑로 ‘Enter: send PIN’을 선택한 뒤 KEY1을 누르면 전송합니다. KEY0은 한 글자를 지우고, 입력이 비어 있으면 취소합니다."));
      panel.append(help);
    } else if (["connecting", "authenticating"].includes(directory.state)) {
      panel.append(node("p", "장치를 페어링 모드로 유지하세요. PIN 요청이 뜨면 DE2에서 장치 설명서의 PIN을 입력하세요."));
    }
    if (actionable && !idle && directory.state !== "disconnecting" && keyboard?.address === directory.address) {
      const cancel = button(directory.state === "paired" ? "연결 해제" : "연결 취소", () => run("keyboard-disconnect", false,
        {address: directory.address, generation: directory.generation, expected: keyboard.revision}));
      cancel.disabled = busy;
      panel.append(cancel);
    }
  }
  if (!directory.devices.length) return;
  panel.append(makeTable(["장치 이름", "Bluetooth 주소", "등록 유형", ...(actionable ? ["작업"] : [])],
    directory.devices.map((entry, row) => {
      const peer = scan.devices.find(d => d.address === entry.address && d.transport === "BR/EDR");
      const values = [peer?.name || "이름 미제공", entry.address, entry.role === "keyboard" ? "HID 키보드" : "BR/EDR 장치"];
      if (actionable) {
        const target = {row, expected: directory.revision, generation: directory.generation, address: entry.address};
        const actions = node("span");
        const reconnect = button("다시 연결", () => run("bluetooth-reconnect", false, target));
        reconnect.disabled = busy || !idle || !directory.available || directory.saving;
        const forget = button("등록 해제", () => {
          if (window.confirm((peer?.name || entry.address) + " 장치의 등록 정보를 삭제할까요?")) run("bluetooth-forget", false, target);
        });
        forget.disabled = busy || directory.saving || !idle;
        actions.append(reconnect, forget);
        values.push(actions);
      }
      return {values};
    })));
}

function radioPanel(kind) {
  const {key, tab: title} = radios[kind];
  const panel = node("div", undefined, "inner");
  const live = liveServer && !linuxMode && current?.source === "LIVE";
  const scan = (live && followedRadio === kind ? usb?.[key] : null) || current?.[key] || current?.usb?.[key] || (live ? usb?.[key] : null);
  const keyboard = kind === "bluetooth" && ((live && followedRadio === kind ? usb?.bluetooth_keyboard : null)
    || current?.bluetooth_keyboard || current?.usb?.bluetooth_keyboard);
  const directory = kind === "bluetooth" && ((live && followedRadio === kind ? usb?.bluetooth_bonds : null)
    || current?.bluetooth_bonds || current?.usb?.bluetooth_bonds);
  if (isLinuxCapture(current) && !scan) {
    const hardware = namedUsbPeripherals(current.usb || usb).filter(item => kind === "bluetooth"
      ? item.kind === "bluetooth" || item.protocol_name === "Bluetooth Programming Interface" ||
        [item.device_class, item.device_subclass, item.device_protocol].join("/") === "224/1/1" ||
        [item.interface_class, item.interface_subclass, item.interface_protocol].join("/") === "224/1/1"
      : item.kind === "wifi" || (item.vid === "0x0BDA" && item.pid === "0x8176"));
    if (hardware.length) appendUsbIdentities(panel, {peripherals: hardware});
    if (kind === "wifi") {
      const network = (current.network || []).filter(net => /^wlan\d+$/.test(net.name));
      if (network.length) panel.append(makeTable(["인터페이스", "상태", "누적 수신 (bytes)", "누적 송신 (bytes)"],
        network.map(net => ({values: [net.name, net.state, net.rxBytes, net.txBytes]}))));
    }
    panel.append(node("p", "이 측정에 주변 " + title + " 검색 결과가 없습니다."));
    return panel;
  }
  panel.append(node("h2", "주변 " + title));
  if (!scan) {
    if (directory) bondPanel(panel, directory, {devices: []}, keyboard, false);
    if (keyboard && (!directory || directory.role === "keyboard")) keyboardPanel(panel, keyboard, {devices: []}, false, directory);
    if (!directory && !keyboard) panel.append(node("p", live ? "USB Host를 새로 고쳐 스캔 지원 여부를 확인하세요." :
      "이 캡처에 " + title + " 검색 결과가 없습니다."));
    return panel;
  }
  const labels = { absent: "동글 없음", ready: "스캔 대기", initializing: "무선 칩 초기화 중",
    scanning: kind === "wifi" ? "채널 스캔 중" : "장치 검색 중", complete: "스캔 완료", error: "스캔 오류" };
  const phase = {inquiry: "BR/EDR 장치 검색", le_scan: "LE 광고 수신", names: "장치 이름 확인"};
  const location = scan.port ? "USB Host 포트 " + scan.port : "USB Host 직결";
  const actionable = Boolean(live && keyboard && followedRadio === kind && keyboard.generation === usb?.generation && scan.generation === keyboard.generation);
  panel.append(node("p", [location, labels[scan.state], scan.state === "scanning" ? (kind === "wifi" ? "채널 " + scan.channel : phase[scan.phase]) : "",
    scan.state === "error" ? "오류 " + scan.error + " · 단계 " + scan.stage : ""].filter(Boolean).join(" · ")));
  if (live && scan.state !== "absent") {
    const scanButton = button(commands[kind + "-scan"], () => run(kind + "-scan"), "primary");
    const resultButton = button(commands[kind + "-results"], () => run(kind + "-results"));
    scanButton.disabled = busy || Boolean(keyboard && !["idle", "failed"].includes(keyboard.state));
    resultButton.disabled = busy;
    panel.append(scanButton, resultButton);
  }
  if (directory) bondPanel(panel, directory, scan, keyboard, actionable && directory.generation === keyboard.generation);
  if (keyboard && (!directory || directory.role === "keyboard" && directory.address)) keyboardPanel(panel, keyboard, scan, actionable, directory);
  if (scan.scan_id && scan.state !== "absent") {
    if (kind === "bluetooth") {
      const modes = [scan.classic_supported && "BR/EDR", scan.le_supported && "LE"].filter(Boolean);
      panel.append(node("p", [modes.join(" / "), "발견한 장치 " + scan.count + "개"].filter(Boolean).join(" · ")));
      if (scan.overflow) panel.append(node("p", "검색 목록이 가득 차 일부 관측 결과를 저장하지 못했습니다."));
      const register = actionable && keyboard.available && (directory ? 
        directory.generation === keyboard.generation && !directory.saving : !keyboard.bonded) &&
        ["idle", "failed"].includes((directory || keyboard).state) && scan.state === "complete";
      if (scan.devices.length) panel.append(makeTable(["장치 이름", "주소", "방식", "RSSI", ...(register ? ["등록"] : [])], scan.devices.map((d, row) => {
        const values = [d.name || "이름 미제공", d.address, d.transport, d.rssi == null ? "—" : d.rssi + " dBm"];
        if (register) {
          if (d.transport === "BR/EDR") {
            const target = {row, address: d.address, expected: scan.scan_id, generation: scan.generation};
            const saved = directory && directory.devices.find(entry => entry.address === d.address);
            const actions = node("span");
            if (directory && !saved) {
              const add = button("기기 등록", () => run("bluetooth-register", false, target));
              add.disabled = busy || directory.count >= 16;
              add.setAttribute("aria-label", (d.name || d.address) + " 기기 등록");
              actions.append(add);
            }
            if (!saved || saved.role !== "keyboard") {
              const title = directory ? "키보드로 연결" : "키보드 등록";
              const submit = button(title, () => run("keyboard-register", false, target));
              submit.setAttribute("aria-label", (d.name || d.address) + " " + title);
              submit.disabled = busy || (directory && !saved && directory.count >= 16);
              actions.append(submit);
            } else actions.append(node("span", "등록됨"));
            values.push(actions);
          } else values.push("—");
        }
        return {values};
      })));
      else if (scan.state === "complete") panel.append(node("p", "검색 가능한 장치를 찾지 못했습니다."));
      return panel;
    }
    const channels = Array.from({ length: 14 }, (_, i) => i + 1).filter(ch => scan.channel_mask & (1 << (ch - 1)));
    panel.append(node("p", "수신 비콘 " + scan.beacons + "개 · 발견 " + scan.count + "개 · 확인한 채널 " +
      (channels.join(", ") || "—")));
    if (scan.overflow) panel.append(node("p", "목록 64개가 차서 추가 비콘 " + scan.overflow + "개를 저장하지 못했습니다."));
    if (scan.networks.length) panel.append(makeTable(["SSID", "채널"], scan.networks.map(ap =>
      ({ values: [ap.hidden ? "(숨김 SSID)" : ap.ssid, ap.channel] }))));
    else if (scan.state === "complete") panel.append(node("p", "이번 스캔에서 수신한 SSID가 없습니다."));
  }
  return panel;
}

function render() {
  disconnectWaveform();
  element("tabs").replaceChildren(...tabs.map(label => {
    const control = button(label, () => {
      tab = label;
      followedRadio = current?.source === "LIVE" ? Object.keys(radios).find(kind => radios[kind].tab === tab) : null;
      render();
      if (followedRadio) watchMedia();
    });
    control.setAttribute("aria-current", String(tab === label));
    return control;
  }));
  element("history").replaceChildren(...history.map(capture => {
    const time = new Date(capture.captured_at);
    const label = (Number.isNaN(time.valueOf()) ? "" : time.toLocaleTimeString("ko-KR") + " · ") +
      captureName(capture) + " [" + (capture.example === true ? "예시" : capture.source) + "]";
    const preferred = tab === "SD Command Workbench" ? tab : captureTab(capture);
    return button(label, () => {
      followedRadio = null;
      choose(capture, { preferredTab: preferred });
      if (liveServer) {
        element("mode").textContent = "저장된 측정";
        element("connection").textContent = "선택한 측정 · " + time.toLocaleString("ko-KR") +
          " · Device Explorer는 마지막으로 조회한 장치 목록입니다.";
      }
    }, current === capture ? "selected" : "");
  }));
  describe(readFields(register).find(row => row.field.field_name === selectedField));
  const panels = { Overview: overview, Registers: () => registerPanel(false),
    Fields: () => registerPanel(true), "Raw Data": rawPanel, Trace: tracePanel, Statistics: statisticsPanel,
    "SD Command Workbench": workbench, Ports: portPanel, "Wi-Fi": () => radioPanel("wifi"), Bluetooth: () => radioPanel("bluetooth"),
    Waveform: () => waveformPanel(waveformCapture, current?.waveform_error || (isLinuxCapture(current)
      ? "이 Linux 측정에는 신호 파형이 없습니다. Open Results…에서 파형 캡처를 열 수 있습니다." : null)) };
  const surface = element("surface");
  surface.replaceChildren(current || (liveServer && (tab === "Ports" || tab === "Waveform")) ? panels[tab]() :
    node("p", showingPublished ? publishedMessage : linuxMode ? "Refresh로 Linux 보드의 SD·USB 장치를 읽으세요." :
      liveServer ? "Connect USB를 누르거나 저장한 결과를 여세요." : "Open Results…에서 저장한 결과를 여세요.", "inner"));
  if (tab === "Registers" || tab === "Fields") {
    const row = surface.querySelector("tbody .selected");
    const wrap = row?.closest(".table-wrap");
    if (wrap) wrap.scrollTop = Math.max(0, row.offsetTop - wrap.clientHeight / 2);
  }
}

async function watchMedia() {
  if (linuxMode || !hardwareReady || document.hidden || busy || mediaRequest || current?.source !== "LIVE" ||
      !(sdDevice?.filesystem_supported || usb?.filesystem_supported)) return;
  mediaRequest = (async () => {
    const response = await fetch("/api/media-watch", { method: "POST", headers: {
      "X-DE2-Action": "media-watch", "X-DE2-Media-Stamp": mediaStamp
    } });
    if (!response.ok) return;
    const { snapshot } = await response.json();
    if (current?.source !== "LIVE") return;
    mediaStamp = snapshot.media_stamp || "";
    if (snapshot.filesystem_supported === false) {
      if (sdDevice) updateDevice({ ...sdDevice, filesystem_supported: false, filesystem: null });
      if (usb) updateUsb({ ...usb, filesystem_supported: false, devices: usb.devices.map(device =>
        ({ ...device, filesystem_supported: false, filesystem: null })) });
    }
    if (snapshot.device) updateDevice(snapshot.device);
    if (snapshot.usb) updateUsb(snapshot.usb);
    const kind = followedRadio, radio = radios[kind];
    if (radio && tab === radio.tab && usb?.[radio.key] && !busy) {
      const action = kind + "-watch";
      const poll = await fetch("/api/" + action, { method: "POST", headers: { "X-DE2-Action": action } });
      if (!poll.ok) return;
      const data = await poll.json();
      if (followedRadio === kind && current?.source === "LIVE" && tab === radio.tab && !busy && data.snapshot[radio.key]?.generation === usb?.generation) {
        const keyboardChanged = data.snapshot.bluetooth_keyboard && data.snapshot.bluetooth_keyboard.state !== usb.bluetooth_keyboard?.state;
        usb = { ...usb, [radio.key]: data.snapshot[radio.key],
          ...(data.snapshot.bluetooth_keyboard ? {bluetooth_keyboard: data.snapshot.bluetooth_keyboard} : {}),
          ...(data.snapshot.bluetooth_bonds ? {bluetooth_bonds: data.snapshot.bluetooth_bonds} : {}) };
        if (keyboardChanged) renderDevices();
        render();
      }
    }
  })().catch(() => {}).finally(() => { mediaRequest = null; });
  await mediaRequest;
}

if (liveServer && !linuxMode) {
  setInterval(watchMedia, 4000);
  document.addEventListener("visibilitychange", watchMedia);
}

async function run(action, captureWaveform = false, keyboardTarget = null) {
  if (!hardwareReady || busy || (linuxMode && !linuxActions.includes(action))) return;
  const kind = keyboardTarget ? "bluetooth" : action.split("-")[0], radio = radios[kind];
  const job = ["read-check", "scan"].includes(action);
  const count = action === "multi-read" ? element("blocks") : countActions.has(action) ? element("count") : null;
  const lun = deviceSelection.startsWith("usb0:lun") ? deviceSelection.slice("usb0:lun".length) : "0";
  const parameter = lbaActions.has(action) ? element("lba") : action === "statistics" ? element("stats") : null;
  const pattern = writeActions.has(action) ? element("write-pattern").value.trim() : "";
  if (writeActions.has(action) && (!/^(?:\d{1,3}|0x[0-9a-f]{1,2})$/i.test(pattern) || Number(pattern) > 255)) {
    announce("쓰기 패턴은 0~255 또는 0x00~0xFF를 입력하세요.", true);
    return;
  }
  if (parameter && (parameter.value === "" || !parameter.reportValidity())) {
    announce("명령 번호 또는 LBA를 입력하세요.", true);
    return;
  }
  if (count && (count.value === "" || !count.reportValidity() ||
      (["read-check", "usb-read-check"].includes(action) && Number(count.value) < 2))) {
    announce(action === "multi-read" ? "CMD18 블록 수는 1~2입니다." : "Count 범위를 확인하세요.", true);
    return;
  }
  busy = true;
  if (radio) followedRadio = null;
  if (tab === "Waveform" || radio) render();
  hardwareControls.forEach(control => { control.disabled = true; });
  const progress = commandLabel(action) + (linuxMode ? " · DE2 SSH 응답 대기 중…" : " · 실행 중…");
  announce(progress);
  if (linuxMode) element("connection").textContent = progress;
  let observer;
  if (job) observer = setInterval(async () => {
    try {
      const response = await fetch("/api/job");
      const { job: active } = await response.json();
      if (busy && active?.action === action) {
        announce(commands[action] + " · " + active.completed + " / " + active.requested);
        element("cancel").disabled = false;
      }
    } catch { /* The command response reports network errors. */ }
  }, 400);
  try {
    const targetDevice = usb?.devices?.find(device => device.id === deviceSelection);
    if (mediaRequest) await mediaRequest;
    const response = await fetch(apiBase + action, { method: "POST", headers: {
      "X-DE2-Action": action, "X-DE2-Number": String(keyboardTarget?.row ?? parameter?.value ?? "0"),
      "X-DE2-Count": String(keyboardTarget?.expected ?? count?.value ?? "1"), "X-DE2-LUN": lun, "X-DE2-Capture": captureWaveform ? "1" : "0",
      "X-DE2-Pattern": pattern,
      ...(keyboardTarget ? {"X-DE2-Bluetooth-Address": keyboardTarget.address, "X-DE2-USB-Generation": String(keyboardTarget.generation)} :
        radio && usb ? { "X-DE2-USB-Generation": String(usb.generation) } :
        targetDevice ? { "X-DE2-USB-Generation": String(targetDevice.generation) } : {})
    }});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    let capture = data.snapshot;
    if (linuxMode) {
      if (capture.transport !== "Linux SSH" || capture.action !== action) throw new Error("Linux 진단 응답을 확인할 수 없습니다.");
      if (Array.isArray(capture.linux_actions)) linuxActions = capture.linux_actions;
      if (capture.device || capture.usb) element("inventory-source").textContent = "보드 측정";
      updateDevice(capture.device);
      updateUsb(capture.usb, capture.usb_device);
      renderCommands();
      element("connection").textContent = "Linux SSH · " + commandLabel(action) + " 완료 · " +
        new Date(capture.captured_at).toLocaleString("ko-KR");
      addCapture(capture, action === "refresh" ? tab : captureTab(capture));
      announce(commandLabel(action) + " 완료");
      return;
    }
    if (keyboardTarget && usb && usb.generation === capture.bluetooth_keyboard?.generation) {
      usb = {...usb, bluetooth_keyboard: capture.bluetooth_keyboard};
    }
    if (keyboardTarget && usb && capture.bluetooth_bonds?.generation === usb.generation) {
      usb = {...usb, bluetooth_bonds: capture.bluetooth_bonds};
    }
    if (radio && action === kind + "-scan") {
      const { generation, scan_id } = capture[radio.key];
      const until = Date.now() + 90000;
      while (["initializing", "scanning"].includes(capture[radio.key].state) && Date.now() < until) {
        choose(capture, { preferredTab: radio.tab });
        await new Promise(resolve => setTimeout(resolve, 600));
        const poll = await fetch("/api/" + kind + "-results", { method: "POST", headers: {
          "X-DE2-Action": kind + "-results", "X-DE2-USB-Generation": String(generation), "X-DE2-Number": String(scan_id)
        } });
        if (poll.status === 409) continue;
        const result = await poll.json();
        if (!poll.ok) throw new Error(result.error);
        capture = { ...result.snapshot, action };
      }
    }
    if (radio && usb && usb.generation === capture[radio.key]?.generation) usb = { ...usb, [radio.key]: capture[radio.key] };
    if (radio) followedRadio = kind;
    observedBuild = capture.build || observedBuild;
    updateDevice(capture.device);
    updateUsb(capture.usb, capture.usb_device);
    if (capture.device || capture.usb) element("inventory-source").textContent = "보드 측정";
    element("connection").textContent = "Transport: USB Bulk · Vendor Bulk 64B · Connected (FPGA confirmed) · Build " +
      capture.build + " · RV32";
    addCapture(capture, capture.waveform ? "Waveform" : defaultTab(action));
    if (radio && capture[radio.key]?.state === "error") announce("검색 오류 " + capture[radio.key].error + " · 단계 " + capture[radio.key].stage, true);
    else if (radio && ["scanning", "initializing"].includes(capture[radio.key]?.state)) announce("보드에서 검색 중입니다. 검색 결과에서 진행 상황을 확인하세요.");
    else if (capture.command_error) announce(commands[action] + " · " + capture.command_error, true);
    else if (capture.readback_verified === false) announce("쓰기 후 읽기 대조 실패" +
      (capture.readback_error ? " · " + capture.readback_error : ""), true);
    else if (capture.error_code && (writeActions.has(action) || job || action === "probe" || action.startsWith("usb-") || action.startsWith("wave-"))) {
      announce(commands[action] + " · " + (capture.health_error || "보드 결과 " + capture.error_code), true);
    }
    else if (capture.waveform_error) announce(commands[action] + " · " + capture.waveform_error, true);
    else announce("Ready · " + commands[action] + " 완료");
  } catch (error) {
    const message = commandLabel(action) + " 실패 · " + error.message;
    announce(message, true);
    if (linuxMode) {
      element("connection").textContent = message + (current ? " · 마지막 결과를 표시합니다." : "");
      if (current && (sdDevice || usb)) element("inventory-source").textContent = "이전 측정";
    }
  } finally {
    busy = false;
    if (keyboardTarget && current?.source === "LIVE") followedRadio = kind;
    if (tab === "Waveform" || radio) render();
    clearInterval(observer);
    element("cancel").disabled = true;
    hardwareControls.forEach(control => { control.disabled = false; });
    renderCommands();
  }
}

function rawPayload() {
  const value = current?.raw_hex || current?.registers?.[register]?.replace(/^0x/i, "");
  return typeof value === "string" && /^(?:[0-9a-f]{2})+$/i.test(value) ? value : "";
}

function download(name, content, type) {
  const link = node("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

element("export").addEventListener("click", () => {
  if (!current) return;
  const file = "de2-" + (current.action || "snapshot");
  if (element("format").value === "bin") {
    const raw = rawPayload();
    if (!raw) { announce("선택한 결과에 내보낼 원본이 없습니다.", true); return; }
    download(file + ".bin", Uint8Array.from(raw.match(/../g), byte => parseInt(byte, 16)), "application/octet-stream");
    download(file + ".bin.json", JSON.stringify(current, null, 2), "application/json");
  } else download(file + ".json", JSON.stringify(current, null, 2), "application/json");
});

function normalizeSnapshot(parsed) {
  if (validWaveform(parsed)) return { action: "waveform",
    captured_at: parsed.captured_at || new Date().toISOString(), waveform: parsed };
  const snapshot = parsed.snapshot || parsed;
  if (typeof snapshot?.action === "string" && Object.hasOwn(commands, snapshot.action) &&
      Number.isFinite(Date.parse(snapshot.captured_at))) {
    if (snapshot.waveform && !validWaveform(snapshot.waveform)) throw new Error("파형 샘플 형식이 올바르지 않습니다.");
    return snapshot;
  }
  if (snapshot?.schema_version !== 1 || !Array.isArray(snapshot.registers) ||
      !Number.isFinite(Date.parse(snapshot.capture_timestamp))) {
    throw new Error("DE2 Hardware Workbench의 Snapshot JSON을 선택하세요.");
  }
  const action = { status: "cmd13", "card-status": "cmd13", read: "read-block",
    "trace-dump": "trace", "timing-stats": "statistics", "error-stats": "statistics" }[snapshot.command] ||
    snapshot.command || "Snapshot";
  const registers = {};
  const registerValidity = {};
  const registerVersions = {};
  for (const row of snapshot.registers) {
    if (Object.hasOwn(definitions, row.register_id) && /^(?:0x)?[0-9a-f]+$/i.test(row.raw_hex)) {
      registers[row.register_id] = "0x" + row.raw_hex.replace(/^0x/i, "");
      registerValidity[row.register_id] = row.validity || "unknown";
      registerVersions[row.register_id] = row.register_version;
    }
  }
  return { ...snapshot.decoded, ...(snapshot.trace || {}), action, registers, registerValidity, registerVersions,
    build: snapshot.fpga_build_id, captured_at: snapshot.capture_timestamp,
    raw_hex: snapshot.raw_payload_hex, validity: snapshot.validity,
    statistics: snapshot.statistics, original_source: snapshot.source };
}

element("open").addEventListener("click", () => element("file").click());
element("file").addEventListener("change", async event => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error("2 MiB 이하의 Snapshot JSON을 선택하세요.");
    const snapshot = normalizeSnapshot(JSON.parse(await file.text()));
    addCapture({ ...snapshot, source: "OFFLINE" }, captureTab(snapshot));
    announce((snapshot.example === true ? "예시 · " : "OFFLINE · ") + file.name);
  } catch (error) {
    announce(error.message, true);
  } finally {
    event.target.value = "";
  }
});

element("sd-row").addEventListener("click", async () => {
  if (linuxMode && !hardwareReady) await initialLoad;
  selectDevice("sd0");
  if (linuxMode || isLinuxCapture(current)) {
    tab = "SD Command Workbench";
    render();
    if (linuxMode && !sdDevice) await run("refresh");
  }
});
element("usb-host").addEventListener("click", () => selectDevice("usb-host"));
renderDevices();
renderCommands();
element("connect").addEventListener("click", () => run("refresh"));
element("refresh").addEventListener("click", () => run("refresh"));
element("ping").addEventListener("click", () => run("ping"));
element("ports").addEventListener("click", () => run("ports"));
element("run").addEventListener("click", () => showingPublished ? inspectPublishedCommand() : run(selectedCommand, true));
element("lba").addEventListener("input", renderParameters);
element("cancel").addEventListener("click", async () => {
  if (!hardwareReady) return;
  element("cancel").disabled = true;
  try {
    const response = await fetch("/api/cancel", { method: "POST", headers: { "X-DE2-Action": "cancel" } });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    announce("중단 요청됨 · 실행 중인 읽기 응답을 기다리는 중…");
  } catch (error) { announce(error.message, true); }
});
render();

async function initialize() {
  if (!liveServer) {
    // Classic scripts can read adjacent files even when the browser disallows file:// fetches.
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./offline-data.js";
      script.onload = resolve;
      script.onerror = () => reject(new Error("offline-data.js 파일을 index.html과 같은 폴더에 두세요."));
      document.head.append(script);
    });
    const data = window.DE2_WORKBENCH_OFFLINE;
    if (!data?.registers || !Array.isArray(data.commands) || !data.latest?.snapshot) {
      throw new Error("오프라인 Workbench 데이터를 읽을 수 없습니다.");
    }
    definitions = data.registers;
    sdCatalog = data.commands;
    if (data.latest.usb_names) usbNameCatalog = data.latest.usb_names;
    const example = { ...data.latest.snapshot, source: "OFFLINE", example: true };
    element("example").hidden = false;
    element("example").addEventListener("click", () => choose(example, {preferredTab: captureTab(example)}));
    if (showingPublished) showPublished();
    else { renderDevices(); renderCommands(); render(); }
    return;
  }
  const [dictionary, latest, catalog] = await Promise.all(["./registers.json", apiBase + "latest", "./sd-commands.json"].map(async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error("웹 GUI 초기 데이터를 불러올 수 없습니다.");
    return response.json();
  }));
  if (!dictionary?.registers || !Array.isArray(catalog) || !latest || !Object.hasOwn(latest, "snapshot")) {
    throw new Error("Mac Workbench 서비스의 응답을 확인할 수 없습니다.");
  }
  definitions = dictionary.registers;
  sdCatalog = catalog;
  if (latest.usb_names) usbNameCatalog = latest.usb_names;
  if (linuxMode) linuxActions = latest.linux_actions;
  hardwareReady = true;
  hardwareControls.forEach(control => { control.disabled = false; });
  observedBuild = latest.snapshot?.build || observedBuild;
  updateDevice(latest.device);
  updateUsb(latest.usb);
  if (latest.device || latest.usb) element("inventory-source").textContent = "최근 측정";
  if (!current && latest.snapshot) {
    const usbDevice = latest.snapshot.usb_device;
    if (usbDevice && usb?.devices?.some(device => device.id === usbDevice.id)) {
      selectDevice(usbDevice.id);
      selectedCommand = latest.snapshot.action;
      renderCommands();
    }
    element("connection").textContent = linuxMode ? "Linux SSH · 마지막 측정 " +
      new Date(latest.snapshot.captured_at).toLocaleString("ko-KR") + " · Refresh로 다시 읽으세요." :
      "Transport: USB Bulk · Vendor Bulk 64B · Last confirmed / cached · Build " + latest.snapshot.build + " · RV32";
    const initialTab = captureTab(latest.snapshot);
    if (initialTab === "Bluetooth" && latest.usb?.bluetooth) followedRadio = "bluetooth";
    addCapture(latest.snapshot, initialTab);
    element("mode").textContent = "최근 측정";
    if (followedRadio === "bluetooth") watchMedia();
  }
  else render();
  renderCommands();
}

const initialLoad = initialize().catch(error => announce(error.message, true)).finally(() => { element("open").disabled = false; });
