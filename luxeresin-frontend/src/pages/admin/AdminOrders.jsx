import { useEffect, useState, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchAllOrders, updateOrderLive, updateOrderStatus } from '../../features/order/orderSlice';
import { acquireSharedSocket } from '../../utils/socket';
import axiosInstance from '../../services/axiosInstance';
import { canDownloadOrderInvoice, downloadOrderInvoicePdf } from '../../utils/downloadInvoice';
import toast from 'react-hot-toast';

const PAGE_LIMIT = 10;

const ORDER_FILTER_TABS = [
    { key: 'ALL', label: 'All Orders' },
    { key: 'PLACED', label: 'Placed' },
    { key: 'PROCESSING', label: 'Crafting' },
    { key: 'SHIPPED', label: 'Shipped' },
    { key: 'DELIVERED', label: 'Delivered' },
    { key: 'RTO', label: 'RTO' },
    { key: 'CANCELLED', label: 'Cancelled' },
];

const COURIER_PRESETS = [
    'Delhivery',
    'Blue Dart',
    'DTDC',
    'Shiprocket',
    'India Post',
    'XpressBees',
    'Ecom Express',
    'Shadowfax',
    'Other',
];

const AWB_REGEX = /^[A-Za-z0-9\-_]{5,50}$/;

const ALLOWED_TRANSITIONS = {
    PLACED: ['PLACED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    PROCESSING: ['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    SHIPPED: ['SHIPPED', 'DELIVERED'],
    DELIVERED: ['DELIVERED'],
    CANCELLED: ['CANCELLED'],
    RTO: ['RTO'],
};

const RTO_REASON_PRESETS = [
    'Customer refused COD delivery at doorstep',
    'Customer unreachable / Phone switched off',
    'Incomplete or fake shipping address',
    'Customer cancelled at doorstep',
    'Other',
];

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const getPaymentBadge = (status) => {
    switch (status) {
        case 'COMPLETED':
            return {
                label: '✅ PAID',
                className: 'bg-green-500/10 text-green-400 border-green-500/30',
            };
        case 'FAILED':
            return {
                label: '✕ FAILED',
                className: 'bg-red-500/10 text-red-400 border-red-500/30',
            };
        case 'REFUNDED':
            return {
                label: '↩ REFUNDED',
                className: 'bg-purple-500/10 text-purple-300 border-purple-500/30',
            };
        default:
            return {
                label: '⏳ PENDING',
                className: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30',
            };
    }
};

const getStatusSelectStyle = (status) => {
    switch (status) {
        case 'PROCESSING':
            return 'bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30';
        case 'SHIPPED':
            return 'bg-blue-500/10 text-blue-400 border border-blue-500/30';
        case 'DELIVERED':
            return 'bg-green-500/10 text-green-400 border border-green-500/30';
        case 'CANCELLED':
            return 'bg-red-500/10 text-red-400 border-red-500/30';
        case 'RTO':
            return 'bg-orange-500/15 text-orange-300 border border-orange-500/40';
        default:
            return 'bg-[#1a1a1a] text-white border border-white/20';
    }
};

const formatDateForInput = (isoDate) => {
    if (!isoDate) return '';
    const d = new Date(isoDate);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().split('T')[0];
};

const AdminOrders = () => {
    const dispatch = useDispatch();
    const { allOrders, adminMeta, loading, adminError } = useSelector((state) => state.order);
    const { user } = useSelector((state) => state.auth);

    const [page, setPage] = useState(1);
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchInput, setSearchInput] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');

    const [updatingId, setUpdatingId] = useState(null);
    const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);

    const queryRef = useRef({ page: 1, statusFilter: 'ALL', debouncedSearch: '' });

    // AWB & Courier Shipment Modal States
    const [shipmentModalOrder, setShipmentModalOrder] = useState(null);
    const [submittingShipment, setSubmittingShipment] = useState(false);
    const [shipmentForm, setShipmentForm] = useState({
        courierPreset: 'Delhivery',
        customCourier: '',
        awbNumber: '',
        trackingUrl: '',
        estimatedDelivery: '',
    });

    // Mark RTO Modal States
    const [rtoModalOrder, setRtoModalOrder] = useState(null);
    const [submittingRto, setSubmittingRto] = useState(false);
    const [rtoReasonPreset, setRtoReasonPreset] = useState(RTO_REASON_PRESETS[0]);
    const [customRtoReason, setCustomRtoReason] = useState('');
    const [restoreStockOnRto, setRestoreStockOnRto] = useState(true);

    useEffect(() => {
        queryRef.current = { page, statusFilter, debouncedSearch };
    }, [page, statusFilter, debouncedSearch]);

    // Debounce search input (350ms) and reset to page 1
    useEffect(() => {
        const trimmed = searchInput.trim();
        if (trimmed === debouncedSearch) return;

        const timer = setTimeout(() => {
            setDebouncedSearch(trimmed);
            setPage(1);
        }, 350);

        return () => clearTimeout(timer);
    }, [searchInput, debouncedSearch]);

    // Close active modal on Escape key
    useEffect(() => {
        if (!shipmentModalOrder && !rtoModalOrder) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (shipmentModalOrder && !submittingShipment) {
                    setShipmentModalOrder(null);
                }
                if (rtoModalOrder && !submittingRto) {
                    setRtoModalOrder(null);
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [shipmentModalOrder, submittingShipment, rtoModalOrder, submittingRto]);

    const userData = user?.user || user?.data || user;
    const isAdmin = userData?.role?.toLowerCase() === 'admin';

    // Fetch current filtered & paginated orders
    useEffect(() => {
        if (!isAdmin) return;
        dispatch(
            fetchAllOrders({
                page,
                limit: PAGE_LIMIT,
                status: statusFilter,
                search: debouncedSearch,
            })
        );
    }, [dispatch, isAdmin, page, statusFilter, debouncedSearch]);

    // Authenticated private admins_room socket (never reconnects on filter/page change)
    useEffect(() => {
        if (!isAdmin) return;

        const { socket, release } = acquireSharedSocket();

        const handleNewOrder = (newOrder) => {
            const shortId = newOrder?._id ? newOrder._id.slice(-6).toUpperCase() : 'NEW';
            toast.success(`🚨 New Order Alert! #${shortId} placed just now.`, {
                style: { background: '#0a0a0a', color: '#D4AF37', border: '1px solid #D4AF37' },
            });
            const current = queryRef.current;
            dispatch(
                fetchAllOrders({
                    page: current.page,
                    limit: PAGE_LIMIT,
                    status: current.statusFilter,
                    search: current.debouncedSearch,
                })
            );
        };

        const handleOrderCancelled = (cancelledOrder) => {
            const shortId = cancelledOrder?._id ? cancelledOrder._id.slice(-6).toUpperCase() : '';
            toast.error(`⚠️ Order #${shortId} was cancelled by customer.`);
            if (cancelledOrder?._id) {
                dispatch(updateOrderLive(cancelledOrder));
            }
        };

        const handleOrderStatusUpdated = (updatedOrder) => {
            if (updatedOrder?._id) {
                dispatch(updateOrderLive(updatedOrder));
            }
        };

        socket.on('new-order-placed', handleNewOrder);
        socket.on('order-cancelled-by-customer', handleOrderCancelled);
        socket.on('order-status-updated', handleOrderStatusUpdated);

        return () => {
            socket.off('new-order-placed', handleNewOrder);
            socket.off('order-cancelled-by-customer', handleOrderCancelled);
            socket.off('order-status-updated', handleOrderStatusUpdated);
            release();
        };
    }, [dispatch, isAdmin]);

    const safeOrders = Array.isArray(allOrders) ? allOrders : [];
    const totalOrders = adminMeta?.totalOrders ?? safeOrders.length;
    const totalPages = Math.max(1, adminMeta?.totalPages || 1);
    const statusCounts = adminMeta?.statusCounts || {};
    const hasActiveFilters = statusFilter !== 'ALL' || Boolean(debouncedSearch);

    const handleTabSelect = (nextStatus) => {
        if (nextStatus === statusFilter) return;
        setStatusFilter(nextStatus);
        setPage(1);
    };

    const handleResetFilters = () => {
        setStatusFilter('ALL');
        setSearchInput('');
        setDebouncedSearch('');
        setPage(1);
    };

    const openShipmentModal = (order) => {
        if (!order) return;

        if (order.paymentMethod === 'ONLINE' && order.paymentStatus !== 'COMPLETED') {
            toast.error('Cannot ship an unpaid Online order. Wait for payment completion first.');
            return;
        }

        const existingCourier = order.shipment?.courierName || '';
        const matchedPreset = COURIER_PRESETS.find(
            (c) => c !== 'Other' && c.toLowerCase() === existingCourier.toLowerCase()
        );

        setShipmentForm({
            courierPreset: existingCourier ? matchedPreset || 'Other' : 'Delhivery',
            customCourier: existingCourier && !matchedPreset ? existingCourier : '',
            awbNumber: order.shipment?.awbNumber || '',
            trackingUrl: order.shipment?.trackingUrl || '',
            estimatedDelivery: formatDateForInput(order.shipment?.estimatedDelivery),
        });
        setShipmentModalOrder(order);
    };

    const executeStatusUpdate = async (orderId, newStatus) => {
        if (updatingId === orderId) return;
        try {
            setUpdatingId(orderId);
            await dispatch(updateOrderStatus({ id: orderId, orderStatus: newStatus })).unwrap();
            toast.success(`Order status changed to ${newStatus} ⚡`);
            dispatch(
                fetchAllOrders({
                    page,
                    limit: PAGE_LIMIT,
                    status: statusFilter,
                    search: debouncedSearch,
                })
            );
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to update status'));
        } finally {
            setUpdatingId(null);
        }
    };

    const handleStatusChange = async (order, newStatus) => {
        if (!order?._id || updatingId === order._id) return;

        // Intercept SHIPPED when no AWB is attached yet so admin can enter courier details
        if (newStatus === 'SHIPPED' && !order.shipment?.awbNumber) {
            openShipmentModal(order);
            return;
        }

        await executeStatusUpdate(order._id, newStatus);
    };

    const handleShipmentSubmit = async (e) => {
        e.preventDefault();
        if (!shipmentModalOrder || submittingShipment) return;

        const resolvedCourier =
            shipmentForm.courierPreset === 'Other'
                ? shipmentForm.customCourier.trim()
                : shipmentForm.courierPreset;

        const cleanAwb = shipmentForm.awbNumber.trim();
        const cleanUrl = shipmentForm.trackingUrl.trim();

        if (resolvedCourier.length < 2 || resolvedCourier.length > 60) {
            toast.error('Please enter a valid courier partner name (2-60 chars).');
            return;
        }

        if (!AWB_REGEX.test(cleanAwb)) {
            toast.error('AWB must be 5-50 characters (letters, numbers, hyphen, or underscore).');
            return;
        }

        if (cleanUrl && !/^https:\/\/[^\s]+$/i.test(cleanUrl)) {
            toast.error('Custom tracking URL must start with https://');
            return;
        }

        try {
            setSubmittingShipment(true);
            const payload = {
                courierName: resolvedCourier,
                awbNumber: cleanAwb,
                trackingUrl: cleanUrl || '',
                estimatedDelivery: shipmentForm.estimatedDelivery || null,
            };

            const res = await axiosInstance.patch(
                `/admin/orders/${shipmentModalOrder._id}/shipment`,
                payload
            );

            if (res.data?.data) {
                dispatch(updateOrderLive(res.data.data));
            }

            toast.success(
                res.data?.message || `Dispatched via ${resolvedCourier} (AWB: ${cleanAwb}) 🚚`
            );
            setShipmentModalOrder(null);
            dispatch(
                fetchAllOrders({
                    page,
                    limit: PAGE_LIMIT,
                    status: statusFilter,
                    search: debouncedSearch,
                })
            );
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to save shipment details.'));
        } finally {
            setSubmittingShipment(false);
        }
    };

    const openRtoModal = (order) => {
        if (!order) return;
        setRtoReasonPreset(RTO_REASON_PRESETS[0]);
        setCustomRtoReason('');
        setRestoreStockOnRto(true);
        setRtoModalOrder(order);
    };

    const handleRtoSubmit = async (e) => {
        e.preventDefault();
        if (!rtoModalOrder || submittingRto) return;

        const resolvedReason =
            rtoReasonPreset === 'Other' ? customRtoReason.trim() : rtoReasonPreset;

        if (resolvedReason.length < 3 || resolvedReason.length > 200) {
            toast.error('Please enter a valid RTO reason (3-200 characters).');
            return;
        }

        try {
            setSubmittingRto(true);
            const res = await axiosInstance.patch(
                `/admin/orders/${rtoModalOrder._id}/rto`,
                { reason: resolvedReason, restoreStock: restoreStockOnRto }
            );

            if (res.data?.data) {
                dispatch(updateOrderLive(res.data.data));
            }

            const risk = res.data?.customerRisk;
            if (risk?.autoBlockedNow) {
                toast.success(
                    `Marked RTO — Customer COD Auto-Blocked (${risk.rtoCount}/${risk.threshold} RTOs)! 🛡️`,
                    { duration: 5500 }
                );
            } else {
                toast.success(res.data?.message || 'Order marked as RTO.');
            }

            setRtoModalOrder(null);
            dispatch(
                fetchAllOrders({
                    page,
                    limit: PAGE_LIMIT,
                    status: statusFilter,
                    search: debouncedSearch,
                })
            );
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to mark order as RTO.'));
        } finally {
            setSubmittingRto(false);
        }
    };

    const handleCopyText = async (text, successMsg) => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            toast.success(successMsg);
        } catch {
            toast.error('Failed to copy to clipboard.');
        }
    };

    const handleCopyAddress = async (order) => {
        const addr = order?.shippingAddress;
        if (!addr) {
            toast.error('Shipping address not available.');
            return;
        }

        const formatted = [
            `Order: #${order._id?.slice(-6).toUpperCase()}`,
            `Name: ${addr.fullName || 'N/A'}`,
            `Phone: ${addr.phone || 'N/A'}`,
            `Address: ${addr.streetAddress || 'N/A'}`,
            `${addr.city || ''}, ${addr.state || ''} - ${addr.pincode || ''}`,
        ].join('\n');

        await handleCopyText(formatted, 'Full shipping address copied for parcel! 📦');
    };

    const handleDownloadInvoice = async (order) => {
        if (!order?._id || downloadingInvoiceId) return;
        try {
            setDownloadingInvoiceId(order._id);
            await downloadOrderInvoicePdf(order);
            toast.success('Invoice PDF downloaded! 📄');
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to download invoice PDF.'));
        } finally {
            setDownloadingInvoiceId(null);
        }
    };

    if (loading && safeOrders.length === 0 && !hasActiveFilters) {
        return (
            <div className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mt-10 animate-pulse">
                Accessing Live Order Stream...
            </div>
        );
    }

    return (
        <div>
            {/* HEADER */}
            <div className="mb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-black text-white tracking-tight">Live Orders</h2>
                    <p className="text-sm font-bold text-gray-500 uppercase tracking-widest mt-2">
                        Manage &amp; Dispatch
                    </p>
                </div>
                <span className="text-xs font-black uppercase tracking-widest text-gray-500">
                    {hasActiveFilters ? 'Matching Orders:' : 'Total Orders:'}{' '}
                    <span className="text-[#D4AF37]">{totalOrders}</span>
                </span>
            </div>

            {/* STATUS FILTER TABS + SEARCH BAR */}
            <div className="mb-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                    {ORDER_FILTER_TABS.map((tab) => {
                        const isActive = statusFilter === tab.key;
                        const count = Number(statusCounts[tab.key] || 0);

                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => handleTabSelect(tab.key)}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-[11px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                    isActive
                                        ? 'bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black border-[#FCF6BA] shadow-[0_6px_18px_rgba(212,175,55,0.28)]'
                                        : 'bg-[#0a0a0a] text-gray-400 border-white/10 hover:border-[#D4AF37]/40 hover:text-white'
                                }`}
                            >
                                <span>{tab.label}</span>
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                        isActive
                                            ? 'bg-black/20 text-black'
                                            : 'bg-white/5 text-gray-300'
                                    }`}
                                >
                                    {count}
                                </span>
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="relative flex-1">
                        <input
                            type="text"
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search by Order ID (#76F4B4), Invoice No, Phone, Customer Name, Email, or AWB..."
                            className="w-full pl-4 pr-10 py-2.5 bg-[#0a0a0a] border border-white/10 focus:border-[#D4AF37] rounded-xl text-xs sm:text-sm text-white placeholder-gray-500 outline-none transition-colors"
                        />
                        {searchInput && (
                            <button
                                type="button"
                                onClick={() => {
                                    setSearchInput('');
                                    setDebouncedSearch('');
                                    setPage(1);
                                }}
                                aria-label="Clear search"
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs font-bold cursor-pointer"
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={handleResetFilters}
                            className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-black uppercase tracking-widest text-gray-300 hover:text-white transition-colors cursor-pointer shrink-0"
                        >
                            Reset Filters
                        </button>
                    )}
                </div>
            </div>
            {adminError && (
                <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/35 flex items-center justify-between gap-4 text-xs text-red-300">
                    <span className="font-bold">⚠️ {adminError}</span>
                    <button
                        type="button"
                        onClick={() =>
                            dispatch(
                                fetchAllOrders({
                                    page,
                                    limit: PAGE_LIMIT,
                                    status: statusFilter,
                                    search: debouncedSearch,
                                })
                            )
                        }
                        className="px-3 py-1.5 rounded bg-red-500/20 hover:bg-red-500/30 text-white font-black uppercase tracking-wider cursor-pointer shrink-0"
                    >
                        Retry
                    </button>
                </div>
            )}
            {/* ORDERS TABLE */}
            <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-gray-400">
                        <thead className="text-[10px] text-gray-500 uppercase tracking-[0.2em] bg-[#050505] border-b border-white/5">
                            <tr>
                                <th className="px-6 py-5 font-black">Order ID &amp; Date</th>
                                <th className="px-6 py-5 font-black">Customer &amp; Shipping Address</th>
                                <th className="px-6 py-5 font-black">Items to Pack</th>
                                <th className="px-6 py-5 font-black">Total &amp; Payment</th>
                                <th className="px-6 py-5 font-black">Live Status &amp; AWB</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/5">
                            {loading && safeOrders.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-16 text-center text-xs font-bold uppercase tracking-widest text-[#D4AF37] animate-pulse"
                                    >
                                        Searching Orders...
                                    </td>
                                </tr>
                            ) : safeOrders.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-16 text-center text-xs font-bold uppercase tracking-widest text-gray-500 space-y-3"
                                    >
                                        <p>
                                            {hasActiveFilters
                                                ? 'No orders match your current filter or search.'
                                                : 'No orders received yet.'}
                                        </p>
                                        {hasActiveFilters && (
                                            <button
                                                type="button"
                                                onClick={handleResetFilters}
                                                className="inline-block px-4 py-2 rounded-sm bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[#FCF6BA] border border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest cursor-pointer"
                                            >
                                                Show All Orders
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ) : (
                                safeOrders.map((order) => {
                                    const addr = order.shippingAddress || {};
                                    const paymentBadge = getPaymentBadge(order.paymentStatus);
                                    const txnRef = order.transactionId || order.utrNumber;
                                    const isUpdating = updatingId === order._id;
                                    const currentStatus = order.orderStatus || 'PLACED';
                                    const allowedNext =
                                        ALLOWED_TRANSITIONS[currentStatus] || [currentStatus];
                                    const shipment = order.shipment || {};
                                    const hasAwb = Boolean(shipment.awbNumber);
                                    const canEditShipment = !['CANCELLED', 'DELIVERED', 'RTO'].includes(
                                        currentStatus
                                    );

                                    return (
                                        <tr
                                            key={order._id}
                                            className="hover:bg-white/[0.02] transition-colors align-top"
                                        >
                                            <td className="px-6 py-5 whitespace-nowrap">
                                                <p className="font-bold text-white tracking-wide font-mono">
                                                    #{order._id?.slice(-6).toUpperCase()}
                                                </p>
                                                {order.invoiceNumber && (
                                                    <p className="text-[10px] font-mono text-[#D4AF37]/85 mt-0.5">
                                                        {order.invoiceNumber}
                                                    </p>
                                                )}
                                                <p className="text-[10px] text-gray-500 uppercase mt-1">
                                                    {order.createdAt
                                                        ? new Date(order.createdAt).toLocaleDateString('en-IN', {
                                                              day: '2-digit',
                                                              month: 'short',
                                                              year: 'numeric',
                                                          })
                                                        : '—'}
                                                </p>
                                                {canDownloadOrderInvoice(order) && (
                                                    <button
                                                        type="button"
                                                        disabled={downloadingInvoiceId === order._id}
                                                        onClick={() => handleDownloadInvoice(order)}
                                                        className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-[#D4AF37]/10 hover:bg-[#D4AF37]/25 text-[#FCF6BA] border border-[#D4AF37]/35 text-[9px] font-black uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-45"
                                                    >
                                                        {downloadingInvoiceId === order._id ? 'Generating...' : '📄 Invoice PDF'}
                                                    </button>
                                                )}
                                            </td>

                                            <td className="px-6 py-5 min-w-[260px] max-w-[340px]">
                                                <div className="flex items-center justify-between gap-2">
                                                    <p className="font-bold text-white">
                                                        {addr.fullName || 'N/A'}
                                                    </p>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyAddress(order)}
                                                        className="text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded bg-white/5 hover:bg-[#D4AF37]/20 text-gray-300 hover:text-[#D4AF37] border border-white/10 hover:border-[#D4AF37]/40 transition-colors cursor-pointer flex-shrink-0"
                                                    >
                                                        Copy
                                                    </button>
                                                </div>

                                                {addr.phone && (
                                                    <p className="text-[11px] font-bold text-[#D4AF37] mt-1 font-mono">
                                                        📞 {addr.phone}
                                                    </p>
                                                )}

                                                {addr.streetAddress && (
                                                    <p className="text-xs text-gray-300 mt-1.5 leading-relaxed break-words">
                                                        {addr.streetAddress}
                                                    </p>
                                                )}

                                                <p className="text-[11px] text-gray-400 font-semibold mt-1">
                                                    {[addr.city, addr.state].filter(Boolean).join(', ')}
                                                    {addr.pincode ? (
                                                        <span className="text-white font-mono"> — {addr.pincode}</span>
                                                    ) : (
                                                        ''
                                                    )}
                                                </p>
                                            </td>

                                            <td className="px-6 py-5 min-w-[210px] max-w-[280px]">
                                                <span className="inline-block px-2.5 py-0.5 bg-white/5 rounded-sm font-bold text-white text-[11px] border border-white/10 mb-2">
                                                    {order.orderItems?.length || 0}{' '}
                                                    {order.orderItems?.length === 1 ? 'Item' : 'Items'}
                                                </span>

                                                <div className="space-y-1.5">
                                                    {order.orderItems?.map((item, idx) => (
                                                        <div
                                                            key={item._id || idx}
                                                            className="text-[11px] leading-snug border-l-2 border-[#D4AF37]/40 pl-2"
                                                        >
                                                            <p className="text-gray-200 font-semibold line-clamp-1">
                                                                {item.quantity}x {item.name}
                                                            </p>
                                                            <p className="text-[10px] text-gray-500">
                                                                {item.selectedSize || 'Standard'} •{' '}
                                                                {item.selectedColor || 'Default'}
                                                                {Array.isArray(item.selectedAddons) &&
                                                                item.selectedAddons.length > 0
                                                                    ? ` • +${item.selectedAddons.join(', ')}`
                                                                    : ''}
                                                            </p>
                                                        </div>
                                                    ))}
                                                </div>
                                            </td>

                                            <td className="px-6 py-5 whitespace-nowrap">
                                                <p className="font-bold text-[#D4AF37] text-lg tracking-tight">
                                                    ₹{Number(order.finalTotal || 0).toLocaleString('en-IN')}
                                                </p>
                                                <div className="flex items-center gap-1.5 mt-1.5">
                                                    <span className="text-[9px] font-black px-1.5 py-0.5 bg-white/5 text-gray-400 rounded border border-white/10">
                                                        {order.paymentMethod || 'COD'}
                                                    </span>
                                                    <span
                                                        className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded border ${paymentBadge.className}`}
                                                    >
                                                        {paymentBadge.label}
                                                    </span>
                                                </div>
                                                {txnRef && (
                                                    <p className="text-[10px] text-gray-500 font-mono mt-1.5">
                                                        TXN: {txnRef}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="px-6 py-5 min-w-[210px]">
                                                <select
                                                    disabled={isUpdating || allowedNext.length <= 1}
                                                    value={currentStatus}
                                                    onChange={(e) =>
                                                        handleStatusChange(order, e.target.value)
                                                    }
                                                    className={`w-full outline-none px-3.5 py-2 rounded-sm text-[11px] font-black uppercase tracking-wider cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed ${getStatusSelectStyle(
                                                        currentStatus
                                                    )}`}
                                                >
                                                    {['PLACED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RTO'].map(
                                                        (st) => (
                                                            <option
                                                                key={st}
                                                                value={st}
                                                                disabled={!allowedNext.includes(st)}
                                                                className="bg-[#050505] text-white"
                                                            >
                                                                {st}
                                                            </option>
                                                        )
                                                    )}
                                                </select>

                                                {/* AWB & COURIER TRACKING BOX */}
                                                {hasAwb ? (
                                                    <div className="mt-2.5 p-2.5 rounded-lg bg-[#050505] border border-blue-500/25 space-y-1.5">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-[10px] font-black uppercase tracking-wider text-blue-300 truncate">
                                                                🚚 {shipment.courierName}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleCopyText(
                                                                        shipment.awbNumber,
                                                                        'AWB number copied! 📋'
                                                                    )
                                                                }
                                                                className="text-[9px] font-black uppercase tracking-widest text-gray-400 hover:text-[#D4AF37] cursor-pointer"
                                                            >
                                                                Copy AWB
                                                            </button>
                                                        </div>

                                                        <p className="text-[11px] font-mono text-white truncate">
                                                            {shipment.awbNumber}
                                                        </p>

                                                        <div className="flex items-center gap-3 pt-0.5">
                                                            {shipment.trackingUrl && (
                                                                <a
                                                                    href={shipment.trackingUrl}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="text-[10px] font-black uppercase tracking-wider text-[#D4AF37] hover:text-[#FCF6BA] underline"
                                                                >
                                                                    Track ↗
                                                                </a>
                                                            )}
                                                            {canEditShipment && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openShipmentModal(order)}
                                                                    className="text-[10px] font-bold uppercase tracking-wider text-gray-400 hover:text-white cursor-pointer"
                                                                >
                                                                    Edit AWB
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                ) : (
                                                    canEditShipment && (
                                                        <button
                                                            type="button"
                                                            onClick={() => openShipmentModal(order)}
                                                            className="mt-2.5 w-full py-1.5 px-2.5 rounded-sm bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer"
                                                        >
                                                            📦 Add AWB &amp; Dispatch
                                                        </button>
                                                    )
                                                )}

                                                {/* MARK RTO BUTTON (Only SHIPPED COD Orders) */}
                                                {order.paymentMethod === 'COD' &&
                                                    currentStatus === 'SHIPPED' && (
                                                        <button
                                                            type="button"
                                                            disabled={isUpdating}
                                                            onClick={() => openRtoModal(order)}
                                                            className="mt-2 w-full py-1.5 px-2.5 rounded-sm bg-orange-500/10 hover:bg-orange-500/20 text-orange-300 border border-orange-500/35 text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-45"
                                                        >
                                                            ↩ Mark RTO (Refused)
                                                        </button>
                                                    )}

                                                {/* RTO RECORD BADGE */}
                                                {currentStatus === 'RTO' && (
                                                    <div className="mt-2.5 p-2.5 rounded-lg bg-orange-500/10 border border-orange-500/30 space-y-1">
                                                        <p className="text-[10px] font-black uppercase tracking-wider text-orange-300">
                                                            ↩ COD Refused / RTO
                                                        </p>
                                                        {order.rtoReason && (
                                                            <p className="text-[11px] text-gray-300 leading-snug break-words">
                                                                {order.rtoReason}
                                                            </p>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* PAGINATION FOOTER */}
                {totalPages > 1 && (
                    <div className="px-6 py-4 border-t border-white/5 bg-[#070707] flex items-center justify-between text-xs">
                        <span className="text-gray-400 font-bold">
                            Page <span className="text-white">{page}</span> of{' '}
                            <span className="text-white">{totalPages}</span> ({totalOrders} orders)
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={page <= 1 || loading}
                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                className="px-3.5 py-1.5 rounded-sm border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] disabled:opacity-35 cursor-pointer font-bold uppercase tracking-wider text-[10px]"
                            >
                                ← Prev
                            </button>
                            <button
                                type="button"
                                disabled={page >= totalPages || loading}
                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                className="px-3.5 py-1.5 rounded-sm border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] disabled:opacity-35 cursor-pointer font-bold uppercase tracking-wider text-[10px]"
                            >
                                Next →
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* AWB & COURIER DISPATCH MODAL */}
            {shipmentModalOrder && (
                <div
                    onClick={() => !submittingShipment && setShipmentModalOrder(null)}
                    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-gradient-to-b from-[#111111] to-[#080808] border border-[#D4AF37]/40 rounded-2xl p-6 sm:p-7 shadow-[0_25px_70px_rgba(0,0,0,0.95)] text-gray-200"
                    >
                        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4 mb-5">
                            <div>
                                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-[#D4AF37]">
                                    Insured Dispatch Vault
                                </p>
                                <h3 className="text-xl font-black text-white mt-1">
                                    Dispatch Order #{shipmentModalOrder._id?.slice(-6).toUpperCase()}
                                </h3>
                                <p className="text-xs text-gray-400 mt-0.5">
                                    {shipmentModalOrder.shippingAddress?.fullName} •{' '}
                                    {shipmentModalOrder.shippingAddress?.city} (
                                    {shipmentModalOrder.shippingAddress?.pincode})
                                </p>
                            </div>
                            <button
                                type="button"
                                disabled={submittingShipment}
                                onClick={() => setShipmentModalOrder(null)}
                                className="text-gray-400 hover:text-white text-lg font-bold px-2 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleShipmentSubmit} className="space-y-4">
                            <div>
                                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                    Courier Partner
                                </label>
                                <select
                                    value={shipmentForm.courierPreset}
                                    onChange={(e) =>
                                        setShipmentForm((prev) => ({
                                            ...prev,
                                            courierPreset: e.target.value,
                                        }))
                                    }
                                    className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-[#D4AF37] outline-none"
                                >
                                    {COURIER_PRESETS.map((courier) => (
                                        <option key={courier} value={courier} className="bg-[#050505]">
                                            {courier}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {shipmentForm.courierPreset === 'Other' && (
                                <div>
                                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                        Custom Courier Name
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={60}
                                        required
                                        value={shipmentForm.customCourier}
                                        onChange={(e) =>
                                            setShipmentForm((prev) => ({
                                                ...prev,
                                                customCourier: e.target.value,
                                            }))
                                        }
                                        placeholder="e.g., Shree Maruti Courier"
                                        className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-[#D4AF37] outline-none"
                                    />
                                </div>
                            )}

                            <div>
                                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                    AWB / Tracking Number
                                </label>
                                <input
                                    type="text"
                                    maxLength={50}
                                    required
                                    value={shipmentForm.awbNumber}
                                    onChange={(e) =>
                                        setShipmentForm((prev) => ({
                                            ...prev,
                                            awbNumber: e.target.value,
                                        }))
                                    }
                                    placeholder="e.g., 149082736451"
                                    className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm font-mono text-white focus:border-[#D4AF37] outline-none"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                        Estimated Delivery (Optional)
                                    </label>
                                    <input
                                        type="date"
                                        value={shipmentForm.estimatedDelivery}
                                        onChange={(e) =>
                                            setShipmentForm((prev) => ({
                                                ...prev,
                                                estimatedDelivery: e.target.value,
                                            }))
                                        }
                                        className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-[#D4AF37] outline-none"
                                    />
                                </div>

                                <div>
                                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                        Custom URL (Optional)
                                    </label>
                                    <input
                                        type="url"
                                        maxLength={500}
                                        value={shipmentForm.trackingUrl}
                                        onChange={(e) =>
                                            setShipmentForm((prev) => ({
                                                ...prev,
                                                trackingUrl: e.target.value,
                                            }))
                                        }
                                        placeholder="Auto-generated if blank"
                                        className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-[#D4AF37] outline-none"
                                    />
                                </div>
                            </div>

                            <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/10">
                                {shipmentModalOrder.orderStatus !== 'SHIPPED' ? (
                                    <button
                                        type="button"
                                        disabled={submittingShipment}
                                        onClick={async () => {
                                            const orderId = shipmentModalOrder._id;
                                            setShipmentModalOrder(null);
                                            await executeStatusUpdate(orderId, 'SHIPPED');
                                        }}
                                        className="text-[10px] font-bold uppercase tracking-wider text-gray-400 hover:text-white underline cursor-pointer"
                                    >
                                        Skip AWB &amp; Mark Shipped
                                    </button>
                                ) : (
                                    <span />
                                )}

                                <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                                    <button
                                        type="button"
                                        disabled={submittingShipment}
                                        onClick={() => setShipmentModalOrder(null)}
                                        className="px-4 py-2.5 rounded-sm border border-white/15 text-xs font-bold uppercase tracking-wider text-gray-300 hover:text-white cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={submittingShipment}
                                        className="px-5 py-2.5 rounded-sm bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest shadow-[0_8px_25px_rgba(212,175,55,0.35)] hover:opacity-95 disabled:opacity-50 cursor-pointer"
                                    >
                                        {submittingShipment
                                            ? 'Dispatching...'
                                            : 'Save AWB & Notify Customer'}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* MARK RTO CONFIRMATION MODAL */}
            {rtoModalOrder && (
                <div
                    onClick={() => !submittingRto && setRtoModalOrder(null)}
                    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md bg-gradient-to-b from-[#111111] to-[#080808] border border-orange-500/40 rounded-2xl p-6 shadow-[0_25px_70px_rgba(0,0,0,0.95)] text-gray-200"
                    >
                        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4 mb-5">
                            <div>
                                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-orange-400">
                                    COD Risk Guard Action
                                </p>
                                <h3 className="text-xl font-black text-white mt-1">
                                    Mark Order #{rtoModalOrder._id?.slice(-6).toUpperCase()} as RTO
                                </h3>
                                <p className="text-xs text-gray-400 mt-0.5">
                                    {rtoModalOrder.shippingAddress?.fullName} • ₹
                                    {Number(rtoModalOrder.finalTotal || 0).toLocaleString('en-IN')}{' '}
                                    COD
                                </p>
                            </div>
                            <button
                                type="button"
                                disabled={submittingRto}
                                onClick={() => setRtoModalOrder(null)}
                                className="text-gray-400 hover:text-white text-lg font-bold px-2 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleRtoSubmit} className="space-y-4">
                            <div className="p-3 rounded-lg bg-orange-500/10 border border-orange-500/25 text-xs text-orange-200 leading-relaxed">
                                Marking RTO increments this customer&apos;s RTO count. Once they hit
                                your COD Settings threshold, COD will be{' '}
                                <span className="font-black text-white">auto-blocked</span> for
                                their account.
                            </div>

                            <div>
                                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                    RTO Reason
                                </label>
                                <select
                                    value={rtoReasonPreset}
                                    onChange={(e) => setRtoReasonPreset(e.target.value)}
                                    className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-orange-400 outline-none"
                                >
                                    {RTO_REASON_PRESETS.map((reason) => (
                                        <option key={reason} value={reason} className="bg-[#050505]">
                                            {reason}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {rtoReasonPreset === 'Other' && (
                                <div>
                                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block mb-1.5">
                                        Custom Reason
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={200}
                                        required
                                        value={customRtoReason}
                                        onChange={(e) => setCustomRtoReason(e.target.value)}
                                        placeholder="Describe courier return remark"
                                        className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-orange-400 outline-none"
                                    />
                                </div>
                            )}

                            <label className="flex items-center gap-2.5 p-3 rounded-lg bg-[#050505] border border-white/10 text-xs text-gray-300 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={restoreStockOnRto}
                                    onChange={(e) => setRestoreStockOnRto(e.target.checked)}
                                    className="accent-orange-400 cursor-pointer"
                                />
                                <span>
                                    Restore item quantity back to product stock{' '}
                                    <span className="text-gray-500">(uncheck if returned damaged)</span>
                                </span>
                            </label>

                            <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-white/10">
                                <button
                                    type="button"
                                    disabled={submittingRto}
                                    onClick={() => setRtoModalOrder(null)}
                                    className="px-4 py-2.5 rounded-sm border border-white/15 text-xs font-bold uppercase tracking-wider text-gray-300 hover:text-white cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={submittingRto}
                                    className="px-5 py-2.5 rounded-sm bg-orange-500 hover:bg-orange-400 text-black text-xs font-black uppercase tracking-widest disabled:opacity-50 cursor-pointer"
                                >
                                    {submittingRto ? 'Updating...' : 'Confirm Mark RTO'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminOrders;