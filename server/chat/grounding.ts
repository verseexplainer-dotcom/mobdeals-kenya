import type { CatalogIndex, CatalogProduct, PolicyIndex, PolicySection } from './catalog.ts';

export interface BudgetConstraint {
  minKes?: number;
  maxKes?: number;
  strict: boolean;
}

export interface GroundingResult {
  matchedProducts: CatalogProduct[];
  matchedPolicies: PolicySection[];
  budget: BudgetConstraint | null;
  budgetFallback: boolean;
  detectedLocale: 'en' | 'sw';
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'any', 'are', 'at', 'be', 'buy', 'can', 'cost', 'do', 'does', 'for', 'from',
  'get', 'give', 'have', 'hello', 'help', 'hi', 'how', 'i', 'in', 'is', 'it', 'kes', 'ksh', 'looking',
  'me', 'much', 'my', 'need', 'of', 'on', 'or', 'please', 'price', 'selling', 'show', 'shilling',
  'shillings', 'the', 'this', 'to', 'want', 'what', 'which', 'with', 'you', 'your',
  'warranty', 'guarantee', 'policy', 'policies', 'delivery', 'shipping', 'pickup', 'courier',
  'store', 'shop', 'location', 'address', 'hours', 'open', 'track', 'order', 'orders', 'status',
  'refund', 'return', 'returns', 'terms', 'outside', 'options', 'offer', 'covers',
  'habari', 'hujambo', 'jambo', 'mambo', 'sasa', 'tafadhali', 'naomba', 'nataka', 'nina', 'nini',
  'bei', 'gani', 'kiasi', 'kwa', 'na', 'ni', 'ya', 'za', 'hii', 'hiyo', 'ile', 'je', 'nipe', 'ona',
  'chini', 'zaidi', 'hadi', 'mpaka', 'kama', 'au', 'kutoka', 'kwenye',
  'dhamana', 'waranti', 'usafirishaji', 'uwasilishaji', 'mikoani', 'duka', 'anwani', 'mahali',
  'wapi', 'fuatilia', 'risiti', 'marejesho', 'oda', 'ngapi', 'maelezo'
]);

const SWAHILI_CUES = [
  'habari', 'jambo', 'tafadhali', 'naomba', 'nataka', 'bei', 'shilingi', 'duka', 'usafirishaji',
  'uwasilishaji', 'dhamana', 'waranti', 'kompyuta', 'printa', 'simu', 'chini', 'zaidi', 'mikoani',
  'nairobi', 'mtumba', 'mpya', 'kionyeshi', 'skrini', 'hisa', 'oda', 'nunua', 'lipa', 'asante',
  'ngapi', 'ikwapi', 'wapi', 'gani', 'nipe', 'msaada', 'kuhusu', 'kwenu', 'hapa'
];

const CATEGORY_ALIASES: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /\b(laptops?|notebooks?|macbooks?|thinkpads?|elitebooks?|probooks?|latitudes?|kompyuta mpakato)\b/i, category: 'laptops' },
  { pattern: /\b(desktops?|all-in-one|workstations?|pc|pcs)\b/i, category: 'desktops' },
  { pattern: /\b(smartphones?|phones?|simu|iphones?|samsung|redmi|tecno|infinix|oppo|pixel)\b/i, category: 'smartphones' },
  { pattern: /\b(tablets?|ipads?|tabuleti|detachable)\b/i, category: 'tablets' },
  { pattern: /\b(monitors?|displays?|screens?|skrini|kionyeshi)\b/i, category: 'monitors' },
  { pattern: /\b(printers?|printa|ecotank|kyocera|laserjet|inkjet|scanners?)\b/i, category: 'printers' },
  { pattern: /\b(projectors?|projekta)\b/i, category: 'projectors' },
  { pattern: /\b(software|kaspersky|antivirus|office|licence|license)\b/i, category: 'software' },
  { pattern: /\b(ups|power|backup|starlink|apc|lightwave|mercury|unomat)\b/i, category: 'ups' }
];

function parseMoneyNumber(raw: string, hasK: boolean): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const scaled = hasK ? Math.round(num * 1000) : Math.round(num);
  return scaled >= 500 && scaled <= 20_000_000 ? scaled : null;
}

interface ExtractedBudget {
  constraint: BudgetConstraint;
  matchedClause: string;
}

function extractBudgetWithClause(query: string): ExtractedBudget | null {
  const rangeMatch = query.match(
    /(?:between|from|kati ya|kutoka)\s*(?:kes|ksh)?\s*([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:and|to|hadi|mpaka|-)\s*(?:kes|ksh)?\s*([\d,]+(?:\.\d+)?)\s*(k)?/i
  );
  if (rangeMatch) {
    const low = parseMoneyNumber(rangeMatch[1], Boolean(rangeMatch[2]));
    const high = parseMoneyNumber(rangeMatch[3], Boolean(rangeMatch[4]));
    if (low && high && low <= high) {
      return { constraint: { minKes: low, maxKes: high, strict: true }, matchedClause: rangeMatch[0] };
    }
  }

  const maxMatch = query.match(
    /(?:under|below|less than|max(?:imum)?|at most|within|chini ya|isiyozidi|hadi)\s*(?:kes|ksh)?\s*([\d,]+(?:\.\d+)?)\s*(k)?\b/i
  );
  if (maxMatch) {
    const maxKes = parseMoneyNumber(maxMatch[1], Boolean(maxMatch[2]));
    if (maxKes) return { constraint: { maxKes, strict: true }, matchedClause: maxMatch[0] };
  }

  const minMatch = query.match(
    /(?:above|over|more than|min(?:imum)?|at least|starting from|zaidi ya|kuanzia)\s*(?:kes|ksh)?\s*([\d,]+(?:\.\d+)?)\s*(k)?\b/i
  );
  if (minMatch) {
    const minKes = parseMoneyNumber(minMatch[1], Boolean(minMatch[2]));
    if (minKes) return { constraint: { minKes, strict: true }, matchedClause: minMatch[0] };
  }

  const aroundMatch = query.match(
    /(?:around|about|budget|karibu|bajeti(?: ya)?)\s*(?:kes|ksh)?\s*([\d,]+(?:\.\d+)?)\s*(k)?\b/i
  );
  if (aroundMatch) {
    const target = parseMoneyNumber(aroundMatch[1], Boolean(aroundMatch[2]));
    if (target) {
      return {
        constraint: { minKes: Math.round(target * 0.75), maxKes: Math.round(target * 1.2), strict: false },
        matchedClause: aroundMatch[0]
      };
    }
  }

  return null;
}

export function extractBudgetConstraint(query: string): BudgetConstraint | null {
  return extractBudgetWithClause(query)?.constraint ?? null;
}

export function detectLocale(query: string, preferredLocale: 'en' | 'sw' = 'en'): 'en' | 'sw' {
  const tokens = query.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let swHits = 0;
  for (const token of tokens) {
    if (SWAHILI_CUES.includes(token)) {
      swHits += 1;
    }
  }
  if (swHits >= 2) return 'sw';
  if (swHits === 1 && preferredLocale === 'sw') return 'sw';
  return preferredLocale;
}

function tokenizeQuery(query: string, matchedBudgetClause?: string): string[] {
  const cleanedForTokens = matchedBudgetClause ? query.replace(matchedBudgetClause, ' ') : query;
  const rawTokens = cleanedForTokens.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean);
  const filtered: string[] = [];
  for (const token of rawTokens) {
    if (token.length < 2 || STOPWORDS.has(token)) continue;
    filtered.push(token);
  }
  return Array.from(new Set(filtered)).slice(0, 12);
}

const termsByProduct = new WeakMap<CatalogProduct, Record<string, string>>();

function searchTerms(product: CatalogProduct) {
  const cached = termsByProduct.get(product);
  if (cached) return cached;
  const slugText = product.slug.toLowerCase();
  const nameText = product.name.toLowerCase();
  const brandText = (product.brand ?? '').toLowerCase();
  const filteredHighlights = product.highlights.filter(
    (entry) => !/\b(?:warranty|confirm current stock)\b/i.test(entry)
  );
  const specsText = `${product.specsSummary.join(' ')} ${filteredHighlights.join(' ')}`.toLowerCase();
  const conditionText = `${product.condition} ${product.conditionLabel}`.toLowerCase();
  const terms = { slugText, nameText, brandText, specsText, conditionText };
  termsByProduct.set(product, terms);
  return terms;
}

export function groundCatalogAndPolicies({
  query,
  catalogIndex,
  policyIndex,
  currentProductSlug,
  locale = 'en'
}: {
  query: string;
  catalogIndex: CatalogIndex;
  policyIndex: PolicyIndex;
  currentProductSlug?: string;
  locale?: 'en' | 'sw';
}): GroundingResult {
  const cleanQuery = query.trim();
  const detectedLocale = detectLocale(cleanQuery, locale);
  const extractedBudget = extractBudgetWithClause(cleanQuery);
  const budget = extractedBudget?.constraint ?? null;
  const tokens = tokenizeQuery(cleanQuery, extractedBudget?.matchedClause);

  const matchedCategories = new Set<string>();
  for (const alias of CATEGORY_ALIASES) {
    if (alias.pattern.test(cleanQuery)) {
      matchedCategories.add(alias.category);
    }
  }

  const wantsRefurbished = /\b(refurb(?:ished)?|ex-uk|used|pre-owned|mtumba|grade a)\b/i.test(cleanQuery);
  const wantsNew = /\b(brand new|mpya)\b/i.test(cleanQuery);

  const hasCatalogIntent =
    tokens.length > 0 || matchedCategories.size > 0 || Boolean(budget) || Boolean(currentProductSlug);

  let matchedProducts: CatalogProduct[] = [];
  let budgetFallback = false;

  if (hasCatalogIntent) {
    const scored = catalogIndex.products.map((product) => {
      const { slugText, nameText, brandText, specsText, conditionText } = searchTerms(product);

      let score = 0;

      if (currentProductSlug && product.slug === currentProductSlug) {
        score += 90;
      }
      if (cleanQuery.toLowerCase().includes(slugText)) {
        score += 140;
      }
      if (matchedCategories.has(product.category)) {
        score += 35;
      }
      if (wantsRefurbished && conditionText.includes('refurbished')) {
        score += 22;
      }
      if (wantsNew && product.condition === 'New') {
        score += 22;
      }

      let tokenHits = 0;
      for (const token of tokens) {
        if (slugText.includes(token)) {
          score += 28;
          tokenHits += 1;
        } else if (brandText === token || nameText.includes(token)) {
          score += 22;
          tokenHits += 1;
        } else if (specsText.includes(token) || conditionText.includes(token)) {
          score += 12;
          tokenHits += 1;
        }
      }

      const fitsMin = !budget?.minKes || product.priceKes >= budget.minKes;
      const fitsMax = !budget?.maxKes || product.priceKes <= budget.maxKes;
      const fitsBudget = fitsMin && fitsMax;
      const hasTopicConstraint =
        matchedCategories.size > 0 || tokens.length > 0 || wantsRefurbished || wantsNew || Boolean(currentProductSlug);

      if (budget && fitsBudget && (!hasTopicConstraint || score > 0)) {
        score += 25;
      } else if (budget && !fitsBudget) {
        score -= budget.strict ? 120 : 25;
      }

      if (score > 0 && product.inStock) {
        score += 5;
      }

      return { product, score, tokenHits, fitsBudget };
    });

    const strictEligible = scored
      .filter(
        (entry) =>
          entry.score >= 15 &&
          (!budget?.strict || entry.fitsBudget) &&
          (matchedCategories.size === 0 || matchedCategories.has(entry.product.category))
      )
      .sort((a, b) => b.score - a.score || a.product.priceKes - b.product.priceKes || a.product.slug.localeCompare(b.product.slug));

    if (strictEligible.length > 0) {
      matchedProducts = strictEligible.slice(0, 3).map((entry) => entry.product);
    } else if (budget?.strict && matchedCategories.size > 0) {
      const relaxed = scored
        .filter((entry) => matchedCategories.has(entry.product.category) && entry.product.priceKes > 0)
        .sort((a, b) => a.product.priceKes - b.product.priceKes || a.product.slug.localeCompare(b.product.slug));
      if (relaxed.length > 0) {
        budgetFallback = true;
        matchedProducts = relaxed.slice(0, 3).map((entry) => entry.product);
      }
    } else if (currentProductSlug) {
      const current = catalogIndex.products.find((item) => item.slug === currentProductSlug);
      if (current) matchedProducts = [current];
    }
  }

  const lowerQuery = cleanQuery.toLowerCase();
  const scoredPolicies = policyIndex.sections
    .map((section) => {
      let score = section.id === 'ordering' ? 5 : 0;
      for (const keyword of section.keywords) {
        if (lowerQuery.includes(keyword.toLowerCase())) {
          score += 15;
        }
      }
      if (matchedProducts.length > 0 && (section.id === 'warranty' || section.id === 'delivery')) {
        score += 4;
      }
      return { section, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.section.id.localeCompare(b.section.id));

  const matchedPolicies = scoredPolicies.slice(0, 3).map((entry) => entry.section);
  if (matchedPolicies.length === 0) {
    const storeSection = policyIndex.sections.find((item) => item.id === 'store');
    const orderingSection = policyIndex.sections.find((item) => item.id === 'ordering');
    if (storeSection) matchedPolicies.push(storeSection);
    if (orderingSection) matchedPolicies.push(orderingSection);
  }

  return {
    matchedProducts,
    matchedPolicies,
    budget,
    budgetFallback,
    detectedLocale
  };
}
