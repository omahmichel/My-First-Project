// Match identifiers as text: leading zeroes are significant.
export function findSaleBarcode(products, code, businessId, branchId) {
  const query = String(code ?? "").trim();
  if (!query) return { state: "empty" };
  if (!branchId || !businessId) return { state: "scope" };
  const scoped = products.filter(product =>
    String(product.businessId) === String(businessId) &&
    String(product.branchId) === String(branchId));
  // Prefer the saved package barcode. SKU is a fallback for shop labels.
  let matches = scoped.filter(product =>
    String(product.retailDetails?.barcode ?? "").trim() === query);
  if (!matches.length) matches = scoped.filter(product =>
    String(product.sku ?? "").trim() === query);
  if (!matches.length) return { state: "unknown" };
  if (matches.length > 1) return { state: "duplicate" };
  const product = matches[0];
  const stock = Number(product.availableStock ?? product.stock ?? 0);
  const price = Number(product.sellingPrice);
  const active = product.status === "active" && product.isActive !== false;
  return { state: "found", product, stock, price,
    canSell: active && Number.isFinite(stock) && stock >= 1 &&
      Number.isFinite(price) && price >= 0, active };
}
