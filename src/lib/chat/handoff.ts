export interface HandoffMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface HandoffProduct {
  slug: string;
  name: string;
  priceKes: number;
}

const EMAIL_PATTERN = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
const SENSITIVE_LABEL_PATTERN =
  /\b(?:(?:password|nywila|passcode)\s*(?:[:=#-]+|\bis\b)?\s*[a-z0-9-]{4,16}|(?:pin|otp|id\s*(?:no|number)?|receipt(?:\s*code)?|mpesa\s*(?:code|pin))\s*(?:[:=#-]+|\bis\b)?\s*(?=[a-z0-9-]*\d)[a-z0-9-]{4,16})\b/gi;
const PHONE_OR_LONG_NUMBER_PATTERN = /(?:\+?\d[\d\s()-]{6,}\d)/g;

/**
 * Strips emails, phone numbers, national IDs, and labelled secrets before sharing a summary on WhatsApp.
 */
export function redactSensitiveText(input: string): string {
  return input
    .replace(EMAIL_PATTERN, '[email removed]')
    .replace(SENSITIVE_LABEL_PATTERN, '[redacted]')
    .replace(PHONE_OR_LONG_NUMBER_PATTERN, '[number removed]')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildWhatsAppHandoffDraft({
  locale,
  messages,
  matchedProducts,
  currentProductSlug
}: {
  locale: 'en' | 'sw';
  messages: HandoffMessage[];
  matchedProducts: HandoffProduct[];
  currentProductSlug?: string;
}): string {
  const userQueries = messages
    .filter((entry) => entry.role === 'user')
    .slice(-2)
    .map((entry) => redactSensitiveText(entry.content))
    .filter(Boolean);

  const uniqueProducts = new Map<string, HandoffProduct>();
  for (const item of matchedProducts) {
    if (!uniqueProducts.has(item.slug)) {
      uniqueProducts.set(item.slug, item);
    }
  }
  const productLines = Array.from(uniqueProducts.values())
    .slice(0, 3)
    .map((item) => `- ${item.name} (KES ${item.priceKes.toLocaleString('en-KE')}, /products/${item.slug})`);

  const lines: string[] = [
    locale === 'sw'
      ? 'Habari MobDeals Kenya, naomba msaada kutoka kwa mhudumu kuhusu:'
      : 'Hello MobDeals Kenya, I would like human assistance regarding:'
  ];

  if (userQueries.length > 0) {
    const topicText = userQueries.join(' | ').slice(0, 220);
    lines.push(`${locale === 'sw' ? 'Swali' : 'Enquiry'}: ${topicText}`);
  } else if (currentProductSlug) {
    lines.push(`${locale === 'sw' ? 'Bidhaa' : 'Product'}: /products/${currentProductSlug}`);
  }

  if (productLines.length > 0) {
    lines.push(locale === 'sw' ? 'Bidhaa zilizojadiliwa:' : 'Products discussed:');
    lines.push(...productLines);
  }

  lines.push(
    locale === 'sw'
      ? 'Tafadhali thibitisha upatikanaji, hali ya kifaa na ada ya usafirishaji.'
      : 'Please confirm current stock, unit condition, and delivery options.'
  );

  return lines.join('\n').slice(0, 650);
}

export function buildWhatsAppUrl(whatsappNumber: string, draftText: string): string {
  const cleanNumber = whatsappNumber.replace(/\D/g, '');
  return `https://wa.me/${cleanNumber}?text=${encodeURIComponent(draftText.trim())}`;
}
