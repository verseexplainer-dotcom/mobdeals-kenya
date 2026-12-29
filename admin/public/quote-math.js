// One calculation for the browser preview and the trusted server. Whole KSh,
// VAT in basis points. Round once on the discounted goods, before delivery.
export function calculateQuote(input) {
  const amount = (n,max = 2147483647) => {
    if (!Number.isSafeInteger(n) || n < 0 || n > max) throw Error('Use non-negative whole amounts within range.');
    return n;
  };
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 50) throw Error('Include 1–50 items.');
  const items = input.items.map(line => {
    if (!amount(line.quantity,10000) || !amount(line.unitPrice)) throw Error('Quantity and unit price must be positive.');
    const gross = amount(line.quantity * line.unitPrice);
    const discount = amount(line.discount,gross);
    return { quantity:line.quantity, unitPrice:line.unitPrice, discount, subtotal:gross-discount };
  });
  const subtotal = amount(items.reduce((n,l) => n+l.unitPrice*l.quantity,0));
  const lineDiscounts = items.reduce((n,l) => n+l.discount,0);
  const discount = amount(input.discount,subtotal-lineDiscounts);
  const taxable = subtotal-lineDiscounts-discount;
  const vatBps = amount(input.vatBps,10000);
  const tax = Math.round(taxable*vatBps/10000);
  const delivery = amount(input.delivery);
  return { items,subtotal,lineDiscounts,discount,vatBps,tax,delivery,total:amount(taxable+tax+delivery) };
}
