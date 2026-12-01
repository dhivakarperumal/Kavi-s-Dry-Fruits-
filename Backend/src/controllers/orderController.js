const db = require('../config/db');

const getOrders = async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM orders ORDER BY created_at DESC');
    const orderIds = rows.map(row => row.orderId);
    const itemsByOrderId = new Map();

    if (orderIds.length > 0) {
      const placeholders = orderIds.map(() => '?').join(',');
      const [items] = await db.query(
        `SELECT * FROM order_items WHERE order_id IN (${placeholders})`,
        orderIds
      );

      for (const item of items) {
        const normalizedItem = {
          ...item,
          productId: item.product_id,
          qty: item.quantity,
          id: item.product_id,
          weight: item.weight
        };
        const orderItems = itemsByOrderId.get(item.order_id) || [];
        orderItems.push(normalizedItem);
        itemsByOrderId.set(item.order_id, orderItems);
      }
    }

    const parsedRows = rows.map(row => {
      const normalizedItems = itemsByOrderId.get(row.orderId) || [];
      return {
        ...row,
        shippingAddress: typeof row.shippingAddress === 'string' ? JSON.parse(row.shippingAddress || '{}') : row.shippingAddress,
        items: normalizedItems,
        cartItems: normalizedItems,
        paymentMethod: row.paymentMode || row.paymentMethod || 'Online Payment',
        paymentStatus: row.paymentStatus || 'Paid'
      };
    });
    res.json(parsedRows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const getOrderById = async (req, res) => {
  try {
    const { id } = req.params;
    // Search by either orderId OR docketNumber
    const [rows] = await db.query('SELECT * FROM orders WHERE orderId = ? OR docketNumber = ?', [id, id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Order not found' });
    
    const row = rows[0];
    const [items] = await db.query('SELECT * FROM order_items WHERE order_id = ?', [row.orderId]);
    const normalizedItems = items.map(it => ({
      ...it,
      productId: it.product_id,
      qty: it.quantity,
      id: it.product_id,
      weight: it.weight
    }));
    
    const order = {
      ...row,
      shippingAddress: typeof row.shippingAddress === 'string' ? JSON.parse(row.shippingAddress || '{}') : row.shippingAddress,
      items: normalizedItems,
      cartItems: normalizedItems,
      paymentMethod: row.paymentMode || row.paymentMethod || 'Online Payment',
      paymentStatus: row.paymentStatus || 'Paid'
    };
    res.json(order);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const createOrder = async (req, res) => {
  const connection = await db.getConnection();
  let paymentAttemptId = null;
  try {
    await connection.beginTransaction();

    const isAdminManualOrder = String(req.user.role || '').toLowerCase() === 'admin' && !req.body.razorpayOrderId;
    let orderData = req.body;
    let verifiedPaymentId = req.body.paymentId || null;

    if (!isAdminManualOrder) {
      const razorpayOrderId = String(req.body.razorpayOrderId || '');
      const requestedPaymentId = String(req.body.paymentId || '');
      const [attempts] = await connection.query(
        'SELECT id, paymentId, orderData, status FROM payment_attempts WHERE razorpayOrderId = ? AND userId = ? LIMIT 1 FOR UPDATE',
        [razorpayOrderId, req.user.userUuid || String(req.user.userId)]
      );
      const attempt = attempts[0];
      if (attempt?.status === 'completed' && attempt.paymentId === requestedPaymentId) {
        const [existingOrders] = await connection.query(
          'SELECT orderId FROM orders WHERE paymentId = ? LIMIT 1',
          [requestedPaymentId]
        );
        await connection.rollback();
        return res.json({ message: 'Order already created', orderId: existingOrders[0]?.orderId || null });
      }
      if (!attempt || attempt.status !== 'verified' || attempt.paymentId !== requestedPaymentId) {
        await connection.rollback();
        return res.status(403).json({ message: 'A verified payment is required to create this order.' });
      }

      orderData = typeof attempt.orderData === 'string'
        ? JSON.parse(attempt.orderData)
        : attempt.orderData;
      verifiedPaymentId = attempt.paymentId;
      paymentAttemptId = attempt.id;
    }

    const userId = req.user.userUuid || String(req.user.userId);
    const clientName = orderData.clientName || null;
    const clientPhone = orderData.clientPhone || null;
    const clientGST = orderData.clientGST || null;
    const email = orderData.email || null;
    const shippingAddress = orderData.shippingAddress || {};
    const area = orderData.area || null;
    const pincode = orderData.pincode || null;
    const lat = orderData.lat !== undefined ? orderData.lat : null;
    const lng = orderData.lng !== undefined ? orderData.lng : null;
    const distance = orderData.distance !== undefined ? orderData.distance : null;
    const delivery_charge = orderData.delivery_charge !== undefined ? orderData.delivery_charge : 0;
    const delivery_days = orderData.delivery_days !== undefined ? orderData.delivery_days : 0;
    const customerType = orderData.customerType || null;
    const paymentMode = isAdminManualOrder ? orderData.paymentMode || null : 'Online Payment';
    const paymentStatus = isAdminManualOrder ? orderData.paymentStatus || 'Pending' : 'Paid';
    const paymentId = verifiedPaymentId;
    const orderStatus = isAdminManualOrder ? orderData.orderStatus || 'Order Placed' : 'Order Placed';
    const shippingCharge = orderData.shippingCharge !== undefined ? orderData.shippingCharge : 0;
    const items = orderData.items || [];
    const gstAmount = orderData.gstAmount !== undefined ? orderData.gstAmount : 0;
    const totalAmount = orderData.totalAmount !== undefined ? orderData.totalAmount : 0;
    const docketNumber = isAdminManualOrder ? orderData.docketNumber || null : null;
    const cancelReason = isAdminManualOrder ? orderData.cancelReason || null : null;
    const couponCode = orderData.couponCode || null;

    // Generate sequential Order ID if not provided or to ensure format ORD0001
    let orderId = isAdminManualOrder ? orderData.orderId : null;
    if (!orderId || !orderId.startsWith('ORD')) {
      const [lastOrder] = await connection.query('SELECT orderId FROM orders WHERE orderId LIKE "ORD%" ORDER BY id DESC LIMIT 1');
      if (lastOrder.length === 0) {
        orderId = 'ORD0001';
      } else {
        const lastId = lastOrder[0].orderId;
        const lastNum = parseInt(lastId.replace('ORD', ''), 10);
        orderId = `ORD${String(lastNum + 1).padStart(4, '0')}`;
      }
    }

    // 1. Insert Order (Store empty items JSON to avoid packet size limits, use order_items table instead)
    const [result] = await connection.query(
      'INSERT INTO orders (orderId, userId, clientName, clientPhone, clientGST, email, shippingAddress, area, pincode, lat, lng, distance, delivery_charge, delivery_days, customerType, paymentMode, paymentStatus, paymentId, orderStatus, shippingCharge, items, gstAmount, totalAmount, docketNumber, cancelReason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [orderId, userId, clientName, clientPhone, clientGST, email, JSON.stringify(shippingAddress), area, pincode, lat, lng, distance, delivery_charge, delivery_days, customerType, paymentMode, paymentStatus, paymentId, orderStatus, shippingCharge, '[]', gstAmount, totalAmount, docketNumber, cancelReason]
    );

    if (couponCode) {
      const [couponRows] = await connection.query(
        'SELECT id, usageLimit, usedCount FROM coupons WHERE UPPER(code) = UPPER(?) AND status = "active" FOR UPDATE',
        [couponCode]
      );

      if (couponRows.length > 0) {
        const usageLimit = Number(couponRows[0].usageLimit || 0);
        const usedCount = Number(couponRows[0].usedCount || 0);

        if (usageLimit > 0 && usedCount >= usageLimit) {
          throw new Error('Coupon usage limit reached');
        }

        await connection.query(
          'UPDATE coupons SET usedCount = usedCount + 1 WHERE id = ?',
          [couponRows[0].id]
        );
      }
    }

    // 2. Insert Order Items
    const parsedItems = Array.isArray(items) ? items : JSON.parse(items || '[]');
    for (const item of parsedItems) {
      const weight = item.selectedWeight || item.weight || item.totalWeight || '';
      const prodId = String(item.productId || (item.docId ? item.docId.split('_')[0] : item.id) || '');
      await connection.query(
        'INSERT INTO order_items (order_id, product_id, name, image, quantity, price, weight) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [orderId, prodId, item.name, item.image || item.images?.[0] || '', item.qty || item.quantity, item.price, weight]
      );
    }

    // 3. Insert Initial Tracking
    await connection.query(
      'INSERT INTO order_tracking (order_id, status) VALUES (?, ?)',
      [orderId, 'Order Placed']
    );

    // 4. Reduce Stock
    // Sort items by ID/Name BEFORE the loop to fully prevent deadlocks
    const sortedItems = [...parsedItems].sort((a, b) => 
      String(a.productId || a.id || "").localeCompare(String(b.productId || b.id || ""))
    );

    const affectedProductIds = new Set();
    const affectedProductNames = new Set();
    const affectedComboIds = new Set();

    for (const item of sortedItems) {
      const qty = parseInt(item.qty || item.quantity || 1, 10);
      const isCombo = (item.type === "combo") || 
                      (item.category || "").toLowerCase().includes("combo") || 
                      String(item.productId || item.id || "").startsWith("KPR");
      const table = isCombo ? 'combos' : 'products';
      
      const columns = isCombo ? 'productId, id, totalStock, comboDetails, comboItems' : 'productId, id, totalStock';
      const prodId = String(item.productId || (item.docId ? item.docId.split("_")[0] : item.id) || "");
      const altId = String(item.id || "");
      const itemName = String(item.name || "").trim();

      const [rows] = await connection.query(
        `SELECT ${columns} FROM ${table} 
         WHERE id = ? 
            OR TRIM(productId) = TRIM(?) 
            OR id = ? 
            OR TRIM(productId) = TRIM(?) 
            OR LOWER(TRIM(name)) = LOWER(TRIM(?))`, 
        [prodId, prodId, altId, altId, itemName]
      );
      
      if (rows.length > 0) {
        const productData = rows[0];
        let weightToSubtract = 0;

        if (isCombo) {
          affectedComboIds.add(productData.id);
          
          const amountToSubtract = qty; // PC based stock deduction

          await connection.query(
            `UPDATE combos SET totalStock = GREATEST(CAST(totalStock AS SIGNED) - ?, 0) WHERE id = ? OR TRIM(productId) = TRIM(?)`, 
            [amountToSubtract, productData.id, productData.productId]
          );
        } else {
          affectedProductIds.add(productData.id);
          const weightStr = String(item.weight || item.selectedWeight || "").toLowerCase().trim();
          let weightPerUnit = 0;
          const match = weightStr.match(/^([\d.]+)\s*(kg|k|g|gm|gram|grams)?$/i);
          if (match) {
            const amount = parseFloat(match[1]);
            const unit = (match[2] || "g").toLowerCase();
            if (["kg", "k", "kilogram", "kilograms"].includes(unit)) {
              weightPerUnit = Math.round(amount * 1000);
            } else {
              weightPerUnit = Math.round(amount);
            }
          } else {
            let parsed = parseFloat(weightStr) || 0;
            if (weightStr.includes("kg")) parsed *= 1000;
            weightPerUnit = Math.round(parsed);
          }

          const totalWeightToSubtract = qty * weightPerUnit;
          
          await connection.query(
            `UPDATE products SET totalStock = GREATEST(CAST(totalStock AS SIGNED) - ?, 0) WHERE id = ?`, 
            [totalWeightToSubtract, productData.id]
          );
        }
      }
    }

    if (paymentAttemptId) {
      const [updatedAttempt] = await connection.query(
        'UPDATE payment_attempts SET status = ? WHERE id = ? AND status = ?',
        ['completed', paymentAttemptId, 'verified']
      );
      if (updatedAttempt.affectedRows !== 1) {
        throw new Error('Payment attempt is no longer available for order creation.');
      }
    }

    await connection.commit();

    res.json({ id: result.insertId, message: 'Order created and stock updated', orderId });

    // Emit real-time event to connected admins safely (does not block or rollback order on error)
    try {
      const io = req.app.get('io');
      if (io) {
        io.to('admins').emit('newOrder', {
          orderId,
          clientName,
          totalAmount,
          orderStatus,
          paymentMode: paymentMode || 'Online Payment',
          paymentMethod: paymentMode || 'Online Payment',
          paymentStatus: paymentStatus || 'Paid',
          itemsCount: (parsedItems || []).length,
          createdAt: new Date()
        });

        // Check for low stock (<= 500g threshold) on affected items
        const lowStockAlerts = [];
        if (affectedProductIds.size > 0) {
          const ids = Array.from(affectedProductIds);
          const [lowProds] = await db.query(
            `SELECT productId, name, totalStock, category FROM products WHERE id IN (?) AND CAST(totalStock AS SIGNED) <= 500`,
            [ids]
          );
          lowStockAlerts.push(...lowProds);
        }
        if (affectedProductNames.size > 0) {
          const names = Array.from(affectedProductNames);
          const [lowNamedProds] = await db.query(
            `SELECT productId, name, totalStock, category FROM products WHERE TRIM(name) IN (?) AND CAST(totalStock AS SIGNED) <= 500`,
            [names]
          );
          for (const p of lowNamedProds) {
            if (!lowStockAlerts.some(a => String(a.productId) === String(p.productId))) {
              lowStockAlerts.push(p);
            }
          }
        }
        if (affectedComboIds.size > 0) {
          const comboIds = Array.from(affectedComboIds);
          const [lowCombos] = await db.query(
            `SELECT productId, name, totalStock, category FROM combos WHERE id IN (?) AND CAST(totalStock AS SIGNED) <= 500`,
            [comboIds]
          );
          lowStockAlerts.push(...lowCombos);
        }

        for (const item of lowStockAlerts) {
          io.to('admins').emit('lowStockAlert', {
            productId: item.productId,
            name: item.name,
            remainingStock: Number(item.totalStock || 0),
            category: item.category || 'Product',
            isOutOfStock: Number(item.totalStock || 0) <= 0,
            createdAt: new Date()
          });
        }
      }
    } catch (notifErr) {
      console.error('Error emitting order notifications / checking low stock:', notifErr.message);
    }
  } catch (error) {
    try { await connection.rollback(); } catch (rbErr) { console.error('Rollback failed:', rbErr.message); }
    console.error('Order creation failed:', error.message);
    if (!res.headersSent) {
      res.status(500).json({ message: 'Unable to create order.' });
    }
  } finally {
    connection.release();
  }
};

const updateOrder = async (req, res) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const { orderStatus, docketNumber, deliveryMethod, courierName, cancelReason } = req.body;
    const { id } = req.params;

    // Get orderId first
    const [orders] = await connection.query('SELECT orderId, userId FROM orders WHERE id = ?', [id]);
    let updatedOrder = null;
    if (orders.length > 0) {
      const orderId = orders[0].orderId;
      updatedOrder = orders[0];
      
      // Update the order with new status and optional tracking/cancel info
      await connection.query(
        'UPDATE orders SET orderStatus = ?, docketNumber = COALESCE(?, docketNumber), deliveryMethod = COALESCE(?, deliveryMethod), courierName = COALESCE(?, courierName), cancelReason = COALESCE(?, cancelReason) WHERE id = ?', 
        [orderStatus, docketNumber || null, deliveryMethod || null, courierName || null, cancelReason || null, id]
      );
      
      await connection.query('INSERT INTO order_tracking (order_id, status) VALUES (?, ?)', [orderId, orderStatus]);
    }

    await connection.commit();
    
    const io = req.app.get('io');
    if (io) {
      // Find the specific order to get its orderId
      const [updatedRows] = await db.query('SELECT orderId, userId FROM orders WHERE id = ?', [id]);
      if (updatedRows.length > 0) {
        const statusUpdate = {
          orderId: updatedRows[0].orderId,
          orderStatus,
          docketNumber,
          deliveryMethod,
          courierName
        };
        const recipientUserId = updatedRows[0].userId;
        if (recipientUserId) {
          io.to(`user-${recipientUserId}`).emit('orderStatusUpdated', statusUpdate);
        }
      }
    }

    if (updatedOrder && !updatedOrder.userId) {
      console.warn(`Order ${updatedOrder.orderId} has no userId; status notification was not targeted.`);
    }

    res.json({ message: 'Order updated' });
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
};

const deleteOrder = async (req, res) => {
  try {
    await db.query('DELETE FROM orders WHERE id = ?', [req.params.id]);
    res.json({ message: 'Order deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const getUserOrders = async (req, res) => {
  try {
    const { userId } = req.params;
    const [rows] = await db.query('SELECT * FROM orders WHERE userId = ? ORDER BY created_at DESC', [userId]);
    
    const ordersWithItems = await Promise.all(rows.map(async (row) => {
      const [items] = await db.query('SELECT * FROM order_items WHERE order_id = ?', [row.orderId]);
      const normalizedItems = items.map(it => ({
        ...it,
        productId: it.product_id,
        qty: it.quantity,
        id: it.product_id,
        weight: it.weight
      }));
      return {
        ...row,
        shippingAddress: typeof row.shippingAddress === 'string' ? JSON.parse(row.shippingAddress || '{}') : row.shippingAddress,
        items: normalizedItems,
        cartItems: normalizedItems,
        paymentMethod: row.paymentMode || row.paymentMethod || 'Online Payment',
        paymentStatus: row.paymentStatus || 'Paid',
        date: row.created_at
      };
    }));
    
    res.json(ordersWithItems);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const getOrderTracking = async (req, res) => {
  try {
    const { id } = req.params;
    const [orders] = await db.query('SELECT orderId FROM orders WHERE orderId = ? OR docketNumber = ?', [id, id]);
    if (orders.length === 0) return res.json([]);
    const realOrderId = orders[0].orderId;

    const [rows] = await db.query('SELECT * FROM order_tracking WHERE order_id = ? ORDER BY updated_at ASC', [realOrderId]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const updateLocation = async (req, res) => {
  try {
    const { orderId, agentId, lat, lng } = req.body;
    await db.query(
      'INSERT INTO delivery_locations (order_id, agent_id, lat, lng) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng)',
      [orderId, agentId, lat, lng]
    );
    res.json({ message: 'Location updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const getOrderLocation = async (req, res) => {
  try {
    const { id } = req.params;
    const [orders] = await db.query('SELECT orderId FROM orders WHERE orderId = ? OR docketNumber = ?', [id, id]);
    if (orders.length === 0) return res.json(null);
    const realOrderId = orders[0].orderId;

    const [rows] = await db.query(
      'SELECT dl.*, da.name as agentName, da.phone as agentPhone FROM delivery_locations dl LEFT JOIN delivery_agents da ON dl.agent_id = da.id WHERE dl.order_id = ? ORDER BY dl.updated_at DESC LIMIT 1',
      [realOrderId]
    );
    res.json(rows[0] || null);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

module.exports = { 
  getOrders, 
  getOrderById,
  createOrder, 
  updateOrder, 
  deleteOrder, 
  getUserOrders, 
  getOrderTracking, 
  updateLocation, 
  getOrderLocation 
};
