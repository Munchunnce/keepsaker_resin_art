import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import axiosInstance from "../../services/axiosInstance";


const RANGE_OPTIONS = [
  { value: "7d", label: "7 Days" },
  { value: "1m", label: "1 Month" },
  { value: "3m", label: "3 Months" },
  { value: "1y", label: "1 Year" },
  { value: "all", label: "All Time" },
];

const STATUS_FILTERS = [
  { value: "all", label: "All Users" },
  { value: "online", label: "Online Now" },
  { value: "offline", label: "Offline" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "blocked", label: "Blocked" },
  { value: "cod_blocked", label: "COD Blocked" },
];

const SEGMENT_META = {
  vip: { label: "VIP Collector", color: "#D4AF37", bg: "bg-[#D4AF37]/15 text-[#FCF6BA] border-[#D4AF37]/40" },
  repeat: { label: "Repeat Buyer", color: "#60A5FA", bg: "bg-sky-500/15 text-sky-300 border-sky-400/35" },
  new: { label: "1st Purchase", color: "#34D399", bg: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35" },
  at_risk: { label: "At-Risk (60d+)", color: "#F59E0B", bg: "bg-amber-500/15 text-amber-300 border-amber-400/35" },
  inactive: { label: "No Orders Yet", color: "#94A3B8", bg: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
  restricted: { label: "Restricted", color: "#FB7185", bg: "bg-rose-500/15 text-rose-300 border-rose-500/40" },
};

const QUICK_REASONS = [
  "Repeated fake COD / high RTO abuse",
  "Suspicious payment / chargeback attempt",
  "Spam bespoke inquiries or abusive behavior",
  "Temporary security verification hold",
];

const formatINR = (val) => `₹${Number(val || 0).toLocaleString("en-IN")}`;

const formatDate = (dateStr) => {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

// Security Guard 1: Prevent Excel / CSV Formula Injection (=, +, -, @, tab)
const sanitizeCsvCell = (value) => {
  const raw = String(value ?? "").replace(/\r?\n/g, " ");
  const neutralized = /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
};

// Security Guard 2: Block unsafe image protocols (e.g. javascript:)
const isSafeImageUrl = (url) =>
  typeof url === "string" && /^(https?:\/\/|\/)/i.test(url.trim());

// =========================================================================
// GRAPH 1: INTERACTIVE 6-MONTH REVENUE & UNIQUE BUYERS DUAL CHART (Pure SVG)
// =========================================================================
const RevenueTrendChart = ({ data = [] }) => {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const width = 560;
  const height = 210;
  const padX = 36;
  const padTop = 24;
  const padBottom = 32;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  const maxRev = Math.max(100, ...data.map((d) => d.revenue || 0));
  const maxBuyers = Math.max(1, ...data.map((d) => d.uniqueBuyers || 0));

  const points = data.map((d, i) => {
    const x =
      data.length > 1
        ? padX + (i / (data.length - 1)) * innerW
        : padX + innerW / 2;
    const revY = padTop + innerH - ((d.revenue || 0) / maxRev) * innerH;
    const buyY = padTop + innerH - ((d.uniqueBuyers || 0) / maxBuyers) * innerH;
    return { ...d, x, revY, buyY };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.revY.toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`
      : "";

  const activePoint = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="rounded-3xl bg-[#0D1017]/95 border border-white/10 p-5 sm:p-6 shadow-2xl flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-sky-400">
            6-Month Buying Velocity
          </p>
          <h3 className="text-lg font-black text-white mt-0.5">
            Revenue &amp; Active Buyers
          </h3>
        </div>

        {activePoint && (
          <div className="px-3.5 py-2 rounded-2xl bg-white/[0.04] border border-white/10 text-right">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              {activePoint.label} Snapshot
            </p>
            <p className="text-sm font-black text-sky-300">
              {formatINR(activePoint.revenue)}{" "}
              <span className="text-[11px] text-emerald-300 font-bold">
                • {activePoint.uniqueBuyers} buyers ({activePoint.itemsSold} pcs)
              </span>
            </p>
          </div>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 select-none">
          <defs>
            <linearGradient id="revAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines */}
          {[0, 0.33, 0.66, 1].map((t, idx) => {
            const y = padTop + innerH * t;
            return (
              <line
                key={idx}
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.07)"
                strokeDasharray="4 4"
              />
            );
          })}

          {/* Buyer Bars in Background */}
          {points.map((p, idx) => {
            const barH = Math.max(4, padTop + innerH - p.buyY);
            const isHov = hoveredIdx === idx;
            return (
              <rect
                key={`bar-${p.key}`}
                x={p.x - 11}
                y={p.buyY}
                width={22}
                height={barH}
                rx={6}
                fill={isHov ? "rgba(52,211,153,0.45)" : "rgba(52,211,153,0.18)"}
              />
            );
          })}

          {/* Revenue Area + Line */}
          {areaPath && <path d={areaPath} fill="url(#revAreaGrad)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#60A5FA"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Interactive Data Points + X-Axis Labels */}
          {points.map((p, idx) => {
            const isHov = hoveredIdx === idx;
            return (
              <g
                key={p.key}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <rect
                  x={p.x - 28}
                  y={padTop}
                  width={56}
                  height={innerH + padBottom}
                  fill="transparent"
                />
                <circle
                  cx={p.x}
                  cy={p.revY}
                  r={isHov ? 6 : 4}
                  fill={isHov ? "#FCF6BA" : "#60A5FA"}
                  stroke="#0D1017"
                  strokeWidth="2.5"
                />
                <text
                  x={p.x}
                  y={height - 10}
                  textAnchor="middle"
                  fill={isHov ? "#FFFFFF" : "#94A3B8"}
                  fontSize="11"
                  fontWeight="700"
                >
                  {p.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="flex items-center gap-5 pt-2 text-[11px] font-bold text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> Revenue (Line)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400/60" /> Unique Buyers (Bars)
        </span>
      </div>
    </div>
  );
};

// =========================================================================
// GRAPH 2: CUSTOMER SEGMENTS DONUT RING (Pure SVG)
// =========================================================================
const SegmentDonutChart = ({ distribution = {}, total = 0 }) => {
  const entries = Object.keys(SEGMENT_META).map((key) => ({
    key,
    ...SEGMENT_META[key],
    count: distribution[key] || 0,
  }));

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = Math.max(1, total);

  const slices = entries.reduce((acc, item) => {
    const prevOffset = acc.length > 0 ? acc[acc.length - 1].nextOffset : 0;
    const len = (item.count / safeTotal) * circumference;
    acc.push({ ...item, len, offset: prevOffset, nextOffset: prevOffset + len });
    return acc;
  }, []);

  return (
    <div className="rounded-3xl bg-[#0D1017]/95 border border-white/10 p-5 sm:p-6 shadow-2xl flex flex-col justify-between">
      <div className="mb-4">
        <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#D4AF37]">
          Cohort Intelligence
        </p>
        <h3 className="text-lg font-black text-white mt-0.5">
          Customer Segments
        </h3>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-6">
        <div className="relative w-36 h-36 shrink-0">
          <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="16"
            />
            {slices.map(
              (s) =>
                s.count > 0 && (
                  <circle
                    key={s.key}
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="16"
                    strokeDasharray={`${s.len} ${circumference}`}
                    strokeDashoffset={-s.offset}
                    strokeLinecap="butt"
                  />
                )
            )}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-black text-white">{total}</span>
            <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
              Collectors
            </span>
          </div>
        </div>

        <div className="flex-1 w-full space-y-2">
          {entries.map((item) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
            return (
              <div
                key={item.key}
                className="flex items-center justify-between text-xs font-bold"
              >
                <span className="inline-flex items-center gap-2 text-slate-300">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </span>
                <span className="text-white font-black">
                  {item.count}{" "}
                  <span className="text-slate-500 font-semibold">({pct}%)</span>
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// GRAPH 3: TOP 5 BUYERS BAR GRAPH (Selected Range)
// =========================================================================
const TopBuyersChart = ({ buyers = [], rangeLabel, onInspect }) => {
  const maxSpend = Math.max(1, ...buyers.map((b) => b.spend || 0));

  return (
    <div className="rounded-3xl bg-[#0D1017]/95 border border-white/10 p-5 sm:p-6 shadow-2xl flex flex-col justify-between">
      <div className="mb-4">
        <p className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-400">
          Leaderboard • {rangeLabel}
        </p>
        <h3 className="text-lg font-black text-white mt-0.5">
          Top 5 Spenders
        </h3>
      </div>

      {buyers.length === 0 ? (
        <div className="py-10 text-center text-xs font-bold text-slate-500">
          No paid purchases recorded in this time window.
        </div>
      ) : (
        <div className="space-y-3.5">
          {buyers.map((buyer, idx) => {
            const widthPct = Math.max(8, Math.round((buyer.spend / maxSpend) * 100));
            return (
              <button
                key={buyer._id}
                type="button"
                onClick={() => onInspect(buyer._id)}
                className="w-full text-left group cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-extrabold text-slate-200 group-hover:text-sky-300 truncate pr-2">
                    #{idx + 1} {buyer.name}
                  </span>
                  <span className="font-black text-[#FCF6BA] shrink-0">
                    {formatINR(buyer.spend)}{" "}
                    <span className="text-[10px] text-slate-400 font-bold">
                      ({buyer.products} pcs)
                    </span>
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 via-[#6089C9] to-[#D4AF37] transition-all duration-700"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// =========================================================================
// MAIN ADMIN PAGE: CUSTOMERS VAULT & INTELLIGENCE
// =========================================================================
const AdminCustomers = ({ socket }) => {
  const [range, setRange] = useState("1m");
  const [statusFilter, setStatusFilter] = useState("all");
  const [segmentFilter, setSegmentFilter] = useState("all");
  const [sortBy, setSortBy] = useState("spend_desc");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const [loadedKey, setLoadedKey] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);
  const [payload, setPayload] = useState({
    summary: {},
    charts: { monthlyTrend: [], segmentDistribution: {}, topBuyers: [] },
    customers: [],
    meta: { page: 1, totalPages: 1, total: 0 },
  });

  // Live online set updated via Socket.IO without full page reload
  const [liveOnlineIds, setLiveOnlineIds] = useState(null);

  // Customer Deep-Dive Drawer
  const [drawerCustomerId, setDrawerCustomerId] = useState(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerData, setDrawerData] = useState(null);
  const drawerReqIdRef = useRef(0);

  // Suspend / Block Reason Modal
  const [actionModal, setActionModal] = useState(null); // { customer, nextStatus }
  const [actionReason, setActionReason] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  const queryKey = `${debouncedSearch}|${range}|${statusFilter}|${segmentFilter}|${sortBy}|${page}|${refreshTick}`;
  const loading = loadedKey !== queryKey;

  // Debounce Search (350ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim().slice(0, 100));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch Customers with AbortController (Zero ESLint cascading render warning)
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    axiosInstance
      .get("/admin/customers", {
        params: {
          search: debouncedSearch,
          range,
          status: statusFilter,
          segment: segmentFilter,
          sort: sortBy,
          page,
          limit: 15,
        },
        signal: controller.signal,
      })
      .then((res) => {
        if (cancelled) return;
        if (res.data?.success && res.data?.data) {
          setPayload(res.data.data);
        }
        setLoadedKey(queryKey);
      })
      .catch((err) => {
        if (cancelled || err?.code === "ERR_CANCELED") return;
        toast.error(err?.response?.data?.message || "Failed to load customers.");
        setLoadedKey(queryKey);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [queryKey, debouncedSearch, range, statusFilter, segmentFilter, sortBy, page]);

  // Real-Time Socket.IO Presence Listener + Instant Sync on Mount
  useEffect(() => {
    if (!socket) return;
    const handlePresence = (data) => {
      if (Array.isArray(data?.onlineUserIds)) {
        setLiveOnlineIds(new Set(data.onlineUserIds.map(String)));
      }
    };
    socket.on("presence:update", handlePresence);
    socket.emit("presence:sync");
    return () => socket.off("presence:update", handlePresence);
  }, [socket]);

  // Open Deep-Dive Drawer (Race-Condition Guarded)
  const openCustomerDrawer = useCallback(async (customerId) => {
    const reqId = ++drawerReqIdRef.current;
    setDrawerCustomerId(customerId);
    setDrawerLoading(true);
    setDrawerData(null);
    try {
      const res = await axiosInstance.get(`/admin/customers/${customerId}/details`);
      if (reqId !== drawerReqIdRef.current) return;
      if (res.data?.success) {
        setDrawerData(res.data.data);
      }
    } catch (err) {
      if (reqId !== drawerReqIdRef.current) return;
      toast.error(err?.response?.data?.message || "Could not load customer details.");
      setDrawerCustomerId(null);
    } finally {
      if (reqId === drawerReqIdRef.current) {
        setDrawerLoading(false);
      }
    }
  }, []);

  // Confirm Suspend / Block / Unblock
  const handleStatusUpdate = async (customer, nextStatus, reason = "") => {
    try {
      setSubmittingAction(true);
      const res = await axiosInstance.patch(
        `/admin/customers/${customer._id}/status`,
        { accountStatus: nextStatus, reason: String(reason).trim().slice(0, 300) }
      );
      toast.success(res.data?.message || "Customer status updated.");
      setActionModal(null);
      setActionReason("");
      setRefreshTick((t) => t + 1);
      if (drawerCustomerId === customer._id) {
        openCustomerDrawer(customer._id);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update account status.");
    } finally {
      setSubmittingAction(false);
    }
  };

  // Toggle COD Guard
  const handleToggleCod = async (customerId) => {
    try {
      const res = await axiosInstance.patch(`/admin/customers/${customerId}/cod-toggle`);
      toast.success(res.data?.message || "COD setting updated.");
      setRefreshTick((t) => t + 1);
      if (drawerCustomerId === customerId) {
        openCustomerDrawer(customerId);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to toggle COD.");
    }
  };

  const handleCopyId = async (id) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(id));
        toast.success("Customer ID copied!");
      } else {
        toast.error("Clipboard not available in this browser.");
      }
    } catch {
      toast.error("Could not copy Customer ID.");
    }
  };

  // Merge Live Socket Presence into Table Rows
  const customers = useMemo(() => {
    const list = payload.customers || [];
    if (!liveOnlineIds) return list;
    return list.map((c) => ({
      ...c,
      isOnline: liveOnlineIds.has(String(c._id)),
    }));
  }, [payload.customers, liveOnlineIds]);

  const summary = payload.summary || {};
  const liveOnlineCount = liveOnlineIds
    ? liveOnlineIds.size
    : summary.onlineCount || 0;
  const liveOfflineCount = Math.max(
    0,
    (summary.totalCustomers || 0) - liveOnlineCount
  );
  const activeRangeLabel =
    RANGE_OPTIONS.find((r) => r.value === range)?.label || "1 Month";

  // 1-Click CSV Export (Formula-Injection Safe)
  const handleExportCSV = () => {
    if (customers.length === 0) {
      toast.error("No customers to export.");
      return;
    }
    const headers = [
      "Customer ID",
      "Name",
      "Email",
      "Online Status",
      "Account Status",
      "COD Blocked",
      "Segment",
      `${activeRangeLabel} Orders`,
      `${activeRangeLabel} Products Bought`,
      `${activeRangeLabel} Spend (INR)`,
      "Lifetime Spend (INR)",
      "Wallet Balance (INR)",
    ];
    const rows = customers.map((c) => [
      sanitizeCsvCell(c._id),
      sanitizeCsvCell(c.full_name || ""),
      sanitizeCsvCell(c.email || ""),
      sanitizeCsvCell(c.isOnline ? "Online" : "Offline"),
      sanitizeCsvCell(c.accountStatus || "active"),
      sanitizeCsvCell(c.codBlocked ? "Yes" : "No"),
      sanitizeCsvCell(c.segment || ""),
      Number(c.rangeOrders || 0),
      Number(c.rangeProductsBought || 0),
      Number(c.rangeSpend || 0),
      Number(c.lifetimeSpend || 0),
      Number(c.walletBalance || 0),
    ]);
    const csv = [
      headers.map(sanitizeCsvCell).join(","),
      ...rows.map((r) => r.join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `luxeresin-customers-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Customer report exported!");
  };

  return (
    <div className="min-h-screen bg-[#07090F] text-slate-200 p-4 sm:p-6 lg:p-8 space-y-6">
      {/* HEADER + TIME RANGE SWITCHER */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/12 border border-emerald-400/30 mb-2">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            </span>
            <span className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-300">
              Live Presence &amp; Buying CRM
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Customers Vault &amp; Intelligence
          </h1>
          <p className="text-xs text-slate-400 font-medium mt-1">
            Search by Name, Email, or ID • Track 1M/1Y purchases • Real-time Online/Offline &amp; Account Guard
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#0E121B] border border-white/10">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setRange(opt.value);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer ${
                  range === opt.value
                    ? "bg-[#356EC4] text-white shadow-md"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCSV}
            className="px-4 py-2 rounded-2xl bg-[#D4AF37]/15 hover:bg-[#D4AF37] border border-[#D4AF37]/40 text-[#FCF6BA] hover:text-black text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer"
          >
            Export CSV ↓
          </button>
        </div>
      </div>

      {/* LIVE KPI METRIC CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="rounded-2xl bg-[#0D1017] border border-white/10 p-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
            Total Customers
          </p>
          <p className="text-2xl font-black text-white mt-1.5">
            {summary.totalCustomers || 0}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0D1017] border border-emerald-500/25 p-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
            ● Online Now
          </p>
          <p className="text-2xl font-black text-emerald-300 mt-1.5">
            {liveOnlineCount}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0D1017] border border-white/10 p-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
            ○ Offline
          </p>
          <p className="text-2xl font-black text-slate-300 mt-1.5">
            {liveOfflineCount}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0D1017] border border-sky-500/25 p-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-sky-400">
            {activeRangeLabel} Sales
          </p>
          <p className="text-xl sm:text-2xl font-black text-white mt-1.5 truncate">
            {formatINR(summary.rangeRevenue)}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0D1017] border border-[#D4AF37]/25 p-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-[#D4AF37]">
            Products Sold ({activeRangeLabel})
          </p>
          <p className="text-2xl font-black text-[#FCF6BA] mt-1.5">
            {summary.rangeItemsSold || 0}
          </p>
        </div>

        <div className="rounded-2xl bg-[#0D1017] border border-rose-500/25 p-4">
          <p className="text-[10px] font-black uppercase tracking-widest text-rose-400">
            Suspended / Blocked
          </p>
          <p className="text-2xl font-black text-rose-300 mt-1.5">
            {(summary.suspendedCount || 0) + (summary.blockedCount || 0)}
          </p>
        </div>
      </div>

      {/* 3 INTERACTIVE ANALYTICS GRAPHS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5">
          <RevenueTrendChart data={payload.charts?.monthlyTrend || []} />
        </div>
        <div className="lg:col-span-4">
          <SegmentDonutChart
            distribution={payload.charts?.segmentDistribution || {}}
            total={summary.totalCustomers || 0}
          />
        </div>
        <div className="lg:col-span-3">
          <TopBuyersChart
            buyers={payload.charts?.topBuyers || []}
            rangeLabel={activeRangeLabel}
            onInspect={openCustomerDrawer}
          />
        </div>
      </div>

      {/* SEARCH BAR + STATUS / SEGMENT / SORT CONTROLS */}
      <div className="rounded-3xl bg-[#0D1017] border border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Unified Name / Email / ID Search */}
          <div className="relative flex-1">
            <input
              type="text"
              maxLength={100}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search customer by Name, Email, or exact MongoDB ID..."
              className="w-full bg-[#07090F] border border-white/15 focus:border-sky-400 rounded-2xl pl-10 pr-10 py-3 text-xs sm:text-sm font-semibold text-white placeholder-slate-500 outline-none transition-colors"
            />
            <svg
              className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.2"
                d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
              />
            </svg>
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs font-black cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>

          {/* Segment Dropdown */}
          <select
            value={segmentFilter}
            onChange={(e) => {
              setSegmentFilter(e.target.value);
              setPage(1);
            }}
            className="bg-[#07090F] border border-white/15 focus:border-sky-400 rounded-2xl px-4 py-3 text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="all">All Segments</option>
            <option value="vip">VIP Collectors</option>
            <option value="repeat">Repeat Buyers</option>
            <option value="new">1st Purchase</option>
            <option value="at_risk">At-Risk (60d+)</option>
            <option value="inactive">No Orders Yet</option>
            <option value="restricted">Restricted</option>
          </select>

          {/* Sort Dropdown */}
          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="bg-[#07090F] border border-white/15 focus:border-sky-400 rounded-2xl px-4 py-3 text-xs font-bold text-white outline-none cursor-pointer"
          >
            <option value="spend_desc">Highest Spend ({activeRangeLabel})</option>
            <option value="items_desc">Most Products Bought</option>
            <option value="orders_desc">Most Orders</option>
            <option value="lifetime_desc">Highest Lifetime Spend</option>
            <option value="recent">Newest Joined</option>
          </select>
        </div>

        {/* Status Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st.value}
              type="button"
              onClick={() => {
                setStatusFilter(st.value);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-full text-[11px] font-extrabold border transition-all cursor-pointer ${
                statusFilter === st.value
                  ? "bg-white text-black border-white"
                  : "bg-white/[0.03] text-slate-400 border-white/10 hover:text-white hover:border-white/25"
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* CUSTOMERS DATA TABLE */}
      <div className="rounded-3xl bg-[#0D1017] border border-white/10 overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.02] text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                <th className="py-4 px-5">Customer &amp; Presence</th>
                <th className="py-4 px-4">Segment</th>
                <th className="py-4 px-4">{activeRangeLabel} Buying</th>
                <th className="py-4 px-4">Lifetime LTV</th>
                <th className="py-4 px-4">Account &amp; COD</th>
                <th className="py-4 px-5 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {loading ? (
                [...Array(6)].map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={6} className="py-5 px-5">
                      <div className="h-6 rounded-xl bg-white/[0.05] w-full" />
                    </td>
                  </tr>
                ))
              ) : customers.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-16 text-center text-slate-400 font-bold"
                  >
                    No customers match your current search or filters.
                  </td>
                </tr>
              ) : (
                customers.map((c) => {
                  const seg = SEGMENT_META[c.segment] || SEGMENT_META.inactive;
                  const isRestricted = c.accountStatus !== "active";

                  return (
                    <tr
                      key={c._id}
                      className="hover:bg-white/[0.03] transition-colors"
                    >
                      {/* Customer Info + Live Dot + Copy ID */}
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-3">
                          <div className="relative w-10 h-10 rounded-full bg-gradient-to-br from-[#356EC4] to-[#462E25] flex items-center justify-center text-sm font-black text-white shrink-0">
                            {(c.full_name || "U")[0].toUpperCase()}
                            <span
                              title={c.isOnline ? "Online now" : "Offline"}
                              className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#0D1017] ${
                                c.isOnline ? "bg-emerald-400" : "bg-slate-600"
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => openCustomerDrawer(c._id)}
                              className="font-black text-white hover:text-sky-300 transition-colors truncate block text-left cursor-pointer"
                            >
                              {c.full_name}
                            </button>
                            <p className="text-[11px] text-slate-400 truncate">
                              {c.email}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleCopyId(c._id)}
                              title="Copy Customer ID"
                              className="text-[10px] font-mono text-slate-500 hover:text-sky-300 cursor-pointer"
                            >
                              ID: {String(c._id).slice(-8)} ⧉
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Segment Badge */}
                      <td className="py-4 px-4">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-[10px] font-extrabold border ${seg.bg}`}
                        >
                          {seg.label}
                        </span>
                      </td>

                      {/* Selected Range Buying */}
                      <td className="py-4 px-4">
                        <p className="font-black text-white">
                          {formatINR(c.rangeSpend)}
                        </p>
                        <p className="text-[11px] text-slate-400 font-semibold">
                          {c.rangeProductsBought} pcs • {c.rangeOrders} orders
                        </p>
                      </td>

                      {/* Lifetime LTV */}
                      <td className="py-4 px-4">
                        <p className="font-black text-[#FCF6BA]">
                          {formatINR(c.lifetimeSpend)}
                        </p>
                        <p className="text-[11px] text-slate-400 font-semibold">
                          {c.lifetimeProductsBought} pcs • Wallet{" "}
                          {formatINR(c.walletBalance)}
                        </p>
                      </td>

                      {/* Account & COD Status */}
                      <td className="py-4 px-4 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                            c.accountStatus === "blocked"
                              ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                              : c.accountStatus === "suspended"
                              ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                              : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                          }`}
                        >
                          {c.accountStatus}
                        </span>
                        {c.codBlocked && (
                          <span className="block text-[10px] font-extrabold text-amber-400">
                            🛡️ COD Blocked
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCustomerDrawer(c._id)}
                            className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-sky-500 text-slate-200 hover:text-white text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                          >
                            Inspect
                          </button>

                          {isRestricted ? (
                            <button
                              type="button"
                              onClick={() => handleStatusUpdate(c, "active")}
                              className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-black border border-emerald-500/35 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                            >
                              Unblock
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModal({
                                    customer: c,
                                    nextStatus: "suspended",
                                  });
                                  setActionReason("");
                                }}
                                className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500 text-amber-300 hover:text-black border border-amber-500/35 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                              >
                                Suspend
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionModal({
                                    customer: c,
                                    nextStatus: "blocked",
                                  });
                                  setActionReason("");
                                }}
                                className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500 text-rose-300 hover:text-white border border-rose-500/35 text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
                              >
                                Block
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION */}
        {!loading && (payload.meta?.totalPages || 1) > 1 && (
          <div className="px-5 py-4 border-t border-white/10 flex items-center justify-between text-xs">
            <span className="text-slate-400 font-bold">
              Page <strong className="text-white">{payload.meta.page}</strong> of{" "}
              <strong className="text-white">{payload.meta.totalPages}</strong> (
              {payload.meta.total} matched)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/10 disabled:opacity-35 font-bold cursor-pointer"
              >
                ← Prev
              </button>
              <button
                type="button"
                disabled={page >= (payload.meta?.totalPages || 1)}
                onClick={() =>
                  setPage((p) => Math.min(payload.meta.totalPages, p + 1))
                }
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/10 disabled:opacity-35 font-bold cursor-pointer"
              >
                Next →
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* CUSTOMER DEEP-DIVE SLIDE-OVER DRAWER (1M vs 1Y + Products Bought) */}
      {/* ================================================================= */}
      {drawerCustomerId && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end"
          onClick={() => setDrawerCustomerId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-[#0B0E15] border-l border-white/15 h-full overflow-y-auto p-6 space-y-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="text-lg font-black text-white">
                Customer Intelligence Profile
              </h2>
              <button
                type="button"
                onClick={() => setDrawerCustomerId(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white font-black cursor-pointer"
              >
                ✕
              </button>
            </div>

            {drawerLoading || !drawerData ? (
              <div className="space-y-4 animate-pulse">
                <div className="h-24 rounded-2xl bg-white/5" />
                <div className="h-28 rounded-2xl bg-white/5" />
                <div className="h-44 rounded-2xl bg-white/5" />
              </div>
            ) : (
              <>
                {/* Identity Card */}
                <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xl font-black text-white">
                        {drawerData.customer.full_name}
                      </h3>
                      <p className="text-xs text-slate-400">
                        {drawerData.customer.email}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 mt-1">
                        ID: {drawerData.customer._id}
                      </p>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${
                        drawerData.customer.isOnline
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-700/60 text-slate-300"
                      }`}
                    >
                      {drawerData.customer.isOnline ? "● Online" : "○ Offline"}
                    </span>
                  </div>

                  {drawerData.customer.blockReason && (
                    <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-200 font-semibold">
                      Restriction Reason: {drawerData.customer.blockReason}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleToggleCod(drawerData.customer._id)}
                      className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/15 text-[11px] font-extrabold text-amber-300 cursor-pointer"
                    >
                      {drawerData.customer.codBlocked
                        ? "🛡️ Unblock COD"
                        : "🛡️ Block COD"}
                    </button>

                    {drawerData.customer.accountStatus !== "active" ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleStatusUpdate(drawerData.customer, "active")
                        }
                        className="px-3.5 py-2 rounded-xl bg-emerald-500 text-black text-[11px] font-black cursor-pointer"
                      >
                        Reactivate Account
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setActionModal({
                              customer: drawerData.customer,
                              nextStatus: "suspended",
                            });
                            setActionReason("");
                          }}
                          className="px-3.5 py-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[11px] font-black cursor-pointer"
                        >
                          Suspend
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActionModal({
                              customer: drawerData.customer,
                              nextStatus: "blocked",
                            });
                            setActionReason("");
                          }}
                          className="px-3.5 py-2 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[11px] font-black cursor-pointer"
                        >
                          Block Permanently
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* 1 Month vs 1 Year vs All-Time Comparison */}
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { title: "Last 1 Month", data: drawerData.stats.oneMonth },
                    { title: "Last 1 Year", data: drawerData.stats.oneYear },
                    { title: "All Time", data: drawerData.stats.allTime },
                  ].map((b) => (
                    <div
                      key={b.title}
                      className="rounded-2xl bg-white/[0.03] border border-white/10 p-3.5"
                    >
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                        {b.title}
                      </p>
                      <p className="text-base font-black text-[#FCF6BA] mt-1">
                        {formatINR(b.data.spend)}
                      </p>
                      <p className="text-[11px] text-slate-300 font-bold mt-0.5">
                        {b.data.products} products
                      </p>
                      <p className="text-[10px] text-slate-500 font-semibold">
                        {b.data.orders} orders
                      </p>
                    </div>
                  ))}
                </div>

                {/* Purchased Products Breakdown */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-3">
                    Products Purchased ({drawerData.purchasedProducts.length})
                  </h4>
                  {drawerData.purchasedProducts.length === 0 ? (
                    <p className="text-xs text-slate-500 font-semibold">
                      No completed product purchases yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {drawerData.purchasedProducts.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-white/[0.03] border border-white/10"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isSafeImageUrl(item.image) && (
                              <img
                                src={item.image}
                                alt={item.name}
                                className="w-10 h-10 rounded-xl object-cover shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-white truncate">
                                {item.name}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Last bought {formatDate(item.lastPurchasedAt)}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-black text-sky-300">
                              {item.quantity} pcs
                            </p>
                            <p className="text-[10px] text-slate-400 font-bold">
                              {formatINR(item.totalSpent)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Orders */}
                <div>
                  <h4 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-3">
                    Recent Orders ({drawerData.recentOrders.length})
                  </h4>
                  <div className="space-y-2">
                    {drawerData.recentOrders.map((o) => (
                      <div
                        key={o._id}
                        className="flex items-center justify-between p-3 rounded-xl bg-white/[0.02] border border-white/[0.08] text-xs"
                      >
                        <div>
                          <p className="font-mono font-black text-white">
                            #{o.orderNumber}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {formatDate(o.createdAt)} • {o.itemCount} pcs •{" "}
                            {o.paymentMethod}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-black text-[#FCF6BA]">
                            {formatINR(o.totalAmount)}
                          </p>
                          <span className="text-[10px] font-bold text-slate-300">
                            {o.orderStatus}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUSPEND / BLOCK REASON MODAL                                      */}
      {/* ================================================================= */}
      {actionModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setActionModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#0E121B] border border-white/15 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-black text-white">
              {actionModal.nextStatus === "blocked"
                ? "Block Customer Permanently?"
                : "Suspend Customer Temporarily?"}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Target:{" "}
              <strong className="text-white">
                {actionModal.customer.full_name}
              </strong>{" "}
              ({actionModal.customer.email}). Active session will be force-logged
              out immediately.
            </p>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setActionReason(r)}
                  className="px-2.5 py-1 rounded-full bg-white/[0.05] hover:bg-white/15 text-[10px] font-bold text-slate-300 cursor-pointer"
                >
                  {r}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              maxLength={300}
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder="Enter reason (shown to customer on login attempt)..."
              className="w-full bg-[#07090F] border border-white/15 focus:border-rose-400 rounded-2xl p-3 text-xs text-white placeholder-slate-500 outline-none"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.06] text-xs font-bold text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() =>
                  handleStatusUpdate(
                    actionModal.customer,
                    actionModal.nextStatus,
                    actionReason
                  )
                }
                className={`px-5 py-2 rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer disabled:opacity-50 ${
                  actionModal.nextStatus === "blocked"
                    ? "bg-rose-500 hover:bg-rose-600 text-white"
                    : "bg-amber-500 hover:bg-amber-400 text-black"
                }`}
              >
                {submittingAction
                  ? "Applying..."
                  : `Confirm ${actionModal.nextStatus}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminCustomers;