import NotificationBell from "../notifications/NotificationBell";
import { History, MapPin, Menu, Search } from "lucide-react";
import { Link, useLocation } from "react-router-dom";

import { useAuth } from "../../context/AuthContext";
import { useStore } from "../../context/StoreContext";
import "../../styles/stockflow-workspace.css";

const titles = {
  "/app/dashboard": "Dashboard",
  "/app/products": "Products",
  "/app/tiles": "Tile inventory",
  "/app/boutique": "Boutique inventory",
  "/app/provision-mini-mart": "Provision Shop & Mini Mart inventory",
  "/app/phone-accessories": "Phone & Electronics Accessories",
  "/app/electrical-electronics": "Electrical / Electronics inventory",
  "/app/auto-spare-parts": "Auto Spare Parts inventory",
  "/app/cosmetics-beauty": "Cosmetics & Beauty inventory",
  "/app/new-sale": "New sale",
  "/app/sales": "Sales history",
  "/app/invoices": "Invoices",
  "/app/customers": "Customers",
  "/app/stock-movements": "Stock movements",
  "/app/restocking": "Suppliers & restocking",
  "/app/reports": "Reports",
  "/app/team": "Team",
  "/app/report-issue": "Report an issue",
  "/app/subscription": "Subscription",
  "/app/settings": "Settings",
};

export default function Topbar({ onOpenSidebar, platform = false }) {
  const { user } = useAuth();
  const { business, branch } = useStore();
  const location = useLocation();
  const onSale = !platform && location.pathname.replace(/\/+$/, "") === "/app/new-sale";
  const title = platform ? "StockFlow administration" : titles[location.pathname] ?? "StockFlow";

  return (
    <header className={onSale ? "app-topbar sf-sale-topbar" : "app-topbar"}>
      <div className="topbar-left">
        <button type="button" className="topbar-menu-button" aria-label="Open navigation" onClick={onOpenSidebar}>
          <Menu size={22} />
        </button>
        {platform ? (
          <div><span>Platform</span><strong>{title}</strong></div>
        ) : (
          <div className="sf-page-location">
            <strong>{onSale ? "New sale" : title}</strong>
            {branch?.name && (
              <span title={branch.name}><MapPin size={15} aria-hidden="true" /><b>{branch.name}</b></span>
            )}
          </div>
        )}
      </div>

      <div className="topbar-actions">
        {onSale && business?.id && business.hasSystemAccess ? (
          <Link className="sf-history-link" to="/app/sales" aria-label="Sales history">
            <History size={18} aria-hidden="true" /><span>Sales history</span>
          </Link>
        ) : (
          <div className="topbar-search">
            <Search size={18} />
            <input type="search" placeholder="Search records..." aria-label="Search records" />
          </div>
        )}

        {!platform && <NotificationBell className="topbar-icon-button" />}

        <div className="topbar-user">
          <div className="topbar-avatar">{user?.name?.slice(0, 2).toUpperCase() ?? "BO"}</div>
          <div>
            <strong>{user?.name ?? "Business Owner"}</strong>
            <span>{platform ? "Platform administrator" : business?.currentUserRole ?? user?.role ?? "account"}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
