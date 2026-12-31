import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operations} from '../../server/inventory/operations.ts';
import {documentDefaults, customerDetails} from '../../server/inventory/quotations.ts';

const defaults={days:14,vatBps:null,payment:'On delivery',deliveryTerms:'',warranty:'',notes:''};
test('document defaults require a valid period and preserve explicit zero or unspecified VAT',()=>{
  assert.deepEqual(documentDefaults(defaults),defaults);
  assert.equal(documentDefaults({...defaults,vatBps:0}).vatBps,0);
  for(const values of [{days:0},{days:366},{vatBps:10001},{vatBps:-1},{vatBps:1.5}]) {
    assert.throws(()=>documentDefaults({...defaults,...values}));
  }
});
test('customer fields use the quotation validation rules and ignore unknown properties',()=>{
  const customer={name:' Example ',type:'Company',role:'owner'};
  assert.equal(customerDetails(customer).name,'Example');
  assert.equal(customerDetails(customer).role,undefined);
  assert.throws(()=>customerDetails({...customer,email:'invalid'}));
});
test('only the owner can save defaults and only sales or the owner can create contacts',async()=>{
  const env={QUOTATIONS_ENABLED:'true',SUPABASE_SERVICE_ROLE_KEY:'mock',SUPABASE_URL:'https://mock.invalid'};
  const call=(role,action)=>operations(env,{action,settings:defaults,revision:0,id:crypto.randomUUID(),previous:null,
    customer:{name:'Example',type:'Company'}},'real@example.test',(_url,init)=>{
    assert.equal(JSON.parse(init.body).operator_email,'real@example.test');
    return Response.json(1);
  },role);
  assert.equal((await call('sales','settingsSave')).status,400);
  assert.equal((await call('owner','settingsSave')).status,200);
  assert.equal((await call('content','customerSave')).status,400);
  assert.equal((await call('sales','customerSave')).status,200);
});
