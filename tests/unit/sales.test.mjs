import assert from 'node:assert/strict';
import {test} from 'node:test';
import {salesInput} from '../../server/inventory/sales.ts';

const id=crypto.randomUUID();
test('order conversion only forwards identity, revision and fulfilment',()=>{
  const doc={id,quoteId:crypto.randomUUID(),quoteRevision:3,method:'pickup',address:'discard',notes:'Collection',total:0,manual:{}};
  const result=salesInput('orderCreate',doc);
  assert.deepEqual(result.args.doc,{id,quoteId:doc.quoteId,quoteRevision:3,method:'pickup',address:'',notes:'Collection'});
  assert.throws(()=>salesInput('orderCreate',{...doc,method:'delivery',address:''}));
});
test('manual entries require positive whole shillings, a dated follow-up and valid report months',()=>{
  for(const amount of [0,-1,1.5,'100']) assert.throws(()=>salesInput('orderEvent',{id,revision:1,event:'receipt',amount,reason:'cash'}));
  const note={id,source:'WhatsApp',notes:'Check stock',customerId:crypto.randomUUID(),followUp:'2027-02-28'};
  assert.equal(salesInput('interaction',note).args.doc.notes,note.notes);
  assert.throws(()=>salesInput('interaction',{...note,followUp:'2027-02-29'}));
  assert.throws(()=>salesInput('report',{month:'2027-13'}));
  assert.equal(salesInput('report',{month:'2027-02'}).args.month_start,'2027-02-01');
});
