import {
  ArrowUp,
  Banknote,
  Check,
  CreditCard,
  LayoutGrid,
  ListTree,
  Minus,
  Package,
  Plus,
  Printer,
  ScanLine,
  Search,
  ShoppingBag,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import SaleBarcodeLookup from "../../components/sales/SaleBarcodeLookup";
import ProductPhotoThumbnail from "../../components/products/ProductPhotoThumbnail";
import ProductPhotoCapture, { ProductPhotoSessionProvider } from "../../components/products/ProductPhotoCapture";
import Button from "../../components/ui/Button";
import Modal from "../../components/ui/Modal";
import PageHeader from "../../components/ui/PageHeader";
import { useStore } from "../../context/StoreContext";
import { RETAIL_BUSINESS_TYPES } from "../../data/businessTypes";
import {
  retailProductGroupLabel,
  retailProductVariantSummary,
  retailSearchValues,
} from "../../data/retailProductProfiles";
import { formatCurrency } from "../../utils/formatters";
import PaymentFeeBreakdown from "../../components/ui/PaymentFeeBreakdown";

import "../../styles/sales-product-navigator.css";
import "../../styles/beauty-sale-availability.css";
import "../../styles/payment-code.css";

const MOBILE_MONEY_NETWORK_LABELS = {
  mtn: "MTN Mobile Money",
  atl: "AirtelTigo Money",
  vod: "Telecel Cash",
};

function resolvePendingMobileMoneySale(sale) {
  if (!sale || sale.status !== "pending_payment") return null;

  const payment = (sale.payments ?? []).find(
    (record) =>
      record.paymentMethod === "mobile_money" &&
      record.status === "pending" &&
      record.gatewayReference,
  );

  if (!payment) return null;

  return {
    sale,
    payment,
    reference: payment.gatewayReference,
    networkLabel:
      MOBILE_MONEY_NETWORK_LABELS[payment.mobileMoneyNetwork] ??
      payment.mobileMoneyNetwork,
  };
}

// StockFlow sales product navigator v4.
// Building materials keep size grouping, while the five retail routes are
// grouped by category -> brand/model -> individual sellable variant cards.
function buildProductSections(products, businessType) {
  const categoryMap = new Map();

  products.forEach((product) => {
    const categoryName =
      String(product.category ?? "").trim() || "Other products";

    if (!categoryMap.has(categoryName)) {
      categoryMap.set(categoryName, []);
    }

    categoryMap.get(categoryName).push(product);
  });

  const isRetailBusiness = RETAIL_BUSINESS_TYPES.includes(businessType);

  return [...categoryMap.entries()]
    .sort(([first], [second]) =>
      first.localeCompare(second, undefined, {
        numeric: true,
        sensitivity: "base",
      }),
    )
    .map(([categoryName, categoryProducts]) => {
      const containsTiles = categoryProducts.some(
        (product) => product.productType === "tile",
      );

      if (containsTiles) {
        const sizeMap = new Map();

        categoryProducts.forEach((product) => {
          const sizeLabel =
            product.productType === "tile"
              ? String(product.size ?? "").trim() || "Unspecified size"
              : "Other products";

          if (!sizeMap.has(sizeLabel)) {
            sizeMap.set(sizeLabel, []);
          }

          sizeMap.get(sizeLabel).push(product);
        });

        return {
          categoryName,
          productCount: categoryProducts.length,
          groups: [...sizeMap.entries()]
            .sort(([first], [second]) =>
              first.localeCompare(second, undefined, {
                numeric: true,
                sensitivity: "base",
              }),
            )
            .map(([label, groupProducts]) => ({
              key: `${categoryName}-${label}`,
              label,
              headingLabel: "Size",
              showHeading: true,
              products: groupProducts,
            })),
        };
      }

      if (isRetailBusiness) {
        const retailGroupMap = new Map();

        categoryProducts.forEach((product) => {
          const label = retailProductGroupLabel(product, businessType);
          if (!retailGroupMap.has(label)) retailGroupMap.set(label, []);
          retailGroupMap.get(label).push(product);
        });

        return {
          categoryName,
          productCount: categoryProducts.length,
          groups: [...retailGroupMap.entries()]
            .sort(([first], [second]) =>
              first.localeCompare(second, undefined, {
                numeric: true,
                sensitivity: "base",
              }),
            )
            .map(([label, groupProducts]) => ({
              key: `${categoryName}-${label}`,
              label,
              headingLabel: "Brand / model",
              showHeading: true,
              products: groupProducts.sort((first, second) =>
                retailProductVariantSummary(first, businessType).localeCompare(
                  retailProductVariantSummary(second, businessType),
                  undefined,
                  { numeric: true, sensitivity: "base" },
                ),
              ),
            })),
        };
      }

      return {
        categoryName,
        productCount: categoryProducts.length,
        groups: [
          {
            key: `${categoryName}-products`,
            label: "",
            headingLabel: "",
            showHeading: false,
            products: categoryProducts,
          },
        ],
      };
    });
}

// Shows the exact variant details a cashier needs before adding an item.
function productVariantSummary(product, businessType) {
  if (
    product.productType === "standard" &&
    RETAIL_BUSINESS_TYPES.includes(businessType)
  ) {
    return retailProductVariantSummary(product, businessType);
  }

  const parts = [];

  if (product.productType === "tile") {
    if (product.designCode) parts.push(`Design ${product.designCode}`);
    if (product.color) parts.push(product.color);
    if (product.finish) parts.push(product.finish);
  } else if (product.productType === "fashion") {
    if (product.size) parts.push(`Size ${product.size}`);
    if (product.color) parts.push(product.color);
    if (product.styleCode) parts.push(`Style ${product.styleCode}`);
  } else {
    if (product.brand) parts.push(product.brand);
    if (product.size) parts.push(product.size);
    if (product.color) parts.push(product.color);
  }

  return parts.join(" · ");
}


// A record may be searchable even when it cannot be sold.
function beautySaleReason(product) {
  if (product.status !== "active" || product.isActive === false) return "Inactive";
  const available = Number(product.availableStock ?? product.stock ?? 0);
  if (!Number.isFinite(available) || available < 0) return "Check stock";
  if (available >= 1) return "";
  return Number(product.reservedStock) > 0 ? "Fully reserved" : "Out of stock";
}

export default function NewSalePage() {
  const navigate = useNavigate();
  const {
    business,
    activeBranchId,
    products,
    customers,
    inventoryLoading,
    inventoryError,
    customersLoading,
    customersError,
    sales,
    salesLoading,
    salesError,
    paymentAccounts,
    paymentAccountsLoading,
    paymentAccountsError,
    completeSale,
    verifyMobileMoneySale,
    cancelMobileMoneySale,
  } = useStore();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [availability, setAvailability] = useState("all");
  const [showScanner, setShowScanner] = useState(false);
  const [grouped, setGrouped] = useState(false);
  const scanPanel = useRef(null);
  const scanButton = useRef(null);
  const cataloguePanel = useRef(null);
  const basket = useRef(null);
  const isRetail = RETAIL_BUSINESS_TYPES.includes(business.type);
  const compactGrid = isRetail && !grouped;

  useEffect(() => {
    if (showScanner) scanPanel.current?.querySelector("input:not(:disabled)")?.focus();
  }, [showScanner, activeBranchId, inventoryLoading]);

  function focusPanel(panel) {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "start" });
  }

  const isBeautySale = business.type === "cosmetics_beauty";
  useEffect(() => {
    if (isBeautySale) {
      setCategory("all");
      setSearch("");
      setAvailability("all");
    }
  }, [isBeautySale, business.id, activeBranchId]);
  const [cart, setCart] = useState([]);
  const [customerId, setCustomerId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amountPaidMethod, setAmountPaidMethod] = useState("cash");
  const [discount, setDiscount] = useState(0);
  const [amountPaid, setAmountPaid] = useState(0);
  const [debtDueDate, setDebtDueDate] = useState("");
  const [error, setError] = useState("");
  const [saleSaving, setSaleSaving] = useState(false);
  const [feeConfirmationOpen, setFeeConfirmationOpen] = useState(false);
  useEffect(() => { setFeeConfirmationOpen(false); }, [business.id]);
  const [completedSale, setCompletedSale] = useState(null);
  const [mobileMoneyNetwork, setMobileMoneyNetwork] = useState("");
  const [mobileMoneyNumber, setMobileMoneyNumber] = useState("");
  const [bankTransferReference, setBankTransferReference] = useState("");
  // Tracks the business receiving account chosen for this checkout.
  const [receivingAccountId, setReceivingAccountId] = useState("");
  const [paymentNote, setPaymentNote] = useState("");
  const [pendingMobileMoneySale, setPendingMobileMoneySale] =
    useState(null);
  const [mobileMoneyModalOpen, setMobileMoneyModalOpen] =
    useState(false);
  const [paymentVerifying, setPaymentVerifying] = useState(false);
  const [paymentCancelling, setPaymentCancelling] = useState(false);
  const [paymentStatusMessage, setPaymentStatusMessage] =
    useState("");
  const checkoutKeyRef = useRef(null);

  const bankReceivingAccounts = useMemo(
    () =>
      paymentAccounts.filter(
        (account) =>
          account.accountType === "bank" && account.isActive !== false,
      ),
    [paymentAccounts],
  );

  const usesBankTransfer =
    paymentMethod === "bank_transfer" ||
    (paymentMethod === "credit" &&
      Number(amountPaid) > 0 &&
      amountPaidMethod === "bank_transfer");

  // Prefers the business default bank account while preserving a valid choice.
  useEffect(() => {
    if (!usesBankTransfer) {
      setReceivingAccountId("");
      return;
    }

    setReceivingAccountId((currentId) => {
      if (bankReceivingAccounts.some((account) => account.id === currentId)) {
        return currentId;
      }

      return (
        bankReceivingAccounts.find((account) => account.isDefault)?.id ??
        bankReceivingAccounts[0]?.id ??
        ""
      );
    });
  }, [bankReceivingAccounts, usesBankTransfer]);

  const customerDebtById = useMemo(() => {
    // Combines customer principal with current invoice overdue charges.
    const totals = new Map(
      customers.map((customer) => [
        String(customer.id),
        Number(customer.outstandingBalance ?? 0),
      ]),
    );

    sales.forEach((sale) => {
      if (!sale.customerId) return;

      const customerKey = String(sale.customerId);
      totals.set(
        customerKey,
        Number(totals.get(customerKey) ?? 0) +
          Number(sale.overdueCharge ?? 0),
      );
    });

    return totals;
  }, [customers, sales]);

  // Use the same branch records as the scanner, including unavailable ones.
  const inBeautyBranch = (product) =>
    Boolean(business.id && activeBranchId) &&
    String(product.businessId) === String(business.id) &&
    String(product.branchId) === String(activeBranchId);
  const catalogueProducts = isBeautySale
    ? products.filter(inBeautyBranch)
    : products.filter(
        (product) =>
          product.status === "active" &&
          Number(product.availableStock ?? product.stock ?? 0) > 0,
      );
  const categories = [
    ...new Set(
      catalogueProducts
        .map((product) => String(product.category ?? "").trim())
        .filter(Boolean),
    ),
  ].sort((first, second) =>
    first.localeCompare(second, undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );
  const query = search.trim().toLowerCase();
  const matchedProducts = catalogueProducts.filter((product) => {
    const matchesQuery =
      !query ||
      [
        product.name,
        product.sku,
        product.category,
        product.designCode,
        product.styleCode,
        product.brand,
        product.size,
        product.color,
        product.finish,
        ...retailSearchValues(product),
      ]
        .filter(Boolean)
        .some((value) =>
          String(value).toLowerCase().includes(query),
        );

    const categoryName = isBeautySale ? String(product.category ?? "").trim() : product.category;
    return matchesQuery && (category === "all" || categoryName === category);
  });

  const unavailableCount = isBeautySale
    ? matchedProducts.filter((product) => beautySaleReason(product)).length
    : 0;
  const filteredProducts = !isBeautySale || availability === "all"
    ? matchedProducts
    : matchedProducts.filter((product) =>
        Boolean(beautySaleReason(product)) === (availability === "unavailable"),
      );

  // Separates tiles by size and the five retail routes by brand/model/variant.
  const productSections = buildProductSections(filteredProducts, business.type);

  const subtotal = useMemo(
    () =>
      cart.reduce(
        (sum, item) =>
          sum + Number(item.quantity) * Number(item.unitPrice),
        0,
      ),
    [cart],
  );
  const total = Math.max(0, subtotal - (Number(discount) || 0));
  const outstanding = Math.max(
    0,
    total - (Number(amountPaid) || 0),
  );
  const pageLoading =
    inventoryLoading || customersLoading || salesLoading;
  const pageError = inventoryError || customersError || salesError;

  useEffect(() => {
    if (pendingMobileMoneySale) return;

    const pendingRecord = sales
      .map(resolvePendingMobileMoneySale)
      .find(Boolean);

    if (!pendingRecord) return;

    setPendingMobileMoneySale(pendingRecord);
    setPaymentStatusMessage(
      "A previous Mobile Money sale is still waiting for approval.",
    );
  }, [pendingMobileMoneySale, sales]);

  function resetCheckoutKey() {
    checkoutKeyRef.current = null;
  }

  function getCheckoutKey() {
    if (!checkoutKeyRef.current) {
      checkoutKeyRef.current =
        typeof window.crypto?.randomUUID === "function"
          ? window.crypto.randomUUID()
          : `sale-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }

    return checkoutKeyRef.current;
  }

  function addToCart(product) {
    if (saleSaving) return;
    if (isBeautySale && (inventoryLoading || inventoryError ||
      !inBeautyBranch(product) || beautySaleReason(product))) return;

    setError("");
    resetCheckoutKey();
    const availableStock = Number(
      product.availableStock ?? product.stock ?? 0,
    );

    setCart((current) => {
      const existing = current.find(
        (item) => item.productId === product.id,
      );

      if (existing) {
        if (existing.quantity >= availableStock) return current;

        return current.map((item) =>
          item.productId === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item,
        );
      }

      return [
        ...current,
        {
          productId: product.id,
          name: product.name,
          designCode: product.designCode,
          unit: product.unit,
          quantity: 1,
          unitPrice: Number(product.sellingPrice ?? 0),
          stock: availableStock,
        },
      ];
    });
  }

  function updateQuantity(productId, quantity) {
    if (saleSaving) return;

    resetCheckoutKey();
    setCart((current) =>
      current.map((item) =>
        item.productId === productId
          ? {
              ...item,
              quantity: Math.min(
                item.stock,
                Math.max(1, Number(quantity) || 1),
              ),
            }
          : item,
      ),
    );
  }

  function updatePrice(productId, unitPrice) {
    if (saleSaving) return;

    resetCheckoutKey();
    setCart((current) =>
      current.map((item) =>
        item.productId === productId
          ? {
              ...item,
              unitPrice: Math.max(0, Number(unitPrice) || 0),
            }
          : item,
      ),
    );
  }

  function removeItem(productId) {
    if (saleSaving) return;

    resetCheckoutKey();
    setCart((current) =>
      current.filter((item) => item.productId !== productId),
    );
  }

  function clearCart() {
    if (saleSaving) return;

    resetCheckoutKey();
    setCart([]);
  }

  function choosePaymentMethod(method) {
    if (saleSaving) return;

    if (method === "mobile_money" && pendingMobileMoneySale) {
      setError(
        "A Mobile Money request is already pending. Review or cancel it before starting another Mobile Money payment.",
      );
      setMobileMoneyModalOpen(true);
      return;
    }

    resetCheckoutKey();
    setError("");
    setPaymentMethod(method);
    setBankTransferReference("");
    setPaymentNote("");

    if (method === "credit") {
      setAmountPaid(0);
      setAmountPaidMethod("cash");
    } else {
      setAmountPaid(total);
      setAmountPaidMethod("");
      setDebtDueDate("");
    }

    if (method !== "mobile_money") {
      setMobileMoneyNetwork("");
      setMobileMoneyNumber("");
    }
  }

  async function handleCompleteSale(feeConfirmed = false) {
    if (saleSaving) return;

    if (pendingMobileMoneySale && paymentMethod === "mobile_money") {
      setError(
        "Resolve the current Mobile Money request before starting another one. Cash and credit sales can continue normally.",
      );
      setMobileMoneyModalOpen(true);
      return;
    }

    if (paymentMethod === "mobile_money" && feeConfirmed !== true) {
      if (!cart.length || !mobileMoneyNetwork || !mobileMoneyNumber.trim()) {
        setError("Select products, a Mobile Money network and the customer's number first.");
        return;
      }
      setFeeConfirmationOpen(true);
      return;
    }
    setFeeConfirmationOpen(false);

    if (usesBankTransfer) {
      if (paymentAccountsLoading) {
        setError("Wait for the business receiving accounts to finish loading.");
        return;
      }
      if (paymentAccountsError) {
        setError(paymentAccountsError);
        return;
      }
      if (!bankReceivingAccounts.length) {
        setError(
          "No active bank receiving account is configured for this business.",
        );
        return;
      }
      if (!receivingAccountId) {
        setError("Select the bank account that received this transfer.");
        return;
      }
    }

    setError("");
    setSaleSaving(true);

    try {
      const sale = await completeSale({
        cartItems: cart,
        customerId: customerId || null,
        discount,
        amountPaid:
          paymentMethod === "cash" ||
          paymentMethod === "bank_transfer" ||
          paymentMethod === "mobile_money"
            ? total
            : amountPaid,
        paymentMethod,
        amountPaidMethod:
          paymentMethod === "credit" && Number(amountPaid) > 0
            ? amountPaidMethod
            : "",
        debtDueDate:
          paymentMethod === "credit" && outstanding > 0
            ? debtDueDate
            : "",
        mobileMoneyNetwork:
          paymentMethod === "mobile_money"
            ? mobileMoneyNetwork
            : "",
        mobileMoneyNumber:
          paymentMethod === "mobile_money"
            ? mobileMoneyNumber
            : "",
        receivingAccountId:
          paymentMethod === "bank_transfer" ||
          (
            paymentMethod === "credit" &&
            Number(amountPaid) > 0 &&
            amountPaidMethod === "bank_transfer"
          )
            ? receivingAccountId
            : "",
        reference:
          paymentMethod === "bank_transfer" ||
          (
            paymentMethod === "credit" &&
            Number(amountPaid) > 0 &&
            amountPaidMethod === "bank_transfer"
          )
            ? bankTransferReference
            : "",
        note:
          paymentMethod === "bank_transfer" ||
          (
            paymentMethod === "credit" &&
            Number(amountPaid) > 0 &&
            amountPaidMethod === "bank_transfer"
          )
            ? paymentNote
            : "",
        idempotencyKey: getCheckoutKey(),
      });

      if (sale.status === "pending_payment") {
        const pendingRecord = resolvePendingMobileMoneySale(sale);

        if (!pendingRecord) {
          throw new Error(
            "The payment checkout started, but its reference is missing.",
          );
        }

        setPendingMobileMoneySale(pendingRecord);
        setPaymentStatusMessage(
          pendingRecord.payment.note || "Follow the payment instructions, then check payment status.",
        );
        setMobileMoneyModalOpen(true);
      } else {
        setCompletedSale(sale);
      }

      setCart([]);
      setCustomerId("");
      setPaymentMethod("cash");
      setAmountPaidMethod("cash");
      setDiscount(0);
      setAmountPaid(0);
      setDebtDueDate("");
      setMobileMoneyNetwork("");
      setMobileMoneyNumber("");
      setBankTransferReference("");
      setPaymentNote("");
      resetCheckoutKey();
    } catch (saleError) {
      setError(saleError.message);
    } finally {
      setSaleSaving(false);
    }
  }

  useEffect(() => {
    if (
      !pendingMobileMoneySale?.reference ||
      paymentVerifying ||
      paymentCancelling
    ) return;

    // Reconcile in the background even when the review window is closed so a
    // failed/expired phone prompt cannot leave the POS permanently blocked.
    const timer = window.setTimeout(
      () => handleVerifyMobileMoneySale(),
      15000,
    );
    return () => window.clearTimeout(timer);
  }, [pendingMobileMoneySale, paymentVerifying, paymentCancelling]);

  async function handleVerifyMobileMoneySale() {
    if (!pendingMobileMoneySale || paymentVerifying) return;

    setError("");
    setPaymentStatusMessage("");
    setPaymentVerifying(true);

    try {
      const sale = await verifyMobileMoneySale(
        pendingMobileMoneySale.reference,
      );
      const pending = resolvePendingMobileMoneySale(sale);
      setPendingMobileMoneySale(pending);
      if (pending) {
        setPaymentStatusMessage(pending.payment.note || "Payment is awaiting confirmation.");
      } else {
        setMobileMoneyModalOpen(false);
        if (["completed", "partially_paid"].includes(sale.status)) {
          setCompletedSale(sale);
        } else {
          const review = sale.payments?.find((payment) => payment.gatewayChargeStatus === "requires_review");
          setError(review?.note || ("This payment did not complete. The sale is " + sale.status.replaceAll("_", " ") + "."));
        }
      }
    } catch (verificationError) {
      const errorCode = verificationError.data?.code;

      if (errorCode === "mobile_money_payment_pending") {
        setPaymentStatusMessage(
          "The customer should complete payment on their own phone. StockFlow is waiting for verified payment.",
        );
      } else {
        setError(verificationError.message);
        setPaymentStatusMessage(verificationError.message);

        if (
          errorCode === "mobile_money_payment_failed" ||
          errorCode === "mobile_money_sale_not_pending" ||
          errorCode === "mobile_money_reservation_invalid"
        ) {
          setPendingMobileMoneySale(null);
          setMobileMoneyModalOpen(false);
        }
      }
    } finally {
      setPaymentVerifying(false);
    }
  }

  async function handleCancelMobileMoneySale() {
    if (!pendingMobileMoneySale || paymentCancelling) return;

    setError("");
    setPaymentStatusMessage("");
    setPaymentCancelling(true);

    try {
      const sale = await cancelMobileMoneySale(
        pendingMobileMoneySale.reference,
      );
      const pending = resolvePendingMobileMoneySale(sale);
      setPendingMobileMoneySale(pending);

      if (pending) {
        setPaymentStatusMessage(
          pending.payment.note ||
            "This payment is still active and cannot be released safely yet.",
        );
        return;
      }

      setMobileMoneyModalOpen(false);
      if (["completed", "partially_paid"].includes(sale.status)) {
        setCompletedSale(sale);
      } else {
        setPaymentStatusMessage("");
        setError(
          "The pending Mobile Money attempt was closed and its reserved stock was released. You can continue with a new sale.",
        );
      }
    } catch (cancelError) {
      if (cancelError.data?.code === "mobile_money_cancellation_wait") {
        setPaymentStatusMessage(cancelError.message);
      } else {
        setError(cancelError.message);
        setPaymentStatusMessage(cancelError.message);
      }
    } finally {
      setPaymentCancelling(false);
    }
  }

  return (
    <ProductPhotoSessionProvider>
    <div className="page-stack sale-page-stack">
      <PageHeader
        eyebrow="Point of sale"
        title="New sale"
        description="Select products, confirm payment and generate the customer invoice."
      />

      {pageLoading ? (
        <div className="form-alert">
          Loading real products, customers and sales...
        </div>
      ) : null}

      {pageError || error ? (
        <div className="form-alert form-alert-error">
          {error || pageError}
        </div>
      ) : null}

      {pendingMobileMoneySale ? (
        <section className="mobile-money-pending-banner">
          <div>
            <strong>Customer payment pending</strong>
            <span>
              {pendingMobileMoneySale.networkLabel} -{" "}
              {pendingMobileMoneySale.payment.mobileMoneyNumber}
            </span>
            <small>
              Stock is reserved until the payment is verified or expires.
            </small>
          </div>
          <div className="mobile-money-pending-actions">
            <Button
              variant="secondary"
              onClick={() => handleCancelMobileMoneySale()}
              disabled={paymentCancelling || paymentVerifying}
            >
              {paymentCancelling ? "Checking..." : "Cancel payment"}
            </Button>
            <Button
              variant="secondary"
              onClick={() => setMobileMoneyModalOpen(true)}
            >
              Review payment
            </Button>
          </div>
        </section>
      ) : null}

      <section className="new-sale-layout">
        <div className="sale-product-panel panel-card" ref={cataloguePanel} tabIndex={-1} role="region" aria-label="Product catalogue">
          <div className="sf-catalogue-search">
            <label className="table-search">
              <Search size={19} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search products by name, SKU, brand, model or specification"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  if (isBeautySale) setAvailability("all");
                }}
                placeholder="Search products, brand or SKU"
                disabled={saleSaving}
              />
            </label>
            <button type="button" className="sf-scan-toggle" ref={scanButton}
              aria-label={showScanner ? "Close barcode lookup" : "Scan barcode"}
              aria-pressed={showScanner} aria-expanded={showScanner} aria-controls="sale-scan-area"
              onClick={() => setShowScanner(value => !value)}>
              <ScanLine size={21} aria-hidden="true" />
              <span>{showScanner ? "Close scanner" : "Scan barcode"}</span>
            </button>
          </div>
          <div id="sale-scan-area" ref={scanPanel} hidden={!showScanner}
            onKeyDown={event => {
              if (event.key === "Escape") {
                setShowScanner(false);
                scanButton.current?.focus();
              }
            }}>
            <SaleBarcodeLookup
              key={`${business.id}:${activeBranchId}`}
              products={products} businessId={business.id} branchId={activeBranchId}
              loading={inventoryLoading} error={inventoryError} disabled={saleSaving}
              cart={cart} onAdd={addToCart}
            />
          </div>
          <div className="sale-product-toolbar">
            <select
              aria-label="Product category"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                if (isBeautySale) setAvailability("all");
              }}
              disabled={saleSaving}
            >
              <option value="all">All categories</option>
              {categories.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            {isRetail && (
              <div className="sf-view-switch" role="group" aria-label="Catalogue layout">
                <button type="button" aria-pressed={compactGrid} title="Product grid" aria-label="Product grid" onClick={() => setGrouped(false)}>
                  <LayoutGrid size={18} aria-hidden="true" />
                </button>
                <button type="button" aria-pressed={!compactGrid} title="Group by brand or model" aria-label="Group by brand or model" onClick={() => setGrouped(true)}>
                  <ListTree size={18} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {isBeautySale && !inventoryLoading && !inventoryError && activeBranchId && (
            <div className="beauty-sale-filters" role="group" aria-label="Filter by availability">
              {[
                ["all", "All", matchedProducts.length],
                ["available", "Available", matchedProducts.length - unavailableCount],
                ["unavailable", "Unavailable", unavailableCount],
              ].map(([id, label, count]) => (
                <button key={id} type="button" aria-pressed={availability === id}
                  onClick={() => setAvailability(id)}>
                  {label} <b>{count}</b>
                </button>
              ))}
            </div>
          )}

          <div className={compactGrid ? "sale-product-catalog sf-product-grid" : "sale-product-catalog"}>
            {!productSections.length ? (
              <div className="sale-product-catalog-empty">
                <Search size={24} />
                {isBeautySale && (inventoryLoading || inventoryError || !activeBranchId) ? (
                  <strong>{inventoryLoading ? "Loading branch inventory…" :
                    inventoryError ? "Could not load branch inventory" : "Select a branch"}</strong>
                ) : isBeautySale && matchedProducts.length > 0 ? (
                  <strong>Choose All to see items with other stock statuses.</strong>
                ) : (
                  <>
                    <strong>No matching products</strong>
                    <span>
                      Try another product name, SKU, category, brand, model, size,
                      colour or specification.
                    </span>
                  </>
                )}
              </div>
            ) : (
              productSections.map((section) => (
                <section
                  className="sale-product-category-section"
                  key={section.categoryName}
                >
                  <header className="sale-product-category-heading">
                    <div>
                      <span>Category</span>
                      <h2>{section.categoryName}</h2>
                    </div>
                    <strong>
                      {section.productCount} product
                      {section.productCount === 1 ? "" : "s"}
                    </strong>
                  </header>

                  {section.groups.map((group) => (
                    <div
                      className="sale-product-variant-group"
                      key={group.key}
                    >
                      {group.showHeading && !compactGrid ? (
                        <div className="sale-product-variant-heading">
                          <div>
                            <span>{group.headingLabel || "Group"}</span>
                            <strong>{group.label}</strong>
                          </div>
                          <small>
                            {group.products.length} option
                            {group.products.length === 1 ? "" : "s"}
                          </small>
                        </div>
                      ) : null}

                      <div className="pos-product-grid">
                        {group.products.map((product) => {
                          const variantSummary =
                            productVariantSummary(product, business.type);
                          const reason = isBeautySale ? beautySaleReason(product) : "";
                          const stock = product.availableStock ?? product.stock;
                          const low = Number(stock) <= Number(product.lowStockLevel ?? 0);
                          const unavailable = Boolean(reason) ||
                            (isBeautySale && (inventoryLoading || Boolean(inventoryError)));

                          return (
                            <div className="sf-photo-product" key={product.id}>
                            <button
                              type="button"
                              className={reason ? "pos-product-card beauty-sale-unavailable" : "pos-product-card"}
                              key={product.id}
                              onClick={() => addToCart(product)}
                              disabled={saleSaving || unavailable}
                            >
                              <span
                                className={`pos-product-image ${
                                  product.imageStyle ||
                                  "product-generic"
                                }`}
                              >
                                <Package className="sf-product-placeholder" size={36} strokeWidth={1.4} aria-hidden="true" />
                                {product.imageUrl ? <ProductPhotoThumbnail key={product.id + product.imageUrl} product={product} /> : null}
                                {product.designCode ? (
                                  <b>{product.designCode}</b>
                                ) : null}
                              </span>

                              <div>
                                <strong>{product.name}</strong>
                                {compactGrid && group.showHeading && group.label && group.label !== product.name && (
                                  <span className="sf-product-group">{group.label}</span>
                                )}
                                {isBeautySale && product.sku && (
                                  <small className="beauty-sale-sku">{product.sku}</small>
                                )}
                                {variantSummary ? (
                                  <span>{variantSummary}</span>
                                ) : null}
                                <span className={low ? "sf-stock sf-stock-low" : "sf-stock"}>
                                  {stock} {product.unit}(s)
                                </span>
                              </div>

                              <b>
                                {formatCurrency(product.sellingPrice)}
                                {!reason && <Plus size={18} aria-hidden="true" />}
                              </b>
                              {reason && <small className="beauty-sale-reason">{reason}</small>}
                            </button>
                            {!reason && <ProductPhotoCapture product={product} disabled={saleSaving} />}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </section>
              ))
            )}
          </div>
          {cart.length > 0 && (
            <button type="button" className="sf-view-sale" onClick={() => focusPanel(basket)}>
              <ShoppingBag size={20} aria-hidden="true" /> View sale
              <span>{cart.length}</span>
              <strong>{formatCurrency(total)}</strong>
            </button>
          )}
        </div>

        <aside className="sale-cart-panel" ref={basket} tabIndex={-1} aria-label="Current sale">
          <div className="sale-cart-heading">
            <h2>Current sale <span aria-label={cart.length + " product lines"}>{cart.length}</span></h2>
            <button type="button" className="sf-to-products" onClick={() => focusPanel(cataloguePanel)}>
              <ArrowUp size={16} aria-hidden="true" /> Products
            </button>
            <button
              type="button"
              onClick={clearCart}
              disabled={!cart.length || saleSaving}
            >
              Clear
            </button>
          </div>

          <div className="sale-customer-select">
            <label htmlFor="sf-sale-customer">Customer</label>
            <div>
              <select
                id="sf-sale-customer"
                value={customerId}
                onChange={(event) => {
                  resetCheckoutKey();
                  setCustomerId(event.target.value);
                }}
                disabled={saleSaving}
              >
                <option value="">Walk-in customer</option>
                {customers.map((customer) => (
                  <option value={customer.id} key={customer.id}>
                    {customer.name} — {formatCurrency(
                      customerDebtById.get(String(customer.id)) ?? 0,
                    )} owed
                  </option>
                ))}
              </select>
              <button
                type="button"
                title="Add customer"
                onClick={() => navigate("/app/customers")}
                disabled={saleSaving}
              >
                <UserPlus size={18} />
              </button>
            </div>
          </div>

          <div className="cart-item-list">
            {!cart.length ? (
              <div className="cart-empty-state">
                <ShoppingBag size={29} />
                <strong>No products selected</strong>
                <span>Select a product from the catalogue to begin.</span>
              </div>
            ) : (
              cart.map((item) => (
                <article className="cart-item" key={item.productId}>
                  <div className="cart-item-heading">
                    <div>
                      <strong>{item.name}</strong>
                      {item.designCode ? (
                        <span>Design {item.designCode}</span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      aria-label={"Remove " + item.name}
                      onClick={() => removeItem(item.productId)}
                      disabled={saleSaving}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                  <div className="cart-item-controls">
                    <div className="quantity-control">
                      <button
                        type="button"
                        aria-label={"Decrease " + item.name}
                        onClick={() =>
                          updateQuantity(
                            item.productId,
                            item.quantity - 1,
                          )
                        }
                        disabled={saleSaving}
                      >
                        <Minus size={15} />
                      </button>
                      <input
                        type="number"
                        aria-label={"Quantity for " + item.name}
                        min="1"
                        max={item.stock}
                        value={item.quantity}
                        onChange={(event) =>
                          updateQuantity(
                            item.productId,
                            event.target.value,
                          )
                        }
                        disabled={saleSaving}
                      />
                      <button
                        type="button"
                        aria-label={"Increase " + item.name}
                        onClick={() =>
                          updateQuantity(
                            item.productId,
                            item.quantity + 1,
                          )
                        }
                        disabled={saleSaving}
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                    <label>
                      GHS
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={"Unit price for " + item.name}
                        value={item.unitPrice}
                        onChange={(event) =>
                          updatePrice(
                            item.productId,
                            event.target.value,
                          )
                        }
                        disabled={saleSaving}
                      />
                    </label>
                    <strong>
                      {formatCurrency(item.quantity * item.unitPrice)}
                    </strong>
                  </div>
                </article>
              ))
            )}
          </div>

          <div className="sale-payment-area">
            <div className="sale-totals">
              <div>
                <span>Subtotal</span>
                <strong>{formatCurrency(subtotal)}</strong>
              </div>
              <label>
                <span>Discount</span>
                <div>
                  GHS
                  <input
                    type="number"
                    min="0"
                    max={subtotal}
                    step="0.01"
                    value={discount}
                    onChange={(event) => {
                      resetCheckoutKey();
                      setDiscount(event.target.value);
                    }}
                    disabled={saleSaving}
                  />
                </div>
              </label>
              <div className="sale-grand-total">
                <span>Total</span>
                <strong>{formatCurrency(total)}</strong>
              </div>
            </div>

            <div className="payment-method-grid" role="group" aria-label="Payment method">
              {[
                ["cash", "Cash", Banknote],
                ["mobile_money", "Mobile Money", Smartphone],
                ["credit", "Credit / part payment", CreditCard],
              ].map(([value, label, Icon]) => (
                <button
                  type="button"
                  aria-pressed={paymentMethod === value}
                  className={
                    paymentMethod === value
                      ? "payment-method-active"
                      : ""
                  }
                  onClick={() => choosePaymentMethod(value)}
                  key={value}
                  disabled={
                    saleSaving ||
                    (value === "mobile_money" && Boolean(pendingMobileMoneySale))
                  }
                >
                  <Icon size={19} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>

            {paymentMethod === "mobile_money" ? (
              <div className="mobile-money-payment-fields">
                <label>
                  Mobile Money network
                  <select
                    value={mobileMoneyNetwork}
                    onChange={(event) => {
                      resetCheckoutKey();
                      setMobileMoneyNetwork(event.target.value);
                    }}
                    disabled={saleSaving}
                  >
                    <option value="">Select network</option>
                    <option value="mtn">MTN Mobile Money</option>
                    <option value="atl">AirtelTigo Money</option>
                    <option value="vod">Telecel Cash</option>
                  </select>
                </label>

                <label>
                  Customer Mobile Money number
                  <input
                    type="tel"
                    inputMode="tel"
                    placeholder="0241234567"
                    value={mobileMoneyNumber}
                    onChange={(event) => {
                      resetCheckoutKey();
                      setMobileMoneyNumber(event.target.value);
                    }}
                    disabled={saleSaving}
                  />
                </label>

                <div className="mobile-money-payment-note">
                  Request approval on the customer's phone. The customer enters their PIN only on their phone.
                  {" "}StockFlow completes the sale only after verifying payment.
                </div>
              </div>
            ) : null}

          {paymentMethod === "bank_transfer" ? (
            <div className="credit-payment-fields">
              <label>
                Receiving account
                <select
                  value={receivingAccountId}
                  onChange={(event) => {
                    resetCheckoutKey();
                    setReceivingAccountId(event.target.value);
                  }}
                  disabled={saleSaving || paymentAccountsLoading}
                >
                  <option value="">
                    {paymentAccountsLoading
                      ? "Loading receiving accounts..."
                      : "Select receiving account"}
                  </option>
                  {bankReceivingAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.displayName} — {account.bankName} — {account.maskedNumber}
                      {account.isDefault ? " (Default)" : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Transfer reference
                <input
                  type="text"
                  maxLength={180}
                  value={bankTransferReference}
                  onChange={(event) => {
                    resetCheckoutKey();
                    setBankTransferReference(event.target.value);
                  }}
                  placeholder="e.g. GCB-TRF-001234"
                  disabled={saleSaving}
                />
              </label>

              <label>
                Payment note (optional)
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(event) => {
                    resetCheckoutKey();
                    setPaymentNote(event.target.value);
                  }}
                  placeholder="Optional transfer note"
                  disabled={saleSaving}
                />
              </label>

              <div className="field-help-text">
                Confirm the transfer has been received before completing
                the sale. StockFlow records the reference for the payment
                audit trail.
              </div>
            </div>
          ) : null}

            {paymentMethod === "credit" ? (
              <div className="credit-payment-fields">
                <label>
                  Amount paid now
                  <div>
                    GHS
                    <input
                      type="number"
                      min="0"
                      max={total}
                      step="0.01"
                      value={amountPaid}
                      onChange={(event) => {
                        resetCheckoutKey();
                        setAmountPaid(event.target.value);
                      }}
                      disabled={saleSaving}
                    />
                  </div>
                </label>

                {Number(amountPaid) > 0 ? (
                  <label>
                    Initial payment method
                    <select
                      value={amountPaidMethod}
                      onChange={(event) => {
                        resetCheckoutKey();
                        const nextMethod = event.target.value;
                        setAmountPaidMethod(nextMethod);

                        if (nextMethod !== "bank_transfer") {
                          setBankTransferReference("");
                          setPaymentNote("");
                        }
                      }}
                      disabled={saleSaving}
                    >
                      <option value="cash">Cash</option>
                    </select>
                  </label>
                ) : null}

              {Number(amountPaid) > 0 &&
              amountPaidMethod === "bank_transfer" ? (
                <div className="credit-payment-fields">
                  <label>
                    Receiving account
                    <select
                      value={receivingAccountId}
                      onChange={(event) => {
                        resetCheckoutKey();
                        setReceivingAccountId(event.target.value);
                      }}
                      disabled={saleSaving || paymentAccountsLoading}
                    >
                          <option value="">
                        {paymentAccountsLoading
                          ? "Loading receiving accounts..."
                          : "Select receiving account"}
                          </option>
                      {bankReceivingAccounts.map((account) => (
                            <option key={account.id} value={account.id}>
                          {account.displayName} — {account.bankName} — {account.maskedNumber}
                          {account.isDefault ? " (Default)" : ""}
                            </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Transfer reference
                    <input
                      type="text"
                      maxLength={180}
                      value={bankTransferReference}
                      onChange={(event) => {
                        resetCheckoutKey();
                        setBankTransferReference(event.target.value);
                      }}
                      placeholder="e.g. GCB-TRF-001234"
                      disabled={saleSaving}
                    />
                  </label>

                  <label>
                    Payment note (optional)
                    <input
                      type="text"
                      value={paymentNote}
                      onChange={(event) => {
                        resetCheckoutKey();
                        setPaymentNote(event.target.value);
                      }}
                      placeholder="Optional transfer note"
                      disabled={saleSaving}
                    />
                  </label>
                </div>
              ) : null}

                {outstanding > 0 ? (
                  <label>
                    Debt due date
                    <input
                      type="date"
                      value={debtDueDate}
                      min={new Date().toISOString().slice(0, 10)}
                      onChange={(event) => {
                        resetCheckoutKey();
                        setDebtDueDate(event.target.value);
                      }}
                      disabled={saleSaving}
                      required
                    />
                  </label>
                ) : null}

                <div>
                  <span>Outstanding balance</span>
                  <strong>{formatCurrency(outstanding)}</strong>
                </div>
              </div>
            ) : null}

            <Button
              size="large"
              className="full-width-button"
              onClick={handleCompleteSale}
              disabled={
                !cart.length ||
                saleSaving ||
                pageLoading ||
                (paymentMethod === "mobile_money" &&
                  Boolean(pendingMobileMoneySale))
              }
            >
              {saleSaving
                ? paymentMethod === "mobile_money"
                  ? "Requesting phone approval..."
                  : "Completing sale..."
                : paymentMethod === "mobile_money"
                  ? "Review Mobile Money payment"
                  : "Complete sale and invoice"}
              <Check size={18} />
            </Button>
          </div>
        </aside>
      </section>

      <Modal open={feeConfirmationOpen} onClose={() => setFeeConfirmationOpen(false)}
        title="Confirm customer payment" description="Review the full amount before requesting approval on the customer’s phone.">
        <p>Customer number: {mobileMoneyNumber}</p>
        <PaymentFeeBreakdown amount={total} percent={1.3} maxFee={20} />
        <div className="payment-confirmation-actions">
          <button type="button" onClick={() => setFeeConfirmationOpen(false)}>Cancel</button>
          <Button disabled={saleSaving} onClick={() => handleCompleteSale(true)}>Confirm and request phone approval</Button>
        </div>
      </Modal>
      <Modal
        open={
          Boolean(pendingMobileMoneySale) && mobileMoneyModalOpen
        }
        onClose={() => {
          if (!paymentVerifying) { setMobileMoneyModalOpen(false); }
        }}
        title="Customer payment"
        description="The sale is not complete until StockFlow verifies Paystack."
      >
        {pendingMobileMoneySale ? (
          <div className="mobile-money-pending-content">
            <div className="mobile-money-pending-icon">
              <ShieldCheck size={28} />
            </div>

            <strong>
              {formatCurrency(pendingMobileMoneySale.payment.chargedAmount ?? pendingMobileMoneySale.payment.amount)}
            </strong>
            <PaymentFeeBreakdown amount={pendingMobileMoneySale.payment.amount}
              percent={pendingMobileMoneySale.payment.feePercent ?? 0}
              feeAmount={pendingMobileMoneySale.payment.feeAmount ?? 0}
              chargedAmount={pendingMobileMoneySale.payment.chargedAmount ?? pendingMobileMoneySale.payment.amount} />
            <span>{pendingMobileMoneySale.networkLabel}</span>
            <small>
              {pendingMobileMoneySale.payment.mobileMoneyNumber}
            </small>

            <div className="mobile-money-pending-details">
              <div>
                <span>Payment reference</span>
                <strong>{pendingMobileMoneySale.reference}</strong>
              </div>
              <div>
                <span>Reservation expires</span>
                <strong>
                  {pendingMobileMoneySale.sale.reservationExpiresAt
                    ? new Date(
                        pendingMobileMoneySale.sale.reservationExpiresAt,
                      ).toLocaleString()
                    : "Pending verification"}
                </strong>
              </div>
            </div>

            {pendingMobileMoneySale.payment.note && !paymentStatusMessage ? (
              <div className="form-alert" role="status">{pendingMobileMoneySale.payment.note}</div>
            ) : null}
            <div className="form-alert">Customers approve payments privately on their own phones. StockFlow checks payment status automatically while this window is open. Never collect their OTP or MoMo PIN.</div>
            {paymentStatusMessage ? (
              <div className="form-alert">
                {paymentStatusMessage}
              </div>
            ) : null}

            <div className="success-action-grid">
              <Button
                variant="secondary"
                onClick={() => handleCancelMobileMoneySale()}
                disabled={paymentVerifying || paymentCancelling}
              >
                {paymentCancelling
                  ? "Checking cancellation..."
                  : "Cancel payment"}
              </Button>
              <Button
                onClick={() => handleVerifyMobileMoneySale()}
                disabled={paymentVerifying || paymentCancelling}
              >
                {paymentVerifying
                  ? "Verifying payment..."
                  : "Check payment status"}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(completedSale)}
        onClose={() => setCompletedSale(null)}
        title="Sale completed"
        description="Stock has been reduced and the invoice has been generated."
      >
        {completedSale ? (
          <div className="sale-success-content">
            <div className="success-icon">
              <Check size={28} />
            </div>
            <strong>{completedSale.invoiceNumber}</strong>
            <span>{completedSale.customerName}</span>
            <div className="success-total">
              <span>Invoice total</span>
              <strong>{formatCurrency(completedSale.total)}</strong>
            </div>
            {completedSale.latestReceiptNumber ? (
              <small>
                Receipt: {completedSale.latestReceiptNumber}
              </small>
            ) : null}
            <div className="success-action-grid">
              <Button
                variant="secondary"
                onClick={() => window.print()}
              >
                <Printer size={18} />
                Print
              </Button>
              <Button onClick={() => setCompletedSale(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
    </ProductPhotoSessionProvider>
  );
}
