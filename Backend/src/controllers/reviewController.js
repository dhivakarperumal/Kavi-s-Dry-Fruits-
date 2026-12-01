const db = require('../config/db');
const crypto = require('crypto');

const createReviewId = () => {
    return 'REV-' + crypto.randomBytes(4).toString('hex').toUpperCase();
};

exports.getReviews = async (req, res) => {
    try {
        const [rows] = await db.query('SELECT * FROM reviews ORDER BY created_at DESC');
        res.json(rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Server error' });
    }
};

exports.addReview = async (req, res) => {
    try {
        const { productId, productName, userName, user, comment: bodyComment, image, orderId, rating } = req.body;
        const finalUserName = userName || user || 'Anonymous';
        const finalComment = bodyComment || req.body.comment || 'No comment provided';
        const reviewId = createReviewId();
        const authenticatedUserId = req.user?.userUuid || null;

        if (orderId && authenticatedUserId) {
            const [orders] = await db.query(
                'SELECT orderId FROM orders WHERE orderId = ? AND userId = ? LIMIT 1',
                [orderId, authenticatedUserId]
            );
            if (orders.length === 0) {
                return res.status(403).json({ message: 'You may only review your own orders.' });
            }

            const [existingReviews] = await db.query(
                'SELECT id, reviewId, comment FROM reviews WHERE userId = ? AND orderId = ? LIMIT 1',
                [authenticatedUserId, orderId]
            );
            if (existingReviews.length > 0) {
                return res.status(409).json({
                    message: 'You have already reviewed this order.',
                    review: existingReviews[0]
                });
            }
        }

        const [result] = await db.query(
            'INSERT INTO reviews (reviewId, productId, productName, userName, comment, image, selected, userId, orderId, rating) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [reviewId, req.params.id || productId || null, productName || null, finalUserName, finalComment, image || null, false, authenticatedUserId, authenticatedUserId ? orderId || null : null, Number(rating) || 0]
        );

        res.status(201).json({ id: result.insertId, reviewId, message: 'Review added' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Server error' });
    }
};

exports.updateReview = async (req, res) => {
    try {
        const { id } = req.params;
        const { productId, productName, userName, comment, image, selected, rating } = req.body;

        await db.query(
            'UPDATE reviews SET productId = ?, productName = ?, userName = ?, comment = ?, image = ?, selected = ?, rating = ? WHERE id = ?',
            [productId || null, productName || null, userName, comment, image || null, selected || false, rating || 0, id]
        );

        res.json({ message: 'Review updated' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Server error' });
    }
};

exports.deleteReview = async (req, res) => {
    try {
        const { id } = req.params;
        await db.query('DELETE FROM reviews WHERE id = ?', [id]);
        res.json({ message: 'Review deleted' });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Server error' });
    }
};
