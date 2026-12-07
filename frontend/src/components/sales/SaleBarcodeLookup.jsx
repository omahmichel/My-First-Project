import { useRef, useState } from "react";
import { formatCurrency } from "../../utils/formatters";
import { findSaleBarcode } from "../../utils/saleBarcodeLookup";

export default function SaleBarcodeLookup({ products, businessId, branchId,
  loading, error, disabled, cart, onAdd }) {
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState(null);
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);
  const blocked = disabled || loading || Boolean(error) || !branchId;
  const result = submitted === null || blocked ? null :
    findSaleBarcode(products, submitted, businessId, branchId);
  const inCart = result?.product ? Number(cart.find(item =>
    item.productId === result.product.id)?.quantity ?? 0) : 0;
  const canAdd = result?.canSell && inCart + 1 <= result.stock;

  function lookup() {
    if (blocked) return;
    setSubmitted(input.trim());
    setNotice("");
    inputRef.current?.focus();
    inputRef.current?.select();
  }
  const messages = {
    empty: "Scan or enter a barcode or stock code first.",
    scope: "Select a shop and branch first.",
    unknown: "No exact match in this branch's loaded inventory. Save the package barcode on the product first, or check its stock code.",
    duplicate: "More than one product has this code. Correct the duplicate codes before using scan lookup.",
  };

  return <section aria-label="Barcode price and stock lookup"
    style={{ padding: "16px", marginBottom: "16px", border: "1px solid #a7cdbd", borderRadius: "12px", background: "#f1faf5", color: "#173f32" }}>
    <strong>Scan to check price and stock</strong>
    <p style={{ margin: "8px 0" }}>Click the field, scan with a USB scanner in keyboard mode, then press Enter if your scanner does not do it automatically.</p>
    <label style={{ display: "block" }}>
      Barcode or stock code
      <input ref={inputRef} value={input} type="text" autoComplete="off" spellCheck={false}
        aria-label="Scan barcode or enter stock code" disabled={blocked}
        style={{ display: "block", width: "100%", minHeight: "44px", marginTop: "6px", boxSizing: "border-box" }}
        placeholder="Scan or type the exact code"
        onChange={event => { setInput(event.target.value); setSubmitted(null); setNotice(""); }}
        onKeyDown={event => {
          if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); if (!event.repeat) lookup(); }
        }} />
    </label>
    <button type="button" onClick={lookup} disabled={blocked}
      style={{ marginTop: "8px", minHeight: "44px" }}>Find product</button>
    <div role="status" aria-live="polite" aria-atomic="true" style={{ marginTop: "10px" }}>
      {loading ? "Loading branch inventory…" : error ? "Inventory could not be loaded. Reload the page before checking stock." : !branchId ? "Select a branch first." : null}
      {result && messages[result.state]}
      {result?.state === "found" && <>
        <strong>{result.product.name}</strong>
        <p>Selling price: {Number.isFinite(result.price) ? formatCurrency(result.price) : "Not set"}</p>
        <p>Available in selected branch: {Number.isFinite(result.stock) ? result.stock : "Unknown"} {result.product.unit || "unit"}(s)</p>
        <p>Already in this sale: {inCart}</p>
        {!result.active && <p>This product is inactive.</p>}
        {result.active && result.stock < 1 && <p>No whole unit is available to add.</p>}
        {result.canSell && !canAdd && <p>The available quantity is already in this sale.</p>}
      </>}
      {notice && <p>{notice}</p>}
    </div>
    {result?.state === "found" && <button type="button" disabled={blocked || !canAdd}
      style={{ minHeight: "44px", marginTop: "8px" }}
      onClick={() => {
        if (!canAdd || blocked) return;
        onAdd(result.product);
        setNotice("Added one unit to this sale. Continue through the normal checkout to complete it.");
        inputRef.current?.focus(); inputRef.current?.select();
      }}>Add one to sale</button>}
    <small style={{ display: "block", marginTop: "10px" }}>Uses this shop's loaded inventory. Reload for the latest stock after another cashier makes changes. Scanning alone does not create a sale.</small>
  </section>;
}
