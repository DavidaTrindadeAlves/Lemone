import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { SignIn, useAuth, useUser } from "@clerk/react";
import {
  ArrowDownLeft, ArrowLeft, ArrowRight, Bell, CakeSlice, CalendarDays, Check,
  CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList, Clock3, Coffee,
  BookOpen, Boxes, Package,
  Copy, CreditCard, Filter, LayoutDashboard, LogOut, Menu, Plus,
  Search, Settings2, ShoppingBag, Sparkles, Trash2, TrendingUp, Users, Wallet,
  X, type LucideIcon,
} from "lucide-react";
import type { Order, OrderDraft, OrderDraftItem, OrderItem, PaymentStatus, ProductionStatus, ViewName } from "./types";
import { apiRequest } from "./lib/api";
import { StoreManagement } from "./StoreManagement";
import type { StoreProduct, StoreViewName } from "./store-types";

const NAV: { label: ViewName; icon: LucideIcon }[] = [
  { label: "Início", icon: LayoutDashboard },
  { label: "Encomendas", icon: ClipboardList },
  { label: "Calendário", icon: CalendarDays },
  { label: "Produção", icon: CakeSlice },
  { label: "Receitas do dia", icon: BookOpen },
  { label: "Cardápio", icon: Package },
  { label: "Receitas", icon: BookOpen },
  { label: "Ingredientes", icon: Coffee },
  { label: "Estoque", icon: Boxes },
  { label: "Financeiro", icon: CircleDollarSign },
];
const MOBILE_NAV = NAV.filter(({ label }) => ["Início", "Encomendas", "Produção", "Receitas do dia", "Financeiro"].includes(label));
const STATUS: Record<ProductionStatus, string> = {
  to_do: "A fazer", in_progress: "Em produção", ready: "Pronto", delivered: "Entregue", cancelled: "Cancelado",
};
const PAYMENT: Record<PaymentStatus, string> = {
  pending: "Pendente", partial: "Parcialmente pago", paid: "Pago", not_informed: "Não informado",
};
const EMPTY_DRAFT: OrderDraft = {
  customer_name: "", customer_phone: "", order_date: today(), delivery_date: "", delivery_time: "",
  delivery_period: "", notes: "", production_status: "to_do", payment_status: "not_informed",
  total_amount: "", needs_confirmation: false,
  items: [{ product_name: "", quantity: 1, unit_price: "", item_payment_status: "pending" }],
  payment_amount: "", payment_method: "", payment_note: "",
};

function today() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "Não foi possível concluir a operação. Tente novamente.";
}
function finiteAmount(value: unknown) {
  if (value == null || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount) ? amount : null;
}
function money(value: unknown) {
  const amount = finiteAmount(value);
  return amount == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount);
}
function orderReceived(order: Order) {
  const recorded = order.payments.reduce((sum, payment) => sum + (finiteAmount(payment.amount) ?? 0), 0);
  const total = finiteAmount(order.total_amount);
  if (order.payment_status === "paid" && total != null) return Math.max(recorded, total);
  if (recorded > 0) return recorded;
  return order.items.reduce((sum, item) => {
    if (item.item_payment_status !== "paid") return sum;
    return sum + (finiteAmount(item.unit_price) ?? 0) * (finiteAmount(item.quantity) ?? 0);
  }, 0);
}
function parsePrice(value: string | number | null) {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (value == null || !value.trim()) return null;
  const normalized = value.trim().replace(/\s/g, "").includes(",")
    ? value.trim().replace(/\s/g, "").replace(/\./g, "").replace(",", ".")
    : value.trim().replace(/\s/g, "");
  const price = Number(normalized);
  return Number.isFinite(price) && price >= 0 ? price : null;
}
function calculateOrderTotal(items: Array<Pick<OrderItem, "product_name" | "quantity"> & { unit_price: string | number | null }>) {
  const pricedItems = items.filter((item) => item.product_name.trim());
  if (!pricedItems.length) return null;
  let total = 0;
  for (const item of pricedItems) {
    const price = parsePrice(item.unit_price);
    if (price == null) return null;
    total += Math.max(1, Number(item.quantity) || 1) * price;
  }
  return total;
}
function dateLabel(value: string | null, options?: Intl.DateTimeFormatOptions) {
  if (!value) return "Data a confirmar";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "Data inválida";
  return new Intl.DateTimeFormat("pt-BR", options ?? { day: "2-digit", month: "short", year: "numeric" }).format(date);
}
function orderItems(order: Order) {
  return order.items.map((item) => `${item.quantity} ${item.product_name}${item.item_payment_status === "paid" ? " · pago" : ""}`).join(", ");
}
function productNameKey(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}
function productNames(names: string[], preferredNames: string[] = []) {
  const uniqueNames = new Map<string, string>();
  for (const rawName of [...preferredNames, ...names]) {
    const name = rawName.trim().replace(/\s+/g, " ");
    const key = productNameKey(name);
    if (key && !uniqueNames.has(key)) uniqueNames.set(key, name);
  }
  return Array.from(uniqueNames, ([key, name]) => ({ key, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
function productQuantities(items: Pick<OrderItem, "product_name" | "quantity">[], preferredNames: string[] = []) {
  const labels = new Map(productNames([], preferredNames).map(({ key, name }) => [key, name]));
  const quantities = new Map<string, number>();
  for (const item of items) {
    const name = item.product_name.trim().replace(/\s+/g, " ") || "Produto a informar";
    const key = productNameKey(name);
    if (!labels.has(key)) labels.set(key, name);
    quantities.set(key, (quantities.get(key) ?? 0) + item.quantity);
  }
  return Array.from(quantities, ([key, quantity]) => ({ key, name: labels.get(key) ?? key, quantity }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
function OrderNotePreview({ notes }: { notes: string | null }) {
  const detail = notes?.trim();
  return detail ? <span className="order-note-preview" title={detail}><b>Detalhe:</b> {detail}</span> : null;
}
function orderProblems(order: Order) {
  const problems: string[] = [];
  if (!order.customer_name) problems.push("Cliente sem nome");
  if (!order.delivery_date || order.needs_confirmation) problems.push("Data a confirmar");
  if (order.payment_status === "not_informed" || order.items.some((item) => item.item_payment_status === "not_informed")) problems.push("Pagamento não informado");
  if (!order.items.length || order.items.some((item) => item.unit_price == null)) problems.push("Informações incompletas");
  return problems;
}
function paymentTone(status: PaymentStatus) {
  return `payment-${status}`;
}

export default function App() {
  const { isLoaded, isSignedIn, getToken, signOut } = useAuth();
  const { user } = useUser();
  const [orders, setOrders] = useState<Order[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [view, setView] = useState<ViewName>("Início");
  const [query, setQuery] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [productionFilter, setProductionFilter] = useState("all");
  const [modal, setModal] = useState<"new" | "edit" | "delete" | null>(null);
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [draft, setDraft] = useState<OrderDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(() => new Date(2026, 11, 1));
  const [selectedDate, setSelectedDate] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  }, []);

  const loadOrders = useCallback(async () => {
    if (!isSignedIn) return;
    setLoading(true);
    try {
      const result = await apiRequest<{ orders: Order[] }>(getToken, "/api/orders");
      setOrders(result.orders);
      setError("");
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn]);

  const loadCatalog = useCallback(async () => {
    try {
      const result = await apiRequest<{ products: StoreProduct[] }>(getToken, "/api/store");
      setCatalogProducts(result.products.filter((product) => product.is_active));
    } catch (catalogError) {
      setError(friendlyError(catalogError));
    }
  }, [getToken]);

  useEffect(() => {
    if (isSignedIn && view === "Receitas do dia") void loadCatalog();
  }, [isSignedIn, loadCatalog, view]);

  useEffect(() => {
    const email = user?.primaryEmailAddress?.emailAddress;
    if (!isSignedIn || !user || !email) return;
    void apiRequest(getToken, "/api/profile", {
      method: "PUT",
      body: JSON.stringify({ name: user.fullName ?? email.split("@")[0], email }),
    }).then(() => loadOrders()).catch((profileError: unknown) => setError(friendlyError(profileError)));
  }, [getToken, isSignedIn, loadOrders, user]);

  useEffect(() => {
    if (!isSignedIn) {
      setOrders([]);
      return;
    }
    void loadOrders();
  }, [isSignedIn, loadOrders]);

  useEffect(() => {
    function focusOrderSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.querySelector<HTMLInputElement>(".search-box input")?.focus();
      }
    }
    window.addEventListener("keydown", focusOrderSearch);
    return () => window.removeEventListener("keydown", focusOrderSearch);
  }, []);

  useEffect(() => {
    if (!isSignedIn) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void loadOrders();
    };
    const intervalId = window.setInterval(refreshWhenVisible, 10_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [isSignedIn, loadOrders]);

  const activeOrders = useMemo(() => orders.filter((order) => order.production_status !== "delivered" && order.production_status !== "cancelled"), [orders]);
  const filteredOrders = useMemo(() => orders.filter((order) => {
    const text = `${order.customer_name ?? ""} ${order.customer_phone ?? ""} ${orderItems(order)}`.toLocaleLowerCase("pt-BR");
    return text.includes(query.toLocaleLowerCase("pt-BR"))
      && (paymentFilter === "all" || order.payment_status === paymentFilter)
      && (productionFilter === "all" || order.production_status === productionFilter);
  }), [orders, query, paymentFilter, productionFilter]);
  const upcomingOrders = useMemo(() => activeOrders.filter((order) => order.delivery_date)
    .sort((a, b) => `${a.delivery_date} ${a.delivery_time ?? ""}`.localeCompare(`${b.delivery_date} ${b.delivery_time ?? ""}`))
    .slice(0, 5), [activeOrders]);
  const unconfirmedOrders = useMemo(() => orders.filter((order) => !order.delivery_date || order.needs_confirmation), [orders]);
  const reviewOrders = useMemo(() => orders.filter((order) => orderProblems(order).length), [orders]);
  const sold = orders.filter((order) => order.production_status !== "cancelled")
    .reduce((sum, order) => sum + (finiteAmount(order.total_amount) ?? 0), 0);
  const received = orders.filter((order) => order.production_status !== "cancelled")
    .reduce((sum, order) => sum + orderReceived(order), 0);
  const unpaid = Math.max(sold - received, 0);

  function openNew() {
    void loadCatalog();
    setActiveOrder(null);
    setDraft({ ...EMPTY_DRAFT, order_date: today(), items: [{ product_name: "", quantity: 1, unit_price: "", item_payment_status: "pending" }] });
    setModal("new");
  }

  function openEdit(order: Order, duplicate = false) {
    void loadCatalog();
    setActiveOrder(duplicate ? null : order);
    setDraft({
      customer_name: order.customer_name ?? "",
      customer_phone: order.customer_phone ?? "",
      order_date: duplicate ? today() : order.order_date,
      delivery_date: order.delivery_date ?? "",
      delivery_time: order.delivery_time ?? "",
      delivery_period: order.delivery_period ?? "",
      notes: order.notes ?? "",
      production_status: duplicate ? "to_do" : order.production_status,
      payment_status: duplicate ? "not_informed" : order.payment_status,
      total_amount: order.total_amount == null ? "" : String(order.total_amount),
      needs_confirmation: order.needs_confirmation,
      items: order.items.map((item) => ({ ...item, unit_price: item.unit_price == null ? "" : String(item.unit_price), item_payment_status: duplicate ? "pending" : item.item_payment_status })),
      payment_amount: "", payment_method: "", payment_note: "",
    });
    setModal(duplicate ? "new" : "edit");
  }

  function updateItem(index: number, patch: Partial<OrderDraftItem>) {
    setDraft((current) => ({ ...current, items: current.items.map((item, i) => i === index ? { ...item, ...patch } : item) }));
  }

  async function saveOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isSignedIn) return;
    const items = draft.items.filter((item) => item.product_name.trim()).map((item) => ({
      product_name: item.product_name.trim(),
      quantity: Math.max(1, Number(item.quantity) || 1),
      unit_price: parsePrice(item.unit_price),
      item_payment_status: item.item_payment_status,
    }));
    if (!items.length) { setError("Adicione pelo menos um produto à encomenda."); return; }
    if (draft.items.some((item) => item.product_name.trim() && item.unit_price.trim() && parsePrice(item.unit_price) == null)) {
      setError("Confira o preço informado e tente novamente.");
      return;
    }
    const total = draft.total_amount.trim() ? Number(draft.total_amount) : calculateOrderTotal(items);
    if (total != null && (!Number.isFinite(total) || total < 0)) { setError("Informe um valor total válido."); return; }
    const paymentAmount = draft.payment_amount.trim() ? Number(draft.payment_amount) : null;
    if (paymentAmount != null && (!Number.isFinite(paymentAmount) || paymentAmount <= 0)) {
      setError("Informe um valor de pagamento válido.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await apiRequest(getToken, "/api/orders", {
        method: "POST",
        body: JSON.stringify({
          id: activeOrder?.id ?? null,
          customer_name: draft.customer_name.trim() || null,
          customer_phone: draft.customer_phone.trim() || null,
          order_date: draft.order_date || today(),
          delivery_date: draft.delivery_date || null,
          delivery_time: draft.delivery_time || null,
          delivery_period: draft.delivery_period || null,
          notes: draft.notes.trim() || null,
          production_status: draft.production_status,
          payment_status: draft.payment_status,
          total_amount: total,
          needs_confirmation: draft.needs_confirmation,
          items,
          payment_amount: paymentAmount,
          payment_date: today(),
          payment_method: draft.payment_method || null,
          payment_note: draft.payment_note.trim() || null,
        }),
      });
    } catch (saveError) {
      setError(friendlyError(saveError));
      setSaving(false);
      return;
    }
    setModal(null);
    setSaving(false);
    notify(activeOrder ? "Encomenda atualizada." : "Encomenda cadastrada.");
    await loadOrders();
  }

  async function changeProduction(order: Order, status: ProductionStatus) {
    try {
      await apiRequest(getToken, `/api/orders?id=${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ production_status: status }),
      });
      notify(`Produção atualizada: ${STATUS[status]}.`);
      await loadOrders();
    } catch (updateError) {
      setError(friendlyError(updateError));
    }
  }

  async function deleteOrder() {
    if (!activeOrder) return;
    try {
      await apiRequest(getToken, `/api/orders?id=${encodeURIComponent(activeOrder.id)}`, { method: "DELETE" });
      setModal(null);
      setActiveOrder(null);
      notify("Encomenda excluída.");
      await loadOrders();
    } catch (deleteError) {
      setError(friendlyError(deleteError));
    }
  }

  async function cancelOrder(order: Order) {
    try {
      await apiRequest(getToken, `/api/orders?id=${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ production_status: "cancelled" }),
      });
      notify("Encomenda cancelada.");
      await loadOrders();
    } catch (updateError) {
      setError(friendlyError(updateError));
    }
  }

  function selectView(next: ViewName) {
    setView(next);
    setMobileMenu(false);
    setError("");
  }

  if (!isLoaded) return <div className="loading-screen"><Logo /><span>Preparando seu espaço...</span></div>;
  if (!isSignedIn) return (
    <main className="login-shell">
      <div className="login-art"><div className="login-art-glow" /><div className="login-art-content"><span className="eyebrow">feito com carinho, organizado com leveza</span><h1>Seu trabalho<br />floresce aqui.</h1><p>Encomendas em harmonia, para que vocês possam focar no que fazem de melhor.</p><div className="login-art-stamp"><CakeSlice size={20} /><span>pequenos detalhes,<br />grandes momentos</span></div></div><div className="login-leaf leaf-one">✳</div><div className="login-leaf leaf-two">✽</div></div>
      <section className="login-panel"><Logo /><div className="login-form-wrap"><span className="eyebrow">BEM-VINDA(O) DE VOLTA</span><h2>Entre na sua conta</h2><p className="muted">Acesse o espaço compartilhado da Lemonê.</p><div className="clerk-signin"><SignIn routing="hash" /></div><div className="login-foot"><span>Seu cantinho doce, sempre em dia.</span><Sparkles size={16} /></div></div></section>
    </main>
  );

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <Logo />
        <div className="sidebar-label">MENU PRINCIPAL</div>
        <nav className="side-nav">{NAV.map(({ label, icon: Icon }) => <button key={label} className={`nav-link ${view === label ? "nav-active" : ""}`} onClick={() => selectView(label)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === "Encomendas" && <span className="nav-count">{orders.length}</span>}</button>)}</nav>
        <div className="sidebar-spacer" />
        <button className="help-card" onClick={() => selectView("Encomendas")}><span className="help-icon"><Sparkles size={17} /></span><span><b>Um detalhe especial</b><small>{reviewOrders.length} encomenda(s) para conferir</small></span><ArrowRight size={15} /></button>
        <div className="profile-row"><div className="avatar">{(user?.firstName?.[0] ?? user?.primaryEmailAddress?.emailAddress?.[0] ?? "L").toUpperCase()}</div><div className="profile-info"><b>{user?.fullName ?? user?.primaryEmailAddress?.emailAddress?.split("@")[0]}</b><span>{user?.primaryEmailAddress?.emailAddress}</span></div><button className="icon-button logout-button" title="Sair" onClick={() => void signOut()}><LogOut size={17} /></button></div>
      </aside>
      {mobileMenu && <button className="mobile-backdrop" onClick={() => setMobileMenu(false)} aria-label="Fechar menu" />}
      <main className="main-content">
        <header className="topbar"><button className="mobile-menu-button icon-button" onClick={() => setMobileMenu((open) => !open)} aria-label="Abrir menu"><Menu size={21} /></button><div className="breadcrumb"><span>Workspace</span><span className="crumb-slash">/</span><b>{view}</b></div><div className="topbar-right"><span className="today-chip"><span className="online-dot" /> Atualização a cada 10 s</span><button className="icon-button notification-button" title="Conferir informações" onClick={() => selectView("Encomendas")}><Bell size={18} />{reviewOrders.length > 0 && <i />}</button><div className="avatar small-avatar">{(user?.firstName?.[0] ?? user?.primaryEmailAddress?.emailAddress?.[0] ?? "L").toUpperCase()}</div></div></header>
        <div className="page-wrap">
          {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError("")} aria-label="Fechar"><X size={17} /></button></div>}
          {loading && <div className="sync-indicator"><span className="spinner" /> Sincronizando encomendas...</div>}
          {view === "Início" && <Dashboard orders={orders} upcoming={upcomingOrders} reviewCount={reviewOrders.length} sold={sold} received={received} unpaid={unpaid} onNew={openNew} onView={selectView} onEdit={openEdit} onStatus={changeProduction} />}
          {view === "Encomendas" && <OrdersView orders={filteredOrders} query={query} setQuery={setQuery} paymentFilter={paymentFilter} setPaymentFilter={setPaymentFilter} productionFilter={productionFilter} setProductionFilter={setProductionFilter} reviewOrders={reviewOrders} unconfirmedOrders={unconfirmedOrders} onNew={openNew} onEdit={openEdit} onStatus={changeProduction} onCancel={cancelOrder} onDelete={(order) => { setActiveOrder(order); setModal("delete"); }} />}
          {view === "Calendário" && <CalendarView orders={orders} month={month} setMonth={setMonth} selectedDate={selectedDate} setSelectedDate={setSelectedDate} onEdit={openEdit} />}
          {view === "Produção" && <ProductionView orders={activeOrders} onStatus={changeProduction} />}
          {view === "Receitas do dia" && <RecipeDayView orders={activeOrders} products={catalogProducts} />}
          {(["Cardápio", "Receitas", "Ingredientes", "Estoque"] as StoreViewName[]).includes(view as StoreViewName) && <StoreManagement key={view} view={view as StoreViewName} getToken={getToken} onError={setError} onNotify={notify} />}
          {view === "Financeiro" && <FinanceView orders={orders} sold={sold} received={received} unpaid={unpaid} onEdit={openEdit} />}
        </div>
      </main>
      <nav className="bottom-nav">{MOBILE_NAV.map(({ label, icon: Icon }) => <button key={label} className={view === label ? "bottom-active" : ""} onClick={() => selectView(label)}><Icon size={19} /><span>{label === "Encomendas" ? "Pedidos" : label}</span></button>)}</nav>
      {modal && <OrderModal mode={modal} order={activeOrder} draft={draft} setDraft={setDraft} updateItem={updateItem} catalogProducts={catalogProducts} onClose={() => { setModal(null); setError(""); }} onSubmit={saveOrder} onDelete={() => void deleteOrder()} onRequestDelete={() => setModal("delete")} saving={saving} error={error} />}
      {toast && <div className="toast"><CheckCircle2 size={18} />{toast}</div>}
    </div>
  );
}

function Logo() {
  return <div className="brand"><div className="brand-mark"><img className="brand-image" src="/lemone-logo.jpg" alt="Logo Lemonê" /></div><div><div className="brand-name">Lemonê</div><div className="brand-subtitle">Gestão da Loja</div></div></div>;
}

export function SetupScreen() {
  return <main className="setup-shell"><div className="setup-card"><Logo /><div className="setup-mark"><Settings2 size={25} /></div><h1>Vamos preparar seu espaço</h1><p>Configure a chave pública do Clerk para habilitar o login e o banco Neon para conectar as encomendas compartilhadas.</p><ol><li>Copie <code>.env.example</code> para <code>.env.local</code>.</li><li>Configure as chaves do Clerk, os IDs dos dois usuários e a URL do banco Neon.</li><li>Execute <code>db/migrations/20261212000000_initial_setup.sql</code> no Neon SQL Editor.</li></ol><div className="setup-alert"><span>As credenciais ainda não estão configuradas.</span><small>Nenhum dado de demonstração é exibido ou salvo neste painel.</small></div><p className="setup-foot">Instruções detalhadas no <b>README.md</b>.</p></div></main>;
}

interface DashboardProps {
  orders: Order[]; upcoming: Order[]; reviewCount: number; sold: number; received: number; unpaid: number;
  onNew: () => void; onView: (view: ViewName) => void; onEdit: (order: Order, duplicate?: boolean) => void;
  onStatus: (order: Order, status: ProductionStatus) => void;
}
function Dashboard({ orders, upcoming, reviewCount, sold, received, unpaid, onNew, onView, onEdit, onStatus }: DashboardProps) {
  const inProduction = orders.filter((order) => order.production_status === "in_progress").length;
  const done = orders.filter((order) => order.production_status === "ready" || order.production_status === "delivered").length;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const currentDate = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" }).format(new Date()).toLocaleUpperCase("pt-BR");
  return <>
    <div className="welcome-row"><div><span className="eyebrow">{currentDate}</span><h1>{greeting}, que bom ter você por aqui <span className="wave">✳</span></h1><p>Um resumo delicado de tudo que está acontecendo na Lemonê.</p></div><button className="primary-button" onClick={onNew}><Plus size={18} /> Nova encomenda</button></div>
    <div className="stats-grid">
      <StatCard label="Total de encomendas" value={orders.length} icon={ShoppingBag} note="Em todo o histórico" tone="green" />
      <StatCard label="Pendentes" value={orders.filter((order) => order.production_status === "to_do").length} icon={Clock3} note="Aguardando produção" tone="sand" />
      <StatCard label="Em produção" value={inProduction} icon={CakeSlice} note="Mãos à massa" tone="lavender" />
      <StatCard label="Concluídas" value={done} icon={CheckCircle2} note="Prontas ou entregues" tone="rose" />
      <StatCard label="A receber" value={money(unpaid)} icon={Wallet} note={`${money(received)} já recebido`} tone="gold" />
    </div>
    <div className="dashboard-grid"><section className="panel upcoming-panel"><div className="section-heading"><div><span className="eyebrow">AGENDA DA PRODUÇÃO</span><h2>Próximas entregas</h2></div><button className="text-button" onClick={() => onView("Calendário")}>Ver calendário <ArrowRight size={15} /></button></div>
      {upcoming.length ? <div className="upcoming-list">{upcoming.map((order) => <OrderLine key={order.id} order={order} onEdit={onEdit} onStatus={onStatus} />)}</div> : <EmptyState icon={CalendarDays} title="Ainda não há próximas entregas" detail="As encomendas com data confirmada aparecerão aqui." />}
      {orders.some((order) => !order.delivery_date) && <button className="unconfirmed-strip" onClick={() => onView("Encomendas")}><CalendarDays size={17} /><span><b>{orders.filter((order) => !order.delivery_date).length} encomenda(s)</b> com data a confirmar</span><ArrowRight size={16} /></button>}
    </section>
    <section className="panel summary-panel"><div className="section-heading"><div><span className="eyebrow">VISÃO DO NEGÓCIO</span><h2>Um panorama doce</h2></div><span className="summary-icon"><TrendingUp size={18} /></span></div><div className="money-highlight"><span>Total vendido</span><b>{money(sold)}</b><small>Considerando valores informados</small></div><div className="mini-finance"><div><span><i className="legend-dot green-dot" /> Recebido</span><b>{money(received)}</b></div><div><span><i className="legend-dot beige-dot" /> Pendente</span><b>{money(unpaid)}</b></div></div><button className="finance-link" onClick={() => onView("Financeiro")}>Acompanhar financeiro <ArrowRight size={15} /></button></section>
    <section className="panel review-panel"><div className="review-symbol"><Sparkles size={19} /></div><div className="review-copy"><b>Conferir informações</b><p>{reviewCount ? `${reviewCount} encomenda(s) precisam de atenção.` : "Tudo conferido por aqui."}</p></div><button className="icon-button" onClick={() => onView("Encomendas")} aria-label="Abrir encomendas"><ArrowRight size={17} /></button></section>
    </div>
  </>;
}

function StatCard({ label, value, icon: Icon, note, tone }: { label: string; value: string | number; icon: LucideIcon; note: string; tone: string }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={19} strokeWidth={1.8} /></div><span className="stat-label">{label}</span><b className="stat-value">{value}</b><span className="stat-note">{note}</span></div>;
}

function OrderLine({ order, onEdit, onStatus }: { order: Order; onEdit: (order: Order) => void; onStatus: (order: Order, status: ProductionStatus) => void }) {
  return <article className="order-line"><div className="date-block"><b>{order.delivery_date ? dateLabel(order.delivery_date, { day: "2-digit" }) : "—"}</b><span>{order.delivery_date ? dateLabel(order.delivery_date, { month: "short" }).replace(".", "") : "data"}</span></div><div className="order-line-info"><b>{order.customer_name || "Cliente sem nome"}</b><span>{orderItems(order) || "Produtos a informar"}</span><OrderNotePreview notes={order.notes} />{order.creator_name && <small className="creator-tag">Criado por {order.creator_name}</small>}<div className="order-tags">{order.delivery_time && <span className="small-tag"><Clock3 size={12} />{order.delivery_time.slice(0, 5)}</span>}{order.delivery_period && <span className="small-tag">{order.delivery_period}</span>}<select className={`table-status status-${order.production_status}`} aria-label={`Produção de ${order.customer_name || "cliente sem nome"}`} value={order.production_status} onChange={(event) => void onStatus(order, event.target.value as ProductionStatus)}>{Object.entries(STATUS).filter(([key]) => key !== "cancelled").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><span className={`status-pill ${paymentTone(order.payment_status)}`}>{PAYMENT[order.payment_status]}</span></div></div><button className="line-action" onClick={() => onEdit(order)} title="Editar encomenda"><ArrowRight size={17} /></button></article>;
}

function EmptyState({ icon: Icon, title, detail }: { icon: LucideIcon; title: string; detail: string }) {
  return <div className="empty-state"><div><Icon size={23} /></div><b>{title}</b><span>{detail}</span></div>;
}

interface OrdersViewProps {
  orders: Order[]; query: string; setQuery: (value: string) => void; paymentFilter: string;
  setPaymentFilter: (value: string) => void; productionFilter: string; setProductionFilter: (value: string) => void;
  reviewOrders: Order[]; unconfirmedOrders: Order[]; onNew: () => void;
  onEdit: (order: Order, duplicate?: boolean) => void; onStatus: (order: Order, status: ProductionStatus) => void;
  onCancel: (order: Order) => void; onDelete: (order: Order) => void;
}
function OrdersView(props: OrdersViewProps) {
  const { orders, query, setQuery, paymentFilter, setPaymentFilter, productionFilter, setProductionFilter, reviewOrders, unconfirmedOrders, onNew, onEdit, onStatus, onCancel, onDelete } = props;
  const [showReview, setShowReview] = useState(false);
  const visibleOrders = showReview ? reviewOrders : orders;
  const groupedOrders = visibleOrders.reduce<Record<string, Order[]>>((groups, order) => {
    const date = order.delivery_date ?? "sem-data";
    (groups[date] ??= []).push(order);
    return groups;
  }, {});
  const dates = Object.keys(groupedOrders).sort((a, b) => a === "sem-data" ? 1 : b === "sem-data" ? -1 : a.localeCompare(b));
  return <><PageHeading eyebrow="TUDO EM UM SÓ LUGAR" title="Pedidos por dia" detail="Veja cada encomenda em cartões agrupados pela data de entrega." action={<button className="primary-button" onClick={onNew}><Plus size={18} /> Nova encomenda</button>} />
    <div className="attention-row"><button className={`attention-card ${showReview ? "attention-active" : ""}`} onClick={() => setShowReview((value) => !value)}><span className="attention-icon"><Sparkles size={18} /></span><span><b>Conferir informações</b><small>{reviewOrders.length} encomendas</small></span><ArrowRight size={16} /></button><button className="attention-card" onClick={() => setShowReview(false)}><span className="attention-icon cream-icon"><CalendarDays size={18} /></span><span><b>Datas a confirmar</b><small>{unconfirmedOrders.length} encomendas</small></span><ArrowRight size={16} /></button></div>
    <div className="filter-toolbar"><label className="search-box"><Search size={18} /><input placeholder="Buscar por cliente ou produto..." value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label><div className="filter-select"><Filter size={15} /><select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value)}><option value="all">Todos os pagamentos</option>{Object.entries(PAYMENT).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={14} /></div><div className="filter-select"><select value={productionFilter} onChange={(event) => setProductionFilter(event.target.value)}><option value="all">Toda a produção</option>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><ChevronDown size={14} /></div></div>
    <div className="table-heading"><div><span className="eyebrow">{showReview ? "REVISÃO NECESSÁRIA" : "ACOMPANHAMENTO DE PEDIDOS"}</span><h2>{showReview ? "Conferir informações" : "Todas as encomendas"} <span className="heading-count">{showReview ? reviewOrders.length : orders.length}</span></h2></div><button className="soft-button" onClick={() => { setQuery(""); setPaymentFilter("all"); setProductionFilter("all"); setShowReview(false); }}>Limpar filtros <X size={15} /></button></div>
    {visibleOrders.length ? <div className="daily-order-groups">{dates.map((date) => {
      const dayOrders = groupedOrders[date];
      const productTotals = productQuantities(dayOrders.flatMap((order) => order.items));
      return <section className="daily-order-day" key={date}>
        <header className="daily-order-day-heading"><div className="daily-order-date-icon"><CalendarDays size={18} /></div><div><span className="eyebrow">{date === "sem-data" ? "DATA A CONFIRMAR" : dateLabel(date, { weekday: "long" })}</span><h3>{date === "sem-data" ? "Sem data de entrega" : dateLabel(date, { day: "numeric", month: "long", year: "numeric" })}</h3></div><span className="heading-count">{dayOrders.length} pedido(s)</span></header>
        <div className="daily-product-totals">{productTotals.map(({ key, name, quantity }) => <span key={key}><b>{quantity}×</b> {name}</span>)}</div>
        <div className="daily-order-cards">{dayOrders.map((order) => <article className="daily-order-card" key={order.id}>
          <div className="daily-order-card-heading"><button className="daily-customer-button" onClick={() => onEdit(order)}><b>{order.customer_name || "Cliente sem nome"}</b>{order.customer_phone && <span>{order.customer_phone}</span>}</button><span className={`status-pill ${paymentTone(order.payment_status)}`}>{PAYMENT[order.payment_status]}</span></div>
          <ul className="daily-order-items">{order.items.map((item, index) => <li key={item.id ?? `${item.product_name}-${index}`}><span>{item.product_name || "Produto a informar"}</span><b>{item.quantity} un.</b></li>)}</ul>
          {order.notes && <OrderNotePreview notes={order.notes} />}
          {showReview && <div className="problem-flags">{orderProblems(order).map((problem) => <i key={problem}>{problem}</i>)}</div>}
          <footer className="daily-order-card-footer"><div className="daily-order-tags">{order.delivery_time && <span><Clock3 size={13} />{order.delivery_time.slice(0, 5)}</span>}{order.delivery_period && <span>{order.delivery_period}</span>}{order.needs_confirmation && <span>Confirmar data</span>}<select className={`table-status status-${order.production_status}`} aria-label={`Produção de ${order.customer_name || "cliente sem nome"}`} value={order.production_status} onChange={(event) => void onStatus(order, event.target.value as ProductionStatus)}>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div><div className="daily-order-actions"><b>{money(order.total_amount)}</b><button title="Duplicar encomenda" aria-label="Duplicar encomenda" onClick={() => onEdit(order, true)}><Copy size={15} /></button><button title="Cancelar encomenda" aria-label="Cancelar encomenda" onClick={() => void onCancel(order)}><X size={15} /></button><button title="Excluir encomenda" aria-label="Excluir encomenda" onClick={() => onDelete(order)}><Trash2 size={15} /></button></div></footer>
        </article>)}</div>
      </section>;
    })}</div> : <EmptyState icon={ShoppingBag} title="Nenhuma encomenda encontrada" detail="Tente mudar os filtros ou cadastre uma nova encomenda." />}
  </>;
}

function RecipeDayView({ orders, products }: { orders: Order[]; products: StoreProduct[] }) {
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedRecipe, setSelectedRecipe] = useState("");
  const recipes = productNames(orders.flatMap((order) => order.items.map((item) => item.product_name)), products.map((product) => product.name));
  const dayOrders = orders.filter((order) => order.delivery_date === selectedDate);
  const recipeTotals = productQuantities(dayOrders.flatMap((order) => order.items), products.map((product) => product.name));
  const displayedRecipes = recipeTotals.filter(({ key }) => !selectedRecipe || key === selectedRecipe);
  const totalQuantity = displayedRecipes.reduce((total, recipe) => total + recipe.quantity, 0);
  const selectedRecipeName = recipes.find(({ key }) => key === selectedRecipe)?.name;

  return <>
    <PageHeading eyebrow="PLANEJAMENTO DA PRODUÇÃO" title="Receitas do dia" detail="Consulte quantas unidades de cada receita estão encomendadas para uma data." />
    <section className="panel recipe-day-controls">
      <label>Dia da entrega<input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} /></label>
      <label>Receita<select value={selectedRecipe} onChange={(event) => setSelectedRecipe(event.target.value)}><option value="">Todas as receitas</option>{recipes.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}</select></label>
    </section>
    <div className="recipe-day-summary"><div><span>Pedidos do dia</span><b>{dayOrders.length}</b></div><div><span>{selectedRecipeName || "Receitas diferentes"}</span><b>{totalQuantity} un.</b></div><div><span>Tipos de receita</span><b>{displayedRecipes.length}</b></div></div>
    {displayedRecipes.length ? <section className="recipe-day-grid">{displayedRecipes.map(({ key, name, quantity }) => <article className="recipe-day-card" key={key}><span className="recipe-day-icon"><CakeSlice size={18} /></span><div><span>ENCOMENDADO NO DIA</span><h2>{name}</h2></div><strong>{quantity}<small>un.</small></strong></article>)}</section> : <EmptyState icon={CakeSlice} title="Nenhuma receita para esta data" detail="Quando houver encomendas ativas para o dia escolhido, os totais aparecerão aqui." />}
    {dayOrders.length > 0 && <section className="panel recipe-day-orders"><div className="section-heading"><div><span className="eyebrow">PEDIDOS INCLUÍDOS</span><h2>Encomendas de {dateLabel(selectedDate, { day: "numeric", month: "long" })}</h2></div></div>{dayOrders.map((order) => <div className="recipe-day-order" key={order.id}><b>{order.customer_name || "Cliente sem nome"}</b><span>{order.items.map((item) => `${item.quantity} × ${item.product_name}`).join(" · ")}</span></div>)}</section>}
  </>;
}

function PageHeading({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{detail}</p></div>{action}</div>;
}

function CalendarView({ orders, month, setMonth, selectedDate, setSelectedDate, onEdit }: { orders: Order[]; month: Date; setMonth: (date: Date) => void; selectedDate: string; setSelectedDate: (date: string) => void; onEdit: (order: Order) => void }) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstDay = new Date(year, monthIndex, 1).getDay();
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const monthOrders = orders.filter((order) => order.delivery_date?.startsWith(`${year}-${String(monthIndex + 1).padStart(2, "0")}`));
  const chosen = selectedDate ? monthOrders.filter((order) => order.delivery_date === selectedDate) : [];
  const dateMap = monthOrders.reduce<Record<string, number>>((map, order) => {
    if (order.delivery_date) map[order.delivery_date] = (map[order.delivery_date] ?? 0) + 1;
    return map;
  }, {});
  return <><PageHeading eyebrow="ORGANIZADO POR DIA" title="Calendário" detail="Toque em uma data para ver as encomendas daquele dia." /><div className="calendar-layout"><section className="panel calendar-panel"><div className="calendar-month-head"><button className="icon-button" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))} aria-label="Mês anterior"><ArrowLeft size={18} /></button><h2>{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(month)}</h2><button className="icon-button" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))} aria-label="Próximo mês"><ArrowRight size={18} /></button></div><div className="calendar-grid">{["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((day) => <div className="calendar-weekday" key={day}>{day}</div>)}{Array.from({ length: firstDay }, (_, index) => <div className="calendar-blank" key={`empty-${index}`} />)}{Array.from({ length: days }, (_, index) => { const day = index + 1; const date = `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; return <button key={date} className={`calendar-day ${selectedDate === date ? "calendar-day-selected" : ""} ${dateMap[date] ? "calendar-day-has-orders" : ""}`} onClick={() => setSelectedDate(selectedDate === date ? "" : date)}><span>{day}</span>{dateMap[date] && <i>{dateMap[date]} pedido(s)</i>}</button>; })}</div><div className="calendar-legend"><span><i className="legend-dot green-dot" /> Datas com encomendas</span><span><i className="legend-dot muted-dot" /> Toque para consultar</span></div></section><section className="panel calendar-day-panel"><span className="eyebrow">{selectedDate ? "ENTREGAS DO DIA" : "RESUMO DO MÊS"}</span><h2>{selectedDate ? dateLabel(selectedDate, { day: "2-digit", month: "long" }) : `${monthOrders.length} encomendas`}</h2><div className="calendar-order-list">{(selectedDate ? chosen : monthOrders).length ? (selectedDate ? chosen : monthOrders).map((order) => <button className="calendar-order" key={order.id} onClick={() => onEdit(order)}><span className="cal-order-time">{order.delivery_time?.slice(0, 5) ?? "—"}</span><span className="cal-order-info"><b>{order.customer_name || "Cliente sem nome"}</b><small>{orderItems(order)}</small></span><ArrowRight size={16} /></button>) : <EmptyState icon={CalendarDays} title={selectedDate ? "Dia livre por enquanto" : "Sem encomendas neste mês"} detail="As encomendas aparecerão aqui conforme forem cadastradas." />}</div></section></div>
    <section className="panel unconfirmed-panel"><div className="section-heading"><div><span className="eyebrow">SEM DATA DEFINIDA</span><h2>Datas a confirmar</h2></div><span className="heading-count">{orders.filter((order) => !order.delivery_date || order.needs_confirmation).length}</span></div>{orders.filter((order) => !order.delivery_date || order.needs_confirmation).map((order) => <button key={order.id} className="unconfirmed-item" onClick={() => onEdit(order)}><span className="attention-icon cream-icon"><CalendarDays size={17} /></span><span><b>{order.customer_name || "Cliente sem nome"}</b><small>{order.delivery_date ? `${dateLabel(order.delivery_date)} · confirmar com cliente` : "Escolher uma data de entrega"}</small></span><ArrowRight size={16} /></button>)}</section></>;
}

function ProductionView({ orders, onStatus }: { orders: Order[]; onStatus: (order: Order, status: ProductionStatus) => void }) {
  const groups = orders.filter((order) => order.production_status !== "delivered").reduce<Record<string, Order[]>>((map, order) => {
    const key = order.delivery_date ?? "sem-data";
    (map[key] ??= []).push(order);
    return map;
  }, {});
  const dates = Object.keys(groups).sort((a, b) => a === "sem-data" ? 1 : b === "sem-data" ? -1 : a.localeCompare(b));
  const totals = productQuantities(orders.filter((order) => order.production_status !== "delivered").flatMap((order) => order.items));
  return <><PageHeading eyebrow="DO PREPARO À ENTREGA" title="Produção" detail="Veja o que precisa ser preparado em cada dia." /><div className="production-summary"><div className="production-summary-icon"><CakeSlice size={19} /></div><div><b>Resumo de produção</b><span>{totals.length} tipos de produto · {totals.reduce((total, item) => total + item.quantity, 0)} unidades</span></div><span className="summary-live"><span className="online-dot" /> Atualizado</span></div>{dates.length ? <div className="production-groups">{dates.map((date) => <section key={date} className="panel production-day"><div className="production-day-heading"><div className="date-block production-date"><b>{date === "sem-data" ? "—" : dateLabel(date, { day: "2-digit" })}</b><span>{date === "sem-data" ? "data" : dateLabel(date, { weekday: "short", month: "short" })}</span></div><div><h2>{date === "sem-data" ? "Data a confirmar" : dateLabel(date, { day: "numeric", month: "long" })}</h2><span>{groups[date].length} encomenda(s)</span></div></div><div className="production-items">{groups[date].flatMap((order) => order.items.map((item) => <div key={`${order.id}-${item.id ?? item.product_name}`} className="production-item"><div className="production-check"><Check size={14} /></div><div><b>{item.quantity} × {item.product_name || "Produto a informar"}</b><span>{order.customer_name || "Cliente sem nome"}{order.delivery_time ? ` · ${order.delivery_time.slice(0, 5)}` : ""}{order.delivery_period ? ` · ${order.delivery_period}` : ""}</span></div><select className={`table-status status-${order.production_status}`} value={order.production_status} onChange={(event) => void onStatus(order, event.target.value as ProductionStatus)}>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>))}</div></section>)}</div> : <EmptyState icon={CakeSlice} title="Sem produção pendente" detail="As encomendas ativas aparecerão agrupadas por data." />}<section className="panel product-totals"><div className="section-heading"><div><span className="eyebrow">QUANTIDADES POR PRODUTO</span><h2>O que vai para a bancada</h2></div></div><div className="totals-product-grid">{totals.map(({ key, name, quantity }) => <div key={key}><span className="product-dot"><Coffee size={15} /></span><b>{name}</b><span>{quantity} un.</span></div>)}</div></section></>;
}

function FinanceView({ orders, sold, received, unpaid, onEdit }: { orders: Order[]; sold: number; received: number; unpaid: number; onEdit: (order: Order) => void }) {
  const financialOrders = orders.filter((order) => order.production_status !== "cancelled");
  const payments = financialOrders.flatMap((order) => order.payments.map((payment) => ({ ...payment, order }))).sort((a, b) => b.payment_date.localeCompare(a.payment_date));
  return <><PageHeading eyebrow="CUIDANDO DOS NÚMEROS" title="Financeiro" detail="Acompanhe o que foi vendido e os pagamentos recebidos." /><div className="finance-stats"><StatCard label="Total vendido" value={money(sold)} icon={TrendingUp} note="Valores informados" tone="green" /><StatCard label="Total recebido" value={money(received)} icon={ArrowDownLeft} note="Encomendas pagas e recebimentos" tone="sand" /><StatCard label="Pendente de recebimento" value={money(unpaid)} icon={CreditCard} note="Saldo dos pedidos com valor" tone="gold" /></div><section className="panel finance-note"><div className="finance-note-icon"><Sparkles size={18} /></div><div><b>Sem números inventados</b><span>Encomendas pagas contam o total; em pagamentos parciais, os valores lançados são usados. Sem lançamentos, produtos marcados como pagos contam pelo preço informado.</span></div></section><section className="panel payment-history"><div className="section-heading"><div><span className="eyebrow">ACOMPANHAMENTO DE RECEBIMENTOS</span><h2>Pagamentos por encomenda</h2></div><span className="heading-count">{financialOrders.length}</span></div>{financialOrders.length ? <div className="payment-list">{financialOrders.map((order) => <button key={order.id} className="payment-order-row" onClick={() => onEdit(order)}><div className={`payment-avatar ${order.payment_status === "paid" ? "paid-avatar" : ""}`}><Wallet size={17} /></div><div className="payment-order-info"><b>{order.customer_name || "Cliente sem nome"}</b><span>{orderItems(order)} · entrega {dateLabel(order.delivery_date)}</span></div>  <div className="payment-order-amount"><b>{money(order.total_amount)}</b><span>{money(orderReceived(order))} recebido</span></div><span className={`status-pill ${paymentTone(order.payment_status)}`}>{PAYMENT[order.payment_status]}</span><ArrowRight size={16} /></button>)}</div> : <EmptyState icon={Wallet} title="Nenhuma encomenda cadastrada" detail="Os pedidos e seus pagamentos aparecerão aqui." />}</section><section className="panel recent-payments"><div className="section-heading"><div><span className="eyebrow">LANÇAMENTOS</span><h2>Pagamentos registrados</h2></div><span className="heading-count">{payments.length}</span></div>{payments.length ? payments.map(({ id, amount, payment_date, payment_method, order }) => <div className="recent-payment" key={id}><div className="recent-payment-icon"><ArrowDownLeft size={16} /></div><div><b>{order.customer_name || "Cliente sem nome"}</b><span>{dateLabel(payment_date)}{payment_method ? ` · ${payment_method}` : ""}</span></div><strong>{money(amount)}</strong></div>) : <p className="muted">Nenhum pagamento registrado até agora.</p>}</section></>;
}

function OrderModal({ mode, order, draft, setDraft, updateItem, catalogProducts, onClose, onSubmit, onDelete, onRequestDelete, saving, error }: {
  mode: "new" | "edit" | "delete"; order: Order | null; draft: OrderDraft; setDraft: (draft: OrderDraft | ((current: OrderDraft) => OrderDraft)) => void;
  updateItem: (index: number, patch: Partial<OrderDraftItem>) => void; catalogProducts: StoreProduct[]; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDelete: () => void; onRequestDelete: () => void; saving: boolean; error: string;
}) {
  const isDelete = mode === "delete";
  const isEdit = mode === "edit";
  const modalTitle = isDelete ? "Excluir encomenda" : isEdit ? "Editar encomenda" : "Nova encomenda";
  const calculatedTotal = calculateOrderTotal(draft.items);
  const update = <K extends keyof OrderDraft>(key: K, value: OrderDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="order-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header className="modal-header"><div><span className="eyebrow">{isEdit ? "ATUALIZE OS DETALHES" : "UM NOVO PEDIDO POR AQUI"}</span><h2 id="modal-title">{modalTitle}</h2></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={20} /></button></header>{isDelete ? <div className="delete-confirm"><div className="delete-mark"><Trash2 size={22} /></div><h3>Tem certeza que deseja excluir?</h3><p>Esta ação apagará a encomenda de <b>{order?.customer_name || "Cliente sem nome"}</b> e seus itens e pagamentos. Não é possível desfazer.</p>{error && <p className="error-text">{error}</p>}<div className="modal-footer"><button className="secondary-button" onClick={onClose}>Manter encomenda</button><button className="danger-button" onClick={onDelete}>Excluir encomenda</button></div></div> : <form onSubmit={onSubmit}><div className="modal-body"><section className="form-section"><div className="form-section-heading"><span className="form-section-icon"><Users size={16} /></span><b>Quem fez a encomenda?</b><small>O básico para identificar o pedido</small></div><div className="form-grid"><label>Nome do cliente<input value={draft.customer_name} onChange={(event) => update("customer_name", event.target.value)} placeholder="Ex.: Maria" /></label><label>Telefone / WhatsApp <span className="optional">(opcional)</span><input value={draft.customer_phone} onChange={(event) => update("customer_phone", event.target.value)} placeholder="(00) 00000-0000" /></label><label>Data do pedido<input type="date" value={draft.order_date} onChange={(event) => update("order_date", event.target.value)} /></label></div></section>
      <section className="form-section"><div className="form-section-heading"><span className="form-section-icon"><ShoppingBag size={16} /></span><b>O que vamos preparar?</b><small>Adicione um ou mais produtos</small></div><datalist id="catalog-product-options">{catalogProducts.map((product) => <option key={product.id} value={product.name} />)}</datalist>{draft.items.map((item, index) => <div className="item-input-row" key={`item-${index}`}><input className="product-input" list="catalog-product-options" aria-label="Produto" placeholder="Nome do produto" value={item.product_name} onChange={(event) => updateItem(index, { product_name: event.target.value })} /><input className="quantity-input" aria-label="Quantidade" type="number" min="1" value={item.quantity} onChange={(event) => updateItem(index, { quantity: Number(event.target.value) })} /><label className="unit-price-input"><span>R$</span><input aria-label="Preço unitário" type="text" inputMode="decimal" placeholder="Valor unit." value={item.unit_price} onChange={(event) => updateItem(index, { unit_price: event.target.value })} /></label>{item.item_payment_status === "paid" && <span className="paid-item-label"><Check size={13} /> Pago</span>}{draft.items.length > 1 && <button type="button" className="remove-item" aria-label="Remover produto" onClick={() => update("items", draft.items.filter((_, i) => i !== index))}><X size={16} /></button>}</div>)}<button type="button" className="add-item-button" onClick={() => update("items", [...draft.items, { product_name: "", quantity: 1, unit_price: "", item_payment_status: "pending" }])}><Plus size={15} /> Adicionar outro produto</button></section>
      <section className="form-section"><div className="form-section-heading"><span className="form-section-icon"><CalendarDays size={16} /></span><b>Quando será a entrega?</b><small>Deixe a data em branco se ainda não combinaram</small></div><div className="form-grid delivery-grid"><label>Data de entrega<input type="date" value={draft.delivery_date} onChange={(event) => update("delivery_date", event.target.value)} /></label><label>Horário<input type="time" value={draft.delivery_time} onChange={(event) => update("delivery_time", event.target.value)} /></label><label>Período<select value={draft.delivery_period} onChange={(event) => update("delivery_period", event.target.value)}><option value="">Não informado</option><option value="Manhã">Manhã</option><option value="Horário do almoço">Horário do almoço</option><option value="Tarde">Tarde</option><option value="Noite">Noite</option></select></label></div><label className="check-label"><input type="checkbox" checked={draft.needs_confirmation} onChange={(event) => update("needs_confirmation", event.target.checked)} /><span>Data ainda precisa ser confirmada com o cliente</span></label></section>
      <section className="form-section"><div className="form-section-heading"><span className="form-section-icon"><CreditCard size={16} /></span><b>Pagamento</b><small>Informe apenas valores confirmados</small></div><div className="form-grid finance-form-grid"><label>Valor total<input type="number" min="0" step="0.01" value={draft.total_amount || (calculatedTotal == null ? "" : calculatedTotal.toFixed(2))} onChange={(event) => update("total_amount", event.target.value)} placeholder="Sem valor informado" />{!draft.total_amount && calculatedTotal != null && <small>Calculado pelos preços dos produtos</small>}</label><label>Situação do pagamento<select value={draft.payment_status} onChange={(event) => update("payment_status", event.target.value as PaymentStatus)}>{Object.entries(PAYMENT).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Adicionar recebimento<input type="number" min="0.01" step="0.01" value={draft.payment_amount} onChange={(event) => update("payment_amount", event.target.value)} placeholder="Pagamento parcial ou total" /></label><label>Forma de pagamento<input value={draft.payment_method} onChange={(event) => update("payment_method", event.target.value)} placeholder="Ex.: Pix, dinheiro" /></label></div>{draft.payment_amount && <label className="payment-note-field">Observação do recebimento<input value={draft.payment_note} onChange={(event) => update("payment_note", event.target.value)} placeholder="Opcional" /></label>}<div className="item-payment-options">{draft.items.map((item, index) => <label key={`pay-${index}`}>{item.product_name || `Produto ${index + 1}`}<select aria-label={`Pagamento de ${item.product_name || `produto ${index + 1}`}`} value={item.item_payment_status} onChange={(event) => updateItem(index, { item_payment_status: event.target.value as PaymentStatus })}><option value="pending">Não pago / pendente</option><option value="partial">Parcialmente pago</option><option value="paid">Pago</option><option value="not_informed">Não informado</option></select></label>)}</div></section>
      <section className="form-section"><div className="form-section-heading"><span className="form-section-icon"><ClipboardList size={16} /></span><b>Mais algum detalhe?</b><small>Observações importantes para a produção</small></div><textarea rows={3} value={draft.notes} onChange={(event) => update("notes", event.target.value)} placeholder="Sabores, recados ou algo para confirmar..." /></section>
      {error && <div className="error-banner modal-error">{error}</div>}</div><footer className="modal-footer">{isEdit && <button type="button" className="danger-button" onClick={onRequestDelete}>Excluir</button>}<button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "Salvando..." : isEdit ? "Salvar alterações" : "Criar encomenda"} {!saving && <Check size={16} />}</button></footer></form>}</section></div>;
}
