import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchMyOrders, updateOrderLive } from '../features/order/orderSlice';
import {
    fetchMyCustomRequests,
    createCustomArtPaymentOrder,
    verifyCustomArtPayment,
    updateCustomArtLive
} from '../features/customArt/customArtSlice';
import { Link, useNavigate } from 'react-router-dom';
import axiosInstance from '../services/axiosInstance';
import WalletPinModal from '../components/wallet/WalletPinModal';
import toast from 'react-hot-toast';
import { createAuthenticatedSocket } from '../utils/socket';
import { loadRazorpayScript } from '../utils/loadRazorpay';
import { canDownloadOrderInvoice, downloadOrderInvoicePdf } from '../utils/downloadInvoice';

// STANDARD ORDER LIVE STEPS
const STANDARD_STEPS = [
    { key: 'PLACED', label: 'Placed', icon: '✓' },
    { key: 'PROCESSING', label: 'Crafting', icon: '🎨' },
    { key: 'SHIPPED', label: 'Shipped', icon: '🚚' },
    { key: 'DELIVERED', label: 'Delivered', icon: '✨' }
];

// BESPOKE PROGRESS STEPS (100% Prepaid Flow)
const BESPOKE_STEPS = [
    { key: 'PAID', label: 'Full Paid', icon: '💳' },
    { key: 'IN_MAKING', label: 'In Making', icon: '🎨' },
    { key: 'SHIPPED', label: 'Shipped', icon: '🚚' },
    { key: 'DELIVERED', label: 'Delivered', icon: '✨' }
];

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

// Defense-in-depth XSS guard for external courier links
const isSafeHttpsUrl = (url = '') => {
    try {
        const parsed = new URL(String(url).trim());
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

const formatShortDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const getOrderStatusBadge = (status) => {
    switch (status) {
        case 'DELIVERED':
            return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.15)]';
        case 'SHIPPED':
            return 'bg-sky-500/15 text-sky-400 border-sky-500/40 shadow-[0_0_15px_rgba(14,165,233,0.15)]';
        case 'CANCELLED':
            return 'bg-red-500/15 text-red-400 border-red-500/40';
        case 'RTO':
            return 'bg-orange-500/15 text-orange-300 border-orange-500/40';    
        default:
            return 'bg-[#0a0a0a] text-[#FCF6BA] border-[#D4AF37]/40 shadow-[0_0_20px_rgba(212,175,55,0.18)]';
    }
};

const getBespokeStatusBadge = (status) => {
    switch (status) {
        case 'PENDING':
        case 'REVIEWING':
            return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
        case 'PAID':
        case 'ADVANCE_PAID':
        case 'DELIVERED':
            return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40';
        case 'REJECTED':
        case 'CANCELLED':
            return 'bg-red-500/15 text-red-400 border-red-500/40';
        default:
            return 'bg-[#D4AF37]/15 text-[#FCF6BA] border-[#D4AF37]/40 shadow-[0_0_15px_rgba(212,175,55,0.15)]';
    }
};

const MyOrders = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();

    const [activeTab, setActiveTab] = useState('STANDARD');

    // ORDER CANCEL MODAL STATES
    const [orderToCancel, setOrderToCancel] = useState(null);
    const [cancellingOrderId, setCancellingOrderId] = useState(null);

    // invoice PDF
    const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);

    // BESPOKE CHECKOUT MODAL STATES (Razorpay + LuxeResin Pay)
    const [selectedRequest, setSelectedRequest] = useState(null);
    const [bespokePaymentMethod, setBespokePaymentMethod] = useState('LUXERESIN_PAY');
    const [processingPayment, setProcessingPayment] = useState(false);

    // LUXERESIN PAY WALLET STATES
    const [wallet, setWallet] = useState(null);
    const [walletLoading, setWalletLoading] = useState(true);
    const [pinModalOpen, setPinModalOpen] = useState(false);
    const [pinModalMode, setPinModalMode] = useState('PAY');

    const { user } = useSelector((state) => state.auth);
    const { myOrders = [], loading: ordersLoading, error: ordersError } = useSelector((state) => state.order);
    const { myRequests = [], loading: requestsLoading, error: requestsError } = useSelector((state) => state.customArt);

    const userData = user?.user || user?.data || user;
    const currentUserId = userData?._id || userData?.id || null;
    const savedAddress = userData?.address || {};

    const [shippingAddress, setShippingAddress] = useState({
        fullName: savedAddress.fullName || userData?.full_name || '',
        phone: savedAddress.phone || '',
        address: savedAddress.streetAddress || '',
        city: savedAddress.city || '',
        pincode: savedAddress.pincode || ''
    });

    const refreshWallet = async () => {
        try {
            const res = await axiosInstance.get('/wallet');
            setWallet(res.data?.data || null);
        } catch {
            setWallet(null);
        } finally {
            setWalletLoading(false);
        }
    };

    const handleCopyAwb = async (awbNumber) => {
        if (!awbNumber) return;
        try {
            await navigator.clipboard.writeText(awbNumber);
            toast.success('Tracking number copied! 📋');
        } catch {
            toast.error('Unable to copy tracking number.');
        }
    };

    // 1. INITIAL DATA FETCH (Orders, Bespoke & Live Wallet)
    useEffect(() => {
        dispatch(fetchMyOrders());
        dispatch(fetchMyCustomRequests());
    }, [dispatch]);

    useEffect(() => {
        let isMounted = true;
        const loadWallet = async () => {
            try {
                const res = await axiosInstance.get('/wallet');
                if (isMounted) setWallet(res.data?.data || null);
            } catch {
                if (isMounted) setWallet(null);
            } finally {
                if (isMounted) setWalletLoading(false);
            }
        };
        loadWallet();
        return () => {
            isMounted = false;
        };
    }, []);

    // 2. AUTHENTICATED PRIVATE SOCKET.IO (Standard + Bespoke + Live Wallet Sync)
    useEffect(() => {
        const socket = createAuthenticatedSocket();

        socket.on('order-status-updated', (updatedOrder) => {
            if (!updatedOrder?._id) return;

            const orderUserId =
                typeof updatedOrder.user === 'object'
                    ? updatedOrder.user?._id
                    : updatedOrder.user;

            if (currentUserId && orderUserId && String(orderUserId) !== String(currentUserId)) {
                return;
            }

            dispatch(updateOrderLive(updatedOrder));
        });

        socket.on('custom-art-updated', (updatedReq) => {
            if (!updatedReq?._id) return;

            const reqUserId =
                typeof updatedReq.user === 'object'
                    ? updatedReq.user?._id
                    : updatedReq.user;

            if (currentUserId && reqUserId && String(reqUserId) !== String(currentUserId)) {
                return;
            }

            dispatch(updateCustomArtLive(updatedReq));
        });

        socket.on('wallet-balance-updated', (payload) => {
            if (payload?.wallet) {
                setWallet((prev) => ({ ...(prev || {}), ...payload.wallet }));
            }
        });

        return () => {
            socket.disconnect();
        };
    }, [dispatch, currentUserId]);

    // CUSTOMER ORDER CANCEL HANDLER (Instant Wallet Refund Ready)
    const handleConfirmCancelOrder = async () => {
        if (!orderToCancel || cancellingOrderId) return;

        try {
            setCancellingOrderId(orderToCancel._id);
            const { data } = await axiosInstance.put(`/order/cancel/${orderToCancel._id}`);
            const updatedOrder = data?.data;

            if (updatedOrder) {
                dispatch(updateOrderLive(updatedOrder));
            }

            if (Number(data?.refundedAmountInRupees) > 0) {
                refreshWallet();
            }

            toast.success(
                data?.message || `Order #${orderToCancel._id.slice(-8).toUpperCase()} cancelled successfully.`,
                { id: `order-${orderToCancel._id}-CANCELLED` }
            );
            setOrderToCancel(null);
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to cancel order.'));
        } finally {
            setCancellingOrderId(null);
        }
    };

    // PDF Download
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

    const handleOpenPaymentModal = (req) => {
        setSelectedRequest(req);
        refreshWallet();
    };

    const getValidatedBespokeAddress = () => {
        const cleanAddress = {
            fullName: shippingAddress.fullName.trim(),
            phone: shippingAddress.phone.trim(),
            address: shippingAddress.address.trim(),
            city: shippingAddress.city.trim(),
            pincode: shippingAddress.pincode.trim()
        };

        if (!cleanAddress.fullName || !cleanAddress.address || !cleanAddress.city) {
            toast.error('Please fill complete delivery address!');
            return null;
        }
        if (!/^[0-9]{10}$/.test(cleanAddress.phone)) {
            toast.error('Phone number must be exactly 10 digits!');
            return null;
        }
        if (!/^[0-9]{6}$/.test(cleanAddress.pincode)) {
            toast.error('Pincode must be exactly 6 digits!');
            return null;
        }
        return cleanAddress;
    };

    // BESPOKE LUXERESIN PAY 6-DIGIT PIN AUTHORIZATION
    const handleBespokeWalletConfirm = async (walletPin) => {
        if (!selectedRequest) return;
        const cleanAddress = getValidatedBespokeAddress();
        if (!cleanAddress) return;

        try {
            setProcessingPayment(true);
            const res = await axiosInstance.post(`/custom-art/${selectedRequest._id}/pay-wallet`, {
                walletPin,
                shippingAddress: cleanAddress
            });

            if (res.data?.data) {
                dispatch(updateCustomArtLive(res.data.data));
            }
            refreshWallet();
            setPinModalOpen(false);
            setSelectedRequest(null);
            toast.success(
                res.data?.message || 'Full Payment Verified via LuxeResin Pay! 🎉'
            );
        } catch (error) {
            toast.error(getErrorMessage(error, 'LuxeResin Pay payment failed.'));
        } finally {
            setProcessingPayment(false);
        }
    };

    // 100% FULL PREPAID BESPOKE PAYMENT SUBMIT (LuxeResin Pay OR Razorpay)
    const handleBespokeCheckoutSubmit = async (e) => {
        e.preventDefault();
        if (processingPayment || !selectedRequest) return;

        const cleanAddress = getValidatedBespokeAddress();
        if (!cleanAddress) return;

        // BRANCH 1: LUXERESIN PAY (1-TAP PIN)
        if (bespokePaymentMethod === 'LUXERESIN_PAY') {
            const payable = Number(selectedRequest.estimatedPrice) || 0;
            const balance = Number(wallet?.balanceInRupees || 0);

            if (walletLoading || !wallet) {
                return toast.error('Loading LuxeResin Pay vault... please wait a moment.');
            }
            if (wallet.isFrozen) {
                return toast.error('Your LuxeResin Pay wallet is frozen. Please use Razorpay.');
            }
            if (balance < payable) {
                return toast.error('Insufficient LuxeResin Pay balance. Please add money first.');
            }

            if (!wallet.pinSet) {
                setPinModalMode('SETUP');
                setPinModalOpen(true);
                return;
            }

            setPinModalMode('PAY');
            setPinModalOpen(true);
            return;
        }

        // BRANCH 2: EXISTING RAZORPAY FLOW (100% UNTOUCHED)
        try {
            setProcessingPayment(true);

            const sdkLoaded = await loadRazorpayScript();
            if (!sdkLoaded) {
                toast.error('Razorpay SDK failed to load. Please check your internet connection.');
                setProcessingPayment(false);
                return;
            }

            const orderPayload = await dispatch(
                createCustomArtPaymentOrder({
                    id: selectedRequest._id,
                    shippingAddress: cleanAddress
                })
            ).unwrap();

            const razorpayOrder = orderPayload?.razorpayOrder;
            const razorpayKey = orderPayload?.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID;

            if (!razorpayOrder?.id || !razorpayKey) {
                throw new Error('Payment gateway initialization failed.');
            }

            const options = {
                key: razorpayKey,
                amount: razorpayOrder.amount,
                currency: razorpayOrder.currency || 'INR',
                name: 'LuxeResin Art',
                description: `Bespoke: ${selectedRequest.theme} (${selectedRequest.shape})`,
                order_id: razorpayOrder.id,
                prefill: {
                    name: cleanAddress.fullName,
                    email: userData?.email || '',
                    contact: cleanAddress.phone
                },
                notes: {
                    customArtId: selectedRequest._id
                },
                theme: {
                    color: '#D4AF37'
                },
                handler: async (response) => {
                    try {
                        await dispatch(
                            verifyCustomArtPayment({
                                id: selectedRequest._id,
                                verificationData: {
                                    razorpay_order_id: response.razorpay_order_id,
                                    razorpay_payment_id: response.razorpay_payment_id,
                                    razorpay_signature: response.razorpay_signature
                                }
                            })
                        ).unwrap();

                        toast.success('Full Payment Verified! 🎉 Your bespoke masterpiece is confirmed.');
                        setSelectedRequest(null);
                    } catch (verifyErr) {
                        toast.error(getErrorMessage(verifyErr, 'Payment verification failed. Contact support.'));
                    } finally {
                        setProcessingPayment(false);
                    }
                },
                modal: {
                    ondismiss: () => {
                        setProcessingPayment(false);
                        toast('Payment cancelled. You can retry anytime.', { icon: 'ℹ️' });
                    }
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', (failureResp) => {
                setProcessingPayment(false);
                toast.error(failureResp?.error?.description || 'Payment failed. Please try again.');
            });
            rzp.open();
        } catch (error) {
            setProcessingPayment(false);
            toast.error(getErrorMessage(error, 'Could not start Razorpay checkout.'));
        }
    };

    const getStepIndex = (status) => {
        if (status === 'ADVANCE_PAID') return 0; // Legacy compatibility
        return BESPOKE_STEPS.findIndex((s) => s.key === status);
    };

    const getStandardStepIndex = (status) =>
        STANDARD_STEPS.findIndex((s) => s.key === status);

    const safeOrders = Array.isArray(myOrders) ? myOrders : [];
    const safeRequests = Array.isArray(myRequests) ? myRequests : [];

    const isInitialLoading =
        (ordersLoading && safeOrders.length === 0) &&
        (requestsLoading && safeRequests.length === 0);

    if (isInitialLoading) {
        return (
            <div className="min-h-screen bg-[#050505] flex justify-center items-center font-black text-[#D4AF37] uppercase tracking-[0.25em] text-sm animate-pulse">
                Unlocking Your Vault Collection...
            </div>
        );
    }

    const fullPayableAmount = selectedRequest ? Number(selectedRequest.estimatedPrice) || 0 : 0;
    const walletBalance = Number(wallet?.balanceInRupees || 0);
    const hasSufficientWalletBalance = walletBalance >= fullPayableAmount;

    return (
        <div className="bg-[#050505] min-h-screen py-12 md:py-20 text-gray-300 relative overflow-x-clip">
            <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[720px] h-[300px] bg-[#D4AF37]/8 blur-[120px] rounded-full" />

            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                {/* HEADER & 3D TABS */}
                <div className="flex flex-col md:flex-row items-start md:items-end justify-between mb-12 border-b border-white/10 pb-8 gap-6">
                    <div>
                        <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em] mb-2">
                            Private Ledger &amp; Live Tracking
                        </p>
                        <h1 className="text-4xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight drop-shadow-[0_6px_20px_rgba(212,175,55,0.22)]">
                            Your Vault
                        </h1>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-[0.2em] mt-2">
                            Manage Standard Orders &amp; Bespoke Commissions
                        </p>
                    </div>

                    <div className="flex w-full md:w-auto bg-[#0c0c0c] p-1.5 rounded-xl border border-white/10 shadow-[inset_0_2px_6px_rgba(0,0,0,0.85)]">
                        <button
                            type="button"
                            onClick={() => setActiveTab('STANDARD')}
                            className={`flex-1 md:flex-none px-5 py-3 text-[11px] font-black tracking-[0.18em] uppercase transition-all rounded-lg cursor-pointer ${
                                activeTab === 'STANDARD'
                                    ? 'bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black shadow-[0_6px_20px_rgba(212,175,55,0.3)]'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            Standard ({safeOrders.length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('BESPOKE')}
                            className={`flex-1 md:flex-none px-5 py-3 text-[11px] font-black tracking-[0.18em] uppercase transition-all rounded-lg cursor-pointer ${
                                activeTab === 'BESPOKE'
                                    ? 'bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black shadow-[0_6px_20px_rgba(212,175,55,0.3)]'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            Bespoke ({safeRequests.length})
                        </button>
                    </div>
                </div>

                {/* ==================== TAB 1: STANDARD ORDERS ==================== */}
                {activeTab === 'STANDARD' && (
                    <div className="space-y-8 animate-[fadeIn_0.4s_ease-out]">
                        {ordersError && (
                            <div className="p-6 text-center bg-red-500/10 border border-red-500/30 rounded-2xl text-red-400 text-xs font-black uppercase tracking-widest">
                                {ordersError}
                            </div>
                        )}

                        {ordersLoading && safeOrders.length === 0 ? (
                            <div className="py-20 text-center text-[#D4AF37] font-black uppercase tracking-widest text-xs animate-pulse">
                                Loading Standard Orders...
                            </div>
                        ) : safeOrders.length === 0 ? (
                            <div className="py-20 px-6 text-center bg-gradient-to-b from-[#0e0e0e] to-[#080808] rounded-2xl border border-white/10 shadow-2xl">
                                <div className="w-20 h-20 mx-auto bg-[#050505] border border-[#D4AF37]/20 rounded-full flex items-center justify-center mb-5 shadow-[0_0_25px_rgba(212,175,55,0.12)]">
                                    <span className="text-3xl">📦</span>
                                </div>
                                <h3 className="text-xl font-black text-white mb-2">No Standard Orders Yet</h3>
                                <p className="text-gray-500 font-bold uppercase tracking-widest text-[11px] mb-8">
                                    Acquire your first handcrafted resin artifact.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => navigate('/products')}
                                    className="px-7 py-3.5 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black tracking-[0.2em] uppercase rounded-sm hover:scale-105 transition-transform shadow-[0_0_25px_rgba(212,175,55,0.3)] cursor-pointer"
                                >
                                    Shop Collection
                                </button>
                            </div>
                        ) : (
                            safeOrders.map((order) => {
                                const status = order.orderStatus || 'PLACED';
                                const isActiveGoldStatus = status === 'PLACED' || status === 'PROCESSING';
                                const canCancel = status === 'PLACED' || status === 'PROCESSING';
                                const isPaid = order.paymentStatus === 'COMPLETED';
                                const isRefundedToWallet = order.refundStatus === 'REFUNDED_TO_WALLET';
                                const txnRef = order.utrNumber || order.transactionId;
                                const standardStepIdx = getStandardStepIndex(status);
                                const shipment = order.shipment || {};
                                const hasShipment = Boolean(shipment.awbNumber) && !['CANCELLED', 'RTO'].includes(status);
                                const safeTrackingUrl = isSafeHttpsUrl(shipment.trackingUrl)
                                    ? shipment.trackingUrl
                                    : '';

                                return (
                                    <div
                                        key={order._id}
                                        className="bg-gradient-to-b from-[#0e0e0e] to-[#080808] p-6 sm:p-8 md:p-10 rounded-2xl border border-white/10 border-t-white/20 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.95),0_0_30px_rgba(212,175,55,0.05)] hover:border-[#D4AF37]/35 transition-all duration-300"
                                    >
                                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-white/10 pb-6 mb-7 gap-4">
                                            <div>
                                                <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.25em] mb-1.5">
                                                    Order Reference
                                                </p>
                                                <div className="flex flex-wrap items-center gap-3">
                                                    <p className="text-lg font-black text-white tracking-wider font-mono">
                                                        #{order._id?.slice(-8).toUpperCase()}
                                                    </p>
                                                    {order.invoiceNumber && (
                                                        <span className="px-2.5 py-1 text-[9px] font-mono font-bold uppercase tracking-wider rounded-sm bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#FCF6BA]">
                                                            {order.invoiceNumber}
                                                        </span>
                                                    )}
                                                    <span className="px-2.5 py-1 text-[9px] font-black uppercase tracking-widest rounded-sm bg-white/5 border border-white/10 text-gray-300">
                                                        {order.paymentMethod || 'COD'} • {order.paymentStatus || 'PENDING'}
                                                    </span>
                                                    {isRefundedToWallet && (
                                                        <Link
                                                            to="/luxeresin-pay"
                                                            className="px-2.5 py-1 text-[9px] font-black uppercase tracking-widest rounded-sm bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 transition-colors"
                                                        >
                                                            ⚡ Refunded to LuxeResin Pay
                                                        </Link>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="text-left sm:text-right">
                                                <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.25em] mb-1.5">
                                                    Live Status
                                                </p>
                                                <span
                                                    className={`inline-flex items-center px-4 py-2 text-[11px] font-black uppercase tracking-[0.2em] rounded-sm border transition-all ${getOrderStatusBadge(
                                                        status
                                                    )}`}
                                                >
                                                    {isActiveGoldStatus && (
                                                        <span className="w-2 h-2 rounded-full bg-[#E5C158] mr-2.5 animate-pulse shadow-[0_0_10px_#E5C158]" />
                                                    )}
                                                    {/* {status} */}
                                                    {status === 'RTO' ? 'Returned (RTO)' : status}
                                                </span>
                                            </div>
                                        </div>

                                        {/* LIVE ORDER PROGRESS STEPPER (Hidden on CANCELLED) */}
                                        {standardStepIdx !== -1 && (
                                            <div className="mb-7 bg-[#050505] px-4 sm:px-7 py-5 rounded-xl border border-white/10">
                                                <div className="relative px-2 sm:px-6">
                                                    <div className="absolute top-4 left-6 right-6 sm:left-10 sm:right-10 h-0.5 bg-white/10 rounded-full z-0">
                                                        <div
                                                            className="h-full bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] rounded-full transition-all duration-700 ease-out shadow-[0_0_12px_rgba(212,175,55,0.6)]"
                                                            style={{
                                                                width: `${(standardStepIdx / (STANDARD_STEPS.length - 1)) * 100}%`
                                                            }}
                                                        />
                                                    </div>

                                                    <div className="relative z-10 flex justify-between items-start">
                                                        {STANDARD_STEPS.map((step, idx) => {
                                                            const isDone = idx <= standardStepIdx;
                                                            const isCurrent = idx === standardStepIdx;
                                                            return (
                                                                <div
                                                                    key={step.key}
                                                                    className="flex flex-col items-center text-center w-16 sm:w-24"
                                                                >
                                                                    <div
                                                                        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs sm:text-sm font-black transition-all duration-500 ${
                                                                            isDone
                                                                                ? 'bg-gradient-to-br from-[#FCF6BA] via-[#D4AF37] to-[#8C6A1A] text-black shadow-[0_0_16px_rgba(212,175,55,0.5)]'
                                                                                : 'bg-[#121212] text-gray-500 border border-white/10'
                                                                        } ${isCurrent ? 'ring-4 ring-[#D4AF37]/25 scale-105' : ''}`}
                                                                    >
                                                                        {step.icon}
                                                                    </div>
                                                                    <span
                                                                        className={`text-[9px] font-black uppercase tracking-wider mt-2 ${
                                                                            isDone ? 'text-[#FCF6BA]' : 'text-gray-500'
                                                                        }`}
                                                                    >
                                                                        {step.label}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* RETURN TO ORIGIN (RTO) NOTICE BANNER */}
                                        {status === 'RTO' && (
                                            <div className="mb-7 p-4 sm:p-5 rounded-xl bg-orange-500/10 border border-orange-500/30 space-y-1.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <p className="text-[10px] font-black uppercase tracking-[0.22em] text-orange-300">
                                                        ↩ Returned to Origin (RTO)
                                                    </p>
                                                    {order.rtoMarkedAt && (
                                                        <span className="text-[11px] font-semibold text-gray-400">
                                                            Updated: {formatShortDate(order.rtoMarkedAt)}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-gray-200 leading-relaxed">
                                                    {order.rtoReason ||
                                                        'This COD shipment could not be delivered and was returned to our studio.'}
                                                </p>
                                                {shipment.awbNumber && (
                                                    <p className="text-[11px] font-mono text-gray-400 pt-0.5">
                                                        Ref AWB: {shipment.awbNumber}
                                                        {shipment.courierName ? ` (${shipment.courierName})` : ''}
                                                    </p>
                                                )}
                                            </div>
                                        )}

                                        {/* LIVE COURIER & AWB TRACKING PANEL */}
                                        {hasShipment && (
                                            <div className="mb-7 p-4 sm:p-5 rounded-xl bg-gradient-to-r from-[#0b1320] via-[#0a0f18] to-[#080a0f] border border-sky-500/30 shadow-[0_10px_30px_rgba(14,165,233,0.08)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                                <div className="space-y-1.5 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-[10px] font-black uppercase tracking-[0.25em] text-sky-400">
                                                            🚚 Insured Courier Dispatch
                                                        </span>
                                                        <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-sky-500/15 border border-sky-500/30 text-sky-200">
                                                            {shipment.courierName}
                                                        </span>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                                                        <span className="text-xs text-gray-400 font-bold uppercase tracking-wider">
                                                            AWB:
                                                        </span>
                                                        <span className="text-sm font-mono font-bold text-white tracking-wide break-all">
                                                            {shipment.awbNumber}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopyAwb(shipment.awbNumber)}
                                                            className="px-2 py-0.5 text-[9px] font-black uppercase tracking-widest rounded bg-white/5 hover:bg-[#D4AF37]/20 text-gray-300 hover:text-[#FCF6BA] border border-white/10 hover:border-[#D4AF37]/40 transition-colors cursor-pointer"
                                                        >
                                                            Copy
                                                        </button>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-400 pt-0.5">
                                                        {shipment.shippedAt && (
                                                            <span>
                                                                Dispatched:{' '}
                                                                <strong className="text-gray-200">
                                                                    {formatShortDate(shipment.shippedAt)}
                                                                </strong>
                                                            </span>
                                                        )}
                                                        {shipment.deliveredAt ? (
                                                            <span className="text-emerald-400 font-bold">
                                                                ✓ Delivered on {formatShortDate(shipment.deliveredAt)}
                                                            </span>
                                                        ) : (
                                                            shipment.estimatedDelivery && (
                                                                <span>
                                                                    Est. Delivery:{' '}
                                                                    <strong className="text-[#FCF6BA]">
                                                                        {formatShortDate(shipment.estimatedDelivery)}
                                                                    </strong>
                                                                </span>
                                                            )
                                                        )}
                                                    </div>
                                                </div>

                                                {safeTrackingUrl && (
                                                    <a
                                                        href={safeTrackingUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-sm bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-[11px] font-black uppercase tracking-[0.18em] shadow-[0_8px_24px_rgba(212,175,55,0.3)] hover:-translate-y-0.5 transition-all"
                                                    >
                                                        Track Package <span>↗</span>
                                                    </a>
                                                )}
                                            </div>
                                        )}

                                        <div className="space-y-4">
                                            {order.orderItems?.map((item, idx) => (
                                                <div
                                                    key={item._id || idx}
                                                    className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-4 rounded-xl bg-[#050505]/85 border border-white/5 group hover:border-[#D4AF37]/25 transition-colors"
                                                >
                                                    <div className="w-20 h-20 sm:w-24 sm:h-24 bg-[#121212] rounded-xl overflow-hidden flex-shrink-0 border border-white/10">
                                                        <img
                                                            src={item.image || 'https://via.placeholder.com/150'}
                                                            alt={item.name}
                                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                                        />
                                                    </div>

                                                    <div className="flex-1 w-full min-w-0">
                                                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                                                            <div className="min-w-0">
                                                                <h4 className="font-bold text-white text-base sm:text-lg leading-snug">
                                                                    {item.name}
                                                                </h4>

                                                                <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-gray-400 mt-2.5 uppercase tracking-wider">
                                                                    <span className="bg-white/5 border border-white/10 px-2.5 py-1 rounded-sm text-gray-200">
                                                                        Qty: {item.quantity}
                                                                    </span>
                                                                    {item.selectedSize && (
                                                                        <span className="bg-white/5 border border-white/10 px-2.5 py-1 rounded-sm">
                                                                            Size: {item.selectedSize}
                                                                        </span>
                                                                    )}
                                                                    {item.selectedColor && (
                                                                        <span className="bg-white/5 border border-white/10 px-2.5 py-1 rounded-sm">
                                                                            Color: {item.selectedColor}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {Array.isArray(item.selectedAddons) && item.selectedAddons.length > 0 && (
                                                                    <p className="text-[11px] text-[#D4AF37]/85 font-semibold mt-2">
                                                                        + Add-ons: {item.selectedAddons.join(', ')}
                                                                    </p>
                                                                )}
                                                            </div>

                                                            <div className="font-black text-[#D4AF37] text-lg flex-shrink-0">
                                                                ₹{Number(item.itemFinalPrice || 0).toLocaleString('en-IN')}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="mt-8 pt-6 border-t border-white/10 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
                                            <div className="space-y-3">
                                                <div>
                                                    <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-1">
                                                        Date of Purchase
                                                    </p>
                                                    <p className="text-sm font-bold text-gray-200">
                                                        {formatShortDate(order.createdAt)}
                                                    </p>
                                                </div>

                                                {order.shippingAddress?.city && (
                                                    <p className="text-xs text-gray-400">
                                                        📍 <span className="text-gray-200 font-semibold">{order.shippingAddress.fullName}</span>, {order.shippingAddress.city}, {order.shippingAddress.state} ({order.shippingAddress.pincode})
                                                    </p>
                                                )}

                                                {txnRef && (isPaid || isRefundedToWallet) && (
                                                    <p className="text-[10px] font-mono text-gray-500">
                                                        TXN: {txnRef}
                                                    </p>
                                                )}

                                                {/* {canCancel && (
                                                    <div className="pt-1">
                                                        <button
                                                            type="button"
                                                            disabled={cancellingOrderId === order._id}
                                                            onClick={() => setOrderToCancel(order)}
                                                            className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 hover:border-red-500/60 rounded-sm transition-all cursor-pointer disabled:opacity-40"
                                                        >
                                                            {cancellingOrderId === order._id ? 'Cancelling...' : 'Cancel Order'}
                                                        </button>
                                                    </div>
                                                )} */}
                                                {(canDownloadOrderInvoice(order) || canCancel) && (
                                                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                                                    {canDownloadOrderInvoice(order) && (
                                                        <button
                                                            type="button"
                                                            disabled={downloadingInvoiceId === order._id}
                                                            onClick={() => handleDownloadInvoice(order)}
                                                            className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-[#FCF6BA] bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/40 hover:border-[#D4AF37]/75 rounded-sm transition-all cursor-pointer disabled:opacity-45"
                                                        >
                                                            {downloadingInvoiceId === order._id
                                                                ? 'Generating PDF...'
                                                                : '📄 Download Invoice'}
                                                        </button>
                                                    )}

                                                    {canCancel && (
                                                        <button
                                                            type="button"
                                                            disabled={cancellingOrderId === order._id}
                                                            onClick={() => setOrderToCancel(order)}
                                                            className="px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 hover:border-red-500/60 rounded-sm transition-all cursor-pointer disabled:opacity-40"
                                                        >
                                                            {cancellingOrderId === order._id ? 'Cancelling...' : 'Cancel Order'}
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                            </div>

                                            <div className="text-left sm:text-right w-full sm:w-auto px-6 py-4 bg-[#050505] rounded-xl border border-[#D4AF37]/25 shadow-[inset_0_1px_0_rgba(252,246,186,0.12)]">
                                                <div className="flex sm:justify-end gap-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                                                    {Number(order.discountAmount) > 0 && (
                                                        <span className="text-emerald-400">
                                                            Saved ₹{Number(order.discountAmount).toLocaleString('en-IN')}
                                                        </span>
                                                    )}
                                                    <span>
                                                        {Number(order.shippingCharge) === 0
                                                            ? 'Free Shipping'
                                                            : `Shipping ₹${Number(order.shippingCharge || 0).toLocaleString('en-IN')}`}
                                                    </span>
                                                </div>
                                                <p className="text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] mb-1">
                                                    {status === 'RTO'
                                                        ? 'Order Returned (COD)'
                                                        : status === 'CANCELLED' && !isRefundedToWallet
                                                        ? 'Order Cancelled'
                                                        : isRefundedToWallet
                                                        ? 'Refunded to Wallet'
                                                        : isPaid
                                                        ? 'Total Paid'
                                                        : 'Total Payable'}
                                                </p>
                                                <p className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight">
                                                    ₹{Number(order.finalTotal || 0).toLocaleString('en-IN')}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}

                {/* ==================== TAB 2: BESPOKE REQUESTS ==================== */}
                {activeTab === 'BESPOKE' && (
                    <div className="space-y-8 animate-[fadeIn_0.4s_ease-out]">
                        {requestsError && (
                            <div className="p-6 text-center bg-red-500/10 border border-red-500/30 rounded-2xl text-red-400 text-xs font-black uppercase tracking-widest">
                                {requestsError}
                            </div>
                        )}

                        {requestsLoading && safeRequests.length === 0 ? (
                            <div className="py-20 text-center text-[#D4AF37] font-black uppercase tracking-widest text-xs animate-pulse">
                                Loading Bespoke Commissions...
                            </div>
                        ) : safeRequests.length === 0 ? (
                            <div className="py-20 px-6 text-center bg-gradient-to-b from-[#0e0e0e] to-[#080808] rounded-2xl border border-white/10 shadow-2xl">
                                <div className="w-20 h-20 mx-auto bg-[#050505] border border-[#D4AF37]/20 rounded-full flex items-center justify-center mb-5 shadow-[0_0_25px_rgba(212,175,55,0.12)]">
                                    <span className="text-3xl">🎨</span>
                                </div>
                                <h3 className="text-xl font-black text-white mb-2">No Bespoke Requests Yet</h3>
                                <p className="text-gray-500 font-bold uppercase tracking-widest text-[11px] mb-8">
                                    Commission a one-of-a-kind resin masterpiece crafted to your vision.
                                </p>
                                <button
                                    type="button"
                                    onClick={() => navigate('/custom-art')}
                                    className="px-7 py-3.5 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black tracking-[0.2em] uppercase rounded-sm hover:scale-105 transition-transform shadow-[0_0_25px_rgba(212,175,55,0.3)] cursor-pointer"
                                >
                                    Request Custom Art
                                </button>
                            </div>
                        ) : (
                            safeRequests.map((req) => {
                                const currentStepIdx = getStepIndex(req.status);
                                const estimatedPrice = Number(req.estimatedPrice) || 0;
                                const paidTotal = Number(req.amountPaid || req.advancePaid || 0);
                                const paymentRef = req.razorpayPaymentId || req.utrNumber;
                                const isFullyPaid =
                                    req.paymentStatus === 'COMPLETED' ||
                                    req.status === 'PAID' ||
                                    (estimatedPrice > 0 && paidTotal >= estimatedPrice);
                                const statusLabel = (req.status || 'PENDING').replace(/_/g, ' ');

                                return (
                                    <div
                                        key={req._id}
                                        className="bg-gradient-to-b from-[#0e0e0e] to-[#080808] p-6 sm:p-8 rounded-2xl border border-white/10 border-t-white/20 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.95),0_0_30px_rgba(212,175,55,0.05)] hover:border-[#D4AF37]/35 flex flex-col gap-8 transition-all duration-300"
                                    >
                                        <div className="flex flex-col md:flex-row gap-8">
                                            <div className="w-full md:w-1/3 flex-shrink-0">
                                                <div className="w-full aspect-square rounded-xl overflow-hidden border border-white/10 mb-4 bg-[#050505]">
                                                    <img
                                                        src={req.referenceImage}
                                                        alt={req.theme}
                                                        className="w-full h-full object-cover"
                                                    />
                                                </div>
                                                <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.25em]">
                                                    {req.theme}
                                                </p>
                                                <p className="text-xs text-gray-500 font-bold mt-1">
                                                    Requested: {formatShortDate(req.createdAt)}
                                                </p>
                                            </div>

                                            <div className="w-full md:w-2/3 flex flex-col justify-between">
                                                <div>
                                                    <div className="flex flex-wrap justify-between items-start gap-3 mb-6">
                                                        <div>
                                                            <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.25em] mb-1 font-mono">
                                                                Ref #{req._id?.slice(-6).toUpperCase()}
                                                            </p>
                                                            <h3 className="text-2xl font-black text-white tracking-tight">
                                                                {req.shape} Design
                                                            </h3>
                                                        </div>

                                                        <span
                                                            className={`px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] rounded-sm border ${getBespokeStatusBadge(
                                                                req.status
                                                            )}`}
                                                        >
                                                            {statusLabel}
                                                        </span>
                                                    </div>

                                                    <div className="grid grid-cols-2 gap-4 mb-6">
                                                        <div className="bg-[#050505] p-3.5 rounded-xl border border-white/10 shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)]">
                                                            <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest">
                                                                Dimensions
                                                            </p>
                                                            <p className="text-sm font-bold text-gray-200 mt-1">
                                                                {req.dimensions}
                                                            </p>
                                                        </div>
                                                        <div className="bg-[#050505] p-3.5 rounded-xl border border-white/10 shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)]">
                                                            <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest">
                                                                Custom Text
                                                            </p>
                                                            <p className="text-sm font-bold text-gray-200 mt-1">
                                                                {req.customText || 'None'}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    {req.adminNotes && (
                                                        <div className="bg-[#110f09] text-white p-4 rounded-xl border border-[#D4AF37]/30 mb-6 shadow-[0_0_20px_rgba(212,175,55,0.08)]">
                                                            <p className="text-[9px] font-black text-[#D4AF37] uppercase tracking-[0.25em] mb-1">
                                                                ✨ Studio Update / Tracking Info
                                                            </p>
                                                            <p className="text-xs font-medium text-gray-200 leading-relaxed">
                                                                &quot;{req.adminNotes}&quot;
                                                            </p>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="mt-auto border-t border-white/10 pt-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                                                    <div>
                                                        <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-1">
                                                            Artist Quotation (100% Prepaid)
                                                        </p>
                                                        {estimatedPrice > 0 ? (
                                                            <p className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight">
                                                                ₹{estimatedPrice.toLocaleString('en-IN')}
                                                            </p>
                                                        ) : (
                                                            <p className="text-sm font-bold text-gray-400">
                                                                Evaluating your masterpiece...
                                                            </p>
                                                        )}
                                                    </div>

                                                    {/* BUTTON: Opens 100% Prepaid Checkout Modal (LuxeResin Pay + Razorpay) */}
                                                    {req.status === 'ACCEPTED' && estimatedPrice > 0 && !isFullyPaid && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenPaymentModal(req)}
                                                            className="w-full sm:w-auto px-7 py-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black uppercase tracking-[0.2em] text-xs rounded-sm shadow-[0_10px_25px_rgba(212,175,55,0.35),inset_0_1px_0_rgba(255,255,255,0.65)] hover:-translate-y-0.5 transition-all cursor-pointer"
                                                        >
                                                            Pay ₹{estimatedPrice.toLocaleString('en-IN')} Now
                                                        </button>
                                                    )}

                                                    {/* VERIFIED PAYMENT SUMMARY BADGE */}
                                                    {currentStepIdx !== -1 && (
                                                        <div className="w-full sm:w-auto bg-[#050505] p-4 rounded-xl border border-emerald-500/25 text-left sm:text-right">
                                                            <p className="text-xs font-black text-emerald-400">
                                                                ✅ {isFullyPaid ? 'Full Paid' : 'Paid'}: ₹{paidTotal.toLocaleString('en-IN')}
                                                            </p>
                                                            {paymentRef && (
                                                                <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                                                                    Ref: {paymentRef}
                                                                </p>
                                                            )}
                                                            <p className="text-[11px] font-bold text-gray-300 mt-1.5">
                                                                {isFullyPaid
                                                                    ? '🎉 100% Prepaid • Balance ₹0'
                                                                    : `Balance Due: ₹${Math.max(0, estimatedPrice - paidTotal).toLocaleString('en-IN')}`}
                                                            </p>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* 3D HD LIVE PROGRESS TRACKER */}
                                        {currentStepIdx !== -1 && (
                                            <div className="bg-[#050505] p-5 sm:p-8 rounded-2xl border border-[#D4AF37]/25 text-white shadow-[inset_0_2px_10px_rgba(0,0,0,0.9),0_10px_30px_rgba(0,0,0,0.6)]">
                                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-2">
                                                    <div>
                                                        <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#D4AF37]">
                                                            Live Crafting Progress
                                                        </p>
                                                        <h4 className="text-lg font-black tracking-tight mt-0.5 text-white">
                                                            Masterpiece Status
                                                        </h4>
                                                    </div>
                                                    {req.shippingAddress?.city && (
                                                        <p className="text-[11px] font-bold text-gray-400">
                                                            📍 Delivering to:{' '}
                                                            <span className="text-white">
                                                                {req.shippingAddress.fullName}, {req.shippingAddress.city}
                                                            </span>
                                                        </p>
                                                    )}
                                                </div>

                                                <div className="relative px-1 sm:px-6">
                                                    <div className="absolute top-5 left-7 right-7 sm:left-12 sm:right-12 h-1 bg-white/10 rounded-full z-0">
                                                        <div
                                                            className="h-full bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] rounded-full transition-all duration-1000 ease-in-out shadow-[0_0_15px_rgba(212,175,55,0.75)]"
                                                            style={{
                                                                width: `${(currentStepIdx / (BESPOKE_STEPS.length - 1)) * 100}%`
                                                            }}
                                                        />
                                                    </div>

                                                    <div className="relative z-10 flex justify-between items-start">
                                                        {BESPOKE_STEPS.map((step, idx) => {
                                                            const isCompleted = idx <= currentStepIdx;
                                                            const isCurrent = idx === currentStepIdx;

                                                            return (
                                                                <div
                                                                    key={step.key}
                                                                    className="flex flex-col items-center text-center w-16 sm:w-24"
                                                                >
                                                                    <div
                                                                        className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-sm sm:text-base font-black transition-all duration-500 ${
                                                                            isCompleted
                                                                                ? 'bg-gradient-to-br from-[#FCF6BA] via-[#D4AF37] to-[#8C6A1A] text-black shadow-[0_0_20px_rgba(212,175,55,0.55)] scale-105'
                                                                                : 'bg-[#141414] text-gray-500 border border-white/10'
                                                                        } ${isCurrent ? 'ring-4 ring-[#D4AF37]/30 scale-110' : ''}`}
                                                                    >
                                                                        {step.icon}
                                                                    </div>
                                                                    <p
                                                                        className={`text-[9px] sm:text-[10px] font-black uppercase tracking-wider mt-3 transition-colors duration-300 leading-tight ${
                                                                            isCompleted ? 'text-[#D4AF37]' : 'text-gray-500'
                                                                        }`}
                                                                    >
                                                                        {step.label}
                                                                    </p>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                )}
            </div>

            {/* ORDER CANCELLATION CONFIRMATION MODAL */}
            {orderToCancel && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
                    <div className="bg-gradient-to-b from-[#111111] to-[#070707] border border-red-500/35 rounded-2xl max-w-md w-full p-6 sm:p-7 text-white shadow-[0_30px_80px_rgba(0,0,0,0.95)]">
                        <p className="text-[10px] font-black text-red-400 uppercase tracking-[0.25em]">
                            Confirm Cancellation
                        </p>
                        <h3 className="text-xl font-black tracking-tight mt-1">
                            Cancel Order #{orderToCancel._id?.slice(-8).toUpperCase()}?
                        </h3>
                        <p className="text-xs text-gray-400 mt-3 leading-relaxed">
                            Kya aap sach mein is order ko cancel karna chahte hain? Cancel hone ke baad is action ko undo nahi kiya ja sakta.
                        </p>

                        {orderToCancel.paymentStatus === 'COMPLETED' && (
                            <div className="mt-4 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300">
                                ⚡ Prepaid order cancel karne par ₹{Number(orderToCancel.finalTotal || 0).toLocaleString('en-IN')} turant aapke <strong>LuxeResin Pay</strong> wallet mein instant refund ho jayega!
                            </div>
                        )}

                        <div className="flex items-center justify-end gap-3 mt-6">
                            <button
                                type="button"
                                disabled={Boolean(cancellingOrderId)}
                                onClick={() => setOrderToCancel(null)}
                                className="px-4 py-2.5 text-[10px] font-black uppercase tracking-widest bg-white/5 hover:bg-white/10 border border-white/15 text-gray-300 rounded-sm cursor-pointer disabled:opacity-40"
                            >
                                Keep Order
                            </button>
                            <button
                                type="button"
                                disabled={Boolean(cancellingOrderId)}
                                onClick={handleConfirmCancelOrder}
                                className="px-5 py-2.5 text-[10px] font-black uppercase tracking-widest bg-red-600 hover:bg-red-500 text-white rounded-sm shadow-[0_0_20px_rgba(239,68,68,0.3)] cursor-pointer disabled:opacity-40"
                            >
                                {cancellingOrderId ? 'Cancelling...' : 'Yes, Cancel Order'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 100% FULL PREPAID BESPOKE CHECKOUT MODAL (LUXERESIN PAY + RAZORPAY) */}
            {selectedRequest && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto">
                    <div className="bg-gradient-to-b from-[#111111] to-[#070707] border border-[#D4AF37]/40 border-t-[#FCF6BA]/35 rounded-2xl max-w-3xl w-full p-6 sm:p-8 text-white shadow-[0_30px_80px_rgba(0,0,0,0.95),0_0_50px_rgba(212,175,55,0.18)] relative my-8">
                        <button
                            type="button"
                            disabled={processingPayment}
                            onClick={() => setSelectedRequest(null)}
                            aria-label="Close payment modal"
                            className="absolute top-5 right-5 text-gray-400 hover:text-white text-xl font-bold cursor-pointer disabled:opacity-40"
                        >
                            ✕
                        </button>

                        <div className="border-b border-white/10 pb-5 mb-6 pr-8">
                            <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.25em]">
                                Bespoke Vault Checkout • 100% Prepaid
                            </p>
                            <h3 className="text-2xl font-black tracking-tight mt-1">
                                {selectedRequest.shape} — {selectedRequest.theme}
                            </h3>
                        </div>

                        <form onSubmit={handleBespokeCheckoutSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-8">
                            {/* LEFT COLUMN: DELIVERY ADDRESS */}
                            <div className="space-y-4">
                                <h4 className="text-xs font-black uppercase tracking-[0.2em] text-gray-400 mb-2">
                                    1. Delivery Details
                                </h4>

                                <div>
                                    <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 block mb-1">
                                        Full Name
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        placeholder="Enter receiver's name"
                                        value={shippingAddress.fullName}
                                        onChange={(e) =>
                                            setShippingAddress({ ...shippingAddress, fullName: e.target.value })
                                        }
                                        className="w-full bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg px-4 py-2.5 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)] outline-none transition-all"
                                    />
                                </div>

                                <div>
                                    <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 block mb-1">
                                        WhatsApp / Phone Number
                                    </label>
                                    <input
                                        type="tel"
                                        inputMode="numeric"
                                        required
                                        maxLength={10}
                                        placeholder="10-digit mobile number"
                                        value={shippingAddress.phone}
                                        onChange={(e) =>
                                            setShippingAddress({
                                                ...shippingAddress,
                                                phone: e.target.value.replace(/\D/g, '').slice(0, 10)
                                            })
                                        }
                                        className="w-full bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg px-4 py-2.5 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)] outline-none transition-all"
                                    />
                                </div>

                                <div>
                                    <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 block mb-1">
                                        Complete Street Address
                                    </label>
                                    <textarea
                                        rows="2"
                                        required
                                        placeholder="House No, Building, Area, Landmark"
                                        value={shippingAddress.address}
                                        onChange={(e) =>
                                            setShippingAddress({ ...shippingAddress, address: e.target.value })
                                        }
                                        className="w-full bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg px-4 py-2.5 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)] outline-none transition-all"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 block mb-1">
                                            City
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            placeholder="City"
                                            value={shippingAddress.city}
                                            onChange={(e) =>
                                                setShippingAddress({ ...shippingAddress, city: e.target.value })
                                            }
                                            className="w-full bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg px-4 py-2.5 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)] outline-none transition-all"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-bold uppercase tracking-widest text-gray-400 block mb-1">
                                            Pincode
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            required
                                            maxLength={6}
                                            placeholder="6-digit Pincode"
                                            value={shippingAddress.pincode}
                                            onChange={(e) =>
                                                setShippingAddress({
                                                    ...shippingAddress,
                                                    pincode: e.target.value.replace(/\D/g, '').slice(0, 6)
                                                })
                                            }
                                            className="w-full bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg px-4 py-2.5 text-sm text-white shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)] outline-none transition-all"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* RIGHT COLUMN: PAYMENT METHOD & SUMMARY */}
                            <div className="flex flex-col justify-between bg-[#0a0a0a] p-5 rounded-xl border border-white/10 space-y-4">
                                <div className="space-y-3.5">
                                    <div className="flex justify-between items-center">
                                        <h4 className="text-xs font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                                            2. Secure Payment
                                        </h4>
                                        <span className="text-[10px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2.5 py-0.5 rounded font-black uppercase tracking-wider">
                                            100% Prepaid
                                        </span>
                                    </div>

                                    <div className="bg-[#050505] p-4 rounded-xl border border-[#D4AF37]/25 space-y-2">
                                        <div className="flex justify-between text-xs text-gray-400">
                                            <span>Custom Art Quotation</span>
                                            <span className="font-bold text-white">
                                                ₹{fullPayableAmount.toLocaleString('en-IN')}
                                            </span>
                                        </div>
                                        <div className="flex justify-between text-xs text-gray-400">
                                            <span>Insured Packaging &amp; Delivery</span>
                                            <span className="font-bold text-emerald-400">Included</span>
                                        </div>
                                        <div className="border-t border-white/10 pt-2 flex justify-between items-center">
                                            <span className="text-[11px] font-black uppercase tracking-wider text-gray-300">
                                                Total Payable Now
                                            </span>
                                            <span className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]">
                                                ₹{fullPayableAmount.toLocaleString('en-IN')}
                                            </span>
                                        </div>
                                    </div>

                                    {/* PAYMENT OPTIONS: LUXERESIN PAY vs RAZORPAY */}
                                    <div className="space-y-2.5">
                                        <label
                                            className={`flex items-start justify-between gap-2 p-3.5 rounded-xl border cursor-pointer transition-all ${
                                                bespokePaymentMethod === 'LUXERESIN_PAY'
                                                    ? 'bg-[#171308] border-[#D4AF37]'
                                                    : 'bg-[#050505] border-white/10 hover:border-[#D4AF37]/40'
                                            }`}
                                        >
                                            <div className="flex items-start gap-2.5">
                                                <input
                                                    type="radio"
                                                    name="bespokePayment"
                                                    checked={bespokePaymentMethod === 'LUXERESIN_PAY'}
                                                    onChange={() => setBespokePaymentMethod('LUXERESIN_PAY')}
                                                    className="mt-1 accent-[#D4AF37] cursor-pointer"
                                                />
                                                <div>
                                                    <p className="text-xs font-black text-[#FCF6BA]">
                                                        ✦ LuxeResin Pay (1-Tap PIN)
                                                    </p>
                                                    <p className="text-[11px] text-gray-400 mt-0.5">
                                                        Balance:{' '}
                                                        <span
                                                            className={`font-bold ${
                                                                hasSufficientWalletBalance
                                                                    ? 'text-emerald-400'
                                                                    : 'text-amber-400'
                                                            }`}
                                                        >
                                                            {walletLoading
                                                                ? 'Checking...'
                                                                : `₹${walletBalance.toLocaleString('en-IN')}`}
                                                        </span>
                                                    </p>
                                                </div>
                                            </div>
                                            {!walletLoading && !hasSufficientWalletBalance && (
                                                <Link
                                                    to="/luxeresin-pay"
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="shrink-0 px-2.5 py-1 rounded-sm bg-[#D4AF37] text-black text-[9px] font-black uppercase tracking-wider"
                                                >
                                                    + Add
                                                </Link>
                                            )}
                                        </label>

                                        <label
                                            className={`flex items-start gap-2.5 p-3.5 rounded-xl border cursor-pointer transition-all ${
                                                bespokePaymentMethod === 'RAZORPAY'
                                                    ? 'bg-[#171308] border-[#D4AF37]'
                                                    : 'bg-[#050505] border-white/10 hover:border-white/25'
                                            }`}
                                        >
                                            <input
                                                type="radio"
                                                name="bespokePayment"
                                                checked={bespokePaymentMethod === 'RAZORPAY'}
                                                onChange={() => setBespokePaymentMethod('RAZORPAY')}
                                                className="mt-1 accent-[#D4AF37] cursor-pointer"
                                            />
                                            <div>
                                                <p className="text-xs font-black text-white">
                                                    Razorpay (UPI / Cards / Netbanking)
                                                </p>
                                                <p className="text-[11px] text-gray-400 mt-0.5">
                                                    PhonePe, Google Pay, Paytm &amp; Cards
                                                </p>
                                            </div>
                                        </label>
                                    </div>
                                </div>

                                <button
                                    type="submit"
                                    disabled={
                                        processingPayment ||
                                        (bespokePaymentMethod === 'LUXERESIN_PAY' &&
                                            (!hasSufficientWalletBalance || wallet?.isFrozen))
                                    }
                                    className="w-full py-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black uppercase tracking-[0.2em] text-xs rounded-sm shadow-[0_10px_25px_rgba(212,175,55,0.35),inset_0_1px_0_rgba(255,255,255,0.65)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-50"
                                >
                                    {processingPayment
                                        ? 'Processing Secure Payment...'
                                        : bespokePaymentMethod === 'LUXERESIN_PAY'
                                        ? `Pay ₹${fullPayableAmount.toLocaleString('en-IN')} via LuxeResin Pay`
                                        : `Pay ₹${fullPayableAmount.toLocaleString('en-IN')} via Razorpay`}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* LUXERESIN PAY 6-DIGIT PIN MODAL (BESPOKE PAYMENT) */}
            <WalletPinModal
                isOpen={pinModalOpen}
                onClose={() => setPinModalOpen(false)}
                mode={pinModalMode}
                amountInRupees={fullPayableAmount}
                title="Authorize Bespoke Payment"
                onConfirmPin={handleBespokeWalletConfirm}
                onPinUpdated={async () => {
                    await refreshWallet();
                    setPinModalMode('PAY');
                    setPinModalOpen(true);
                }}
            />
        </div>
    );
};

export default MyOrders;