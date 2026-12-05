import { useEffect, useRef, useState } from "react";
import { useStore } from "../../context/StoreContext";
import { apiRequest } from "../../services/api";
import "../../styles/mini-mart-barcode.css";

export default function MiniMartBarcodeIntake({ value, onChange, onApply, onBlock, productId, disabled }) {
  const { business, activeBranchId } = useStore();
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
    const timer = setTimeout(() => aborter.abort(), 15000);
    setBusy(true); callbacks.current.onBlock(true);
    setMessage("Looking up product…");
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
          setMessage("Available details filled into empty fields. Check the name, category and pack size against the package. Enter prices, stock and expiry yourself.");
        } else {
          setMessage(response.status === "unknown" ? "No catalogue match. Barcode retained—enter the product details and save." : "Catalogue temporarily unavailable. Barcode retained; retry or enter details manually.");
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
    let cancelled = false, controls, stream, accepted = false;
    const preview = video.current;
    const stop = () => {
      controls?.stop();
      stream?.getTracks().forEach(track => track.stop());
      if (preview) preview.srcObject = null;
    };
    async function start() {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access needs HTTPS. Open the deployed StockFlow website or enter the barcode manually.");
        }
        const { BrowserMultiFormatOneDReader } = await import("@zxing/browser");
        if (cancelled) return;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } });
        if (cancelled) { stop(); return; }
        controls = await new BrowserMultiFormatOneDReader().decodeFromStream(stream, preview, (decoded, error, scanControls) => {
          if (!decoded || cancelled || accepted) return;
          accepted = true; scanControls.stop();
          lookupRef.current(decoded.getText());
        });
        if (cancelled || accepted) stop();
      } catch (error) {
        stop();
        if (!cancelled) {
          setScanning(false);
          setMessage(error.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access in your browser settings, or enter the barcode manually." : error.message || "Camera unavailable. Enter the barcode manually.");
        }
      }
    }
    const hide = () => { if (document.hidden) { stop(); setScanning(false); } };
    document.addEventListener("visibilitychange", hide);
    start();
    return () => { cancelled = true; stop(); document.removeEventListener("visibilitychange", hide); };
  }, [scanning]);

  return <section className="mini-mart-barcode" aria-label="Barcode product intake">
    <strong>Scan a product to fill its details</strong>
    <p>Food catalogue coverage varies. Prices and stock remain yours to enter.</p>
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
    {scanning && <div><video ref={video} muted autoPlay playsInline /><p>Use the rear camera. Hold the barcode steady in good light.</p></div>}
    <p role="status" aria-live="polite">{message}</p>
    {result?.source === "Open Food Facts" && <small>Product data: <a href={result.sourceUrl} target="_blank" rel="noreferrer">Open Food Facts</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">ODbL</a>. Review before saving.</small>}
  </section>;
}
