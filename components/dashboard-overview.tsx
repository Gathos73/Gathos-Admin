"use client";

import { useEffect, useState, useMemo, useCallback, useRef, useSyncExternalStore } from "react";
import {
  getOverviewTimeline,
  getOverviewUserStats,
  getOverviewProducts,
  type OverviewTimeWindow,
  type OverviewProduct,
  type OverviewUserStat,
} from "@/lib/api";
import {
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
  UsersIcon,
  CloseIcon,
  ProductIcon,
} from "@/components/icons";

import type { InitialOverview } from "@/lib/server-auth";
import { UsageChart, UsageWindow, ProductShareCard, ServiceStatusChart, serviceColor, formatTimestamp, serviceLabel } from "@/components/usage-chart";

// Product badges configuration
const PRODUCT_COLORS: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  image: { bg: "rgba(14, 165, 233, 0.12)", text: "#0369a1", dot: "#0284c7", label: "Image" },
  tts: { bg: "rgba(16, 185, 129, 0.12)", text: "#047857", dot: "#059669", label: "TTS" },
  video: { bg: "rgba(139, 92, 246, 0.12)", text: "#6d28d9", dot: "#7c3aed", label: "Video" },
  image2image: { bg: "rgba(245, 158, 11, 0.12)", text: "#b45309", dot: "#d97706", label: "Img2Img" },
};

// Plan badge colors
function getPlanStyle(planCode: string): { bg: string; text: string; border: string } {
  const code = (planCode || "").toLowerCase();
  if (code.includes("business")) {
    return { bg: "rgba(99, 102, 241, 0.12)", text: "#4338ca", border: "rgba(99, 102, 241, 0.28)" };
  }
  if (code.includes("pro_plus") || code.includes("creator")) {
    return { bg: "rgba(14, 165, 233, 0.12)", text: "#0369a1", border: "rgba(14, 165, 233, 0.28)" };
  }
  if (code.includes("pro")) {
    return { bg: "rgba(16, 185, 129, 0.12)", text: "#047857", border: "rgba(16, 185, 129, 0.28)" };
  }
  if (code.includes("trial")) {
    return { bg: "rgba(245, 158, 11, 0.12)", text: "#b45309", border: "rgba(245, 158, 11, 0.28)" };
  }
  return { bg: "rgba(107, 114, 128, 0.10)", text: "#4b5563", border: "rgba(107, 114, 128, 0.22)" };
}

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return "Never";
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const subscribeHydration = () => () => {};

// A panel owns its query, in-flight refresh and error. Replacing the query
// retires the previous result, even if it finishes after the new request.
function useOverviewPanel<T>(initial: T | null, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState(() => ({ load, data: initial, error: "", updated: 0 }));
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const seed = useRef(initial ? load : null);

  const refresh = useCallback(() => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ load, data, error: "", updated: Date.now() });
    }).catch(error => {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "Failed to load telemetry.";
      setState(previous => ({
        load, data: previous.load === load ? previous.data : null, error: message, updated: previous.updated,
      }));
    }).finally(() => {
      if (active.current !== controller) return;
      active.current = null;
      setBusy(false);
    });
  }, [load]);

  useEffect(() => {
    if (seed.current !== load) {
      seed.current = null;
      refresh();
    }
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [load, refresh]);

  return {
    data: state.load === load ? state.data : null,
    loading: state.load !== load || (!state.data && !state.error),
    error: state.load === load ? state.error : "",
    updated: state.updated, refresh, busy,
  };
}

export function DashboardOverview({ initial }: { initial?: InitialOverview }) {
  // Times and chart axes are localized on the client after hydration.
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  // Filters state
  const [timeWindow, setTimeWindow] = useState<OverviewTimeWindow>("current_window");
  const [selectedProduct, setSelectedProduct] = useState<string>("all");
  const [availableProducts, setAvailableProducts] = useState<OverviewProduct[]>(initial?.products ?? [
    { code: "all", name: "All Products" },
  ]);

  // Table pagination & search
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [orderBy, setOrderBy] = useState("generation_count");
  const [descending, setDescending] = useState(true);
  const [activeOnly, setActiveOnly] = useState(true);

  // Live auto-refresh
  const [refreshIntervalSec, setRefreshIntervalSec] = useState<number>(15);
  const [openedAt] = useState(() => Date.now());

  // Debounce search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  useEffect(() => {
    if (initial?.products) return;
    const controller = new AbortController();
    getOverviewProducts(controller.signal)
      .then(({ products }) => { if (!controller.signal.aborted) setAvailableProducts(products); })
      .catch(() => {});
    return () => controller.abort();
  }, [initial]);

  const loadTimeline = useCallback((signal: AbortSignal) =>
    getOverviewTimeline({ timeWindow, product: selectedProduct }, signal),
    [timeWindow, selectedProduct]);
  const loadUsers = useCallback((signal: AbortSignal) =>
    getOverviewUserStats({
      timeWindow, product: selectedProduct, page, pageSize, search: debouncedSearch,
      orderBy, descending, activeOnly,
    }, signal), [timeWindow, selectedProduct, page, pageSize, debouncedSearch, orderBy, descending, activeOnly]);

  const chart = useOverviewPanel(initial?.timeline ?? null, loadTimeline);
  const table = useOverviewPanel(initial?.users ?? null, loadUsers);
  const timeline = hydrated ? chart.data : null;
  const userStats = hydrated ? table.data : null;
  const loadingTimeline = !hydrated || chart.loading;
  const loadingUsers = !hydrated || table.loading;
  const error = chart.error;
  const lastUpdated = new Date(Math.max(openedAt, chart.updated, table.updated));
  const isRefreshing = chart.busy || table.busy;
  const { refresh: refreshChart } = chart;
  const { refresh: refreshTable } = table;
  const handleManualRefresh = useCallback(() => {
    refreshChart();
    refreshTable();
  }, [refreshChart, refreshTable]);

  useEffect(() => {
    if (refreshIntervalSec <= 0) return;
    const period = refreshIntervalSec * 1000;
    let next = Date.now() + period;
    function refreshVisible() {
      if (document.visibilityState !== "visible" || Date.now() < next) return;
      next = Date.now() + period;
      handleManualRefresh();
    }
    const timer = window.setInterval(refreshVisible, period);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [refreshIntervalSec, handleManualRefresh]);

  const chartSeries = useMemo(() => (timeline?.points ?? []).map((point) => ({
    date: point.timestamp, total: point.count,
    ...point.breakdown,
  })), [timeline]);
  const sampledAt = timeline ? new Date(Math.min(lastUpdated.getTime(), new Date(timeline.end_time).getTime())).toISOString() : "";

  // Most active product calculation for summary card
  const topProductSummary = useMemo(() => {
    if (!timeline?.points || timeline.points.length === 0) return { name: "None", count: 0 };
    const totals: Record<string, number> = {};
    timeline.points.forEach((pt) => {
      Object.entries(pt.breakdown || {}).forEach(([code, count]) => {
        totals[code] = (totals[code] || 0) + count;
      });
    });
    let topCode = "image";
    let topCount = 0;
    Object.entries(totals).forEach(([code, cnt]) => {
      if (cnt > topCount) {
        topCount = cnt;
        topCode = code;
      }
    });
    const pInfo = availableProducts.find((p) => p.code === topCode);
    return { name: pInfo?.name || topCode.toUpperCase(), count: topCount };
  }, [timeline, availableProducts]);

  return (
    <div className="overview-container">
      {/* ── TOP HERO BAR & LIVE CONTROLS ── */}
      <header className="overview-hero">
        <div className="overview-hero-left">
          <div className="overview-eyebrow-row">
            <span className="overview-eyebrow">Generation Telemetry</span>
            <div className="overview-live-indicator" title="Live telemetry auto-refreshes">
              <span className={`live-pulse-dot ${refreshIntervalSec > 0 ? "is-pulsing" : "is-paused"}`} />
              <span className="live-label">{refreshIntervalSec > 0 ? "LIVE" : "PAUSED"}</span>
            </div>
          </div>
          <h1 className="overview-title">Generation Overview</h1>
          <p className="overview-subtitle">
            Live generation throughput, UTC quota-window performance, and customer usage statistics.
          </p>
        </div>

        <div className="overview-hero-right">
          <div className="overview-controls-group">
            <div className="overview-auto-refresh">
              <span className="control-label">Interval:</span>
              <select
                aria-label="Auto-refresh interval"
                className="overview-select"
                value={refreshIntervalSec}
                onChange={(e) => setRefreshIntervalSec(Number(e.target.value))}
              >
                <option value={10}>10s</option>
                <option value={15}>15s (Default)</option>
                <option value={30}>30s</option>
                <option value={60}>1m</option>
                <option value={0}>Paused</option>
              </select>
            </div>

            <button
              className={`overview-btn-refresh ${isRefreshing ? "is-loading" : ""}`}
              onClick={() => void handleManualRefresh()}
              title="Refresh telemetry now"
              type="button"
            >
              <RefreshIcon size={16} />
              <span>Refresh</span>
            </button>
          </div>
          <div className="overview-timestamp-note">
            Updated {hydrated ? lastUpdated.toLocaleTimeString() : "…"}
          </div>
        </div>
      </header>

      {/* ── FILTER CONTROLS BAR ── */}
      <section aria-label="Overview Filters" className="overview-filter-bar">
        {/* Time Window Tabs */}
        <div className="overview-window-tabs" role="tablist">
          <button
            className={`window-tab ${timeWindow === "current_window" ? "is-active" : ""}`}
            onClick={() => {
              setTimeWindow("current_window");
              setPage(1);
            }}
            role="tab"
            type="button"
          >
            <span className="tab-title">Current Window</span>
            <span className="tab-sub">
              {timeline?.time_window === "current_window" && timeline?.window_label
                ? timeline.window_label.replace("Current Window", "").replace(/[()]/g, "").trim()
                : "4-Hour Slot"}
            </span>
          </button>

          <button
            className={`window-tab ${timeWindow === "24h" ? "is-active" : ""}`}
            onClick={() => {
              setTimeWindow("24h");
              setPage(1);
            }}
            role="tab"
            type="button"
          >
            <span className="tab-title">Last 24 Hours</span>
            <span className="tab-sub">Hourly Resolution</span>
          </button>

          <button
            className={`window-tab ${timeWindow === "7d" ? "is-active" : ""}`}
            onClick={() => {
              setTimeWindow("7d");
              setPage(1);
            }}
            role="tab"
            type="button"
          >
            <span className="tab-title">Last 7 Days</span>
            <span className="tab-sub">Weekly Trend</span>
          </button>
        </div>

        {/* Product Filter Selector */}
        <div className="overview-product-filter">
          <label className="filter-label" htmlFor="product-filter-select">
            Product:
          </label>
          <select
            className="overview-select product-select"
            id="product-filter-select"
            value={selectedProduct}
            onChange={(e) => {
              setSelectedProduct(e.target.value);
              setPage(1);
            }}
          >
            {availableProducts.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* ── KPI METRICS STRIP ── */}
      <section aria-label="Key Telemetry Metrics" className="overview-kpi-grid">
        <div className="overview-metric-grid">
          <div className="kpi-card">
            <div className="kpi-top">
              <span className="kpi-label">Succeeded Generations</span>
              <span className="kpi-icon-wrap">
                <SparklesIcon size={18} />
              </span>
            </div>
            <div className="kpi-value">
              {loadingTimeline ? "…" : (timeline?.total_generations ?? 0).toLocaleString()}
            </div>
            <div className="kpi-footer">
              <span className="kpi-badge">
                {timeWindow === "current_window" ? "Current UTC Window" : timeWindow === "24h" ? "Past 24 Hours" : "Past 7 Days"}
              </span>
              <span className="kpi-detail">
                {selectedProduct === "all" ? "All Products" : selectedProduct.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-top">
              <span className="kpi-label">Active Users</span>
              <span className="kpi-icon-wrap">
                <UsersIcon size={18} />
              </span>
            </div>
            <div className="kpi-value">
              {loadingTimeline ? "…" : (timeline?.active_users ?? 0).toLocaleString()}
            </div>
            <div className="kpi-footer">
              <span className="kpi-badge">Unique Customers</span>
              <span className="kpi-detail">Succeeded in window</span>
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-top">
              <span className="kpi-label">Top Product</span>
              <span className="kpi-icon-wrap is-product">
                <ProductIcon size={18} />
              </span>
            </div>
            <div className="kpi-value kpi-product-name">
              {loadingTimeline ? "…" : topProductSummary.name}
            </div>
            <div className="kpi-footer">
              <span className="kpi-badge is-product">
                {loadingTimeline ? "…" : `${topProductSummary.count.toLocaleString()} calls`}
              </span>
              <span className="kpi-detail">Largest throughput share</span>
            </div>
          </div>
        </div>
        <ProductShareCard series={chartSeries} sampledAt={sampledAt}
          products={availableProducts.filter((product) => product.code !== "all")} loading={loadingTimeline} />
      </section>

      {/* ── LIVE GENERATION GRAPH ── */}
      <section aria-labelledby="live-graph-heading" className="overview-card overview-graph-card">
        <div className="overview-card-header">
          <div>
            <span className="card-kicker">Time vs Count</span>
            <h2 className="card-title" id="live-graph-heading">
              Usage · Succeeded Generations
            </h2>
          </div>

          <div className="graph-legend">
            {[...new Set(["all", ...availableProducts.map((product) => product.code), ...chartSeries.flatMap((point) => Object.keys(point).filter((key) => key !== "date" && key !== "total"))])].map((service) => (
              <div className="legend-item" key={service}>
                <span className="legend-dot" style={{ background: serviceColor(service) }} />
                <span>{service === "all" ? "All services" : serviceLabel(service, availableProducts)}</span>
              </div>
            ))}
          </div>
        </div>
        {timeline ? <UsageWindow start={timeline.start_time} end={timeline.end_time} /> : null}

        {error ? (
          <div className="overview-error-state" role="alert">
            <p>{error}</p>
            <button className="button" onClick={() => void handleManualRefresh()} type="button">
              Retry
            </button>
          </div>
        ) : (
          timeline ? <div className="overview-graph-wrapper usage-service-chart">
            <UsageChart chartLabel="Succeeded generations by service" products={availableProducts.filter((product) => product.code !== "all")} key={`${timeWindow}-${selectedProduct}`} series={chartSeries} periodStart={timeline.start_time} periodEnd={timeline.end_time} sampledAt={sampledAt}
              bucketMinutes={timeline.time_window === "7d" ? 360 : timeline.time_window === "24h" ? 60 : 10} />
          </div> : <p>Loading usage charts…</p>
        )}
        {timeline ? <p className="card-description">As of {formatTimestamp(sampledAt)} · Succeeded only · Axis times are local</p> : null}
      </section>

      {timeline && !error ? <section aria-labelledby="service-status-heading">
        <div className="overview-card-header">
          <div>
            <h2 className="card-title" id="service-status-heading">Generation Statuses by Service</h2>
            <p className="card-description">Current status of generations grouped by creation time. Uses the selected time window and product filter.</p>
            <p className="card-description">Updated {formatTimestamp(sampledAt)} · Refreshes with Usage</p>
          </div>
        </div>
        <div className="service-status-grid">
          {[...new Set([...availableProducts.map((product) => product.code), ...timeline.points.flatMap((point) => Object.keys(point.status_breakdown ?? {}))])]
            .filter((code) => code !== "all" && (selectedProduct === "all" || code === selectedProduct))
            .map((code) => <ServiceStatusChart key={`${timeWindow}-${code}`} serviceName={serviceLabel(code, availableProducts)}
              statuses={timeline.statuses ?? []}
              series={timeline.points.map((point) => {
                const counts = point.status_breakdown?.[code] ?? {};
                return { date: point.timestamp, total: Object.values(counts).reduce((sum, count) => sum + count, 0), ...counts };
              })}
              periodStart={timeline.start_time} periodEnd={timeline.end_time} sampledAt={sampledAt}
              bucketMinutes={timeline.time_window === "7d" ? 360 : timeline.time_window === "24h" ? 60 : 10} />)}
        </div>
      </section> : null}

      {/* ── USER STATISTICS TABLE ── */}
      <section aria-labelledby="user-stats-heading" className="overview-card overview-table-card">
        {table.error && <div className="overview-error-state" role="alert">
          <p>{table.error}</p>
          <button className="button" onClick={refreshTable} type="button">Retry</button>
        </div>}
        <div className="overview-card-header">
          <div>
            <span className="card-kicker">Customer Breakdown</span>
            <h2 className="card-title" id="user-stats-heading">
              User Generation Statistics
            </h2>
            <p className="card-description">
              Users ranked by generation volume for {timeline?.window_label || "the current window"}
              {selectedProduct !== "all" ? ` • ${selectedProduct.toUpperCase()}` : ""}.
            </p>
          </div>

          <div className="overview-table-actions">
            {/* Search Input */}
            <div className="overview-search-box">
              <SearchIcon size={16} />
              <input
                aria-label="Search users by name or email"
                className="overview-search-input"
                placeholder="Search user or email…"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  aria-label="Clear user search"
                  className="search-clear-btn"
                  onClick={() => setSearch("")}
                  type="button"
                >
                  <CloseIcon size={14} />
                </button>
              )}
            </div>

            {/* Active Only Filter */}
            <label className="overview-checkbox-label">
              <input
                checked={activeOnly}
                type="checkbox"
                onChange={(e) => {
                  setActiveOnly(e.target.checked);
                  setPage(1);
                }}
              />
              <span>Active users only</span>
            </label>
          </div>
        </div>

        {/* The Data Table */}
        <div className="overview-table-wrapper">
          <table className="overview-table">
            <thead>
              <tr>
                <th
                  className="sortable"
                  onClick={() => {
                    if (orderBy === "email") {
                      setDescending(!descending);
                    } else {
                      setOrderBy("email");
                      setDescending(false);
                    }
                  }}
                >
                  <span>User</span>
                  {orderBy === "email" && <span className="sort-arrow">{descending ? "↓" : "↑"}</span>}
                </th>

                <th
                  className="sortable"
                  onClick={() => {
                    if (orderBy === "plan") {
                      setDescending(!descending);
                    } else {
                      setOrderBy("plan");
                      setDescending(false);
                    }
                  }}
                >
                  <span>Plan</span>
                  {orderBy === "plan" && <span className="sort-arrow">{descending ? "↓" : "↑"}</span>}
                </th>

                <th
                  className="sortable is-right"
                  onClick={() => {
                    if (orderBy === "generation_count") {
                      setDescending(!descending);
                    } else {
                      setOrderBy("generation_count");
                      setDescending(true);
                    }
                  }}
                >
                  <span>Generations</span>
                  {orderBy === "generation_count" && (
                    <span className="sort-arrow">{descending ? "↓" : "↑"}</span>
                  )}
                </th>

                <th>Product Breakdown</th>

                <th
                  className="sortable is-right"
                  onClick={() => {
                    if (orderBy === "last_active") {
                      setDescending(!descending);
                    } else {
                      setOrderBy("last_active");
                      setDescending(true);
                    }
                  }}
                >
                  <span>Last Active</span>
                  {orderBy === "last_active" && (
                    <span className="sort-arrow">{descending ? "↓" : "↑"}</span>
                  )}
                </th>
              </tr>
            </thead>
            <tbody>
              {loadingUsers ? (
                <tr>
                  <td colSpan={5}>
                    <div className="overview-table-loading">Loading customer statistics…</div>
                  </td>
                </tr>
              ) : !userStats || userStats.users.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <div className="overview-table-empty">
                      <p>
                        No user generations found for the current filters (
                        <strong>{timeline?.window_label}</strong>
                        {selectedProduct !== "all" ? ` • ${selectedProduct.toUpperCase()}` : ""}).
                      </p>
                      {activeOnly && (
                        <button
                          className="button is-subtle"
                          onClick={() => setActiveOnly(false)}
                          type="button"
                        >
                          Show all registered accounts
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                userStats.users.map((u: OverviewUserStat) => {
                  const planStyle = getPlanStyle(u.plan_code);
                  const maxUserGens = userStats.users[0]?.generation_count || 1;
                  const ratio = Math.min(100, Math.round((u.generation_count / maxUserGens) * 100));

                  return (
                    <tr key={u.id}>
                      {/* User Info */}
                      <td>
                        <div className="user-cell">
                          <div className="user-avatar" title={u.email}>
                            {(u.name || u.email).slice(0, 2).toUpperCase()}
                          </div>
                          <div className="user-names">
                            <span className="user-name">{u.name || "Anonymous"}</span>
                            <span className="user-email">{u.email}</span>
                          </div>
                        </div>
                      </td>

                      {/* Plan Badge */}
                      <td>
                        <span
                          className="overview-plan-pill"
                          style={{
                            background: planStyle.bg,
                            color: planStyle.text,
                            borderColor: planStyle.border,
                          }}
                        >
                          {u.plan_name}
                        </span>
                      </td>

                      {/* Generation Count & Mini Bar */}
                      <td className="is-right">
                        <div className="count-cell">
                          <span className="count-number">
                            {u.generation_count.toLocaleString()}
                          </span>
                          <div className="count-bar-bg" title={`${ratio}% of top user in view`}>
                            <div className="count-bar-fill" style={{ width: `${ratio}%` }} />
                          </div>
                        </div>
                      </td>

                      {/* Breakdown Pills */}
                      <td>
                        <div className="breakdown-pills">
                          {Object.entries(u.breakdown || {}).map(([code, count]) => {
                            if (count === 0) return null;
                            const color = PRODUCT_COLORS[code] || {
                              bg: "rgba(0,0,0,0.06)",
                              text: "#374151",
                              label: code,
                            };
                            return (
                              <span
                                className="product-count-pill"
                                key={code}
                                style={{ background: color.bg, color: color.text }}
                                title={`${serviceLabel(code, availableProducts)}: ${count}`}
                              >
                                {count} {serviceLabel(code, availableProducts)}
                              </span>
                            );
                          })}
                          {Object.values(u.breakdown || {}).every((c) => c === 0) && (
                            <span className="text-muted">—</span>
                          )}
                        </div>
                      </td>

                      {/* Last Active */}
                      <td className="is-right">
                        <span
                          className="last-active-text"
                          title={u.last_active ? new Date(u.last_active).toLocaleString() : "Never"}
                        >
                          {formatRelativeTime(u.last_active)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Pagination Footer */}
        {userStats && userStats.total_users > 0 && (
          <div className="overview-pagination">
            <div className="pagination-info">
              Showing {(page - 1) * pageSize + 1} to{" "}
              {Math.min(page * pageSize, userStats.total_users)} of {userStats.total_users} customers
            </div>

            <div className="pagination-controls">
              <div className="page-size-selector">
                <span>Per page:</span>
                <select
                  aria-label="Rows per page"
                  className="overview-select"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </div>

              <div className="page-buttons">
                <button
                  className="pagination-btn"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  type="button"
                >
                  Previous
                </button>
                <span className="pagination-current">
                  Page {page} of {userStats.total_pages}
                </span>
                <button
                  className="pagination-btn"
                  disabled={page >= userStats.total_pages}
                  onClick={() => setPage((p) => Math.min(userStats.total_pages, p + 1))}
                  type="button"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
