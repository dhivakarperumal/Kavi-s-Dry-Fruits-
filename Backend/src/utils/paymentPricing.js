const getComboPrice = (combo, details) => Number(
  combo.offerPrice || combo.price || details.offerPrice || details.mrp || 0
);

module.exports = { getComboPrice };
