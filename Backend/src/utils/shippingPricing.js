const TAMIL_NADU_RATE_PER_KG = 100;
const OTHER_STATE_RATE_PER_KG = 150;

const getShippingRatePerKg = (state) => {
  const normalizedState = String(state || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  return normalizedState === 'tamilnadu' || normalizedState === 'tn'
    ? TAMIL_NADU_RATE_PER_KG
    : OTHER_STATE_RATE_PER_KG;
};

const calculateShippingCharge = (weightGrams, state) => {
  const grams = Number(weightGrams);
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new RangeError('Shipping weight must be greater than zero.');
  }

  const weightUnits = Math.ceil(grams / 1000);
  const ratePerKg = getShippingRatePerKg(state);
  return {
    chargePaise: weightUnits * ratePerKg * 100,
    ratePerKg,
    weightUnits,
  };
};

module.exports = { calculateShippingCharge, getShippingRatePerKg };
