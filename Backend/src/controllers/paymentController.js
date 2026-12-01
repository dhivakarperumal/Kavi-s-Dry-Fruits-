const axios = require('axios');
const crypto = require('crypto');
const db = require('../config/db');
const { verifyRazorpaySignature } = require('../utils/paymentSignature');
const { getComboPrice } = require('../utils/paymentPricing');
const { calculateShippingCharge } = require('../utils/shippingPricing');

const parseJson = (value, fallback) => {
  if (!value) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

const toPaise = (value) => Math.round(Number(value) * 100);
const toRupees = (value) => Number((value / 100).toFixed(2));
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const weightInGrams = (value) => {
  const match = String(value || '').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(kg|k|g|gm|gram|grams)?$/);
  if (!match) return 0;
  const amount = Number(match[1]);
  return ['kg', 'k'].includes(match[2]) ? amount * 1000 : amount;
};

const activeStatus = (value) => String(value || '').trim().toLowerCase() === 'active';

const getCatalogItem = async (item, index) => {
  const itemId = String(item?.productId || item?.id || '').trim();
  const requestedType = String(item?.type || item?.category || 'single').toLowerCase();
  const isCombo = requestedType.includes('combo');
  const table = isCombo ? 'combos' : 'products';
  const columns = isCombo
    ? '*'
    : 'id, productId, name, images, variants, totalStock, status';

  if (!itemId || itemId.length > 100) throw fail(400, `Invalid product at item ${index + 1}.`);

  let [rows] = await db.query(
    `SELECT ${columns} FROM ${table} WHERE productId = ? LIMIT 1`,
    [itemId]
  );
  if (rows.length === 0) {
    [rows] = await db.query(
      `SELECT ${columns} FROM ${table} WHERE CAST(id AS CHAR) = ? LIMIT 1`,
      [itemId]
    );
  }
  const product = rows[0];
  if (!product || !activeStatus(product.status)) {
    throw fail(400, 'One or more products are unavailable.');
  }

  const quantity = Number(item.quantity ?? item.qty);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    throw fail(400, `Invalid quantity for ${product.name}.`);
  }

  const images = parseJson(product.images, []);
  const image = Array.isArray(images) ? images[0] || '' : '';
  let selectedWeight = String(item.selectedWeight || item.weight || '').trim();
  let price;
  let weightGrams;

  if (isCombo) {
    const details = parseJson(product.comboDetails, {});
    const comboItems = parseJson(product.comboItems, []);
    const comboComponents = Array.isArray(comboItems) ? comboItems : [];
    const comboWeightGrams = weightInGrams(details.totalWeight) || comboComponents.reduce(
      (total, comboItem) => total + weightInGrams(comboItem?.weight),
      0
    );
    price = getComboPrice(product, details);
    selectedWeight = selectedWeight || String(details.totalWeight || (comboWeightGrams > 0 ? `${comboWeightGrams}g` : 'Combo'));
    weightGrams = weightInGrams(selectedWeight) || comboWeightGrams;
  } else {
    const variantsValue = parseJson(product.variants, []);
    const variants = Array.isArray(variantsValue)
      ? variantsValue
      : Object.entries(variantsValue || {}).map(([weight, variant]) => ({ weight, ...variant }));
    const selectedGrams = weightInGrams(selectedWeight);
    const variant = variants.find((entry) => weightInGrams(entry.weight) === selectedGrams && selectedGrams > 0);
    if (!variant) throw fail(400, `The selected size for ${product.name} is unavailable.`);
    price = Number(variant.offerPrice || variant.price || variant.mrp || 0);
    weightGrams = selectedGrams;
  }

  if (!Number.isFinite(weightGrams) || weightGrams <= 0) {
    throw fail(400, `A valid shipping weight is unavailable for ${product.name}.`);
  }
  if (!Number.isFinite(price) || price <= 0) {
    throw fail(400, `A valid price is unavailable for ${product.name}.`);
  }

  const stock = Number(product.totalStock || 0);
  if (!Number.isFinite(stock) || stock <= 0) {
    throw fail(409, `${product.name} is out of stock.`);
  }

  return {
    id: String(product.productId),
    productId: String(product.productId),
    name: product.name,
    image,
    type: isCombo ? 'combo' : 'single',
    category: isCombo ? 'Combo' : 'General',
    selectedWeight,
    weight: selectedWeight,
    weightGrams,
    price: toRupees(toPaise(price)),
    qty: quantity,
    quantity,
    stock,
    stockUsage: isCombo ? quantity : weightInGrams(selectedWeight) * quantity,
    isCombo,
    databaseId: product.id,
  };
};

const getDiscountPaise = async (code, subtotalPaise) => {
  if (!code) return 0;
  if (typeof code !== 'string' || code.length > 50) throw fail(400, 'Invalid coupon code.');

  const [rows] = await db.query(
    'SELECT code, discountType, discountValue, minPurchase, usageLimit, usedCount, expiryDate, status FROM coupons WHERE UPPER(code) = UPPER(?) LIMIT 1',
    [code.trim()]
  );
  const coupon = rows[0];
  if (!coupon || String(coupon.status).toLowerCase() !== 'active') throw fail(400, 'Invalid or inactive coupon code.');
  if (coupon.expiryDate && new Date(coupon.expiryDate) < new Date()) throw fail(400, 'Coupon has expired.');
  if (Number(coupon.usageLimit || 0) > 0 && Number(coupon.usedCount || 0) >= Number(coupon.usageLimit)) {
    throw fail(400, 'Coupon usage limit reached.');
  }
  if (subtotalPaise < toPaise(coupon.minPurchase || 0)) throw fail(400, 'The coupon minimum purchase has not been met.');

  const value = Number(coupon.discountValue);
  if (!Number.isFinite(value) || value <= 0) throw fail(400, 'Invalid coupon configuration.');
  const discount = String(coupon.discountType).toLowerCase().includes('percent')
    ? Math.round(subtotalPaise * value / 100)
    : toPaise(value);
  return Math.min(subtotalPaise, discount);
};

const calculateDistanceKm = (lat1, lng1, lat2, lng2) => {
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLng = radians(lng2 - lng1);
  const value = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
};

const getDelivery = async (location, state, totalWeightGrams) => {
  const lat = Number(location?.lat);
  const lng = Number(location?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 5 || lat > 38 || lng < 68 || lng > 98) {
    throw fail(400, 'Select a valid delivery location before placing your order.');
  }

  const settingKeys = ['store_latitude', 'store_longitude', 'distance_buffer', 'distance_multiplier'];
  const [settingsRows] = await db.query(
    'SELECT setting_key, setting_value FROM site_settings WHERE setting_key IN (?)',
    [settingKeys]
  );
  const settings = Object.fromEntries(settingsRows.map((row) => [row.setting_key, row.setting_value]));
  const originLat = Number(settings.store_latitude || 11.6643);
  const originLng = Number(settings.store_longitude || 78.1460);
  let roadDistance = calculateDistanceKm(originLat, originLng, lat, lng) * 1.3;

  try {
    const response = await axios.get(
      `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${lng},${lat}?overview=false`,
      { timeout: 7000 }
    );
    const routeDistance = Number(response.data?.routes?.[0]?.distance);
    if (Number.isFinite(routeDistance) && routeDistance > 0) roadDistance = routeDistance / 1000;
  } catch {
    // Keep the same straight-line fallback used by checkout when routing is unavailable.
  }

  const multiplier = Math.max(0, Number(settings.distance_multiplier) || 1);
  const buffer = Math.max(0, Number(settings.distance_buffer) || 0);
  const distance = Math.ceil(roadDistance * multiplier + buffer);
  const deliveryEstimate = distance <= 15
    ? { days: 0 }
    : distance <= 100
      ? { days: 1 }
      : distance <= 400
        ? { days: 2 }
        : distance <= 1000
          ? { days: 4 }
          : { days: 7 };
  const { chargePaise, ratePerKg, weightUnits } = calculateShippingCharge(totalWeightGrams, state);

  return { chargePaise, distance, days: deliveryEstimate.days, lat, lng, ratePerKg, weightUnits };
};

const getRazorpayConfig = () => ({
  keyId: String(process.env.RAZORPAY_KEY_ID || '').trim(),
  keySecret: String(process.env.RAZORPAY_KEY_SECRET || ''),
});

const createPaymentOrder = async (req, res) => {
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return res.status(503).json({ message: 'Online payments are not configured. Contact support.' });
  }

  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 50) {
      throw fail(400, 'Add between 1 and 50 items to place an order.');
    }

    const address = req.body.shippingAddress || {};
    const customer = {
      fullname: String(address.fullname || '').trim().slice(0, 255),
      email: String(address.email || '').trim().slice(0, 255),
      contact: String(address.contact || '').replace(/\D/g, '').slice(0, 10),
      zip: String(address.zip || '').trim().slice(0, 10),
      city: String(address.city || '').trim().slice(0, 100),
      state: String(address.state || '').trim().slice(0, 100),
      street: String(address.street || '').trim().slice(0, 1000),
      country: String(address.country || 'India').trim().slice(0, 100),
    };
    if (
      !customer.fullname ||
      !/^\S+@\S+\.\S+$/.test(customer.email) ||
      !/^\d{10}$/.test(customer.contact) ||
      !/^\d{6}$/.test(customer.zip) ||
      !customer.city ||
      !customer.state ||
      !customer.street
    ) {
      throw fail(400, 'Provide valid customer and delivery details.');
    }

    const orderItems = [];
    const stockUsage = new Map();
    let subtotalPaise = 0;
    let totalWeightGrams = 0;
    for (const [index, item] of items.entries()) {
      const catalogItem = await getCatalogItem(item, index);
      subtotalPaise += toPaise(catalogItem.price) * catalogItem.qty;
      totalWeightGrams += catalogItem.weightGrams * catalogItem.qty;
      const stockKey = `${catalogItem.type}:${catalogItem.databaseId}`;
      const usage = stockUsage.get(stockKey) || { ...catalogItem, used: 0 };
      usage.used += catalogItem.stockUsage;
      stockUsage.set(stockKey, usage);
      orderItems.push({
        id: catalogItem.id,
        productId: catalogItem.productId,
        name: catalogItem.name,
        image: catalogItem.image,
        type: catalogItem.type,
        category: catalogItem.category,
        selectedWeight: catalogItem.selectedWeight,
        weight: catalogItem.weight,
        price: catalogItem.price,
        qty: catalogItem.qty,
        quantity: catalogItem.quantity,
      });
    }

    for (const usage of stockUsage.values()) {
      if (usage.used > usage.stock) throw fail(409, `Insufficient stock for ${usage.name}.`);
    }

    const discountPaise = await getDiscountPaise(req.body.couponCode || '', subtotalPaise);
    const delivery = await getDelivery(req.body.location, customer.state, totalWeightGrams);
    const totalPaise = subtotalPaise - discountPaise + delivery.chargePaise;
    if (totalPaise <= 0) throw fail(400, 'The order total must be greater than zero.');

    const userId = String(req.user.userUuid || req.user.userId);
    const orderData = {
      clientName: customer.fullname,
      clientPhone: customer.contact,
      email: customer.email,
      shippingAddress: customer,
      area: customer.city,
      pincode: customer.zip,
      lat: delivery.lat,
      lng: delivery.lng,
      distance: delivery.distance,
      delivery_charge: toRupees(delivery.chargePaise),
      delivery_days: delivery.days,
      deliveryPricingMethod: 'weight-per-started-kg',
      deliveryRatePerKg: delivery.ratePerKg,
      deliveryWeightUnits: delivery.weightUnits,
      customerType: 'Online Customer',
      paymentMode: 'Online Payment',
      orderStatus: 'Order Placed',
      shippingCharge: toRupees(delivery.chargePaise),
      items: orderItems,
      gstAmount: 0,
      couponCode: req.body.couponCode ? String(req.body.couponCode).trim() : null,
      subtotalAmount: toRupees(subtotalPaise),
      discountAmount: toRupees(discountPaise),
      totalAmount: toRupees(totalPaise),
    };
    const receipt = `kavi_${crypto.randomBytes(12).toString('hex')}`;
    const razorpayResponse = await axios.post(
      'https://api.razorpay.com/v1/orders',
      { amount: totalPaise, currency: 'INR', receipt },
      { auth: { username: keyId, password: keySecret }, timeout: 15000 }
    );

    await db.query(
      'INSERT INTO payment_attempts (userId, razorpayOrderId, amountPaise, orderData, status) VALUES (?, ?, ?, ?, ?)',
      [userId, razorpayResponse.data.id, totalPaise, JSON.stringify(orderData), 'created']
    );

    res.status(201).json({
      keyId,
      razorpayOrderId: razorpayResponse.data.id,
      amount: razorpayResponse.data.amount,
      currency: razorpayResponse.data.currency,
      orderData,
    });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
    console.error('Payment order initialization failed:', error.response?.status || error.code || 'provider/database error');
    res.status(502).json({ message: 'Unable to start secure payment. Please try again.' });
  }
};

const verifyPayment = async (req, res) => {
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return res.status(503).json({ message: 'Online payments are not configured. Contact support.' });
  }

  const orderId = String(req.body?.razorpay_order_id || '');
  const paymentId = String(req.body?.razorpay_payment_id || '');
  const signature = String(req.body?.razorpay_signature || '');
  if (
    !/^order_[A-Za-z0-9]+$/.test(orderId) ||
    !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
    !verifyRazorpaySignature(orderId, paymentId, signature, keySecret)
  ) {
    return res.status(400).json({ message: 'Payment signature is invalid.' });
  }

  try {
    const userId = String(req.user.userUuid || req.user.userId);
    const [attemptRows] = await db.query(
      'SELECT id, amountPaise, paymentId, status FROM payment_attempts WHERE razorpayOrderId = ? AND userId = ? LIMIT 1',
      [orderId, userId]
    );
    const attempt = attemptRows[0];
    if (!attempt) return res.status(404).json({ message: 'Payment order was not found.' });
    if (attempt.status === 'verified' || attempt.status === 'completed') {
      if (attempt.paymentId === paymentId) return res.json({ verified: true });
      return res.status(409).json({ message: 'Payment order has already been processed.' });
    }
    if (attempt.status !== 'created') return res.status(409).json({ message: 'Payment order has already been processed.' });

    const paymentResponse = await axios.get(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      { auth: { username: keyId, password: keySecret }, timeout: 15000 }
    );
    const payment = paymentResponse.data;
    if (
      payment.order_id !== orderId ||
      Number(payment.amount) !== Number(attempt.amountPaise) ||
      payment.currency !== 'INR' ||
      payment.status !== 'captured'
    ) {
      return res.status(400).json({ message: 'Payment has not been captured for this order amount.' });
    }

    const [result] = await db.query(
      'UPDATE payment_attempts SET status = ?, paymentId = ? WHERE id = ? AND status = ?',
      ['verified', paymentId, attempt.id, 'created']
    );
    if (result.affectedRows !== 1) {
      const [latestRows] = await db.query(
        'SELECT paymentId, status FROM payment_attempts WHERE id = ? LIMIT 1',
        [attempt.id]
      );
      if (
        ['verified', 'completed'].includes(latestRows[0]?.status) &&
        latestRows[0].paymentId === paymentId
      ) {
        return res.json({ verified: true });
      }
      return res.status(409).json({ message: 'Payment order has already been processed.' });
    }

    res.json({ verified: true });
  } catch (error) {
    console.error('Payment verification failed:', error.response?.status || error.code || 'provider/database error');
    res.status(502).json({ message: 'Unable to verify payment. Please contact support before retrying.' });
  }
};

module.exports = { createPaymentOrder, verifyPayment };
