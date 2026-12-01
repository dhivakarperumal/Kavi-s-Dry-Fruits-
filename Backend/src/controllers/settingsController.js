const db = require('../config/db');
const axios = require('axios');

const isValidIndiaCoordinate = (latitude, longitude) =>
  Number.isFinite(latitude) &&
  Number.isFinite(longitude) &&
  latitude >= 5 &&
  latitude <= 38 &&
  longitude >= 68 &&
  longitude <= 98;

const PUBLIC_SETTING_KEYS = new Set([
  'shipping_enabled',
  'shipping_amount',
  'store_latitude',
  'store_longitude',
  'store_address',
  'store_city',
  'store_zip',
  'store_state',
  'store_country',
  'distance_buffer',
  'distance_multiplier',
]);

const getSettings = async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM site_settings');
    const settings = {};
    rows.forEach(row => {
      settings[row.setting_key] = row.setting_value;
    });
    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const getPublicSettings = async (_req, res) => {
  try {
    const [rows] = await db.query(
      'SELECT setting_key, setting_value FROM site_settings WHERE setting_key IN (?)',
      [Array.from(PUBLIC_SETTING_KEYS)]
    );
    res.json(Object.fromEntries(rows.map((row) => [row.setting_key, row.setting_value])));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const updateSettings = async (req, res) => {
  try {
    const settings = req.body; // { key: value, ... }
    for (const [key, value] of Object.entries(settings)) {
      await db.query(
        'INSERT INTO site_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = ?',
        [key, String(value), String(value)]
      );
    }
    res.json({ message: 'Settings updated' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const getDistance = async (req, res) => {
  const originLat = Number(req.query.originLat);
  const originLng = Number(req.query.originLng);
  const destLat = Number(req.query.destLat);
  const destLng = Number(req.query.destLng);
  if (!isValidIndiaCoordinate(originLat, originLng) || !isValidIndiaCoordinate(destLat, destLng)) {
    return res.status(400).json({ message: 'Valid Indian origin and destination coordinates are required.' });
  }

  try {
    // Fetch settings for Google API Key
    const [settingsRows] = await db.query('SELECT * FROM site_settings WHERE setting_key = "google_maps_api_key"');
    const googleKey = settingsRows.length > 0 ? settingsRows[0].setting_value : null;

    let distance = 0;
    let method = 'OSRM';

    if (googleKey) {
      try {
        const googleRes = await axios.get(
          'https://maps.googleapis.com/maps/api/distancematrix/json',
          {
            params: {
              origins: `${originLat},${originLng}`,
              destinations: `${destLat},${destLng}`,
              key: googleKey,
            },
            timeout: 7000,
          }
        );
        if (googleRes.data.rows[0].elements[0].status === 'OK') {
          // distance is in meters
          distance = googleRes.data.rows[0].elements[0].distance.value / 1000;
          method = 'Google Maps';
        } else {
          throw new Error('Google Maps route not found');
        }
      } catch (err) {
        console.warn('Google Maps API failed, falling back to OSRM:', err.message);
      }
    }

    if (distance === 0) {
      // Fallback to OSRM
      const osrmRes = await axios.get(
        `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=false`,
        { timeout: 7000 }
      );
      if (osrmRes.data.routes && osrmRes.data.routes.length > 0) {
        distance = osrmRes.data.routes[0].distance / 1000;
      } else {
        throw new Error('No road route found');
      }
    }

    res.json({ distance, method });
  } catch (error) {
    console.error('Distance calculation failed:', error.response?.status || error.code || 'routing/database error');
    res.status(502).json({ message: 'Unable to calculate delivery distance right now.' });
  }
};

module.exports = { getSettings, getPublicSettings, updateSettings, getDistance };
