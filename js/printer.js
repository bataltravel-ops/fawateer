// Web Bluetooth printing to 58mm BLE ESC/POS printers (works in the Bluefy browser on iPhone).
import { toMono, rasterBands, receiptJob, chunk } from './core/escpos.js';

// BLE services used by common receipt printers (the browser only lets us open services listed here)
const SERVICES = [0x18F0, '49535343-fe7d-4ae5-8fa9-9fafd205e455', 0xFF00, 0xFFE0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  0xFFF0, 0xAE30, 0xAE00, 0xFFB0, 0xFFE5, 0xFEE7, 0xFF10, 0xFF80, 0xFFC0, 0xFFD0,
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', '0000ae3a-0000-1000-8000-00805f9b34fb', '0000ae3b-0000-1000-8000-00805f9b34fb'];
// what happened on the last attempt, shown to the user so a failure can be reported precisely
export const diag = { name: '', step: '', error: '', services: [] };
let device = null, ch = null;
// speed presets (bytes per write, ms pause): chosen in the printer page; never changed automatically
export const SPEEDS = { safe: [20, 4], normal: [100, 4], fast: [180, 0] };
export const getSpeed = () => localStorage.getItem('printerSpeed') || 'normal';
export const setSpeed = v => localStorage.setItem('printerSpeed', v);

// how to print on this phone: 'bluetooth' (direct) or 'share' (send the receipt image to a printing app)
export const getMode = () => localStorage.getItem('printMode') || 'bluetooth';
export const setMode = v => localStorage.setItem('printMode', v);

// all copies on one tall image with a cut line between them, so a helper app prints them in one go
export function joinCanvases(canvases) {
  if (canvases.length < 2) return canvases[0];
  const w = Math.max(...canvases.map(c => c.width)), gap = Math.round(w / 8);
  const out = document.createElement('canvas');
  out.width = w; out.height = canvases.reduce((a, c) => a + c.height, 0) + gap * (canvases.length - 1);
  const x = out.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, out.height);
  let y = 0;
  canvases.forEach((c, i) => {
    x.drawImage(c, 0, y); y += c.height;
    if (i < canvases.length - 1) { x.fillStyle = '#000'; for (let k = 0; k < w; k += 16) x.fillRect(k, y + gap / 2, 8, 2); y += gap; }
  });
  return out;
}

// open the phone's share window with the receipt as one image; false when the browser refused
export async function shareJoined(canvases, baseName) {
  const c = joinCanvases(canvases);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const files = [new File([blob], `${baseName}.png`, { type: 'image/png' })];
  if (!navigator.canShare?.({ files })) return false;
  try { await navigator.share({ files }); return true; }
  catch (e) { return e.name === 'AbortError'; }
}

export const isSupported = () => !!navigator.bluetooth?.requestDevice;
export const deviceName = () => device?.name || localStorage.getItem('printerName') || '';

export function errorText(e) {
  if (!isSupported()) return 'افتح التطبيق من متصفح Bluefy للطباعة';
  if (e?.name === 'NotFoundError' && diag.step === 'choose') return 'لم يتم اختيار طابعة';
  if (e?.name === 'SecurityError') return 'المتصفح منع الاتصال بالطابعة';
  if (e?.name === 'NoChar') return 'اتصلت بالطابعة لكن لم أجد طريقة الإرسال إليها';
  return 'تعذّر الاتصال بالطابعة، تأكد أنها مشغّلة وقريبة';
}
// technical details of the last failure, for a screenshot
export const diagText = () => [`الجهاز: ${diag.name || '—'}`, `المرحلة: ${{ choose: 'الاختيار', connect: 'الاتصال', services: 'البحث عن طريقة الإرسال', write: 'الإرسال' }[diag.step] || diag.step}`,
  `الخطأ: ${diag.error || '—'}`, `الخدمات: ${diag.services.join(', ') || 'لا شيء'}`].join('\n');

const short = u => String(u).replace(/^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/i, '$1').toUpperCase();

async function findChar(server) {
  let services = [];
  try { services = await server.getPrimaryServices(); } catch { /* some browsers only allow one by one */ }
  if (!services.length) for (const sv of SERVICES) { try { services.push(await server.getPrimaryService(sv)); } catch { /* not on this printer */ } }
  diag.services = services.map(s => short(s.uuid));
  for (const service of services) {
    let chars = [];
    try { chars = await service.getCharacteristics(); } catch { continue; }
    const c = chars.find(c => c.properties.writeWithoutResponse) || chars.find(c => c.properties.write);
    if (c) return c;
  }
  const e = new Error('no writable characteristic'); e.name = 'NoChar'; throw e;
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
  const fail = (step, e) => { diag.step = step; diag.error = `${e?.name || ''}: ${e?.message || e}`; throw e; };
  if (!device || choose) {
    diag.step = 'choose'; diag.services = [];
    try { device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES }); }
    catch (e) { fail('choose', e); }
    diag.name = device.name || '(بلا اسم)';
    ch = null; try { device.gatt.connected && device.gatt.disconnect(); } catch { /* ignore */ }
    localStorage.setItem('printerName', device.name || '');
    device.addEventListener('gattserverdisconnected', () => { ch = null; });
  }
  if (!device.gatt.connected || !ch) {
    let server;
    try { server = await device.gatt.connect(); }
    catch { try { await sleep(800); server = await device.gatt.connect(); } catch (e) { fail('connect', e); } } // iPhone often fails the first try
    try { ch = await findChar(server); } catch (e) { fail('services', e); }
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
      try { await write(job, size, pause); } catch (e2) { diag.step = 'write'; diag.error = `${e2?.name || ''}: ${e2?.message || e2}`; throw e2; }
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
