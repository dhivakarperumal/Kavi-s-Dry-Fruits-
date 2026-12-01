  // Checkout.jsx
  import { useState, useEffect, useMemo } from "react";
  import { useStore } from "../Context/StoreContext";
  import { useNavigate, useLocation } from "react-router-dom";
  import emailjs from "@emailjs/browser";
  import { toast } from "react-hot-toast";
  import { Helmet } from "react-helmet-async";
  import {
    FiArrowLeft,
    FiCheck,
    FiCreditCard,
    FiMapPin,
    FiMinus,
    FiPlus,
    FiShield,
    FiShoppingBag,
    FiTag,
    FiTruck,
  } from "react-icons/fi";
  import api from "../services/api";
  import axios from "axios";
  import { isLowStock, formatStockDisplay, parseWeightToGrams, isSameProduct } from "../utils/stockUtils";

  const getItemKey = (it, index) => {
    if (it?.checkoutKey) return String(it.checkoutKey);
    if (it?.docId) return String(it.docId);
    const base = it?.productId || it?.id || "item";
    const weight = it?.selectedWeight || it?.weight || "def";
    return index !== undefined ? `${base}_${weight}_${index}` : `${base}_${weight}`;
  };

  const getQuotedItemPrice = (item, index, quoteItems) => {
    const quotedItem = quoteItems?.[index];
    const itemId = String(item.productId || (item.docId ? item.docId.split("_")[0] : item.id) || "");
    const quotedItemId = String(quotedItem?.productId || quotedItem?.id || "");
    const isCombo = String(item.type || "").toLowerCase().includes("combo") ||
      String(item.category || "").toLowerCase().includes("combo");
    const selectedWeight = String(item.selectedWeight || item.weight || item.weights?.[0] || "").trim().toLowerCase();
    const quotedWeight = String(quotedItem?.selectedWeight || "").trim().toLowerCase();
    const quotedPrice = Number(quotedItem?.price);

    if (
      quotedItem &&
      itemId === quotedItemId &&
      Number.isFinite(quotedPrice) &&
      (isCombo || selectedWeight === quotedWeight)
    ) {
      return quotedPrice;
    }

    return parseFloat(item.price) || 0;
  };

  const getItemWeightGrams = (item) => {
    const selectedWeight = parseWeightToGrams(item.selectedWeight || item.weight);
    if (selectedWeight > 0) return selectedWeight;

    const comboWeight = parseWeightToGrams(item.totalWeight || item.comboDetails?.totalWeight);
    if (comboWeight > 0) return comboWeight;

    const comboItems = item.combos || item.comboItems || [];
    return Array.isArray(comboItems)
      ? comboItems.reduce((total, comboItem) => total + parseWeightToGrams(comboItem?.weight), 0)
      : 0;
  };

  const getDeliveryRatePerKg = (state) => {
    const normalizedState = String(state || "").trim().toLowerCase().replace(/[\s_-]+/g, "");
    if (!normalizedState) return 0;
    return normalizedState === "tamilnadu" || normalizedState === "tn" ? 100 : 150;
  };

  const calculateShippingCharge = (weightGrams, state) => {
    const ratePerKg = getDeliveryRatePerKg(state);
    return ratePerKg > 0 && weightGrams > 0
      ? Math.ceil(weightGrams / 1000) * ratePerKg
      : 0;
  };

  const Checkout = () => {
    const { cartItems, clearCart, user, allProducts } = useStore();
    const navigate = useNavigate();
    const location = useLocation();
    const checkoutProduct = location.state?.checkoutProduct || null;

    // Initialize itemsToCheckout as empty, then populate reactively
    const [itemsToCheckout, setItemsToCheckout] = useState([]);
    const [isCalculatingDelivery, setIsCalculatingDelivery] = useState(false);

    const [form, setForm] = useState({
      fullname: "",
      email: "",
      contact: "",
      zip: "",
      city: "",
      state: "",
      street: "",
      country: "India",
    });

    const [savedAddresses, setSavedAddresses] = useState([]);
    const [isPlacingOrder, setIsPlacingOrder] = useState(false);
    const [processingMessage, setProcessingMessage] = useState("Opening secure payment...");
    const [errors, setErrors] = useState({});


    const userIdToUse = String(
      user?.user_id || 
      user?.userUuid || 
      user?.userId || 
      user?.uid || 
      user?.email || 
      ""
    );

    // ---------------- Fetch saved addresses ----------------
    useEffect(() => {
      const fetchAddresses = async () => {
        if (userIdToUse && userIdToUse !== "undefined") {
          try {
            const res = await api.get(`/addresses/${userIdToUse}`);
            const rawAddresses = res.data || [];
            
            // Deduplicate based on street, city, zip to avoid UI clutter
            const uniqueMap = new Map();
            rawAddresses.forEach(addr => {
              const signature = `${addr.street}-${addr.city}-${addr.zip}`.toLowerCase().replace(/\s+/g, '');
              if (!uniqueMap.has(signature)) {
                uniqueMap.set(signature, addr);
              }
            });
            
            setSavedAddresses(Array.from(uniqueMap.values()));
          } catch (err) {
            console.error("Fetch addresses error:", err);
          }
        }
      };
      fetchAddresses();
    }, [userIdToUse]);

    // populate itemsToCheckout when cartItems or checkoutProduct changes
    useEffect(() => {
      // Only initialize if itemsToCheckout is empty to prevent manual quantity resets
      if (itemsToCheckout.length === 0) {
        if (checkoutProduct) {
          const key = getItemKey(checkoutProduct, 0);
          setItemsToCheckout([
            {
              ...checkoutProduct,
              checkoutKey: key,
              qty: checkoutProduct.qty || checkoutProduct.quantity || 1,
            },
          ]);
        } else if (Array.isArray(cartItems) && cartItems.length > 0) {
          setItemsToCheckout(
            cartItems.map((it, idx) => ({
              ...it,
              checkoutKey: getItemKey(it, idx),
              qty: it.qty || it.quantity || 1,
            }))
          );
        }
      }
    }, [cartItems, checkoutProduct, itemsToCheckout.length]);

    // Prefill form with user info (if available)
    useEffect(() => {
      if (user) {
        setForm((prev) => ({
          ...prev,
          fullname: prev.fullname || user.displayName || user.username || user.fullName || "",
          email: prev.email || user.email || "",
          contact: prev.contact || user.phoneNumber || user.phone || "",
        }));
      }
    }, [user]);

    // Keep checkout contact details in sync with the profile shown in Account.
    useEffect(() => {
      if (!userIdToUse || userIdToUse === "undefined") return;

      const fetchProfile = async () => {
        try {
          const response = await api.get(`/users/profile/${userIdToUse}`);
          const profile = response.data || {};
          setForm((prev) => ({
            ...prev,
            fullname: prev.fullname || profile.username || profile.fullName || "",
            email: prev.email || profile.email || "",
            contact: prev.contact || profile.phone || profile.phoneNumber || "",
          }));
        } catch (error) {
          console.error("Checkout profile sync error:", error);
        }
      };

      fetchProfile();
    }, [userIdToUse]);

    // ---------------- Helpers ----------------
    const parsePrice = (p) => {
      const n = parseFloat(p);
      return Number.isFinite(n) ? n : 0;
    };

    const calculateItemTotal = (item) => {
      const price = parsePrice(item?.price || 0);
      const qty = parseInt(item?.qty || item?.quantity || 1, 10);
      return price * qty;
    };

    const [shippingSettings, setShippingSettings] = useState({ 
      shipping_enabled: "false", 
      shipping_amount: "0",
      store_latitude: "11.6643",
      store_longitude: "78.1460",
      store_city: "Tirupattur",
      store_zip: "635601",
      distance_buffer: "0",
      distance_multiplier: "1.0"
    });

    // --- Coupon States ---
    const [couponCode, setCouponCode] = useState("");
    const [appliedCoupon, setAppliedCoupon] = useState(null);
    const [couponDiscount, setCouponDiscount] = useState(0);
    const [serverQuote, setServerQuote] = useState(null);

    useEffect(() => {
      const fetchShippingSettings = async () => {
        try {
          const res = await api.get("/settings/public");
          if (res.data) setShippingSettings((prev) => ({ ...prev, ...res.data }));
        } catch (err) {
          console.error("Fetch shipping settings error:", err);
        }
      };
      fetchShippingSettings();
    }, []);

    // ---------------- Derived values (useMemo to avoid stale computations) ----------------
    const subtotal = useMemo(() => {
      return itemsToCheckout.reduce((acc, item) => acc + calculateItemTotal(item), 0);
    }, [itemsToCheckout]);
    const totalWeightGrams = useMemo(
      () => itemsToCheckout.reduce((total, item) => {
        const quantity = parseInt(item.qty || item.quantity || 1, 10) || 1;
        return total + getItemWeightGrams(item) * quantity;
      }, 0),
      [itemsToCheckout]
    );

    // Recalculate discount whenever subtotal or appliedCoupon changes
    useEffect(() => {
      if (appliedCoupon) {
        if (appliedCoupon.discountType === "percentage") {
          const disc = (subtotal * Number(appliedCoupon.discountValue)) / 100;
          setCouponDiscount(disc);
        } else {
          setCouponDiscount(Number(appliedCoupon.discountValue));
        }
      } else {
        setCouponDiscount(0);
      }
    }, [subtotal, appliedCoupon]);

    // ---------------- Delivery & Distance Logic ----------------
    const [deliveryInfo, setDeliveryInfo] = useState({
      distance: 0,
      time: "Enter location",
      days: 0,
      lat: 0,
      lng: 0,
      areaName: ""
    });

    const WAREHOUSE = { 
      lat: parseFloat(shippingSettings.store_latitude || "11.6643"), 
      lng: parseFloat(shippingSettings.store_longitude || "78.1460") 
    };

    const calculateDistance = (lat1, lon1, lat2, lon2) => {
      const R = 6371; // km
      const dLat = (lat2 - lat1) * (Math.PI / 180);
      const dLon = (lon2 - lon1) * (Math.PI / 180);
      const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
                Math.sin(dLon / 2) * Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c;
    };

    const getDeliveryEstimate = (distance) => {
      if (distance <= 15) return { time: "Same Day", days: 0 };
      if (distance <= 100) return { time: "1–2 Days", days: 1 };
      if (distance <= 400) return { time: "2–3 Days", days: 2 };
      if (distance <= 1000) return { time: "3–5 Days", days: 4 };
      return { time: "5–8 Days", days: 7 };
    };

    const updateDeliveryByLocation = async () => {
      const { zip, city, street, state } = form;
      
      // Only proceed if we have at least one address component
      if (!zip && !city && !street && !state) {
        setDeliveryInfo({
          distance: 0,
          time: "Enter location",
          days: 0,
          lat: 0,
          lng: 0,
          areaName: ""
        });
        return;
      }

      const searchQuery = [street, city, state, zip, "India"].filter(Boolean).join(", ");
      if (searchQuery.length < 3) return;

      setIsCalculatingDelivery(true);
      try {
        const response = await axios.get(`https://nominatim.openstreetmap.org/search`, {
          params: {
            q: searchQuery,
            format: "json",
            limit: 1,
            "accept-language": "en"
          }
        });

        let geoData = response.data[0];

        // Fallback: If no result for "Street, City, Zip", try just "City, Zip"
        if (!geoData) {
          const fallbackQuery = [city, zip, "India"].filter(Boolean).join(", ");
          if (fallbackQuery !== searchQuery) {
            const fallbackRes = await axios.get(`https://nominatim.openstreetmap.org/search`, {
              params: { q: fallbackQuery, format: "json", limit: 1, "accept-language": "en" }
            });
            if (fallbackRes.data && fallbackRes.data.length > 0) {
              geoData = fallbackRes.data[0];
            }
          }
        }

        if (geoData) {
          const { lat, lon, display_name } = geoData;
          const destLat = parseFloat(lat);
          const destLon = parseFloat(lon);

          let roadDist = 0;
          try {
            const distRes = await api.get("/settings/distance", {
              params: {
                originLat: WAREHOUSE.lat,
                originLng: WAREHOUSE.lng,
                destLat,
                destLng: destLon
              }
            });
            roadDist = distRes.data.distance;
          } catch (routeErr) {
            console.warn("Backend distance failed, falling back to local straight-line:", routeErr);
            roadDist = calculateDistance(WAREHOUSE.lat, WAREHOUSE.lng, destLat, destLon) * 1.3;
          }

          const multiplier = parseFloat(shippingSettings.distance_multiplier || "1.0");
          const buffer = parseFloat(shippingSettings.distance_buffer || "0");
          const dist = Math.ceil((roadDist * multiplier) + buffer);

          const rules = getDeliveryEstimate(dist);
          
          setDeliveryInfo({
            distance: dist,
            time: rules.time,
            days: rules.days,
            lat: destLat,
            lng: destLon,
            areaName: display_name
          });
        } else {
          setDeliveryInfo(prev => ({ ...prev, distance: 0, areaName: "Location not found" }));
        }
      } catch (error) {
        console.error("Geocoding error:", error);
      } finally {
        setIsCalculatingDelivery(false);
      }
    };

    const fetchCurrentLocation = () => {
      if (!navigator.geolocation) {
        toast.error("Geolocation is not supported by your browser.");
        return;
      }

      setIsCalculatingDelivery(true);
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords;
          try {
            const response = await axios.get(
              `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&accept-language=en`
            );

            if (response.data && response.data.address) {
              const addr = response.data.address;
              const city = addr.city || addr.town || addr.village || addr.suburb || "";
              const zip = addr.postcode || "";
              const state = addr.state || "";
              const street = addr.road || addr.suburb || "";

              setForm((prev) => ({
                ...prev,
                city: city,
                zip: zip,
                state: state,
                street: prev.street || street,
              }));

              // Force distance calculation with these specific coords
              let roadDist = 0;
              try {
                const distRes = await api.get("/settings/distance", {
                  params: {
                    originLat: WAREHOUSE.lat,
                    originLng: WAREHOUSE.lng,
                    destLat: latitude,
                    destLng: longitude
                  }
                });
                roadDist = distRes.data.distance;
              } catch {
                roadDist = calculateDistance(WAREHOUSE.lat, WAREHOUSE.lng, latitude, longitude) * 1.3;
              }

              const multiplier = parseFloat(shippingSettings.distance_multiplier || "1.0");
              const buffer = parseFloat(shippingSettings.distance_buffer || "0");
              const dist = Math.ceil((roadDist * multiplier) + buffer);

              const rules = getDeliveryEstimate(dist);

              setDeliveryInfo({
                distance: dist.toFixed(2),
                time: rules.time,
                days: rules.days,
                lat: latitude,
                lng: longitude,
                areaName: response.data.display_name,
              });

              toast.success("Location detected!");
            }
          } catch (err) {
            console.error("Reverse geocoding error:", err);
            toast.error("Failed to fetch address from location.");
          } finally {
            setIsCalculatingDelivery(false);
          }
        },
        (error) => {
          console.error("Geolocation error:", error);
          toast.error("Could not get your location. Please check permissions.");
          setIsCalculatingDelivery(false);
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    };

    // Debounced location update
    useEffect(() => {
      const timer = setTimeout(() => {
        updateDeliveryByLocation();
      }, 800);
      return () => clearTimeout(timer);
    }, [form.zip, form.city, form.street, form.state, totalWeightGrams, shippingSettings.store_latitude, shippingSettings.store_longitude]);

    const handleApplyCoupon = async () => {
      if (!couponCode.trim()) {
        toast.error("Please enter a coupon code");
        return;
      }
      try {
        const res = await api.post("/coupons/validate", { 
          code: couponCode.trim(), 
          subtotal 
        });
        setAppliedCoupon(res.data);
        toast.success("Coupon applied successfully!");
      } catch (err) {
        toast.error(err.response?.data?.message || "Invalid coupon code");
        setAppliedCoupon(null);
        setCouponCode("");
      }
    };

    const handleRemoveCoupon = () => {
      setAppliedCoupon(null);
      setCouponCode("");
      setCouponDiscount(0);
      toast.success("Coupon removed");
    };

    const shippingRatePerKg = getDeliveryRatePerKg(form.state);
    const shippingWeightUnits = Math.ceil(totalWeightGrams / 1000);
    const shippingCost = calculateShippingCharge(totalWeightGrams, form.state);

    const finalAmount = useMemo(() => {
      return Math.max(0, subtotal + shippingCost - couponDiscount);
    }, [subtotal, shippingCost, couponDiscount]);
    const displayedAmount = serverQuote?.totalAmount ?? finalAmount;
    const displayedSubtotal = serverQuote?.subtotalAmount ?? subtotal;
    const displayedDiscount = serverQuote?.discountAmount ?? couponDiscount;
    const displayedShippingCharge = serverQuote?.shippingCharge ?? shippingCost;

    useEffect(() => {
      setServerQuote(null);
    }, [itemsToCheckout, form, deliveryInfo, appliedCoupon]);

    // ---------------- Validation ----------------
    const validateField = (name, value) => {
      let msg = "";

      if (!String(value || "").trim()) {
        msg = "This field is required.";
      } else {
        if (name === "email" && !/^\S+@\S+\.\S+$/.test(value)) {
          msg = "Enter a valid email address.";
        }
        if (name === "contact" && !/^\d{10}$/.test(value)) {
          msg = "Enter a valid 10-digit mobile number.";
        }
        if (name === "zip" && !/^\d{6}$/.test(value)) {
          msg = "Enter a valid 6-digit PIN code.";
        }
      }

      setErrors((prev) => ({ ...prev, [name]: msg }));
      return msg === "";
    };

    const validateForm = () => {
      let valid = true;
      for (const key of Object.keys(form)) {
        const ok = validateField(key, form[key]);
        if (!ok) valid = false;
      }
      return valid;
    };

    const handleBlur = (e) => {
      const { name, value } = e.target;
      validateField(name, value);
    };

    const handleChange = (e) => {
      const { name, value } = e.target;
      setForm((prev) => ({ ...prev, [name]: value }));
      // clear the error as user types (optional)
      setErrors((prev) => ({ ...prev, [name]: "" }));
    };

    const autofillAddress = (addr) => {
      // Ensure all expected keys exist
      setForm({
        fullname: addr.fullname || "",
        email: addr.email || "",
        contact: addr.contact || "",
        zip: addr.zip || "",
        city: addr.city || "",
        state: addr.state || "",
        street: addr.street || "",
        country: addr.country || "India",
      });
      toast.success("Address autofilled!");
    };

    const isDuplicateAddress = (newAddr) =>
      savedAddresses.some((addr) =>
        Object.keys(newAddr).every((key) => (addr[key] || "") === (newAddr[key] || ""))
      );

    const saveAddressAfterPayment = async () => {
      const userIdToUse = String(
        user?.user_id || 
        user?.userUuid || 
        user?.userId || 
        user?.uid || 
        user?.id || 
        ""
      ).trim().replace(/^:/, "");

      if (!userIdToUse || userIdToUse === "undefined") return;
      if (isDuplicateAddress(form)) return;
      try {
        await api.post(`/addresses/${userIdToUse}`, form);
        toast.success("Address saved to your profile!");
      } catch (err) {
        console.error("Save address error:", err);
      }
    };

    // ---------------- Email invoice ----------------
    const sendInvoiceEmail = (orderData) => {
      const templateParams = {
        to_email: orderData.email,
        to_name: orderData.fullname,
        order_id: orderData.orderId,
        total_amount: orderData.totalAmount.toFixed(2),
        items: orderData.cartItems
          .map((item) => `${item.name} (Qty: ${item.qty}) - ₹${(item.qty * item.price).toFixed(2)}`)
          .join("\n"),
        address: `${orderData.shippingAddress.street}, ${orderData.shippingAddress.city}, ${orderData.shippingAddress.state}, ${orderData.shippingAddress.zip}, ${orderData.shippingAddress.country}`,
      };

      emailjs
        .send("service_a6grxsl", "template_cmt9s1t", templateParams, "isAR5Sy8Y4PABFBmC")
        .then(() => console.log("Invoice email sent"))
        .catch((error) => console.error("Email error:", error));
    };

    // ---------------- Qty update (local UI) ----------------
    const updateQty = (key, delta) => {
      const currentItem = itemsToCheckout.find((it, idx) => getItemKey(it, idx) === String(key));
      if (!currentItem) return;

      const oldQty = parseInt(currentItem.qty || currentItem.quantity || 1, 10) || 1;
      const newQty = Math.max(1, oldQty + delta); // min 1

      if (delta > 0) {
        const matchedProduct = allProducts?.find((p) => isSameProduct(p, currentItem)) || currentItem;
        const isCombo = currentItem.category === "Combo" || currentItem.type === "combo" || matchedProduct?.category === "Combo" || matchedProduct?.type === "combo";
        const availableStock = Number(matchedProduct?.stock ?? matchedProduct?.totalStock ?? currentItem.stock ?? currentItem.totalStock ?? 0);

        if (availableStock <= 0) {
          toast.error("Sorry, this item is out of stock.");
          return;
        }

        if (isCombo) {
          const otherQty = itemsToCheckout
            .filter((it, idx) => getItemKey(it, idx) !== String(key) && isSameProduct(it, currentItem))
            .reduce((sum, it) => sum + (parseInt(it.qty || it.quantity || 1, 10) || 1), 0);
          if (newQty + otherQty > availableStock) {
            toast.error(`Only ${formatStockDisplay(availableStock, true)} available in stock. Cannot increase quantity.`);
            return;
          }
        } else {
          const weightStr = currentItem.selectedWeight || currentItem.weight || currentItem.weights?.[0];
          const unitGrams = parseWeightToGrams(weightStr);
          const thisItemGrams = unitGrams * newQty;
          const otherGrams = itemsToCheckout
            .filter((it, idx) => getItemKey(it, idx) !== String(key) && isSameProduct(it, currentItem))
            .reduce((sum, it) => {
              const w = it.selectedWeight || it.weight || it.weights?.[0];
              return sum + parseWeightToGrams(w) * (parseInt(it.qty || it.quantity || 1, 10) || 1);
            }, 0);
          const totalGrams = thisItemGrams + otherGrams;
          if (totalGrams > availableStock) {
            toast.error(`Only ${formatStockDisplay(availableStock, false)} available in stock. Cannot increase quantity.`);
            return;
          }
        }
      }

      setItemsToCheckout((prev) =>
        prev.map((item, idx) => (getItemKey(item, idx) === String(key) ? { ...item, qty: newQty } : item))
      );
    };

    // Optional: allow direct qty set from an input (keeps min 1)
    const setQty = (key, value) => {
      const currentItem = itemsToCheckout.find((it, idx) => getItemKey(it, idx) === String(key));
      if (!currentItem) return;

      const intVal = Math.max(1, parseInt(value || 1, 10) || 1);
      const matchedProduct = allProducts?.find((p) => isSameProduct(p, currentItem)) || currentItem;
      const isCombo = currentItem.category === "Combo" || currentItem.type === "combo" || matchedProduct?.category === "Combo" || matchedProduct?.type === "combo";
      const availableStock = Number(matchedProduct?.stock ?? matchedProduct?.totalStock ?? currentItem.stock ?? currentItem.totalStock ?? 0);

      if (availableStock <= 0) {
        toast.error("Sorry, this item is out of stock.");
        return;
      }

      if (isCombo) {
        const otherQty = itemsToCheckout
          .filter((it, idx) => getItemKey(it, idx) !== String(key) && isSameProduct(it, currentItem))
          .reduce((sum, it) => sum + (parseInt(it.qty || it.quantity || 1, 10) || 1), 0);
        if (intVal + otherQty > availableStock) {
          toast.error(`Only ${formatStockDisplay(availableStock, true)} available in stock. Cannot increase quantity.`);
          return;
        }
      } else {
        const weightStr = currentItem.selectedWeight || currentItem.weight || currentItem.weights?.[0];
        const unitGrams = parseWeightToGrams(weightStr);
        const thisItemGrams = unitGrams * intVal;
        const otherGrams = itemsToCheckout
          .filter((it, idx) => getItemKey(it, idx) !== String(key) && isSameProduct(it, currentItem))
          .reduce((sum, it) => {
            const w = it.selectedWeight || it.weight || it.weights?.[0];
            return sum + parseWeightToGrams(w) * (parseInt(it.qty || it.quantity || 1, 10) || 1);
          }, 0);
        const totalGrams = thisItemGrams + otherGrams;
        if (totalGrams > availableStock) {
          toast.error(`Only ${formatStockDisplay(availableStock, false)} available in stock. Cannot increase quantity.`);
          return;
        }
      }

      setItemsToCheckout((prev) =>
        prev.map((it, idx) => (getItemKey(it, idx) === String(key) ? { ...it, qty: intVal } : it))
      );
    };

    // ---------------- Place order (save to Firestore + update stock) ----------------
    const placeOrder = async (paymentResponse, paymentOrder) => {
      const userIdToUse = String(
        user?.user_id || 
        user?.userUuid || 
        user?.userId || 
        user?.uid || 
        user?.id || 
        ""
      ).trim().replace(/^:/, "");

      if (!userIdToUse) {
        console.error("[Checkout-Error] No valid User ID found during placeOrder:", user);
        throw new Error("User must be logged in to place an order.");
      }

      if (!Array.isArray(itemsToCheckout) || itemsToCheckout.length === 0) {
        throw new Error("Cart is empty.");
      }

      try {
        await api.post("/payments/verify", {
          razorpay_order_id: paymentResponse.razorpay_order_id,
          razorpay_payment_id: paymentResponse.razorpay_payment_id,
          razorpay_signature: paymentResponse.razorpay_signature,
        });
        const orderResponse = await api.post("/orders", {
          razorpayOrderId: paymentResponse.razorpay_order_id,
          paymentId: paymentResponse.razorpay_payment_id,
        });
        const orderData = paymentOrder.orderData;
        const trustedItems = orderData.items.map((item) => ({
          ...item,
          qty: item.qty || item.quantity,
        }));

        // Post-order actions
        sendInvoiceEmail({
          ...orderData,
          orderId: orderResponse.data.orderId,
          fullname: orderData.clientName,
          cartItems: trustedItems,
        });
        await saveAddressAfterPayment();
        if (!checkoutProduct) clearCart();
      } catch (err) {
        console.error("Place order error:", err);
        throw err;
      }
    };

    // ---------------- Form submit -> start razorpay payment automatically ----------------
    const handleSubmit = async (e) => {
      e.preventDefault();

      if (!validateForm()) {
        toast.error("Please fix all errors in the form.");
        return;
      }

      if (!user) {
        toast.error("Please log in to place an order.");
        return;
      }

      // Stock pre-check before payment gateway (aggregating across all items for each product)
      const stockUsage = {};
      for (const item of itemsToCheckout) {
        const prodId = String(item.productId || (item.docId ? item.docId.split("_")[0] : item.id) || "");
        const matchedProduct = allProducts?.find((p) => String(p.id) === prodId || String(p.productId) === prodId);
        const isCombo = item.category === "Combo" || item.type === "combo" || matchedProduct?.category === "Combo" || matchedProduct?.type === "combo";
        const availableStock = Number(matchedProduct?.stock ?? matchedProduct?.totalStock ?? item.stock ?? item.totalStock ?? 0);
        const qty = parseInt(item.qty || item.quantity || 1, 10);

        if (!stockUsage[prodId]) {
          stockUsage[prodId] = {
            name: item.name,
            isCombo,
            availableStock,
            totalQty: 0,
            totalGrams: 0
          };
        }
        stockUsage[prodId].totalQty += qty;
        if (!isCombo) {
          const weightStr = item.selectedWeight || item.weight || item.weights?.[0];
          stockUsage[prodId].totalGrams += parseWeightToGrams(weightStr) * qty;
        }
      }

      for (const [, usage] of Object.entries(stockUsage)) {
        if (usage.availableStock <= 0) {
          toast.error(`"${usage.name}" is out of stock. Please remove it to proceed.`);
          return;
        }

        if (usage.isCombo) {
          if (usage.totalQty > usage.availableStock) {
            toast.error(`Out of Stock. Only ${formatStockDisplay(usage.availableStock, true)} available for combo "${usage.name}".`);
            return;
          }
        } else {
          if (usage.totalGrams > usage.availableStock) {
            toast.error(
              `Only ${formatStockDisplay(usage.availableStock, false)} available for "${usage.name}". Your order requires ${formatStockDisplay(usage.totalGrams, false)}. Please adjust quantity.`
            );
            return;
          }
        }
      }

      setIsPlacingOrder(true);
      setProcessingMessage("Calculating your order securely...");

      try {
        const paymentOrderResponse = await api.post("/payments/order", {
          items: itemsToCheckout.map((item) => ({
            productId: String(item.productId || (item.docId ? item.docId.split("_")[0] : null) || item.id || ""),
            type: String(item.type || "").toLowerCase().includes("combo") ||
              String(item.category || "").toLowerCase().includes("combo") ? "combo" : "single",
            selectedWeight: item.selectedWeight || item.weight || item.weights?.[0] || "",
            quantity: parseInt(item.qty || item.quantity || 1, 10),
          })),
          shippingAddress: form,
          location: { lat: deliveryInfo.lat, lng: deliveryInfo.lng },
          couponCode: appliedCoupon?.code || null,
        });
        const paymentOrder = paymentOrderResponse.data;
        const orderData = paymentOrder.orderData;
        const validDeliveryQuote =
          orderData.deliveryPricingMethod === "weight-per-started-kg" &&
          Number(orderData.deliveryRatePerKg) === shippingRatePerKg &&
          Number(orderData.deliveryWeightUnits) === shippingWeightUnits &&
          Math.round(Number(orderData.shippingCharge || 0) * 100) === Math.round(shippingCost * 100) &&
          Math.round(Number(orderData.totalAmount || 0) * 100) === Number(paymentOrder.amount);
        if (!validDeliveryQuote) {
          setServerQuote(null);
          setIsPlacingOrder(false);
          toast.error("The payment server has outdated delivery rates. Restart or redeploy the latest backend before accepting payments.");
          return;
        }

        const previousAmounts = serverQuote || {
          subtotalAmount: subtotal,
          discountAmount: couponDiscount,
          shippingCharge: shippingCost,
          totalAmount: finalAmount,
        };
        const changedAmounts = ["subtotalAmount", "discountAmount", "shippingCharge", "totalAmount"]
          .some((key) => Math.round(Number(previousAmounts[key] || 0) * 100) !== Math.round(Number(orderData[key] || 0) * 100));
        const changedItemPrices = itemsToCheckout.some((item, index) => {
          const currentPrice = getQuotedItemPrice(item, index, serverQuote?.items);
          const quotedPrice = Number(orderData.items?.[index]?.price);
          return Number.isFinite(quotedPrice) && Math.round(currentPrice * 100) !== Math.round(quotedPrice * 100);
        });
        setServerQuote(orderData);
        if (changedAmounts || changedItemPrices) {
          setIsPlacingOrder(false);
          toast.error("Your prices or delivery charge changed. Review the updated order total and continue again.");
          return;
        }
        setProcessingMessage("Opening secure payment...");

        // create and append razorpay script
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";

        // If script fails to load, reset processing state
        script.onerror = () => {
          setIsPlacingOrder(false);
          toast.error("Failed to load payment gateway. Please try again.");
        };

        script.onload = () => {
          const options = {
            key: paymentOrder.keyId,
            amount: paymentOrder.amount,
            currency: paymentOrder.currency,
            order_id: paymentOrder.razorpayOrderId,
            name: "Kavi DryFruits",
            description: "Order Payment",
            handler: async (response) => {
              try {
                setProcessingMessage("Payment successful. Finalizing your order...");
                await placeOrder(response, paymentOrder);
                toast.success("Order placed successfully!");
                setIsPlacingOrder(false);
                navigate("/account", { state: { goToOrders: true } });
              } catch (err) {
                console.error("Payment verification or order finalization failed:", err.response?.status || err.message);
                toast.error("We could not confirm the payment and order. Contact support if payment was deducted.");
                setIsPlacingOrder(false);
              }
            },
            prefill: {
              name: form.fullname,
              email: form.email,
              contact: form.contact,
            },
            notes: {
              address: `${form.street}, ${form.city}, ${form.state}, ${form.zip}`,
            },
            theme: { color: "#388e3c" },
            // IMPORTANT: if user closes/dismisses the payment popup, reset the state
            modal: {
              ondismiss: function () {
                setIsPlacingOrder(false);
                toast.error("Payment cancelled.");
              },
            },
          };

          const rzp = new window.Razorpay(options);

          // Optional: handle explicit payment failure event if SDK supports it
          try {
            if (rzp && typeof rzp.on === "function") {
              rzp.on("payment.failed", function (response) {
                console.error("Razorpay payment failed", response);
                setIsPlacingOrder(false);
                toast.error("Payment failed. Please try again.");
              });
            }
          } catch (err) {
            console.warn("Could not attach payment.failed listener:", err);
          }

          rzp.open();
        };

        document.body.appendChild(script);
      } catch (err) {
        console.error("Payment error:", err);
        const errorMessage = err.response?.status === 404
          ? "Checkout API is missing. Restart the backend or deploy the updated API."
          : err.response?.data?.message || "Something went wrong while starting payment.";
        toast.error(errorMessage);
        setIsPlacingOrder(false);
      }
    };

    const indianStates = [
      "Andhra Pradesh",
      "Arunachal Pradesh",
      "Assam",
      "Bihar",
      "Chhattisgarh",
      "Delhi",
      "Goa",
      "Gujarat",
      "Haryana",
      "Himachal Pradesh",
      "Jammu & Kashmir",
      "Jharkhand",
      "Karnataka",
      "Kerala",
      "Madhya Pradesh",
      "Maharashtra",
      "Manipur",
      "Meghalaya",
      "Mizoram",
      "Nagaland",
      "Odisha",
      "Punjab",
      "Rajasthan",
      "Sikkim",
      "Tamil Nadu",
      "Telangana",
      "Tripura",
      "Uttarakhand",
      "Uttar Pradesh",
      "West Bengal",
      "Andaman & Nicobar",
      "Chandigarh",
      "Dadra & Nagar Haveli",
      "Daman & Diu",
      "Lakshadweep",
      "Puducherry",
    ];

    return (
      <>
      <Helmet>
    <title>Shop Premium Dry Fruits, Nuts, Dates & Seeds | Kavi’s Dry Fruits Tirupattur</title>

    <meta
      name="description"
      content="Buy premium dry fruits, nuts, seeds, raisins, dates and combo packs at best prices. Fresh quality delivered across Tamil Nadu and India. Contact +91 94895 93504. Tirupattur 635653."
    />

    <meta
      name="keywords"
      content="
        dry fruits shop, buy dry fruits online, almonds online, cashews online, pistachios online, dates online, raisins online, premium dry fruits store,
        fresh dry fruits Tirupattur, Tirupattur dry fruits, dry fruits 635653, dry fruits Tamil Nadu,
        dry fruits Chennai, dry fruits Coimbatore, dry fruits Madurai, dry fruits Vellore, dry fruits Salem,
        dry fruits Krishnagiri, dry fruits Dharmapuri, dry fruits Erode, dry fruits Tirunelveli,
        dry fruits Kanyakumari, dry fruits Tiruvannamalai, dry fruits Namakkal, dry fruits Trichy,
        dry fruits Thanjavur, dry fruits Cuddalore, dry fruits Dindigul, dry fruits Kanchipuram,
        buy nuts online India, premium nuts store, healthy snacks online, organic dry fruits,
        big size cashews W180, premium almonds, roasted pistachios, family pack dry fruits,
        dry fruits combo pack, Tamil Nadu pincode delivery, dry fruits shop phone number +91 94895 93504
      "
    />

    <link rel="canonical" href="https://kavisdryfruits.com/shop" />

    <meta property="og:title" content="Shop Premium Dry Fruits & Nuts – Kavi’s Dry Fruits Tirupattur" />
    <meta property="og:description" content="Premium almonds, cashews, pista, dates & seeds delivered across Tamil Nadu & India. Contact +91 94895 93504." />
    <meta property="og:url" content="https://kavisdryfruits.com/shop" />
    <meta property="og:type" content="website" />
  </Helmet>

        <header className="border-b border-emerald-100 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-slate-500 transition hover:text-emerald-700"
            >
              <FiArrowLeft />
              Continue shopping
            </button>
            <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Secure checkout</p>
                <h1 className="text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">Complete your order</h1>
                <p className="mt-2 text-sm text-slate-500">Review your items and delivery details before payment.</p>
              </div>
              <div className="flex items-center gap-2 self-start rounded-full border border-emerald-100 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 sm:self-auto">
                <FiShield className="h-4 w-4" />
                Secure payment
              </div>
            </div>
            <div className="mt-7 flex max-w-2xl items-center gap-3 text-xs font-bold sm:gap-5">
              <div className="flex items-center gap-2 text-emerald-700">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white"><FiCheck /></span>
                <span>Cart</span>
              </div>
              <span className="h-px flex-1 bg-emerald-200" />
              <div className="flex items-center gap-2 text-emerald-800">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 ring-1 ring-emerald-300">2</span>
                <span>Delivery</span>
              </div>
              <span className="h-px flex-1 bg-slate-200" />
              <div className="flex items-center gap-2 text-slate-400">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100">3</span>
                <span>Payment</span>
              </div>
            </div>
          </div>
        </header>
        {isPlacingOrder && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 px-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-2xl">
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
                <svg className="h-9 w-9 animate-spin text-green-700" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                  <path className="opacity-90" fill="currentColor" d="M12 2a10 10 0 0 1 10 10h-3a7 7 0 0 0-7-7V2Z" />
                </svg>
              </div>
              <h2 className="text-xl font-bold text-slate-900">Please wait</h2>
              <p className="mt-2 text-sm text-slate-600">{processingMessage}</p>
              <p className="mt-4 text-xs font-medium text-slate-400">Do not close or refresh this page.</p>
            </div>
          </div>
        )}
        <main className="min-h-screen bg-gradient-to-b from-emerald-50/70 via-slate-50 to-white px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.35fr)] lg:gap-8">

          <aside className="w-full space-y-5 lg:sticky lg:top-28">
            <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-7 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Your order</p>
                  <h2 className="mt-1 text-xl font-black text-slate-900">Items in your bag</h2>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">
                  {itemsToCheckout.length} {itemsToCheckout.length === 1 ? "item" : "items"}
                </span>
              </div>

              {itemsToCheckout.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                  <FiShoppingBag className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-3 font-bold text-slate-800">Your bag is empty</p>
                  <p className="mt-1 text-sm text-slate-500">Add some favourites before checking out.</p>
                </div>
              ) : (
                <div className="max-h-[440px] space-y-3 overflow-y-auto pr-1">
                  {itemsToCheckout.map((item, index) => {
                    const itemKey = getItemKey(item, index);
                    const productImage =
                      item?.image ||
                      item?.img ||
                      item?.imageURL ||
                      item?.imageUrl ||
                      item?.photo ||
                      (item?.images && item.images[0]) ||
                      "/images/default-product.png";
                    const qty = parseInt(item.qty || item.quantity || 1, 10) || 1;
                    const price = getQuotedItemPrice(item, index, serverQuote?.items);
                    const itemTotal = price * qty;
                    const prodId = String(item.productId || (item.docId ? item.docId.split("_")[0] : item.id) || "");
                    const matchedProduct = allProducts?.find((product) =>
                      String(product.id) === prodId || String(product.productId) === prodId
                    );
                    const isCombo =
                      item.category === "Combo" ||
                      item.type === "combo" ||
                      matchedProduct?.category === "Combo" ||
                      matchedProduct?.type === "combo";
                    const availableStock = Number(
                      matchedProduct?.stock ?? matchedProduct?.totalStock ?? item.stock ?? item.totalStock ?? 0
                    );
                    const totalRequested = itemsToCheckout
                      .filter((entry) => {
                        const entryId = String(entry.productId || (entry.docId ? entry.docId.split("_")[0] : entry.id) || "");
                        return entryId === prodId;
                      })
                      .reduce((total, entry) => {
                        const entryQty = parseInt(entry.qty || entry.quantity || 1, 10) || 1;
                        if (isCombo) return total + entryQty;
                        return total + parseWeightToGrams(entry.selectedWeight || entry.weight || entry.weights?.[0]) * entryQty;
                      }, 0);
                    const exceedsStock = availableStock > 0 && totalRequested > availableStock;
                    const lowStock = !exceedsStock && isLowStock(availableStock, isCombo);

                    return (
                      <article key={itemKey} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:gap-4 sm:p-4">
                        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:h-24 sm:w-24">
                          <img
                            src={productImage}
                            alt={`${item.name} - Kavi's Dry Fruits`}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="line-clamp-2 text-sm font-bold leading-5 text-slate-900 sm:text-base">{item.name}</h3>
                              <p className="mt-1 text-xs text-slate-500">
                                {item.selectedWeight || item.weight || (isCombo ? "Gift combo" : "Premium quality")}
                              </p>
                            </div>
                            <p className="shrink-0 text-sm font-black text-slate-900">₹{itemTotal.toFixed(2)}</p>
                          </div>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 p-1">
                              <button
                                type="button"
                                onClick={() => updateQty(itemKey, -1)}
                                aria-label={`Decrease quantity of ${item.name}`}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition hover:bg-white hover:text-emerald-700"
                              >
                                <FiMinus className="h-3.5 w-3.5" />
                              </button>
                              <input
                                type="number"
                                value={qty}
                                onChange={(event) => setQty(itemKey, event.target.value)}
                                min={1}
                                aria-label={`Quantity of ${item.name}`}
                                className="w-9 border-0 bg-transparent p-0 text-center text-sm font-bold text-slate-800 focus:ring-0"
                              />
                              <button
                                type="button"
                                onClick={() => updateQty(itemKey, 1)}
                                aria-label={`Increase quantity of ${item.name}`}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-slate-600 transition hover:bg-white hover:text-emerald-700"
                              >
                                <FiPlus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <span className="text-xs font-medium text-slate-500">₹{price.toFixed(2)} each</span>
                          </div>
                          {availableStock <= 0 ? (
                            <p className="mt-2 text-xs font-semibold text-rose-600">Currently out of stock</p>
                          ) : exceedsStock ? (
                            <p className="mt-2 text-xs font-semibold text-rose-600">
                              Requested quantity exceeds available stock ({formatStockDisplay(availableStock, isCombo)})
                            </p>
                          ) : lowStock ? (
                            <p className="mt-2 text-xs font-semibold text-amber-600">
                              Only {formatStockDisplay(availableStock, isCombo)} available
                            </p>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <div className="my-7 h-px bg-slate-100" />

              <div className="space-y-4 font-medium">
                <h3 className="text-lg font-black text-slate-900">Order summary</h3>
                <div className="flex justify-between text-sm text-slate-500">
                  <span>Subtotal</span>
                  <span className="font-semibold text-slate-700">₹{displayedSubtotal.toFixed(2)}</span>
                </div>

                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                  <label className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-800">
                    <FiTag className="h-4 w-4" />
                    Discount code
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(event) => setCouponCode(event.target.value.toUpperCase())}
                      placeholder="Enter your code"
                      disabled={Boolean(appliedCoupon)}
                      className="min-w-0 flex-1 rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none transition placeholder:font-normal placeholder:text-slate-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 disabled:bg-emerald-50"
                    />
                    {appliedCoupon ? (
                      <button
                        type="button"
                        onClick={handleRemoveCoupon}
                        className="rounded-xl bg-white px-4 text-xs font-bold text-rose-600 ring-1 ring-rose-200 transition hover:bg-rose-50"
                      >
                        Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleApplyCoupon}
                        className="rounded-xl bg-emerald-800 px-4 text-xs font-bold text-white transition hover:bg-emerald-900"
                      >
                        Apply
                      </button>
                    )}
                  </div>
                  {appliedCoupon && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <FiCheck className="h-4 w-4" />
                      {appliedCoupon.code} applied
                    </p>
                  )}
                </div>

              {/* 3. Discount (Conditional) */}
              {displayedDiscount > 0 && (
                <div className="flex justify-between text-sm font-semibold text-emerald-700">
                  <span>Discount</span>
                  <span>-₹{displayedDiscount.toFixed(2)}</span>
                </div>
              )}

              {/* 4. Shipping */}
              <div className="flex justify-between text-sm text-slate-500">
                <span>
                  Delivery
                  {shippingRatePerKg > 0 && (
                    <span className="ml-1 text-xs">
                      ({shippingWeightUnits} x 1000 g at ₹{shippingRatePerKg}/1000 g)
                    </span>
                  )}
                </span>
                <span className="font-semibold text-slate-700">₹{displayedShippingCharge.toFixed(2)}</span>
              </div>

              <div className="border-t border-dashed border-slate-200 pt-4" />

              {/* 5. Final Total */}
              <div className="flex items-end justify-between">
                <span>Total Amount</span>
                <span className="text-2xl font-black tracking-tight text-emerald-700">₹{displayedAmount.toFixed(2)}</span>
              </div>

              {/* 6. Extra Info (Separated) */}
              <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Order details</p>
                <div className="flex justify-between text-xs font-semibold text-slate-500">
                  <span>Items</span>
                  <span>{itemsToCheckout.reduce((total, item) => total + (parseInt(item.qty || item.quantity || 1, 10) || 1), 0)}</span>
                </div>
                <div className="flex justify-between text-xs font-semibold text-slate-500">
                  <span>Estimated weight</span>
                  <span>{totalWeightGrams.toLocaleString()} g</span>
                </div>
              </div>

              {/* Delivery Details */}
              <div className="relative overflow-hidden rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-white p-4">
                {isCalculatingDelivery && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 backdrop-blur-[1px]">
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
                  </div>
                )}
                <h3 className="mb-4 flex items-center gap-2 font-bold text-slate-900">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-emerald-700 shadow-sm"><FiTruck /></span>
                  Delivery estimate
                  {deliveryInfo.distance > 0 && <span className="ml-auto rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-800">Ready</span>}
                </h3>
                <div className="space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-4">
                    <span className="text-slate-500">From store</span>
                    <span className="text-right font-semibold text-slate-800">{shippingSettings.store_city || "Tirupattur"}, {shippingSettings.store_zip}</span>
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <span className="flex shrink-0 items-center gap-1 text-slate-500"><FiMapPin /> Deliver to</span>
                    <span className="max-w-[65%] text-right font-semibold text-slate-800">{deliveryInfo.areaName || "Add your address"}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 border-t border-emerald-100 pt-3">
                    <div>
                      <p className="text-slate-500">Distance</p>
                      <p className="mt-1 font-bold text-slate-800">{deliveryInfo.distance} km</p>
                    </div>
                    <div className="text-right">
                      <p className="text-slate-500">Estimated time</p>
                      <p className="mt-1 font-bold text-slate-800">{deliveryInfo.time}</p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-2xl bg-slate-900 p-4 text-white">
                <FiShield className="h-5 w-5 shrink-0 text-emerald-300" />
                <div>
                  <p className="text-xs font-bold">Safe and secure payment</p>
                  <p className="mt-0.5 text-[11px] text-slate-300">Your payment is processed securely by Razorpay.</p>
                </div>
              </div>
              </div>
            </section>
          </aside>

          <form
            id="checkout-form"
            onSubmit={handleSubmit}
            className="space-y-7 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
          >
            <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-center">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Delivery details</p>
                <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900">Where should we send it?</h2>
                <p className="mt-1 text-sm text-slate-500">Enter the address for this order.</p>
              </div>
              <button
                type="button"
                onClick={fetchCurrentLocation}
                disabled={isCalculatingDelivery}
                className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto"
              >
                <FiMapPin className="h-4 w-4" />
                Use My Location
              </button>
            </div>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800">Saved addresses</h3>
                {savedAddresses.length > 0 && (
                  <span className="text-xs font-medium text-slate-400">Choose to autofill</span>
                )}
              </div>
              {savedAddresses.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {savedAddresses.map((addr, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => autofillAddress(addr)}
                      className="group rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-400 hover:bg-emerald-50/50 focus:outline-none focus:ring-4 focus:ring-emerald-500/10"
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-bold text-slate-900">{addr.fullname}</span>
                        <FiMapPin className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-emerald-600" />
                      </span>
                      <span className="mt-1 block line-clamp-2 text-xs leading-5 text-slate-500">
                        {`${addr.street}, ${addr.city}, ${addr.state}, ${addr.zip}`}
                      </span>
                      <span className="mt-2 block text-[11px] font-medium text-slate-400">{addr.contact}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">No saved addresses yet. Your details can be saved after checkout.</p>
              )
              }
            </section>

            <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
              {["fullname", "email", "contact"].map((field) => {
                const labels = { fullname: "Full name", email: "Email address", contact: "Phone number" };
                const autocomplete = { fullname: "name", email: "email", contact: "tel" };
                return (
                  <div key={field}>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700">
                    {labels[field]} *
                  </label>
                  <input
                    type={field === "email" ? "email" : field === "contact" ? "tel" : "text"}
                    name={field}
                    value={form[field]}
                    onChange={handleChange}
                    onBlur={handleBlur}
                    autoComplete={autocomplete[field]}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                  />
                  {errors[field] && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors[field]}</p>}
                  </div>
                );
              })}

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">Street address *</label>
                <input
                  type="text"
                  name="street"
                  value={form.street}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  autoComplete="street-address"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                />
                {errors.street && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.street}</p>}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">City *</label>
                <input
                  type="text"
                  name="city"
                  value={form.city}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  autoComplete="address-level2"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                />
                {errors.city && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.city}</p>}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">State *</label>
                <select
                  name="state"
                  value={form.state}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  autoComplete="address-level1"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                >
                  <option value="">Select State</option>
                  {indianStates.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                {errors.state && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.state}</p>}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">Country *</label>
                <select
                  name="country"
                  value={form.country}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  autoComplete="country-name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                >
                  <option value="India">India</option>
                </select>
                {errors.country && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.country}</p>}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700">PIN code *</label>
                <input
                  type="text"
                  name="zip"
                  value={form.zip}
                  onChange={handleChange}
                  onBlur={handleBlur}
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="postal-code"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"
                />
                {errors.zip && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors.zip}</p>}
              </div>
            </div>

            <section className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 sm:p-5">
              <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-600">Payment method</p>
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-emerald-700 shadow-sm">
                  <FiCreditCard className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-900">Online payment</p>
                  <p className="mt-0.5 text-xs text-slate-500">UPI, cards, net banking and supported wallets</p>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-100">
                  RAZORPAY
                </span>
              </div>
            </section>

            <div className="space-y-3 border-t border-slate-100 pt-6">
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 px-5 py-4 text-sm font-bold text-white shadow-lg shadow-emerald-900/10 transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                disabled={isPlacingOrder || itemsToCheckout.length === 0}
              >
                <FiShield className="h-4 w-4" />
                Continue to secure payment
                <span className="ml-auto rounded-xl bg-white/15 px-3 py-1.5">₹{displayedAmount.toFixed(2)}</span>
              </button>
              <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-400">
                <FiCheck className="h-3.5 w-3.5 text-emerald-600" />
                Your order total is confirmed securely before payment.
              </p>
            </div>
          </form>

          </div>
        </main>
      </>
    );
  };

  export default Checkout;
