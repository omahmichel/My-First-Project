import { useLayoutEffect, useRef, useState } from "react";
import { CloudOff, FileCheck2, FilePenLine } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useStore } from "../../context/StoreContext";
import "../../styles/product-draft.css";

// One unfinished entry per staff account, shop, branch and form. Both entry
// points for the same retail or boutique inventory intentionally share it.
export function useProductDraftKey(kind) {
  const { user } = useAuth();
  const { business, activeBranchId } = useStore();
  const ids = [user?.id, business?.id, activeBranchId, business?.type, kind];
  if (ids.some(id => id == null || String(id).trim() === "")) return "";
  return "stockflow.productDraft.v1:" + JSON.stringify(ids.map(String));
}

// Storage may be disabled or full. Keep a tab-only copy in that case, including
// a null marker if removal failed, and tell the user what can be recovered.
const temporary = new Map();

function read(key) {
  if (temporary.has(key)) return { raw: temporary.get(key), inMemory: true };
  try {
    return { raw: window.localStorage.getItem(key), inMemory: false };
  } catch {
    return { raw: null, inMemory: true };
  }
}

function write(key, raw) {
  try {
    if (raw === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, raw);
    temporary.delete(key);
    return false;
  } catch {
    temporary.set(key, raw);
    return true;
  }
}

function text(value) {
  return typeof value === "string" || Number.isFinite(value) ? String(value) : "";
}

function restoreDetails(details) {
  const result = { additionalSpecifications: [] };
  if (!details || typeof details !== "object" || Array.isArray(details)) return result;
  for (const [key, value] of Object.entries(details)) {
    if (key === "additionalSpecifications") {
      if (Array.isArray(value)) {
        result[key] = value.map(row => ({ label: text(row?.label), value: text(row?.value) }));
      }
    } else if (/^[a-z][a-z0-9_]*$/i.test(key) && !(key in Object.prototype)) {
      result[key] = text(value);
    }
  }
  return result;
}

function load(key, blank) {
  if (!key) return { form: blank, raw: null, inMemory: false };
  const stored = read(key);
  if (stored.raw) {
    try {
      const data = JSON.parse(stored.raw)?.form;
      if (data && typeof data === "object" && !Array.isArray(data)) {
        // Never accept ids, branch, ownership or other record fields from storage.
        const form = { ...blank };
        for (const name of Object.keys(blank)) {
          if (!Object.prototype.hasOwnProperty.call(data, name)) continue;
          if (name === "businessType") continue;
          if (name === "productType") {
            if (blank.businessType === "building_materials" &&
                ["standard", "tile"].includes(data.productType)) {
              form.productType = data.productType;
            }
          } else if (name === "retailDetails") {
            form.retailDetails = restoreDetails(data.retailDetails);
          } else {
            form[name] = text(data[name]);
          }
        }
        return { ...stored, form };
      }
    } catch {
      // Ignore corrupt local data. The next edit replaces it.
    }
  }
  return { ...stored, form: blank };
}

// The parent mounts a new session for each opening or identity change. No
// mount/unmount write can replace a draft with defaults, including in StrictMode.
export function useProductDraft(key, initialForm) {
  const [blank] = useState(initialForm);
  const [initial] = useState(() => load(key, blank));
  const [form, setForm] = useState(initial.form);
  const [inMemory, setInMemory] = useState(initial.inMemory);
  const last = useRef(initial);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    if (!key || form === last.current.form) return;
    // Commit even the final keystroke before a close, navigation or refresh.
    const raw = JSON.stringify({ savedAt: Date.now(), form });
    last.current = { raw, form };
    setInMemory(write(key, raw));
  }, [key, form]);

  function clear() {
    if (key) {
      const latest = read(key);
      // A late save response must not erase a newer draft in a different tab.
      if (latest.raw === last.current.raw || latest.raw === null) {
        const fallback = write(key, null);
        if (mounted.current) setInMemory(fallback);
      }
    }
    if (!mounted.current) return false;
    last.current = { form: blank, raw: null };
    setForm(blank);
    return true;
  }

  return {
    form, setForm, clear,
    ready: Boolean(key),
    active: form !== blank,
    restored: form !== blank && form === initial.form,
    inMemory,
  };
}

export function ProductDraftNotice({ draft, disabled, onDiscard }) {
  const [confirm, setConfirm] = useState(false);
  const warning = !draft.ready || draft.inMemory;
  const Icon = warning ? CloudOff : draft.active ? FileCheck2 : FilePenLine;
  let message = "Drafts save on this device as you type.";
  if (draft.active) message = draft.restored ? "Draft restored. Review before adding." : "Draft saved on this device.";
  if (draft.inMemory) message = "Draft kept in this tab only. A refresh may erase it.";
  if (!draft.ready) message = "Drafts unavailable until your account and branch are ready.";
  if (confirm) message = "Discard all details in this draft?";

  return (
    <div className="sf-product-draft" data-warn={warning || confirm}>
      <span role="status">
        <Icon size={17} aria-hidden="true" />
        {message}
      </span>
      {draft.active && (
        <div className="sf-draft-actions">
          {confirm ? <>
            <button type="button" disabled={disabled} className="sf-draft-delete"
              onClick={() => { setConfirm(false); onDiscard(); }}>Discard</button>
            <button type="button" disabled={disabled} onClick={() => setConfirm(false)}>Keep editing</button>
          </> : (
            <button type="button" disabled={disabled} onClick={() => setConfirm(true)}>Discard draft</button>
          )}
        </div>
      )}
    </div>
  );
}
