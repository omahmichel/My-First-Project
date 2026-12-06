import { useEffect, useRef, useState } from "react";
import { useStore } from "../../context/StoreContext";
import { apiRequest } from "../../services/api";
import "../../styles/mini-mart-barcode.css";

export default function MiniMartBarcodeIntake({ value, onChange, onApply, onBlock, productId, disabled }) {
  const { business, activeBranchId } = useStore();
  const [devices, setDevices] = useState([]);
  const [cameraId, setCameraId] = useState("");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState(null);
  const video = useRef(null);
  const generation = useRef(0);
  const controller = useRef(null);
  const lookupRef = useRef(null);
  const callbacks = useRef({ onBlock, onChange, onApply });
  callbacks.current = { onBlock, onChange, onApply };

  useEffect(() => {
    setBusy(false); setResult(null); setMessage(""); setScanning(false);
    callbacks.current.onBlock(false);
    return () => {
      generation.current += 1;
      controller.current?.abort();
    };
  }, [business.id, activeBranchId]);

  function changeCode(code) {
    generation.current += 1;
    controller.current?.abort();
    setBusy(false); setResult(null); setMessage("");
    callbacks.current.onBlock(false);
    callbacks.current.onChange(code);
  }

  async function lookup(raw) {
    const code = String(raw).trim();
    setScanning(false);
    changeCode(code);
    if (!/^(?:[0-9]{8}|[0-9]{12,14})$/.test(code)) {
      setMessage("Use an 8, 12, 13 or 14 digit product barcode. You can also enter it manually.");
      return;
    }
    const ticket = ++generation.current;
    const aborter = new AbortController(); controller.current = aborter;
    const timer = setTimeout(() => aborter.abort(), 20000);
    setBusy(true); callbacks.current.onBlock(true);
    setMessage(`Barcode received: ${code}. Looking up product…`);
    try {
      const query = new URLSearchParams({ barcode: code });
      if (activeBranchId) query.set("branchId", activeBranchId);
      const response = await apiRequest(`/businesses/${business.id}/barcode-lookup/?${query}`, { signal: aborter.signal });
      if (ticket !== generation.current) return;
      setResult(response);
      if (response.status === "existing") {
        const other = response.matches.filter(p => String(p.id) !== String(productId));
        callbacks.current.onBlock(other.length > 0);
        setMessage(other.length ? `Already in this business: ${other.map(p => `${p.name} (SKU: ${p.sku}${p.is_active ? "" : ", inactive"})`).join(", ")}. Cancel this form and use that product’s Adjust stock action.` : "This barcode belongs to the product you are editing.");
      } else {
        callbacks.current.onBlock(false);
        if (response.status === "matched") {
          callbacks.current.onApply(response.details, code, response.sourceUrl);
          setMessage("Available details filled into empty fields. Check the name, category, size and additional specifications against the package. Enter prices, stock and expiry yourself.");
        } else {
          const messages = {
            unknown: "Barcode received. No matching record in the free product catalogues. Enter the missing details; the barcode is retained.",
            limited: "Barcode received. The free general-product service is at its request limit or needs a short pause. Try later or enter details manually. No payment is required.",
            invalid: "The catalogue rejected this barcode. Check every digit against the package, including leading zeros.",
            unavailable: "Barcode received, but a catalogue could not be checked. This does not mean the product is missing. Try later or enter details manually.",
          };
          setMessage(messages[response.status] || messages.unavailable);
        }
      }
    } catch (error) {
      if (ticket !== generation.current) return;
      callbacks.current.onBlock(false);
      setMessage(error.name === "AbortError" ? "Lookup timed out. Retry or enter details manually." : error.message || "Lookup failed. Please retry.");
    } finally {
      clearTimeout(timer);
      if (ticket === generation.current) setBusy(false);
    }
  }
  lookupRef.current = lookup;

  useEffect(() => {
    if (!scanning) return;
    let cancelled = false, controls, stream, accepted = false, nativeTimer, helpTimer;
    const preview = video.current;
    setResult(null);
    setMessage("Starting camera…");
    const stop = () => {
      clearTimeout(nativeTimer); clearTimeout(helpTimer);
      controls?.stop();
      stream?.getTracks().forEach(track => track.stop());
      if (preview) preview.srcObject = null;
    };
    const accept = raw => {
      const code = String(raw || "").trim();
      if (cancelled || accepted || !/^(?:[0-9]{8}|[0-9]{12,14})$/.test(code)) return;
      accepted = true;
      stop();
      lookupRef.current(code);
    };
    async function start() {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access needs HTTPS. Open the deployed StockFlow website or enter the barcode manually.");
        }
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"), import("@zxing/library"),
        ]);
        if (cancelled) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
          ...(cameraId ? { deviceId: { exact: cameraId } } : { facingMode: { ideal: "environment" } }),
          width: { ideal: 1920 }, height: { ideal: 1080 },
        } });
        if (cancelled) { stop(); return; }
        const track = stream.getVideoTracks()[0];
        // Optional settings must never prevent scanning on an unsupported device.
        const caps = track.getCapabilities?.() || {};
        if (caps.focusMode?.includes("continuous")) {
          try { await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch { /* optional */ }
        }
        if (cancelled) { stop(); return; }
        navigator.mediaDevices.enumerateDevices().then(list => {
          if (!cancelled) setDevices(list.filter(d => d.kind === "videoinput"));
        }).catch(() => {});
        const hints = new Map();
        hints.set(DecodeHintType.TRY_HARDER, true);
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.ITF, BarcodeFormat.CODE_128]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 250, delayBetweenScanSuccess: 500 });
        controls = await reader.decodeFromStream(stream, preview, (decoded, error) => {
          if (decoded) accept(decoded.getText());
          else if (error && !cancelled && !accepted && !["NotFoundException", "ChecksumException", "FormatException"].includes(error.constructor?.name)) {
            setMessage("Camera is open but decoding had an error. Stop and restart, or choose another camera.");
          }
        });
        if (cancelled || accepted) { stop(); return; }
        setMessage("Reading barcode… Keep all the lines and white space at both ends visible. Move back until they are sharp.");
        helpTimer = setTimeout(() => {
          if (!cancelled && !accepted) setMessage("No barcode detected yet. Try another camera below, improve the lighting, or move the product farther away.");
        }, 12000);
        // Use native detection where available, alongside ZXing for cross-browser support.
        if (typeof window.BarcodeDetector === "function") {
          try {
            const supported = await window.BarcodeDetector.getSupportedFormats();
            if (cancelled || accepted) return;
            const formats = ["ean_13", "ean_8", "upc_a", "upc_e", "itf", "code_128"].filter(f => supported.includes(f));
            if (formats.length) {
              const detector = new window.BarcodeDetector({ formats });
              const poll = async () => {
                if (cancelled || accepted) return;
                try {
                  if (preview.readyState >= 2) {
                    const codes = await detector.detect(preview);
                    for (const code of codes) accept(code.rawValue);
                  }
                } catch { /* ZXing continues if native detection is unavailable. */ }
                if (!cancelled && !accepted) nativeTimer = setTimeout(poll, 350);
              };
              poll();
            }
          } catch { /* ZXing remains active. */ }
        }
      } catch (error) {
        stop();
        if (!cancelled) {
          setScanning(false);
          setMessage(error.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access in browser settings, or enter the barcode manually." : error.message || "Camera unavailable. Enter the barcode manually.");
        }
      }
    }
    const hide = () => { if (document.hidden) { stop(); setScanning(false); } };
    document.addEventListener("visibilitychange", hide);
    start();
    return () => { cancelled = true; stop(); document.removeEventListener("visibilitychange", hide); };
  }, [scanning, cameraId]);

  return <section className="mini-mart-barcode" aria-label="Barcode product intake">
    <strong>Scan a product to fill its details</strong>
    <p>Scan food, toiletries, cosmetics, household goods and other retail products. Autofill depends on a catalogue match. Prices and stock remain yours to enter.</p>
    <label>Product barcode
      <input value={value || ""} inputMode="numeric" autoComplete="off" maxLength={14}
        disabled={disabled || scanning} onChange={e => changeCode(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (!busy && !disabled) lookup(value); } }}
        placeholder="Scan or type the package barcode" />
    </label>
    <div className="mini-mart-barcode-actions">
      <button type="button" disabled={busy || disabled} onClick={() => setScanning(v => !v)}>{scanning ? "Stop camera" : "Scan barcode"}</button>
      <button type="button" disabled={busy || disabled || scanning || !value} onClick={() => lookup(value)}>{busy ? "Looking up…" : "Find product"}</button>
    </div>
    {scanning && <div>
      <div className="mini-mart-camera-preview"><video ref={video} muted autoPlay playsInline /><div className="mini-mart-camera-guide" aria-hidden="true" /></div>
      <p>Keep the complete barcode inside the view. The camera reads the lines, not the product name.</p>
      {devices.length > 1 && <label>Camera
        <select value={cameraId} onChange={e => setCameraId(e.target.value)}>
          <option value="">Automatic rear camera</option>
          {devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
        </select>
      </label>}
    </div>}
    <p role="status" aria-live="polite">{message}</p>
    {result?.source === "UPCitemdb" && <small>Product data: <a href={result.sourceUrl} target="_blank" rel="noreferrer">UPCitemdb</a>. Review before saving.</small>}
    {result?.source === "Open Food Facts" && <small>Product data: <a href={result.sourceUrl} target="_blank" rel="noreferrer">Open Food Facts</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>. Review before saving.</small>}
  </section>;
}
