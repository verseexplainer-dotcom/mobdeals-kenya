import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotePayload } from '../../server/inventory/quotations.ts';
import { calculateQuote } from '../../admin/public/quote-math.js';

const doc = { id:crypto.randomUUID(), status:'draft',revision:0,customer:{name:'School',type:'Company'},
  items:[{slug:'device',name:'Laptop',quantity:2,unitPrice:5000,discount:500},{name:'Setup',quantity:1,unitPrice:501,discount:0}],
  issued:'2026-12-29',validUntil:'2027-01-15',payment:'On delivery',deliveryTerms:'Pickup',warranty:'',notes:'',
  discount:1,vatBps:1250,delivery:40,total:1,actor:'x' };

test('quote totals use fixed KSh discounts and explicit VAT before delivery',()=>{
  const q=quotePayload(doc);
  assert.equal(q.subtotal,10501);
  assert.equal(q.tax,1250);
  assert.equal(q.total,11290);
  assert.equal(q.items[0].subtotal,9500);
  assert.equal(q.actor,undefined);
  assert.equal(calculateQuote({...doc,vatBps:0}).total,10040);
  assert.equal(calculateQuote({...doc,discount:5,vatBps:1250}).tax,1250);
});
test('invalid amounts, forged states and invalid validity dates fail closed',()=>{
  for (const patch of [{discount:10002},{delivery:-3},{vatBps:null},{items:[]},{items:[{quantity:1.5}]},
    {validUntil:'2026-02-29'},{issued:'2028-01-01'},{status:'converted'},{customer:{}}]) {
    assert.throws(()=>quotePayload({...doc,...patch}));
  }
  assert.deepEqual(quotePayload({...doc,status:'accepted',revision:2}),{id:doc.id,status:'accepted',revision:2});
});
