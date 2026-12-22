import mongoose from "mongoose";
import { RefreshToken, User, Order } from '../../models/index.js';
// import User from "../models/User.js";
// import Order from "../models/Order.js";
// import { RefreshToken } from "../models/index.js";
import {
  getOnlineUserIds,
  isUserOnline,
  forceDisconnectUser,
} from "../../utils/presenceStore.js";

const escapeRegex = (str = "") => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const CANCELLED_STATUSES = ["cancelled", "failed", "rto"];

const getRangeStartDate = (range) => {
  const now = new Date();
  switch (range) {
    case "7d":
      return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case "1m": {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 1);
      return d;
    }
    case "3m": {
      const d = new Date(now);
      d.setMonth(d.getMonth() - 3);
      return d;
    }
    case "1y": {
      const d = new Date(now);
      d.setFullYear(d.getFullYear() - 1);
      return d;
    }
    case "all":
    default:
      return null;
  }
};

// Reusable MongoDB expressions (Order schema variants ke liye safe)
const ORDER_TOTAL_EXPR = {
  $ifNull: [
    "$totalAmount",
    { $ifNull: ["$finalAmount", { $ifNull: ["$totalPrice", 0] }] },
  ],
};

const ORDER_ITEMS_EXPR = {
  $ifNull: ["$orderItems", { $ifNull: ["$items", []] }],
};

const ORDER_STATUS_LOWER_EXPR = {
  $toLower: { $ifNull: ["$orderStatus", { $ifNull: ["$status", ""] }] },
};

const computeSegment = (customer) => {
  const now = Date.now();
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
  const lastOrderMs = customer.lastOrderAt
    ? new Date(customer.lastOrderAt).getTime()
    : 0;

  if (customer.accountStatus && customer.accountStatus !== "active") {
    return "restricted";
  }
  if (customer.lifetimeSpend >= 15000 || customer.lifetimeOrders >= 5) {
    return "vip";
  }
  if (customer.lifetimeOrders >= 2) {
    if (lastOrderMs && now - lastOrderMs > sixtyDaysMs) return "at_risk";
    return "repeat";
  }
  if (customer.lifetimeOrders === 1) {
    if (lastOrderMs && now - lastOrderMs > sixtyDaysMs) return "at_risk";
    return "new";
  }
  return "inactive";
};

// =========================================================================
// 1. GET /admin/customers — List + Search + 1M/1Y Analytics + Graphs
// =========================================================================
export const getAdminCustomers = async (req, res, next) => {
  try {
    const {
      search = "",
      range = "1m",
      status = "all",
      segment = "all",
      sort = "spend_desc",
      page = 1,
      limit = 15,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(5, parseInt(limit, 10) || 15));
    const rangeStart = getRangeStartDate(range);
    const onlineIds = getOnlineUserIds();
    const onlineSet = new Set(onlineIds);

    // 1) Base Customer Match (Admin accounts CRM list se bahar rahenge)
    const userMatch = {
      role: { $nin: ["admin", "Admin", "ADMIN"] },
    };

    const trimmedSearch = String(search).trim().slice(0, 100);
    if (trimmedSearch) {
      const safeRegex = new RegExp(escapeRegex(trimmedSearch), "i");
      const orClauses = [
        { full_name: safeRegex },
        { name: safeRegex },
        { email: safeRegex },
      ];
      if (mongoose.Types.ObjectId.isValid(trimmedSearch)) {
        orClauses.push({ _id: new mongoose.Types.ObjectId(trimmedSearch) });
      }
      userMatch.$or = orClauses;
    }

    // 2) Aggregate Users + Order Stats (Range-Specific & Lifetime dono)
    const pipeline = [
      { $match: userMatch },
      {
        $lookup: {
          from: Order.collection.name,
          let: { uid: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $or: [
                    { $eq: ["$user", "$$uid"] },
                    { $eq: ["$userId", "$$uid"] },
                  ],
                },
              },
            },
            {
              $project: {
                createdAt: 1,
                orderStatus: 1,
                orderTotal: ORDER_TOTAL_EXPR,
                qtySum: {
                  $sum: {
                    $map: {
                      input: ORDER_ITEMS_EXPR,
                      as: "it",
                      in: { $ifNull: ["$$it.quantity", 1] },
                    },
                  },
                },
                isCancelled: {
                  $in: [ORDER_STATUS_LOWER_EXPR, CANCELLED_STATUSES],
                },
              },
            },
          ],
          as: "allOrders",
        },
      },
      {
        $addFields: {
          validLifetimeOrders: {
            $filter: {
              input: "$allOrders",
              as: "o",
              cond: { $eq: ["$$o.isCancelled", false] },
            },
          },
          cancelledOrdersList: {
            $filter: {
              input: "$allOrders",
              as: "o",
              cond: { $eq: ["$$o.isCancelled", true] },
            },
          },
        },
      },
      {
        $addFields: {
          validRangeOrders: rangeStart
            ? {
                $filter: {
                  input: "$validLifetimeOrders",
                  as: "o",
                  cond: { $gte: ["$$o.createdAt", rangeStart] },
                },
              }
            : "$validLifetimeOrders",
        },
      },
      {
        $project: {
          full_name: {
            $ifNull: ["$full_name", { $ifNull: ["$name", "Unnamed Collector"] }],
          },
          email: 1,
          phone: { $ifNull: ["$address.phone", { $ifNull: ["$phone", ""] }] },
          accountStatus: { $ifNull: ["$accountStatus", "active"] },
          blockReason: { $ifNull: ["$blockReason", ""] },
          blockedAt: 1,
          codBlocked: { $ifNull: ["$codBlocked", false] },
          codBlockedReason: { $ifNull: ["$codBlockedReason", ""] },
          rtoCount: { $ifNull: ["$rtoCount", 0] },
          walletBalance: { $ifNull: ["$walletBalance", 0] },
          lastSeenAt: { $ifNull: ["$lastSeenAt", "$updatedAt"] },
          createdAt: 1,
          lifetimeOrders: { $size: "$validLifetimeOrders" },
          lifetimeSpend: { $sum: "$validLifetimeOrders.orderTotal" },
          lifetimeProductsBought: { $sum: "$validLifetimeOrders.qtySum" },
          cancelledOrders: { $size: "$cancelledOrdersList" },
          rangeOrders: { $size: "$validRangeOrders" },
          rangeSpend: { $sum: "$validRangeOrders.orderTotal" },
          rangeProductsBought: { $sum: "$validRangeOrders.qtySum" },
          lastOrderAt: { $max: "$validLifetimeOrders.createdAt" },
        },
      },
    ];

    const allEnriched = await User.aggregate(pipeline);

    const withPresence = allEnriched.map((u) => {
      const uid = String(u._id);
      const enriched = {
        ...u,
        isOnline: onlineSet.has(uid),
      };
      return {
        ...enriched,
        segment: computeSegment(enriched),
      };
    });

    // 3) Global Summary KPIs & Segment Graph Data
    const segmentCounts = {
      vip: 0,
      repeat: 0,
      new: 0,
      at_risk: 0,
      inactive: 0,
      restricted: 0,
    };

    const summary = {
      totalCustomers: withPresence.length,
      onlineCount: 0,
      offlineCount: 0,
      suspendedCount: 0,
      blockedCount: 0,
      codBlockedCount: 0,
      rangeRevenue: 0,
      rangeOrders: 0,
      rangeItemsSold: 0,
    };

    for (const c of withPresence) {
      if (c.isOnline) summary.onlineCount += 1;
      else summary.offlineCount += 1;

      if (c.accountStatus === "suspended") summary.suspendedCount += 1;
      if (c.accountStatus === "blocked") summary.blockedCount += 1;
      if (c.codBlocked) summary.codBlockedCount += 1;

      summary.rangeRevenue += c.rangeSpend || 0;
      summary.rangeOrders += c.rangeOrders || 0;
      summary.rangeItemsSold += c.rangeProductsBought || 0;

      if (segmentCounts[c.segment] !== undefined) {
        segmentCounts[c.segment] += 1;
      }
    }

    // Top 5 Spenders Graph Data (Selected Range)
    const topBuyers = [...withPresence]
      .filter((c) => c.rangeSpend > 0)
      .sort((a, b) => b.rangeSpend - a.rangeSpend)
      .slice(0, 5)
      .map((c) => ({
        _id: c._id,
        name: c.full_name,
        spend: c.rangeSpend,
        orders: c.rangeOrders,
        products: c.rangeProductsBought,
      }));

    // Monthly Trend Graph Data (Last 6 Months Revenue & Unique Buyers)
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    const monthlyRaw = await Order.aggregate([
      {
        $match: {
          createdAt: { $gte: sixMonthsAgo },
          $expr: {
            $not: {
              $in: [ORDER_STATUS_LOWER_EXPR, CANCELLED_STATUSES],
            },
          },
        },
      },
      {
        $project: {
          yearMonth: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          buyerId: { $ifNull: ["$user", "$userId"] },
          orderTotal: ORDER_TOTAL_EXPR,
          qtySum: {
            $sum: {
              $map: {
                input: ORDER_ITEMS_EXPR,
                as: "it",
                in: { $ifNull: ["$$it.quantity", 1] },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: "$yearMonth",
          revenue: { $sum: "$orderTotal" },
          orders: { $sum: 1 },
          itemsSold: { $sum: "$qtySum" },
          buyers: { $addToSet: "$buyerId" },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const monthlyMap = new Map(monthlyRaw.map((m) => [m._id, m]));
    const monthlyTrend = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleString("en-IN", { month: "short" });
      const row = monthlyMap.get(key);
      monthlyTrend.push({
        key,
        label,
        revenue: row?.revenue || 0,
        orders: row?.orders || 0,
        itemsSold: row?.itemsSold || 0,
        uniqueBuyers: row?.buyers?.length || 0,
      });
    }

    // 4) Apply Table Filters (Status + Segment)
    let filtered = withPresence;
    if (status === "online") filtered = filtered.filter((c) => c.isOnline);
    else if (status === "offline") filtered = filtered.filter((c) => !c.isOnline);
    else if (status === "active")
      filtered = filtered.filter((c) => c.accountStatus === "active");
    else if (status === "suspended")
      filtered = filtered.filter((c) => c.accountStatus === "suspended");
    else if (status === "blocked")
      filtered = filtered.filter((c) => c.accountStatus === "blocked");
    else if (status === "cod_blocked")
      filtered = filtered.filter((c) => c.codBlocked);

    if (segment !== "all") {
      filtered = filtered.filter((c) => c.segment === segment);
    }

    // 5) Sort
    filtered.sort((a, b) => {
      if (sort === "orders_desc") return b.rangeOrders - a.rangeOrders;
      if (sort === "items_desc")
        return b.rangeProductsBought - a.rangeProductsBought;
      if (sort === "lifetime_desc") return b.lifetimeSpend - a.lifetimeSpend;
      if (sort === "recent")
        return new Date(b.createdAt) - new Date(a.createdAt);
      return b.rangeSpend - a.rangeSpend || b.lifetimeSpend - a.lifetimeSpend;
    });

    // 6) Paginate
    const totalFiltered = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalFiltered / limitNum));
    const safePage = Math.min(pageNum, totalPages);
    const paginatedCustomers = filtered.slice(
      (safePage - 1) * limitNum,
      safePage * limitNum
    );

    return res.status(200).json({
      success: true,
      data: {
        summary,
        charts: {
          monthlyTrend,
          segmentDistribution: segmentCounts,
          topBuyers,
        },
        customers: paginatedCustomers,
        meta: {
          page: safePage,
          limit: limitNum,
          total: totalFiltered,
          totalPages,
          range,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
};

// =========================================================================
// 2. GET /admin/customers/:id/details — Deep-Dive Drawer (1M vs 1Y vs All)
// =========================================================================
export const getAdminCustomerDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid customer ID." });
    }

    const user = await User.findById(id)
      .select("-password_hash -resetPasswordToken -resetPasswordExpires")
      .lean();
    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "Customer not found." });
    }

    const orders = await Order.find({ $or: [{ user: id }, { userId: id }] })
      .sort({ createdAt: -1 })
      .lean();

    const oneMonthAgo = getRangeStartDate("1m");
    const oneYearAgo = getRangeStartDate("1y");

    const buckets = {
      oneMonth: { orders: 0, products: 0, spend: 0 },
      oneYear: { orders: 0, products: 0, spend: 0 },
      allTime: { orders: 0, products: 0, spend: 0, cancelled: 0 },
    };

    const productMap = new Map();

    for (const ord of orders) {
      const statusLower = String(ord.orderStatus || ord.status || "").toLowerCase();
      const isCancelled = CANCELLED_STATUSES.includes(statusLower);
      const amount = Number(
        ord.totalAmount ?? ord.finalAmount ?? ord.totalPrice ?? 0
      );
      const items = Array.isArray(ord.orderItems)
        ? ord.orderItems
        : Array.isArray(ord.items)
        ? ord.items
        : [];
      const qtySum = items.reduce(
        (acc, it) => acc + (Number(it.quantity) || 1),
        0
      );
      const created = new Date(ord.createdAt);

      if (isCancelled) {
        buckets.allTime.cancelled += 1;
        continue;
      }

      buckets.allTime.orders += 1;
      buckets.allTime.products += qtySum;
      buckets.allTime.spend += amount;

      if (created >= oneYearAgo) {
        buckets.oneYear.orders += 1;
        buckets.oneYear.products += qtySum;
        buckets.oneYear.spend += amount;
      }

      if (created >= oneMonthAgo) {
        buckets.oneMonth.orders += 1;
        buckets.oneMonth.products += qtySum;
        buckets.oneMonth.spend += amount;
      }

      for (const it of items) {
        const key = String(it.product || it.name || "Artifact");
        const existing = productMap.get(key) || {
          name: it.name || "Resin Artifact",
          image: it.image || "",
          quantity: 0,
          totalSpent: 0,
          lastPurchasedAt: ord.createdAt,
        };
        const q = Number(it.quantity) || 1;
        const p = Number(it.price || it.unitPrice || 0);
        existing.quantity += q;
        existing.totalSpent += p * q;
        productMap.set(key, existing);
      }
    }

    const purchasedProducts = Array.from(productMap.values()).sort(
      (a, b) => b.quantity - a.quantity
    );

    return res.status(200).json({
      success: true,
      data: {
        customer: {
          ...user,
          full_name: user.full_name || user.name || "Unnamed Collector",
          phone: user.address?.phone || user.phone || "",
          accountStatus: user.accountStatus || "active",
          isOnline: isUserOnline(id),
        },
        stats: buckets,
        purchasedProducts: purchasedProducts.slice(0, 20),
        recentOrders: orders.slice(0, 12).map((o) => ({
          _id: o._id,
          orderNumber: o.orderNumber || String(o._id).slice(-8).toUpperCase(),
          orderStatus: o.orderStatus || o.status || "Pending",
          paymentMethod: o.paymentMethod || "Online",
          paymentStatus: o.paymentStatus || "Pending",
          totalAmount: Number(
            o.totalAmount ?? o.finalAmount ?? o.totalPrice ?? 0
          ),
          itemCount: (o.orderItems || o.items || []).reduce(
            (sum, i) => sum + (Number(i.quantity) || 1),
            0
          ),
          createdAt: o.createdAt,
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

// =========================================================================
// 3. PATCH /admin/customers/:id/status — Suspend / Block / Unblock
// =========================================================================
export const updateCustomerAccountStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { accountStatus, reason = "" } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid customer ID." });
    }

    if (!["active", "suspended", "blocked"].includes(accountStatus)) {
      return res.status(400).json({
        success: false,
        message: "Status must be active, suspended, or blocked.",
      });
    }

    if (String(req.user?._id) === String(id)) {
      return res.status(400).json({
        success: false,
        message: "You cannot restrict your own admin account.",
      });
    }

    const target = await User.findById(id);
    if (!target) {
      return res
        .status(404)
        .json({ success: false, message: "Customer not found." });
    }

    if (String(target.role || "").toLowerCase() === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin accounts cannot be suspended or blocked here.",
      });
    }

    const cleanReason =
      accountStatus === "active" ? "" : String(reason || "").trim().slice(0, 300);

    target.accountStatus = accountStatus;
    target.blockReason = cleanReason;
    target.blockedAt = accountStatus === "active" ? null : new Date();
    await target.save();

    // Suspend/Block hote hi refresh sessions revoke + live socket force-logout
    const io = req.app.get("io");
    if (accountStatus !== "active") {
      await RefreshToken.deleteMany({ userId: target._id });
      forceDisconnectUser(io, target._id, cleanReason);
    }

    return res.status(200).json({
      success: true,
      message:
        accountStatus === "active"
          ? `${target.full_name || target.email} reactivated successfully.`
          : `${target.full_name || target.email} marked as ${accountStatus}.`,
      data: {
        _id: target._id,
        accountStatus: target.accountStatus,
        blockReason: target.blockReason,
        blockedAt: target.blockedAt,
      },
    });
  } catch (err) {
    return next(err);
  }
};

// =========================================================================
// 4. PATCH /admin/customers/:id/cod-toggle — Quick COD Guard Switch
// =========================================================================
export const toggleCustomerCodBlock = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid customer ID." });
    }

    const target = await User.findById(id);
    if (!target) {
      return res
        .status(404)
        .json({ success: false, message: "Customer not found." });
    }

    target.codBlocked = !Boolean(target.codBlocked);
    target.codBlockedReason = target.codBlocked
      ? String(req.body?.reason || "Blocked manually by Admin").slice(0, 200)
      : "";
    await target.save();

    return res.status(200).json({
      success: true,
      message: target.codBlocked
        ? "COD disabled for this customer."
        : "COD re-enabled for this customer.",
      data: {
        _id: target._id,
        codBlocked: target.codBlocked,
        codBlockedReason: target.codBlockedReason,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const adminCustomerController = {
  getAdminCustomers,
  getAdminCustomerDetails,
  updateCustomerAccountStatus,
  toggleCustomerCodBlock,
};

export default adminCustomerController;