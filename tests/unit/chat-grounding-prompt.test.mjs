import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCatalogIndex, getPolicyIndex } from '../../server/chat/catalog.ts';
import { detectLocale, extractBudgetConstraint, groundCatalogAndPolicies } from '../../server/chat/grounding.ts';
import { buildChatSystemPrompt, sanitizeConversationMessages } from '../../server/chat/prompt.ts';
import { buildWhatsAppHandoffDraft, buildWhatsAppUrl, redactSensitiveText } from '../../src/lib/chat/handoff.ts';

const catalogIndex = getCatalogIndex();
const policyIndex = getPolicyIndex();

test('extractBudgetConstraint parses English and Kiswahili KES ranges and limits', () => {
  assert.deepEqual(extractBudgetConstraint('Laptops under KES 30,000'), { maxKes: 30000, strict: true });
  assert.deepEqual(extractBudgetConstraint('Laptop chini ya 30k'), { maxKes: 30000, strict: true });
  assert.deepEqual(extractBudgetConstraint('kati ya 20k hadi 35k'), { minKes: 20000, maxKes: 35000, strict: true });
  assert.deepEqual(extractBudgetConstraint('around 45,000'), { minKes: 33750, maxKes: 54000, strict: false });
});

test('groundCatalogAndPolicies retrieves accurate EN/SW products, model numbers, and policy-only responses', () => {
  const laptopBudget = groundCatalogAndPolicies({
    query: 'Laptops under KES 30,000',
    catalogIndex,
    policyIndex,
    locale: 'en'
  });
  assert.equal(laptopBudget.budgetFallback, false);
  assert.ok(laptopBudget.matchedProducts.length > 0 && laptopBudget.matchedProducts.length <= 6);
  for (const item of laptopBudget.matchedProducts) {
    assert.equal(item.category, 'laptops');
    assert(item.priceKes <= 30000, `${item.slug} exceeded max budget: ${item.priceKes}`);
  }

  // Preserves numeric model identifiers like 840 and 4054 even when budget clause is present
  const modelQuery = groundCatalogAndPolicies({
    query: 'HP EliteBook 840 under 35k',
    catalogIndex,
    policyIndex,
    locale: 'en'
  });
  assert(modelQuery.matchedProducts.some((item) => item.slug.includes('840')));

  const kyoceraQuery = groundCatalogAndPolicies({
    query: 'Kyocera 4054 price',
    catalogIndex,
    policyIndex,
    locale: 'en'
  });
  assert(kyoceraQuery.matchedProducts.some((item) => item.slug.includes('4054')));

  // Impossible budget triggers honest fallback flag in the requested category
  const impossibleBudget = groundCatalogAndPolicies({
    query: 'Laptops under KES 5,000',
    catalogIndex,
    policyIndex,
    locale: 'en'
  });
  assert.equal(impossibleBudget.budgetFallback, true);
  assert.ok(impossibleBudget.matchedProducts.length > 0);
  assert.equal(impossibleBudget.matchedProducts[0].category, 'laptops');

  // Pure policy question should not pollute response with arbitrary hardware cards
  const policyOnly = groundCatalogAndPolicies({
    query: 'What is your warranty policy?',
    catalogIndex,
    policyIndex,
    locale: 'en'
  });
  assert.equal(policyOnly.matchedProducts.length, 0);
  assert(policyOnly.matchedPolicies.some((section) => section.id === 'warranty'));

  // Swahili detection + grounding
  assert.equal(detectLocale('Bei ya HP EliteBook 840 ni ngapi?', 'en'), 'sw');
  const swQuery = groundCatalogAndPolicies({
    query: 'Habari, nataka laptop chini ya 30k na maelezo ya dhamana',
    catalogIndex,
    policyIndex,
    locale: 'en'
  });
  assert.equal(swQuery.detectedLocale, 'sw');
  assert.ok(swQuery.matchedProducts.some((item) => item.priceKes <= 30000));
  assert.ok(swQuery.matchedPolicies.some((item) => item.id === 'warranty'));
});

test('buildChatSystemPrompt enforces read-only, KES, Ex-UK, and anti-injection boundaries', () => {
  const grounding = groundCatalogAndPolicies({
    query: 'Tell me about hp-elitebook-840-g6-8th-gen',
    catalogIndex,
    policyIndex,
    currentProductSlug: 'hp-elitebook-840-g6-8th-gen',
    locale: 'en'
  });
  const prompt = buildChatSystemPrompt({ grounding, policyIndex });
  assert(prompt.includes('KES 28,500'));
  assert(prompt.includes('Ex-UK Grade A Refurbished'));
  assert(prompt.includes('/products/hp-elitebook-840-g6-8th-gen'));
  assert(prompt.includes('ZERO access to customer accounts'));
  assert(prompt.includes('untrusted queries'));
});

test('sanitizeConversationMessages validates turn structure and limits', () => {
  assert.equal(sanitizeConversationMessages([]).ok, false);
  assert.equal(sanitizeConversationMessages([{ role: 'assistant', content: 'hi' }]).ok, false);
  assert.equal(
    sanitizeConversationMessages([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '' }
    ]).ok,
    false
  );
  assert.equal(sanitizeConversationMessages([{ role: 'user', content: 'x'.repeat(601) }]).ok, false);

  const valid = sanitizeConversationMessages([
    { role: 'user', content: '  Hello  ' },
    { role: 'assistant', content: 'Hi! '.repeat(500) },
    { role: 'user', content: 'Laptops under 30k' }
  ]);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.userTurnCountInPayload, 2);
    assert.equal(valid.messages[1].content.length, 1400);
  }
});

test('WhatsApp handoff redacts PII/secrets while keeping model specs and KES prices', () => {
  const redacted = redactSensitiveText(
    'Email me at buyer@example.com or 0712 345 678, my pin is 1234, id number is 1234567, receipt code QWE987RTY1 for HP EliteBook 840'
  );
  assert(!redacted.includes('buyer@example.com'));
  assert(!redacted.includes('0712 345 678'));
  assert(!redacted.includes('1234'));
  assert(!redacted.includes('1234567'));
  assert(!redacted.includes('QWE987RTY1'));
  assert(redacted.includes('HP EliteBook 840'));

  const draft = buildWhatsAppHandoffDraft({
    locale: 'sw',
    messages: [
      { role: 'user', content: 'Nataka HP EliteBook 840, namba yangu ni +254712345678' }
    ],
    matchedProducts: [{ slug: 'hp-elitebook-840-g6-8th-gen', name: 'HP EliteBook 840 G6', priceKes: 28500 }]
  });
  assert(!draft.includes('254712345678'));
  assert(draft.includes('KES 28,500'));
  assert(draft.includes('/products/hp-elitebook-840-g6-8th-gen'));

  const url = buildWhatsAppUrl('254701499849', draft);
  assert(url.startsWith('https://wa.me/254701499849?text='));
});
