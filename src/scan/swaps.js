import PRODUCTS_DB from '../data/products.json' with { type: 'json' };

function normalizeCatGroup(category) {
  const c = (category || '').toLowerCase();
  if (/oat|grain|muesli|cereal/.test(c)) return 'oats';
  if (/fish oil|omega/.test(c)) return 'fishoil';
  if (/electrolyte|hydration/.test(c)) return 'electrolytes';
  if (/vitamin|mineral|multi|tablet|capsule|softgel/.test(c)) return 'vitamins';
  if (/shake|rtd|smoothie|lassi|liquid/.test(c)) return 'shake';
  if (/energy drink|fitness beverage/.test(c)) return 'energy';
  if (/fat burner|thermogenic/.test(c)) return 'fatburner';
  if (/bcaa|eaa|intra/.test(c)) return 'bcaa';
  if (/pre[\s-]*workout|stim/.test(c)) return 'preworkout';
  if (/creatine/.test(c)) return 'creatine';
  if (/gainer|mass/.test(c)) return 'gainer';
  if (/bar|snack/.test(c)) return 'bar';
  if (/plant|vegan/.test(c)) return 'plant';
  return 'protein';
}

/**
 * Stage 5 Smart Swap recommendations from local products.json (marked sampleData: true).
 * Returns >= 3 cleaner alternatives when purityScore < 60, banned substance detected, or amino spiking flagged.
 */
export function suggestSmartSwaps({
  category = '',
  purityScore = 100,
  hasBanned = false,
  hasSpiking = false,
  excludeName = '',
  limit = 3,
} = {}) {
  const shouldRecommend =
    Boolean(hasBanned) ||
    (typeof purityScore === 'number' && purityScore < 60);

  if (!shouldRecommend) {
    return { triggered: false, items: [] };
  }

  const targetGroup = normalizeCatGroup(category);
  const excludedLower = (excludeName || '').toLowerCase();

  const eligible = PRODUCTS_DB.filter(
    (p) => !excludedLower || !p.name.toLowerCase().includes(excludedLower)
  );

  const sameCategory = eligible
    .filter((p) => normalizeCatGroup(p.category) === targetGroup)
    .sort((a, b) => b.purityScore - a.purityScore);

  const others = eligible
    .filter((p) => normalizeCatGroup(p.category) !== targetGroup)
    .sort((a, b) => b.purityScore - a.purityScore);

  const picked = [...sameCategory, ...others].slice(0, Math.max(3, limit));

  return {
    triggered: true,
    reason: hasBanned
      ? 'Banned or high-risk compounds flagged — consider switching to a cleaner, third-party tested alternative:'
      : hasSpiking
      ? 'Amino spiking or hidden blend detected — verified transparent formulas:'
      : 'Purity score below 60/100 — higher-purity verified alternatives:',
    items: picked.map((p) => ({
      ...p,
      sampleData: true,
    })),
  };
}
