import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inventory} from '../../admin/functions/api/inventory.ts';
const admin='https://admin.mobdeals.co.ke';
const env={ADMIN_EMAIL:'owner@example.test',STAFF_ENABLED:'true',CATALOGUE_ENABLED:'true',SALES_ENABLED:'true',
  CONTENT_ENABLED:'true',QUOTATIONS_ENABLED:'true',ACCOUNTS_ENABLED:'true',SUPABASE_URL:'https://mock.invalid',
  SUPABASE_SERVICE_ROLE_KEY:'service',PUBLIC_SUPABASE_ANON_KEY:'anon',CONTACT_HMAC_KEY:'x'.repeat(32),
  RESEND_API_KEY:'mail',RESEND_FROM:'test@example.test'};
const member='sales@example.test';
const post=(body,backend,settings=env)=>inventory(new Request(admin+'/api/inventory',{method:'POST',
  headers:{origin:admin,cookie:'__Host-mobdeals=staff','Content-Type':'application/json'},body:JSON.stringify(body)
}),settings,(url,init)=>url.endsWith('/user')?Response.json({email:member,id:'staff',email_confirmed_at:'today'}):backend(url,JSON.parse(init.body)));

test('role is checked against verified identity every request, including revocation and forged owner fields',async()=>{
  let active=true;
  const backend=(url,payload)=>{
    if (url.endsWith('/staff_access')) {
      assert.equal(payload.address,member);
      return Response.json(active && payload.operation==='list'?'sales':null);
    }
    assert.ok(url.endsWith('/sales_products'));
    return Response.json([]);
  };
  const body={action:'list',stock:'in',email:env.ADMIN_EMAIL,role:'owner'};
  const result=await (await post(body,backend)).json();
  assert.equal(result.role,'sales');
  assert.equal(result.staff,false);
  assert.equal(result.content,false);
  for(const action of ['staffChange','write','product','report','activity','contentSave']) {
    assert.equal((await post({...body,action},backend)).status,401);
  }
  active=false;
  assert.equal((await post(body,backend)).status,401);
  assert.equal((await post(body,assert.fail,{...env,STAFF_ENABLED:'false'})).status,401);
});
test('content team receives no private inventory rows or customer capabilities',async()=>{
  const result=await (await post({action:'list'},url=>{
    assert.ok(url.endsWith('/staff_access'));return Response.json('content');
  })).json();
  assert.equal(result.content,true);
  assert.equal(result.quotations,false);
  assert.equal(result.sales,false);
  assert.deepEqual(result.products,[]);
});
