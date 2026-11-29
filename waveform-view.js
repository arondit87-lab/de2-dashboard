"use strict";
const sdWaveChannels = [
  ["SD_CLK", 0], ["SD_CMD", 1], ["SD_DAT0", 2], ["SD_DAT3", 3], ["CMD_OE", 4], ["DAT3_OE", 5]
];
const usbWaveChannels = [
  ["OTG_CS_N", 18], ["OTG_RD_N", 19], ["OTG_WR_N", 20], ["OTG_RST_N", 21],
  ["OTG_INT0", 22], ["OTG_INT1", 23], ["OTG_DREQ0", 24], ["OTG_DREQ1", 25],
  ["OTG_DACK0_N", 26], ["OTG_DACK1_N", 27], ["OTG_ADDR[0]", 16], ["OTG_ADDR[1]", 17],
  ...Array.from({ length: 16 }, (_, bit) => ["OTG_DATA[" + bit + "]", bit])
];
let waveformObserver = null;

function validWaveform(wave) {
  if (wave?.schema !== "de2.waveform.v1" || !["sd", "usb"].includes(wave.target) ||
      wave.clock_hz !== 50000000 || wave.trigger_tick !== 0 || !Number.isInteger(wave.end_tick) ||
      wave.end_tick < 0 || wave.end_tick > wave.clock_hz ||
      !Array.isArray(wave.samples) || !wave.samples.length || wave.samples.length > 2048) return false;
  const max = (1 << (wave.target === "sd" ? 6 : 28)) - 1;
  let past = -1;
  for (const sample of wave.samples) {
    if (!Array.isArray(sample) || sample.length !== 2) return false;
    const [tick, pins] = sample;
    if (!Number.isInteger(tick) || tick <= past || tick > wave.end_tick ||
        !Number.isInteger(pins) || pins < 0 || pins > max) return false;
    past = tick;
  }
  return wave.samples[0][0] === 0;
}

function waveformPanel(wave, error) {
  const panel = node("div", undefined, "inner");
  if (!wave) {
    panel.append(node("p", error || "지원되는 명령을 실행하면 파형이 여기에 표시됩니다."));
    return panel;
  }
  const legacy = wave.target === "sd" ? { status: "cmd13", read: "read-block" } : { read: "usb-read" };
  const code = legacy[wave.command] || wave.command;
  const label = wave.command_label || commands[code] || "명령 정보 미기록";
  const info = node("p", (wave.target === "sd" ? "SD 네이티브 1비트 · DAT1/DAT2 미배선" : "FPGA ↔ ISP1362 병렬 버스") +
    " · " + wave.samples.length + "개 전이 · 50 MHz · 캡처 #" + wave.capture_id +
    (wave.limited ? " · 캡처 버퍼 제한 도달" : ""));
  const tools = node("div", undefined, "wave-actions");
  const pan = node("input");
  pan.type = "range";
  pan.min = "0";
  pan.max = "1000";
  pan.value = "0";
  pan.disabled = true;
  pan.setAttribute("aria-label", "파형 시간 이동");
  const cursorLabel = node("output", "t = 0 µs");
  const canvas = node("canvas");
  canvas.setAttribute("aria-label", label + " 디지털 파형");
  const frames = wave.target === "sd" ? sdWaveChannels : usbWaveChannels;
  const scroller = node("div", undefined, "wave-scroller");
  scroller.append(canvas);
  let zoom = 1;
  let cursor = null;
  let view = { start: 0, span: 1, left: 0, width: 1 };
  function draw() {
    const width = Math.max(scroller.clientWidth, 520);
    const height = frames.length * 24 + 39;
    const left = wave.target === "sd" ? 92 : 118;
    const plot = width - left - 14;
    const scale = window.devicePixelRatio || 1;
    const end = Math.max(wave.end_tick, 1);
    const span = Math.max(1, end / zoom);
    const start = (end - span) * Number(pan.value) / 1000;
    view = { start, span, left, width: plot };
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.font = "11px ui-monospace, monospace";
    const x = tick => Math.max(left, Math.min(left + plot, left + ((tick - start) / span) * plot));
    for (let j = 0; j <= 4; j++) {
      const px = left + plot * j / 4;
      ctx.strokeStyle = "#d8e1e7";
      ctx.beginPath();
      ctx.moveTo(px, 23);
      ctx.lineTo(px, height - 9);
      ctx.stroke();
      ctx.fillStyle = "#536a78";
      ctx.textAlign = j === 4 ? "right" : "left";
      ctx.fillText(((start + span * j / 4) / 50).toFixed(span < 300 ? 2 : 1) + " µs", px, 15);
    }
    ctx.textAlign = "left";
    const samples = wave.samples;
    let first = 0;
    while (first + 1 < samples.length && samples[first + 1][0] <= start) first++;
    frames.forEach(([label, bit], channel) => {
      const y = 28 + 24 * channel;
      ctx.fillStyle = "#24394a";
      ctx.fillText(label, 5, y + 12);
      ctx.strokeStyle = "#eef1f3";
      ctx.beginPath();
      ctx.moveTo(left, y + 20);
      ctx.lineTo(left + plot, y + 20);
      ctx.stroke();
      ctx.strokeStyle = "#147d70";
      ctx.lineWidth = 1.35;
      ctx.beginPath();
      let previous = null;
      for (let i = first; i < samples.length && samples[i][0] <= start + span; i++) {
        const [tick, pins] = samples[i];
        const valid = wave.target !== "usb" || bit >= 16 || (pins & (3 << 19)) !== (3 << 19);
        if (!valid) { previous = null; continue; }
        const level = ((pins >>> bit) & 1) ? y + 2 : y + 15;
        const from = x(tick);
        if (previous === null) ctx.moveTo(from, level);
        else if (previous !== level) ctx.lineTo(from, level);
        ctx.lineTo(x(samples[i + 1]?.[0] ?? end), level);
        previous = level;
      }
      ctx.stroke();
      ctx.lineWidth = 1;
    });
    for (const [tick, color] of [[0, "#c05621"], [wave.sd_response?.first_sample_tick ?? null, "#5869a5"],
      [cursor, "#a34575"]]) {
      if (tick === null || tick < start || tick > start + span) continue;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x(tick), 19);
      ctx.lineTo(x(tick), height - 7);
      ctx.stroke();
    }
  }
  function setZoom(next) {
    zoom = next;
    pan.disabled = zoom === 1;
    draw();
  }
  tools.append(button("＋ 확대", () => setZoom(Math.min(zoom * 2, 128))),
    button("− 축소", () => setZoom(Math.max(zoom / 2, 1))),
    button("전체 보기", () => { pan.value = "0"; setZoom(1); }), pan, cursorLabel,
    button("파형 JSON 저장", () => download("de2-waveform-" + wave.capture_id + ".json",
      JSON.stringify(wave, null, 2), "application/json")));
  canvas.addEventListener("pointerdown", event => {
    const pixel = event.clientX - canvas.getBoundingClientRect().left;
    cursor = Math.round(view.start + view.span * Math.max(0, Math.min(1, (pixel - view.left) / view.width)));
    cursorLabel.textContent = "t = " + (cursor / 50).toFixed(2) + " µs";
    draw();
  });
  pan.addEventListener("input", draw);
  panel.append(node("h3", label), info);
  if (wave.sd_response) {
    const response = wave.sd_response;
    panel.append(node("p", "파형 R1 · " + response.raw + " · CRC7 " + response.crc7 +
      (response.crc_ok ? " 확인" : " 오류") +
      (response.matches_command_result === true ? " · 명령 결과와 일치" : "")));
  }
  panel.append(tools, scroller);
  if (wave.target === "usb") panel.append(node("p", "RD/WR가 모두 비활성인 구간의 DATA는 비워 표시합니다."));
  waveformObserver = new ResizeObserver(draw);
  waveformObserver.observe(scroller);
  return panel;
}

function disconnectWaveform() {
  waveformObserver?.disconnect();
  waveformObserver = null;
}
