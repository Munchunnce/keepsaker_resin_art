import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { loadRazorpayScript } from "../utils/loadRazorpay";
import StockConflictModal from "../components/checkout/StockConflictModal";
import { clearCartOnLogout, fetchCart } from "../features/cart/cartSlice";
import axiosInstance from "../services/axiosInstance";
import WalletPinModal from "../components/wallet/WalletPinModal";
import toast from "react-hot-toast";

// SCULPTED 3D CLOUD PUFF CLUSTER (Unified LuxeResin Sky Theme)
const CloudCluster = ({ className = "", scale = 1 }) => (
  <div
    className={`relative pointer-events-none ${className}`}
    style={{ transform: `scale(${scale})` }}
  >
    <div className="w-64 h-16 rounded-full bg-white/35 blur-[18px]" />
    <div className="absolute -top-7 left-10 w-36 h-20 rounded-full bg-white/45 blur-[16px]" />
    <div className="absolute -top-10 left-24 w-32 h-24 rounded-full bg-[#FFFDFB]/48 blur-[18px]" />
    <div className="absolute -top-4 right-8 w-28 h-16 rounded-full bg-[#E8F2FF]/38 blur-[16px]" />
    <div className="absolute top-5 left-6 w-52 h-10 rounded-full bg-[#1C468C]/25 blur-[18px]" />
  </div>
);

const generateIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `lr-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
};

const toSafePositiveNumber = (val) => {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const formatInr = (val, decimals = 0) => {
  const num = Number(val);
  const safe = Number.isFinite(num) ? Math.max(0, num) : 0;
  return safe.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const isSafeImageUrl = (url) => {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const getAddonName = (addon) =>
  typeof addon === "string"
    ? addon.trim()
    : String(addon?.addonName || "").trim();

// SingleProduct & Cart ke exact formula se synced pricing calculator (Crash-Proof)
const getItemPricing = (item) => {
  const product = item?.product;
  const rawQty = Number(item?.quantity);
  const quantity =
    Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;

  if (!product || typeof product !== "object") {
    return {
      lineTotal: 0,
      originalLineTotal: 0,
      quantity,
      hasDiscount: false,
    };
  }

  const basePrice = toSafePositiveNumber(product.basePrice);
  const discountPrice = toSafePositiveNumber(product.discountPrice);
  const hasDiscount = discountPrice > 0 && discountPrice < basePrice;
  const effectiveBase = hasDiscount ? discountPrice : basePrice;

  const sizesList = Array.isArray(product.sizes) ? product.sizes : [];
  const matchedSize = sizesList.find(
    (s) => s?.sizeLabel === item?.selectedSize
  );
  const rawSizeExtra = Number(matchedSize?.priceModifier);
  const sizeExtra = Number.isFinite(rawSizeExtra) ? rawSizeExtra : 0;

  const selectedAddonsList = Array.isArray(item?.selectedAddons)
    ? item.selectedAddons
    : [];
  const productAddonsList = Array.isArray(product.addons) ? product.addons : [];

  const addonsExtra = selectedAddonsList.reduce((sum, addonEntry) => {
    if (
      addonEntry &&
      typeof addonEntry === "object" &&
      addonEntry.extraPrice != null
    ) {
      return sum + toSafePositiveNumber(addonEntry.extraPrice);
    }
    const name = getAddonName(addonEntry);
    if (!name) return sum;
    const matchedAddon = productAddonsList.find((a) => a?.addonName === name);
    return sum + toSafePositiveNumber(matchedAddon?.extraPrice);
  }, 0);

  const unitPrice = Math.max(0, effectiveBase + sizeExtra + addonsExtra);
  const originalUnitPrice = Math.max(0, basePrice + sizeExtra + addonsExtra);

  return {
    lineTotal: unitPrice * quantity,
    originalLineTotal: originalUnitPrice * quantity,
    quantity,
    hasDiscount,
  };
};

const getErrorMessage = (err, fallback) =>
  typeof err === "string"
    ? err
    : err?.response?.data?.message || err?.message || fallback;

const Checkout = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const [isOrderSuccess, setIsOrderSuccess] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("COD");
  const [processingPayment, setProcessingPayment] = useState(false);

  // COD Risk Guard Policy State (Backend-synced)
  const [codPolicy, setCodPolicy] = useState({
    codEnabled: true,
    codMinOrderAmount: 499,
    codMaxOrderAmount: 5000,
    blockedCodPincodes: [],
    accountCodAllowed: true,
    accountBlockReason: "",
  });

  // Anti-Double-Checkout & Stale-Tab Sync Refs (React 19 Pure)
  const checkoutAttemptKeyRef = useRef("");
  const isSubmittingRef = useRef(false);
  const pendingAddressRef = useRef(null);
  const isMountedRef = useRef(true);
  const lastFocusSyncRef = useRef(0);

  // Drop-off Radar Tracking Refs
  const enteredAtRef = useRef(0);
  const orderCompletedRef = useRef(false);
  const dropoffLoggedRef = useRef(false);
  const lastCodBlockReasonRef = useRef("");
  const checkoutSnapshotRef = useRef({
    total: 0,
    itemCount: 0,
    method: "ONLINE",
    phone: "",
  });

  const [wallet, setWallet] = useState(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState("PAY");

  const [stockConflicts, setStockConflicts] = useState([]);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [syncingStock, setSyncingStock] = useState(false);

  const {
    cart,
    loading: cartLoading,
    hasFetched: cartHasFetched = false,
    discountAmount = 0,
    appliedCoupon,
  } = useSelector((state) => state.cart || {});
  const { user } = useSelector((state) => state.auth || {});
  const { loading } = useSelector((state) => state.order || {});

  const getAttemptKey = () => {
    if (!checkoutAttemptKeyRef.current) {
      checkoutAttemptKeyRef.current = generateIdempotencyKey();
    }
    return checkoutAttemptKeyRef.current;
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Live LuxeResin Pay wallet balance fetch (Reusable + ESLint-safe)
  const refreshWallet = useCallback(async () => {
    try {
      const res = await axiosInstance.get("/wallet");
      if (isMountedRef.current) setWallet(res.data?.data || null);
    } catch {
      if (isMountedRef.current) setWallet(null);
    } finally {
      if (isMountedRef.current) setWalletLoading(false);
    }
  }, []);

  // Checkout mount par hamesha fresh cart + wallet sync karo (Ctrl+Shift+T / stale cart guard)
  useEffect(() => {
    if (!orderCompletedRef.current) {
      dispatch(fetchCart());
      refreshWallet();
    }
  }, [dispatch, refreshWallet]);

  // Tab restore (Ctrl+Shift+T / bfcache) ya dusre tab se wapas aane par live Cart + Wallet sync
  useEffect(() => {
    const syncCheckoutState = (fromBfcache = false) => {
      if (orderCompletedRef.current) return;

      if (fromBfcache) {
        isSubmittingRef.current = false;
        setProcessingPayment(false);
      }

      // Active Razorpay/Wallet/COD processing ke dauraan background sync mat chalao
      if (isSubmittingRef.current) return;

      const now = Date.now();
      if (!fromBfcache && now - lastFocusSyncRef.current < 3000) return;
      lastFocusSyncRef.current = now;

      dispatch(fetchCart());
      refreshWallet();
    };

    const handlePageShow = (event) => {
      if (event.persisted) {
        syncCheckoutState(true);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncCheckoutState(false);
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [dispatch, refreshWallet]);

  // Live COD Risk Guard Policy Fetch (ESLint-safe)
  useEffect(() => {
    let isMounted = true;
    const loadCodPolicy = async () => {
      try {
        const res = await axiosInstance.get("/store/cod-policy");
        if (isMounted && res.data?.data) {
          setCodPolicy((prev) => ({ ...prev, ...res.data.data }));
        }
      } catch {
        // Fallback defaults active rahenge; final check backend strictly enforce karega
      }
    };
    loadCodPolicy();
    return () => {
      isMounted = false;
    };
  }, []);

  const cartItems = cart?.items;
  const items = useMemo(
    () => (Array.isArray(cartItems) ? cartItems : []),
    [cartItems]
  );

  // Cart server se kam se kam 1 baar fetch hone ke baad hi empty check par redirect karo
  useEffect(() => {
    if (cartHasFetched && !cartLoading && items.length === 0 && !isOrderSuccess) {
      navigate("/cart", { replace: true });
    }
  }, [cartHasFetched, cartLoading, items.length, navigate, isOrderSuccess]);

  // LIVE ACCURATE MATH (Discount + Size Modifier + Addons x Qty)
  const { subtotal, originalSubtotal } = items.reduce(
    (acc, item) => {
      const pricing = getItemPricing(item);
      acc.subtotal += pricing.lineTotal;
      acc.originalSubtotal += pricing.originalLineTotal;
      return acc;
    },
    { subtotal: 0, originalSubtotal: 0 }
  );

  const safeDiscount = Math.min(toSafePositiveNumber(discountAmount), subtotal);
  const finalSubtotal = Math.max(0, subtotal - safeDiscount);
  const shipping = finalSubtotal >= 5000 || finalSubtotal === 0 ? 0 : 250;
  const total = finalSubtotal + shipping;
  const totalSavings =
    Math.max(0, originalSubtotal - subtotal) + safeDiscount;

  const walletBalance = toSafePositiveNumber(wallet?.balanceInRupees);
  const hasSufficientWalletBalance = walletBalance >= total;

  const userData = user?.user || user?.data || user;
  const existingAddress = userData?.address || {};

  // Derived address merge: direct reload par Redux user aate hi auto-prefill hoga (bina user typing overwrite kiye)
  const [addressOverrides, setAddressOverrides] = useState({});
  const formData = {
    fullName:
      addressOverrides.fullName ??
      existingAddress.fullName ??
      userData?.full_name ??
      "",
    phone:
      addressOverrides.phone ??
      String(existingAddress.phone || "")
        .replace(/\D/g, "")
        .slice(0, 10),
    pincode:
      addressOverrides.pincode ??
      String(existingAddress.pincode || "")
        .replace(/\D/g, "")
        .slice(0, 6),
    streetAddress:
      addressOverrides.streetAddress ?? existingAddress.streetAddress ?? "",
    city: addressOverrides.city ?? existingAddress.city ?? "",
    state: addressOverrides.state ?? existingAddress.state ?? "",
  };

  // O(1) Hash Set for blocked COD pincodes
  const blockedPincodeSet = useMemo(
    () => new Set(codPolicy.blockedCodPincodes || []),
    [codPolicy.blockedCodPincodes]
  );

  // Live COD Eligibility Check (Zero extra re-render, ESLint-clean)
  const codBlockReason = (() => {
    if (!codPolicy.codEnabled) {
      return "Cash on Delivery is temporarily disabled. Please pay online or via LuxeResin Pay.";
    }
    if (!codPolicy.accountCodAllowed) {
      return (
        codPolicy.accountBlockReason ||
        "COD is not available for this account. Please use Online Payment or LuxeResin Pay."
      );
    }
    if (total > 0 && total < codPolicy.codMinOrderAmount) {
      return `COD is available on orders of ₹${formatInr(
        codPolicy.codMinOrderAmount
      )} and above.`;
    }
    if (total > codPolicy.codMaxOrderAmount) {
      return `For security, COD is capped at ₹${formatInr(
        codPolicy.codMaxOrderAmount
      )}. Use Razorpay or LuxeResin Pay for this order.`;
    }
    if (
      formData.pincode.length === 6 &&
      blockedPincodeSet.has(formData.pincode)
    ) {
      return `COD is not serviceable for PIN ${formData.pincode}. Prepaid insured delivery is available.`;
    }
    return "";
  })();

  const isCodAllowed = !codBlockReason;

  // Derived active payment method: COD block hote hi automatically Razorpay (ONLINE) select hoga
  const activePaymentMethod =
    paymentMethod === "COD" && !isCodAllowed ? "ONLINE" : paymentMethod;

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === "phone") {
      setAddressOverrides((prev) => ({
        ...prev,
        phone: value.replace(/\D/g, "").slice(0, 10),
      }));
      return;
    }
    if (name === "pincode") {
      setAddressOverrides((prev) => ({
        ...prev,
        pincode: value.replace(/\D/g, "").slice(0, 6),
      }));
      return;
    }
    setAddressOverrides((prev) => ({ ...prev, [name]: value }));
  };

  const getSanitizedAddress = () => ({
    fullName: formData.fullName.trim(),
    phone: formData.phone.trim(),
    pincode: formData.pincode.trim(),
    streetAddress: formData.streetAddress.trim(),
    city: formData.city.trim(),
    state: formData.state.trim(),
  });

  // Silent fire-and-forget telemetry for Admin Drop-off Radar
  const reportCheckoutDropoff = ({
    stage,
    method = activePaymentMethod,
    reason = "",
    phone = formData.phone,
  }) => {
    dropoffLoggedRef.current = true;
    const cleanPhone = String(phone || "")
      .replace(/\D/g, "")
      .slice(0, 10);
    axiosInstance
      .post("/checkout/dropoff", {
        stage,
        paymentMethod: method,
        cartTotal: total,
        itemCount: items.length,
        failureReason: String(reason || "").slice(0, 250),
        ...(cleanPhone.length === 10 ? { phone: cleanPhone } : {}),
      })
      .catch(() => {});
  };

  // Latest checkout values ko safely ref mein sync rakho
  useEffect(() => {
    checkoutSnapshotRef.current = {
      total,
      itemCount: items.length,
      method: activePaymentMethod,
      phone: formData.phone,
    };
  }, [total, items.length, activePaymentMethod, formData.phone]);

  // Silent Checkout Abandonment Tracker (15s+ dwell ke baad tab close / back par)
  useEffect(() => {
    enteredAtRef.current = Date.now();

    const fireAbandonedIfEligible = (useKeepalive = false) => {
      if (orderCompletedRef.current || dropoffLoggedRef.current) return;

      const dwellMs = Date.now() - enteredAtRef.current;
      const snap = checkoutSnapshotRef.current;
      if (dwellMs < 15000 || !snap.itemCount || snap.total <= 0) return;

      dropoffLoggedRef.current = true;
      const cleanPhone = String(snap.phone || "")
        .replace(/\D/g, "")
        .slice(0, 10);
      const payload = {
        stage: "CHECKOUT_ABANDONED",
        paymentMethod: snap.method || "ONLINE",
        cartTotal: snap.total,
        itemCount: snap.itemCount,
        failureReason: `Left checkout after ${Math.round(
          dwellMs / 1000
        )}s without placing order`,
        ...(cleanPhone.length === 10 ? { phone: cleanPhone } : {}),
      };

      if (useKeepalive) {
        const base = (axiosInstance.defaults.baseURL || "").replace(/\/+$/, "");
        const authHeader = axiosInstance.defaults.headers?.common?.Authorization;
        fetch(`${base}/checkout/dropoff`, {
          method: "POST",
          keepalive: true,
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(authHeader ? { Authorization: authHeader } : {}),
          },
          body: JSON.stringify(payload),
        }).catch(() => {});
      } else {
        axiosInstance.post("/checkout/dropoff", payload).catch(() => {});
      }
    };

    const handlePageHide = () => fireAbandonedIfEligible(true);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      fireAbandonedIfEligible(false);
    };
  }, []);

  // Silent COD_BLOCKED Tracker (High value, disabled COD, ya blocked PIN par)
  useEffect(() => {
    if (!codBlockReason || items.length === 0 || total <= 0) return;
    if (lastCodBlockReasonRef.current === codBlockReason) return;

    lastCodBlockReasonRef.current = codBlockReason;
    dropoffLoggedRef.current = true;

    const cleanPhone = String(formData.phone || "")
      .replace(/\D/g, "")
      .slice(0, 10);
    axiosInstance
      .post("/checkout/dropoff", {
        stage: "COD_BLOCKED",
        paymentMethod: "COD",
        cartTotal: total,
        itemCount: items.length,
        failureReason: String(codBlockReason).slice(0, 250),
        ...(cleanPhone.length === 10 ? { phone: cleanPhone } : {}),
      })
      .catch(() => {});
  }, [codBlockReason, items.length, total, formData.phone]);

  // Structured 409 INSUFFICIENT_STOCK pakad kar Luxury Inventory Popup kholta hai
  const handleStockConflictError = (err) => {
    const data = err?.response?.data;
    if (
      data?.code === "INSUFFICIENT_STOCK" &&
      Array.isArray(data?.conflicts) &&
      data.conflicts.length > 0
    ) {
      setPinModalOpen(false);
      setStockConflicts(data.conflicts);
      setStockModalOpen(true);
      return true;
    }
    return false;
  };

  // Check karein kya bag ke saare items sold out ho chuke hain
  const allCartItemsSoldOut = useMemo(() => {
    if (!items.length || !stockConflicts.length) return false;
    const soldOutSet = new Set(
      stockConflicts
        .filter((c) => c.isSoldOut || Number(c.availableStock) <= 0)
        .map((c) => String(c.productId))
    );
    return items.every((it) =>
      soldOutSet.has(String(it?.product?._id || it?.product || ""))
    );
  }, [items, stockConflicts]);

  // 1-Click Bag Sync Handler (Zero Back-Navigation)
  const handleSyncBagWithVault = async () => {
    if (syncingStock) return;
    try {
      setSyncingStock(true);
      const res = await axiosInstance.post("/cart/sync-stock");
      const syncedItems = res.data?.data?.items || [];

      // Redux cart ko live stock ke saath update karo + naya idempotency key banao
      await dispatch(fetchCart()).unwrap();
      checkoutAttemptKeyRef.current = "";
      setStockModalOpen(false);
      setStockConflicts([]);

      if (syncedItems.length === 0) {
        toast.success(
          "Sold-out items removed. Exploring fresh resin artifacts ✨"
        );
        navigate("/products", { replace: true });
        return;
      }

      toast.success(
        "Bag updated to live vault stock — you can complete payment now ✨"
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to sync bag with live stock."));
    } finally {
      if (isMountedRef.current) setSyncingStock(false);
    }
  };

  // LUXERESIN PAY — 6-DIGIT PIN AUTHORIZATION CALLBACK
  const handleWalletCheckoutConfirm = async (walletPin) => {
    if (isSubmittingRef.current) return;
    const cleanAddress = pendingAddressRef.current || getSanitizedAddress();

    try {
      isSubmittingRef.current = true;
      setProcessingPayment(true);
      const res = await axiosInstance.post("/order/checkout", {
        shippingAddress: cleanAddress,
        paymentMethod: "LUXERESIN_PAY",
        couponCode: appliedCoupon || null,
        walletPin,
        idempotencyKey: getAttemptKey(),
      });

      // Order confirm -> naya attempt key reset karo & cart clear karo
      checkoutAttemptKeyRef.current = "";
      setPinModalOpen(false);
      orderCompletedRef.current = true;
      setIsOrderSuccess(true);
      dispatch(clearCartOnLogout());
      toast.success(
        res.data?.message || "Paid instantly via LuxeResin Pay! ⚡"
      );
      navigate("/my-orders", { replace: true });
    } catch (err) {
      isSubmittingRef.current = false;
      if (isMountedRef.current) setProcessingPayment(false);
      if (handleStockConflictError(err)) return;
      toast.error(
        getErrorMessage(err, "LuxeResin Pay checkout failed. Please try again.")
      );
    }
  };

  // 1. Validation Check before triggering Order
  const handlePreCheckout = (e) => {
    e.preventDefault();
    if (loading || processingPayment || isSubmittingRef.current) return;

    if (items.length === 0 || total <= 0) {
      toast.error("Your vault bag is empty.");
      return;
    }

    const cleanAddress = getSanitizedAddress();

    if (!cleanAddress.fullName) {
      toast.error("Full name is required.");
      return;
    }
    if (!/^[0-9]{10}$/.test(cleanAddress.phone)) {
      toast.error("Phone number must be exactly 10 digits.");
      return;
    }
    if (!/^[0-9]{6}$/.test(cleanAddress.pincode)) {
      toast.error("Pincode must be exactly 6 digits.");
      return;
    }
    if (
      !cleanAddress.streetAddress ||
      !cleanAddress.city ||
      !cleanAddress.state
    ) {
      toast.error("Please fill all address fields.");
      return;
    }

    if (activePaymentMethod === "LUXERESIN_PAY") {
      if (walletLoading || !wallet) {
        toast.error("Loading LuxeResin Pay vault... please wait a moment.");
        return;
      }
      if (wallet.isFrozen) {
        toast.error(
          "Your LuxeResin Pay wallet is frozen. Please use another payment method."
        );
        return;
      }
      if (!hasSufficientWalletBalance) {
        reportCheckoutDropoff({
          stage: "WALLET_INSUFFICIENT",
          method: "LUXERESIN_PAY",
          reason: `Wallet balance ₹${walletBalance} < order total ₹${total}`,
          phone: cleanAddress.phone,
        });
        toast.error(
          "Insufficient LuxeResin Pay balance. Please add money first."
        );
        return;
      }

      pendingAddressRef.current = cleanAddress;

      if (!wallet.pinSet) {
        setPinModalMode("SETUP");
        setPinModalOpen(true);
        return;
      }

      setPinModalMode("PAY");
      setPinModalOpen(true);
      return;
    }

    if (activePaymentMethod === "ONLINE") {
      handleRazorpayPayment(cleanAddress);
      return;
    }

    if (!isCodAllowed) {
      toast.error(codBlockReason || "COD is not available for this order.");
      return;
    }

    executeOrderPlacement(cleanAddress);
  };

  // RAZORPAY INTEGRATION LOGIC (Hardened Double-Submit & Modal Lifecycle Guard)
  const handleRazorpayPayment = async (cleanAddress) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setProcessingPayment(true);

    try {
      const razorpayKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
      if (!razorpayKey) {
        toast.error("Razorpay key is missing in frontend configuration.");
        isSubmittingRef.current = false;
        setProcessingPayment(false);
        return;
      }

      const isLoaded = await loadRazorpayScript();
      if (!isLoaded || typeof window.Razorpay !== "function") {
        toast.error("Razorpay failed to load. Check your internet connection.");
        isSubmittingRef.current = false;
        setProcessingPayment(false);
        return;
      }

      const orderPayload = {
        shippingAddress: cleanAddress,
        paymentMethod: "ONLINE",
        couponCode: appliedCoupon || null,
      };

      const { data: orderData } = await axiosInstance.post(
        "/order/checkout",
        orderPayload
      );
      const createdOrder = orderData?.data;
      if (!createdOrder?._id) {
        throw new Error("Order creation failed before payment.");
      }

      const { data: razorpayData } = await axiosInstance.post(
        "/payment/create",
        { orderId: createdOrder._id }
      );
      const rzpOrder = razorpayData?.data;
      if (!rzpOrder?.id) {
        throw new Error("Unable to initialize Razorpay order.");
      }

      let paymentHandled = false;
      let failureReported = false;

      const options = {
        key: razorpayKey,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || "INR",
        name: "LuxeResin Art",
        description: "Payment for Luxury Masterpiece",
        order_id: rzpOrder.id,
        handler: async function (response) {
          paymentHandled = true;
          try {
            const verifyData = {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              orderId: createdOrder._id,
            };

            await axiosInstance.post("/payment/verify", verifyData);

            checkoutAttemptKeyRef.current = "";
            orderCompletedRef.current = true;
            setIsOrderSuccess(true);
            dispatch(clearCartOnLogout());
            toast.success("Payment Successful! Order Confirmed. 🎉");
            navigate("/my-orders", { replace: true });
          } catch (verifyError) {
            console.error("Razorpay Verification Error:", verifyError);
            toast.error(
              getErrorMessage(verifyError, "Payment Verification Failed!")
            );
            isSubmittingRef.current = false;
            if (isMountedRef.current) setProcessingPayment(false);
          }
        },
        modal: {
          ondismiss: function () {
            if (paymentHandled) return;
            isSubmittingRef.current = false;
            if (isMountedRef.current) setProcessingPayment(false);

            if (!failureReported) {
              reportCheckoutDropoff({
                stage: "RAZORPAY_DISMISSED",
                method: "ONLINE",
                reason:
                  "Customer closed Razorpay payment popup before completing payment",
                phone: cleanAddress.phone,
              });
              toast.error("Payment window closed.");
            }
          },
        },
        prefill: {
          name: cleanAddress.fullName,
          email: userData?.email || "",
          contact: cleanAddress.phone,
        },
        theme: {
          color: "#1B4B9C",
        },
      };

      const rzpWindow = new window.Razorpay(options);
      rzpWindow.on("payment.failed", function (response) {
        failureReported = true;
        console.error("Payment Failed Reason:", response?.error?.description);
        reportCheckoutDropoff({
          stage: "PAYMENT_FAILED",
          method: "ONLINE",
          reason: response?.error?.description || "Razorpay payment failed",
          phone: cleanAddress.phone,
        });
        toast.error(
          response?.error?.description || "Payment Failed or Cancelled!"
        );
      });
      rzpWindow.open();
    } catch (error) {
      isSubmittingRef.current = false;
      if (isMountedRef.current) setProcessingPayment(false);
      if (handleStockConflictError(error)) return;
      toast.error(getErrorMessage(error, "Failed to initiate payment."));
    }
  };

  // 2. Final Order Execution (COD — Synced with Backend Idempotency Guard)
  const executeOrderPlacement = async (cleanAddress) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setProcessingPayment(true);

    try {
      const orderPayload = {
        shippingAddress: cleanAddress,
        paymentMethod: "COD",
        couponCode: appliedCoupon || null,
        idempotencyKey: getAttemptKey(),
      };

      await axiosInstance.post("/order/checkout", orderPayload);
      checkoutAttemptKeyRef.current = "";
      orderCompletedRef.current = true;
      setIsOrderSuccess(true);
      dispatch(clearCartOnLogout());

      toast.success("Order Placed Successfully! 🎉");
      navigate("/my-orders", { replace: true });
    } catch (error) {
      isSubmittingRef.current = false;
      if (isMountedRef.current) setProcessingPayment(false);
      if (handleStockConflictError(error)) return;
      toast.error(getErrorMessage(error, "Failed to process order."));
    }
  };

  if (!cartHasFetched && items.length === 0 && !isOrderSuccess) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] to-[#508AD9] flex justify-center items-center px-4">
        <div className="bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] px-8 py-7 shadow-[0_28px_60px_-15px_rgba(12,35,82,0.5)] flex flex-col items-center gap-4 text-center">
          <div className="w-11 h-11 rounded-full border-4 border-[#DCE9FA] border-t-[#1B4B9C] animate-spin" />
          <p className="font-black text-[#462E25] uppercase tracking-[0.24em] text-xs">
            Preparing Secure Vault Checkout...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#2C64BC] py-12 md:py-20 text-[#462E25] overflow-x-clip selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
      <style>{`
        @keyframes cloudGlideLeft {
          0% { transform: translate3d(0%, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes cloudGlideRight {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0%, 0, 0); }
        }
        @keyframes sheenSweep {
          0% { transform: translateX(-140%) skewX(-20deg); }
          100% { transform: translateX(240%) skewX(-20deg); }
        }
        @keyframes letterPop3D {
          0% {
            opacity: 0;
            transform: translate3d(0, 26px, 0) scale(0.75) rotateX(-55deg);
            filter: blur(6px);
          }
          65% {
            opacity: 1;
            transform: translate3d(0, -4px, 0) scale(1.06) rotateX(8deg);
            filter: blur(0px);
          }
          100% {
            opacity: 1;
            transform: translate3d(0, 0, 0) scale(1) rotateX(0deg);
            filter: blur(0px);
          }
        }

        .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
        .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
        .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }

        .text-3d-sky {
          color: #FFFDFB;
          text-shadow:
            0 1px 0 #DCE9FA,
            0 2px 0 #A8C6F0,
            0 3px 0 #6D9BDF,
            0 4px 0 #3767B4,
            0 5px 0 #214789,
            0 14px 28px rgba(10, 29, 68, 0.62);
        }
        .text-3d-sky-accent {
          color: #F7ECE6;
          text-shadow:
            0 1px 0 #E7D2C6,
            0 2px 0 #C59F8B,
            0 3px 0 #8F644F,
            0 4px 0 #5C3D30,
            0 12px 24px rgba(24, 18, 36, 0.58);
        }

        .letter-3d-pop {
          display: inline-block;
          opacity: 0;
          transform-origin: bottom center;
          will-change: transform, opacity;
          animation: letterPop3D 0.6s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }

        .btn-sheen::after {
          content: "";
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.38), transparent);
          transform: translateX(-140%) skewX(-20deg);
        }
        .btn-sheen:hover::after {
          animation: sheenSweep 0.85s ease-out;
        }
      `}</style>

      {/* FULL-HEIGHT UNIFIED SKY BLUE & FLOWING CLOUDS BACKDROP */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] via-50% to-[#508AD9]"
      >
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[780px] h-[340px] rounded-full bg-[#B9D8FF]/28 blur-[120px]" />

        <div className="absolute inset-x-0 top-[2%] h-52 flex w-[200%] will-change-transform animate-cloud-band-slow">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-6 left-[5%]" scale={1.15} />
              <CloudCluster className="absolute top-20 left-[38%]" scale={0.85} />
              <CloudCluster className="absolute top-6 left-[72%]" scale={1.1} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[30%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
              <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
              <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[62%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-10 left-[8%]" scale={1.2} />
              <CloudCluster className="absolute top-22 left-[46%]" scale={0.95} />
              <CloudCluster className="absolute top-8 left-[78%]" scale={1.15} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 bottom-[2%] h-48 flex w-[200%] will-change-transform animate-cloud-band-slow">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-10 left-[6%]" scale={1.25} />
              <CloudCluster className="absolute top-6 left-[44%]" scale={1.05} />
              <CloudCluster className="absolute top-14 left-[76%]" scale={1.2} />
            </div>
          ))}
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Back Button Pill */}
        <button
          type="button"
          onClick={() => navigate("/cart")}
          className="mb-7 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#FFFDFB]/90 hover:bg-[#FFFDFB] backdrop-blur-xl border border-white text-[11px] font-black uppercase tracking-[0.18em] text-[#462E25] hover:text-[#1B4B9C] shadow-[0_12px_26px_-10px_rgba(16,42,92,0.42)] hover:-translate-x-0.5 transition-all cursor-pointer"
        >
          <span>←</span> Back to Vault Bag
        </button>

        {/* HEADER + FROSTED PROGRESS STEPPER */}
        <div className="mb-10 border-b border-white/25 pb-7 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
              </span>
              <span className="text-[10px] sm:text-[11px] font-extrabold text-[#462E25] uppercase tracking-[0.24em]">
                Encrypted Acquisition
              </span>
            </div>

            <h1
              aria-label="Secure Checkout"
              className="text-4xl sm:text-5xl font-black tracking-tight leading-[1.08]"
              style={{ perspective: "900px" }}
            >
              <span aria-hidden="true" className="inline-flex flex-wrap gap-x-[0.26em]">
                {[
                  { word: "Secure", cls: "text-3d-sky", offset: 0 },
                  { word: "Checkout", cls: "text-3d-sky-accent", offset: 7 },
                ].map(({ word, cls, offset }) => (
                  <span key={word} className="inline-block whitespace-nowrap">
                    {word.split("").map((char, idx) => (
                      <span
                        key={`${word}-${idx}`}
                        className={`letter-3d-pop ${cls}`}
                        style={{ animationDelay: `${(offset + idx) * 52}ms` }}
                      >
                        {char}
                      </span>
                    ))}
                  </span>
                ))}
              </span>
            </h1>
          </div>

          {/* Frosted 3-Step Acquisition Stepper */}
          <div className="inline-flex items-center flex-wrap gap-2 sm:gap-3 px-4 py-2.5 rounded-2xl bg-[#FFFDFB]/90 backdrop-blur-xl border border-white shadow-[0_16px_34px_-12px_rgba(16,42,92,0.42)] text-[10px] font-black uppercase tracking-widest self-start lg:self-auto">
            <span className="text-emerald-700 flex items-center gap-1">
              <span>✓</span> 01. Bag
            </span>
            <span className="w-5 h-px bg-[#2B5CA8]/35" />
            <span className="px-3 py-1 rounded-full bg-[#462E25] text-[#F7ECE6] shadow-sm">
              02. Checkout
            </span>
            <span className="w-5 h-px bg-[#462E25]/20" />
            <span className="text-[#462E25]/45">03. Vaulted</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-10 items-start">
          {/* LEFT: FROSTED GLASS SHIPPING & PAYMENT CARD */}
          <div className="lg:col-span-8">
            <div className="relative overflow-hidden bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 md:p-10 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)]">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-8 border-b border-[#462E25]/10 pb-5">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.26em] text-[#2B5CA8]">
                    Step 01
                  </p>
                  <h2 className="text-xl sm:text-2xl font-black text-[#462E25] tracking-tight mt-0.5">
                    Shipping Information
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E5EFFA] text-[#1B4B9C] text-[10px] font-black uppercase tracking-widest self-start sm:self-auto">
                  🚚 Pan-India Insured Delivery
                </span>
              </div>

              <form
                id="checkout-form"
                onSubmit={handlePreCheckout}
                className="space-y-6"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 block">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      name="fullName"
                      value={formData.fullName}
                      onChange={handleInputChange}
                      maxLength={80}
                      placeholder="Enter recipient full name"
                      required
                      className="w-full px-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 block">
                      Phone Number (10 Digits) *
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      name="phone"
                      value={formData.phone}
                      onChange={handleInputChange}
                      maxLength={10}
                      placeholder="9876543210"
                      required
                      className="w-full px-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 block">
                    Street Address / Landmark *
                  </label>
                  <input
                    type="text"
                    name="streetAddress"
                    value={formData.streetAddress}
                    onChange={handleInputChange}
                    maxLength={200}
                    placeholder="House No., Street, Area, Landmark"
                    required
                    className="w-full px-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 block">
                      City *
                    </label>
                    <input
                      type="text"
                      name="city"
                      value={formData.city}
                      onChange={handleInputChange}
                      maxLength={60}
                      placeholder="e.g., Patna"
                      required
                      className="w-full px-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 block">
                      State *
                    </label>
                    <input
                      type="text"
                      name="state"
                      value={formData.state}
                      onChange={handleInputChange}
                      maxLength={60}
                      placeholder="e.g., Bihar"
                      required
                      className="w-full px-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 block">
                      PIN Code *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      name="pincode"
                      value={formData.pincode}
                      onChange={handleInputChange}
                      maxLength={6}
                      placeholder="800001"
                      required
                      className="w-full px-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                    />
                  </div>
                </div>

                {/* PAYMENT METHOD SELECTION (INTERACTIVE GLASS TILES) */}
                <div className="pt-8 mt-8 border-t border-[#462E25]/10">
                  <p className="text-[10px] font-black uppercase tracking-[0.26em] text-[#2B5CA8]">
                    Step 02
                  </p>
                  <h2 className="text-xl sm:text-2xl font-black text-[#462E25] tracking-tight mt-0.5 mb-6">
                    Payment Method
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* LUXERESIN PAY TILE (FULL WIDTH FEATURED) */}
                    <label
                      className={`sm:col-span-2 relative flex flex-col sm:flex-row items-start justify-between gap-4 p-5 rounded-2xl border cursor-pointer transition-all duration-300 ${
                        activePaymentMethod === "LUXERESIN_PAY"
                          ? "bg-gradient-to-r from-[#E5EFFA] via-[#F4F8FD] to-[#FFFDFB] border-[#1B4B9C] ring-2 ring-[#356EC4]/20 shadow-[0_14px_30px_-12px_rgba(27,75,156,0.35)] -translate-y-0.5"
                          : "bg-[#F4F8FD] border-[#462E25]/15 hover:border-[#2B5CA8]/50 hover:bg-[#E5EFFA]/55"
                      }`}
                    >
                      <div className="flex items-start gap-3.5">
                        <input
                          type="radio"
                          name="payment"
                          checked={activePaymentMethod === "LUXERESIN_PAY"}
                          onChange={() => setPaymentMethod("LUXERESIN_PAY")}
                          className="mt-1 w-4 h-4 accent-[#1B4B9C] cursor-pointer"
                        />
                        <div>
                          <div className="flex items-center flex-wrap gap-2">
                            <span className="text-sm sm:text-base font-black text-[#462E25] tracking-tight">
                              ✦ LuxeResin Pay
                            </span>
                            <span className="text-[9px] bg-[#462E25] text-[#F7ECE6] px-2.5 py-0.5 rounded-full font-black uppercase tracking-widest">
                              1-Tap PIN
                            </span>
                            {wallet?.isFrozen && (
                              <span className="text-[9px] bg-red-100 text-red-700 border border-red-200 px-2.5 py-0.5 rounded-full font-black uppercase tracking-widest">
                                Frozen
                              </span>
                            )}
                          </div>

                          <p className="text-xs font-semibold text-[#462E25]/80 mt-1.5">
                            Available Vault Balance:{" "}
                            <span
                              className={`font-black ${
                                hasSufficientWalletBalance
                                  ? "text-emerald-700"
                                  : "text-amber-700"
                              }`}
                            >
                              {walletLoading
                                ? "Checking..."
                                : `₹${formatInr(walletBalance, 2)}`}
                            </span>
                          </p>

                          <p className="text-[11px] font-medium text-[#462E25]/65 mt-1 leading-relaxed">
                            {walletLoading
                              ? "Syncing encrypted store credit..."
                              : !hasSufficientWalletBalance
                              ? `Add ₹${formatInr(
                                  Math.ceil(total - walletBalance)
                                )} more to pay with LuxeResin Pay.`
                              : !wallet?.pinSet
                              ? "Quick 6-digit PIN setup will open on confirmation."
                              : "Instant zero-fee checkout with 6-digit PIN & instant cancellation refunds."}
                          </p>
                        </div>
                      </div>

                      {!walletLoading && !hasSufficientWalletBalance && (
                        <Link
                          to="/luxeresin-pay"
                          onClick={(e) => e.stopPropagation()}
                          className="shrink-0 px-4 py-2 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-widest shadow-sm transition-colors self-end sm:self-center"
                        >
                          + Add Money
                        </Link>
                      )}
                    </label>

                    {/* COD TILE (LIVE RISK GUARD PROTECTED) */}
                    <label
                      className={`relative flex items-start gap-3.5 p-5 rounded-2xl border transition-all duration-300 ${
                        !isCodAllowed
                          ? "bg-[#F4F8FD]/55 border-[#462E25]/10 opacity-70 cursor-not-allowed"
                          : activePaymentMethod === "COD"
                          ? "bg-[#FFFDFB] border-[#1B4B9C] ring-2 ring-[#356EC4]/20 shadow-[0_14px_28px_-12px_rgba(27,75,156,0.32)] -translate-y-0.5 cursor-pointer"
                          : "bg-[#F4F8FD] border-[#462E25]/15 hover:border-[#2B5CA8]/45 cursor-pointer"
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment"
                        disabled={!isCodAllowed}
                        checked={activePaymentMethod === "COD"}
                        onChange={() => isCodAllowed && setPaymentMethod("COD")}
                        className="mt-1 w-4 h-4 accent-[#1B4B9C] cursor-pointer disabled:cursor-not-allowed"
                      />
                      <div>
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="text-sm font-black text-[#462E25] tracking-tight">
                            Pay on Delivery
                          </span>
                          {!isCodAllowed && (
                            <span className="text-[9px] bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-black uppercase tracking-wider">
                              Prepaid Only
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#2B5CA8] block mt-0.5">
                          Cash / UPI at Doorstep
                        </span>
                        <span className="text-xs font-medium text-[#462E25]/70 block mt-2 leading-relaxed">
                          {isCodAllowed
                            ? "Pay securely when your handcrafted resin artifact arrives."
                            : codBlockReason}
                        </span>
                      </div>
                    </label>

                    {/* RAZORPAY ONLINE TILE */}
                    <label
                      className={`relative flex items-start gap-3.5 p-5 rounded-2xl border cursor-pointer transition-all duration-300 ${
                        activePaymentMethod === "ONLINE"
                          ? "bg-[#FFFDFB] border-[#1B4B9C] ring-2 ring-[#356EC4]/20 shadow-[0_14px_28px_-12px_rgba(27,75,156,0.32)] -translate-y-0.5"
                          : "bg-[#F4F8FD] border-[#462E25]/15 hover:border-[#2B5CA8]/45"
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment"
                        checked={activePaymentMethod === "ONLINE"}
                        onChange={() => setPaymentMethod("ONLINE")}
                        className="mt-1 w-4 h-4 accent-[#1B4B9C] cursor-pointer"
                      />
                      <div>
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="text-sm font-black text-[#462E25] tracking-tight">
                            Pay Online
                          </span>
                          <span className="text-[9px] bg-[#2B5CA8] text-[#FFFDFB] px-2.5 py-0.5 rounded-full font-black uppercase tracking-wider">
                            Instant
                          </span>
                        </div>
                        <span className="text-[10px] font-extrabold uppercase tracking-widest text-[#2B5CA8] block mt-0.5">
                          Razorpay Secured
                        </span>
                        <span className="text-xs font-medium text-[#462E25]/70 block mt-2 leading-relaxed">
                          UPI, Credit / Debit Cards &amp; NetBanking with instant confirmation.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
              </form>
            </div>
          </div>

          {/* RIGHT: STICKY FROSTED ORDER SUMMARY VAULT */}
          <div className="lg:col-span-4 lg:sticky lg:top-24">
            <div className="relative overflow-hidden bg-[#FFFDFB]/95 backdrop-blur-xl text-[#462E25] p-6 sm:p-8 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.18)]">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

              <div className="flex items-center justify-between mb-5 border-b border-[#462E25]/10 pb-4">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                    Order Ledger
                  </p>
                  <h2 className="text-lg font-black tracking-tight text-[#462E25] mt-0.5">
                    Vault Summary
                  </h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#E5EFFA] text-[10px] font-black uppercase tracking-widest text-[#1B4B9C]">
                  {items.length} {items.length === 1 ? "Item" : "Items"}
                </span>
              </div>

              {/* ITEM LIST */}
              <div className="space-y-3.5 mb-6 max-h-[36vh] overflow-y-auto pr-1">
                {items.map((item, idx) => {
                  const {
                    lineTotal,
                    originalLineTotal,
                    quantity,
                    hasDiscount,
                  } = getItemPricing(item);
                  const addonLabels = (
                    Array.isArray(item?.selectedAddons)
                      ? item.selectedAddons
                      : []
                  )
                    .map(getAddonName)
                    .filter(Boolean);
                  const rawImg = item?.product?.images?.[0];
                  const safeImg = isSafeImageUrl(rawImg) ? rawImg : null;

                  return (
                    <div
                      key={item?._id || `checkout-item-${idx}`}
                      className="flex gap-3.5 items-start bg-[#F4F8FD] p-3 rounded-2xl border border-[#2B5CA8]/15"
                    >
                      <div className="w-16 h-16 bg-[#E5EFFA] rounded-xl overflow-hidden flex-shrink-0 border border-white shadow-sm">
                        {safeImg ? (
                          <img
                            src={safeImg}
                            alt={item?.product?.name || "Artifact"}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[10px] font-black text-[#462E25]/45">
                            ART
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <h4 className="font-extrabold text-sm text-[#462E25] truncate">
                          {item?.product?.name || "Artifact"}
                        </h4>
                        <p className="text-[11px] font-semibold text-[#462E25]/65 mt-0.5 truncate">
                          {item?.selectedSize || "Standard"} •{" "}
                          {item?.selectedColor || "Default"}
                        </p>
                        {addonLabels.length > 0 && (
                          <p className="text-[10px] font-bold text-[#2B5CA8] truncate mt-0.5">
                            + {addonLabels.join(", ")}
                          </p>
                        )}
                        <p className="text-[10px] font-black uppercase tracking-widest text-[#462E25]/55 mt-1">
                          Qty: {quantity}
                        </p>
                      </div>

                      <div className="text-right flex-shrink-0">
                        <p className="font-black text-sm text-[#462E25]">
                          ₹{formatInr(lineTotal)}
                        </p>
                        {hasDiscount && (
                          <p className="text-[10px] font-bold text-[#462E25]/45 line-through">
                            ₹{formatInr(originalLineTotal)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* BREAKDOWN */}
              <div className="space-y-3 text-sm text-[#462E25]/80 border-t border-[#462E25]/10 pt-5 mb-5 font-semibold">
                <div className="flex justify-between items-center">
                  <span>Subtotal</span>
                  <span className="font-extrabold text-[#462E25]">
                    ₹{formatInr(subtotal)}
                  </span>
                </div>

                {safeDiscount > 0 && (
                  <div className="flex justify-between items-center text-emerald-700 font-extrabold">
                    <span>
                      Discount {appliedCoupon ? `(${appliedCoupon})` : ""}
                    </span>
                    <span>-₹{formatInr(safeDiscount)}</span>
                  </div>
                )}

                <div className="flex justify-between items-center">
                  <span>Insured Shipping</span>
                  <span className="font-extrabold text-[#462E25]">
                    {shipping === 0 ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black uppercase tracking-wider">
                        Complimentary
                      </span>
                    ) : (
                      `₹${formatInr(shipping)}`
                    )}
                  </span>
                </div>
              </div>

              {/* TOTAL & SAVINGS */}
              <div className="border-t border-[#462E25]/10 pt-5 mb-5 space-y-2.5">
                <div className="flex justify-between items-end">
                  <div>
                    <span className="text-xs font-black text-[#462E25]/70 uppercase tracking-[0.2em] block">
                      Total Payable
                    </span>
                    <span className="text-[10px] font-semibold text-[#462E25]/55">
                      Inclusive of all taxes
                    </span>
                  </div>
                  <span className="text-3xl font-black text-[#462E25] tracking-tight">
                    ₹{formatInr(total)}
                  </span>
                </div>

                {totalSavings > 0 && (
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-800 text-center">
                    🎉 Total savings on this order: ₹{formatInr(totalSavings)}
                  </div>
                )}
              </div>

              {/* LEGAL CONSENT NOTICE (Opens in new tab so address form state is preserved) */}
              <p className="text-[11px] font-medium text-[#462E25]/65 text-center leading-relaxed mb-5">
                By placing this order, you agree to LuxeResin Art&apos;s{" "}
                <Link
                  to="/terms-and-conditions"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                >
                  Terms &amp; Conditions
                </Link>
                ,{" "}
                <Link
                  to="/privacy-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                >
                  Privacy Policy
                </Link>
                ,{" "}
                <Link
                  to="/refund-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                >
                  Refund Policy
                </Link>
                , and{" "}
                <Link
                  to="/shipping-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                >
                  Shipping Policy
                </Link>
                .
              </p>

              {/* PRIMARY ESPRESSO SHEEN CTA BUTTON */}
              <button
                type="submit"
                form="checkout-form"
                disabled={
                  loading ||
                  processingPayment ||
                  (activePaymentMethod === "LUXERESIN_PAY" &&
                    (!hasSufficientWalletBalance || wallet?.isFrozen))
                }
                className="btn-sheen relative overflow-hidden w-full py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] rounded-full shadow-[0_18px_36px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-300 disabled:opacity-45 disabled:hover:translate-y-0 cursor-pointer"
              >
                {loading || processingPayment
                  ? "Processing Secure Payment..."
                  : activePaymentMethod === "LUXERESIN_PAY"
                  ? `Pay ₹${formatInr(total)} via LuxeResin Pay`
                  : activePaymentMethod === "ONLINE"
                  ? `Pay ₹${formatInr(total)} Now`
                  : `Confirm COD Order — ₹${formatInr(total)}`}
              </button>

              {/* TRUST FOOTER */}
              <div className="mt-5 pt-4 border-t border-[#462E25]/10 flex flex-wrap justify-center items-center gap-x-4 gap-y-1.5 text-[10px] font-extrabold text-[#462E25]/65 uppercase tracking-wider">
                <span>🔒 256-Bit SSL</span>
                <span>✦ Insured Transit</span>
                <span>✦ Authentic Resin</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* LUXERESIN PAY 6-DIGIT PIN MODAL */}
      <WalletPinModal
        isOpen={pinModalOpen}
        onClose={() => {
          if (!processingPayment && !isSubmittingRef.current) {
            setPinModalOpen(false);
          }
        }}
        mode={pinModalMode}
        amountInRupees={total}
        onConfirmPin={handleWalletCheckoutConfirm}
        onPinUpdated={async () => {
          await refreshWallet();
          setPinModalMode("PAY");
          setPinModalOpen(true);
        }}
      />

      {/* LUXURY LIVE INVENTORY CONFLICT POPUP */}
      <StockConflictModal
        isOpen={stockModalOpen}
        onClose={() => setStockModalOpen(false)}
        conflicts={stockConflicts}
        syncing={syncingStock}
        allCartItemsSoldOut={allCartItemsSoldOut}
        onSyncAndContinue={handleSyncBagWithVault}
        onReviewBag={() => {
          setStockModalOpen(false);
          navigate("/cart");
        }}
      />
    </div>
  );
};

export default Checkout;