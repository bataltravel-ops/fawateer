// Web Bluetooth printing to 58mm BLE ESC/POS printers (works in the Bluefy browser on iPhone).
import { toMono, rasterBands, receiptJob, chunk } from './core/escpos.js';

const SERVICES = [0x18F0, '49535343-fe7d-4ae5-8fa9-9fafd205e455', 0xFF00, 0xFFE0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', 0xFFF0, 0xAE30, 0xFFB0];
let device = null, ch = null;
// speed presets (bytes per write, ms pause): chosen in the printer page; never changed automatically
export const SPEEDS = { safe: [20, 4], normal: [100, 4], fast: [180, 0] };
export const getSpeed = () => localStorage.getItem('printerSpeed') || 'normal';
export const setSpeed = v => localStorage.setItem('printerSpeed', v);

export const isSupported = () => !!navigator.bluetooth?.requestDevice;
export const deviceName = () => device?.name || localStorage.getItem('printerName') || '';

export function errorText(e) {
  if (!isSupported()) return 'افتح التطبيق من متصفح Bluefy للطباعة';
  if (e?.name === 'NotFoundError') return 'لم يتم اختيار طابعة';
  if (e?.name === 'SecurityError') return 'المتصفح منع الاتصال بالطابعة';
  return 'تعذّر الاتصال بالطابعة، تأكد أنها مشغّلة وقريبة';
}

async function findChar(server) {
  for (const sv of SERVICES) {
    let service;
    try { service = await server.getPrimaryService(sv); } catch { continue; }
    const chars = await service.getCharacteristics();
    const c = chars.find(c => c.properties.writeWithoutResponse) || chars.find(c => c.properties.write);
    if (c) return c;
  }
  throw new Error('no writable characteristic');
}

// reuse the printer chosen before (no prompt) when the browser supports it
async function restore() {
  if (device || !navigator.bluetooth.getDevices) return;
  try {
    const name = localStorage.getItem('printerName');
    const list = await navigator.bluetooth.getDevices();
    device = list.find(d => d.name === name) || null;
    device?.addEventListener('gattserverdisconnected', () => { ch = null; });
  } catch {}
}

export async function connect(choose = false) {
  if (!isSupported()) throw new Error('unsupported');
  if (!choose) await restore();
  if (!device || choose) {
    device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
    localStorage.setItem('printerName', device.name || '');
    device.addEventListener('gattserverdisconnected', () => { ch = null; });
  }
  if (!device.gatt.connected || !ch) {
    const server = await device.gatt.connect();
    ch = await findChar(server);
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function write(bytes, size, pause) {
  const noResp = ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse;
  for (const part of chunk(bytes, size)) {
    if (noResp) { await ch.writeValueWithoutResponse(part); if (pause) await sleep(pause); }
    else if (ch.writeValueWithResponse) await ch.writeValueWithResponse(part);
    else { await ch.writeValue(part); await sleep(5); }
  }
}

export function canvasToJob(canvas) {
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return receiptJob(rasterBands(toMono(data, canvas.width, canvas.height), canvas.width, canvas.height, 24));
}

export async function printCanvases(canvases) {
  await connect(false);
  const [size, pause] = SPEEDS[getSpeed()] || SPEEDS.normal;
  for (const c of canvases) {
    const job = canvasToJob(c);
    try { await write(job, size, pause); }
    catch (e) {
      // connection dropped mid-copy: reconnect and print this copy again from the top (job starts with ESC @)
      ch = null; await connect(false);
      await write(job, size, pause);
    }
    await sleep(300);
  }
}

export async function shareCanvases(canvases, baseName) {
  const { shareOrDownload } = await import('./db.js');
  const blobs = await Promise.all(canvases.map(c => new Promise(r => c.toBlob(r, 'image/png'))));
  const files = blobs.map((b, i) => new File([b], `${baseName}-${i + 1}.png`, { type: 'image/png' }));
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (let i = 0; i < blobs.length; i++) await shareOrDownload(blobs[i], files[i].name);
}
