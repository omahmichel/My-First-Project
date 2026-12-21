import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info, Package, Plus, X } from "lucide-react";
import ProductPhotoCapture from "../products/ProductPhotoCapture";
import ProductPhotoThumbnail from "../products/ProductPhotoThumbnail";
import { formatCurrency } from "../../utils/formatters";
import "../../styles/compact-sale-cards.css";

// Keep the identifying options near the name. The full variant text stays
// available from the details button, including when adding is disabled.
function shortVariant(product, groupLabel, variantSummary) {
  const d = product.retailDetails || {};
  const seen = new Set();
  const name = String(product.name || "").toLowerCase();
  const parts = (d.fragranceName || d.concentration || d.scentFamily) && product.productType === "standard"
    ? [product.brand, d.volumeSize, d.concentration, d.targetGender, d.fragranceName, d.scentFamily]
    : [...variantSummary.split(" · "), ...groupLabel.split(" · ")];
  return parts.map((part) => String(part ?? "").trim()).filter((part) => {
    const key = part.toLowerCase();
    if (!key || seen.has(key) || key === "unbranded" || (key.length > 2 && name.includes(key))) {
      return false;
    }
    seen.add(key);
    return true;
  }).slice(0, 3).join(" · ");
}

function variantRows(text) {
  if (!text) return [];
  const parts = text.split(" · ");
  if (!parts.every((part) => part.indexOf(": ") > 0)) return [["Variant", text]];
  return parts.map((part) => {
    const start = part.indexOf(": ");
    return [part.slice(0, start), part.slice(start + 2)];
  });
}

function ProductDetails({ product, groupLabel, groupHeading, variantSummary, quantity, price, reason, close }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const fields = [
    ["SKU", product.sku],
    ["Category", product.category],
    [groupHeading || "Brand", groupLabel || product.brand],
    ...variantRows(variantSummary),
    ["Available", quantity],
    ["Status", reason],
  ];
  return createPortal(
    <dialog
      ref={ref}
      className="sf-compact-dialog"
      aria-label={"Product details for " + product.name}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div>
        <header>
          <h2>{product.name}</h2>
          <button type="button" aria-label="Close product details" onClick={() => ref.current.close()}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <strong>{price}</strong>
        {product.imageUrl ? <ProductPhotoThumbnail key={product.imageUrl} product={product} /> : null}
        <dl>
          {fields.map(([label, value], index) => value ? (
            <div key={label + index}><dt>{label}</dt><dd>{value}</dd></div>
          ) : null)}
        </dl>
      </div>
    </dialog>,
    document.body,
  );
}

export default function CompactSaleProduct({
  product, groupLabel, groupHeading, variantSummary, stock, low, reason, disabled, saving, onAdd,
}) {
  const [details, setDetails] = useState(false);
  const summary = shortVariant(product, groupLabel, variantSummary);
  const price = formatCurrency(product.sellingPrice);
  const unit = String(product.unit || "").trim();
  const unitLabel = unit.toLowerCase() === "box" ? (Number(stock) === 1 ? "box" : "boxes")
    : unit && Number(stock) !== 1 ? unit + "(s)" : unit;
  const quantity = [stock, unitLabel].join(" ").trim();
  const reference = product.sku || "";
  return (
    <div className="sf-photo-product sf-compact-item">
      <button
        type="button"
        className={reason ? "pos-product-card beauty-sale-unavailable" : "pos-product-card"}
        onClick={onAdd}
        disabled={disabled}
      >
        <span className={"pos-product-image " + (product.imageStyle || "product-generic")} aria-hidden="true">
          <Package className="sf-product-placeholder" size={22} strokeWidth={1.6} />
          {product.imageUrl ? <ProductPhotoThumbnail key={product.imageUrl} product={product} /> : null}
        </span>
        <strong className="sf-compact-name" title={product.name}>{product.name}</strong>
        {summary && <span className="sf-compact-options">{summary}</span>}
        <span className="sf-compact-reference">
          {reference && <span className="sf-compact-sku" title={String(reference)}>{reference}</span>}
          {reason ? (
            <span className="beauty-sale-reason">{reason}</span>
          ) : (
            <span className={low ? "sf-stock sf-stock-low" : "sf-stock"}>{quantity}</span>
          )}
        </span>
        <b>
          <span>{price}</span>
          {!reason && <Plus size={18} aria-hidden="true" />}
        </b>
      </button>
      <div className="sf-compact-tools">
        <button
          type="button"
          className="sf-compact-info"
          aria-label={"Product details for " + product.name}
          title="Product details"
          aria-haspopup="dialog"
          onClick={() => setDetails(true)}
        >
          <Info size={18} aria-hidden="true" />
        </button>
        {!reason && <ProductPhotoCapture product={product} disabled={saving} />}
      </div>
      {details && (
        <ProductDetails
          product={product}
          groupLabel={groupLabel}
          groupHeading={groupHeading}
          variantSummary={variantSummary}
          quantity={quantity}
          price={price}
          reason={reason}
          close={() => setDetails(false)}
        />
      )}
    </div>
  );
}
