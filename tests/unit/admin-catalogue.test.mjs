import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchError, readCSV, csvProducts } from '../../admin/public/products.js';
import { inventory } from '../../admin/functions/api/inventory.ts';
import { storefrontCatalog } from '../../server/inventory/catalog.ts';
import { renderProduct } from '../../functions/products/[slug].ts';

const env = { CATALOGUE_ENABLED:'true', ADMIN_EMAIL:'owner@example.org', ACCOUNTS_ENABLED:'true',
  SUPABASE_URL:'https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY:'service', PUBLIC_SUPABASE_ANON_KEY:'anon',
  CONTACT_HMAC_KEY:'x'.repeat(32), RESEND_API_KEY:'mail', RESEND_FROM:'test@example.org' };
const origin = 'https://admin.mobdeals.co.ke';
const post = (body,backend,cookie='__Host-mobdeals=session') => inventory(new Request(origin+'/api/inventory',{
  method:'POST', headers:{ origin, cookie,'Content-Type':'application/json' }, body:JSON.stringify(body)
}),env,async (url,init) => url.endsWith('/user') ? Response.json({email:env.ADMIN_EMAIL,id:'owner',email_confirmed_at:'today'}) : backend(url,init));
const csv = '\ufeffsku,name,slug,category,brand,condition,priceKes,quantity\r\nXX,"Laptop, 14""\nSSD",new-model,laptops,HP,New,56000,3';
const rows = readCSV(csv);
const [product] = csvProducts(rows.slice(1),Object.fromEntries(rows[0].map((name,i)=>[name,i])));

test('CSV preserves quoted fields and rejects duplicate SKUs, malformed rows, unsafe paths and invalid quantities',()=>{
  assert.equal(product.name,'Laptop, 14"\nSSD');
  assert.equal(batchError([product]),'');
  assert.match(batchError([product,{...product,id:'xx',slug:'other'}]),/Duplicate/);
  for (const patch of [{images:['../a.webp']},{priceKes:0},{quantity:-1},{state:'published'},{condition:'other'},{slug:'X'}]) {
    assert.ok(batchError([{...product,...patch}]));
  }
  assert.throws(()=>readCSV('a,b\n"unclosed'));
  assert.throws(()=>readCSV('a,b\n1'));
});

test('owner-only writes validate before RPC and take actor and bucket from server configuration', async()=>{
  const payload = {action:'write',items:[product],operator_email:'attacker'};
  assert.equal((await post(payload,assert.fail,'')).status,401);
  assert.equal((await post({...payload,items:[product,product]},assert.fail)).status,400);
  assert.equal((await post({action:'upload',image:btoa('<svg>')},assert.fail)).status,400);
  const result = await post(payload,(url,init)=>{
    assert.ok(url.endsWith('/rpc/catalogue_save'));
    const body = JSON.parse(init.body);
    assert.equal(body.operator_email,env.ADMIN_EMAIL);
    assert.ok(body.media_base.endsWith('/public/product-images/'));
    return Response.json(1);
  });
  assert.deepEqual(await result.json(),{saved:1});
  assert.equal((await post(payload,()=>new Response(null,{status:409}))).status,409);
});

test('live changes remove archived products and add new slugs to commerce without mutating the base',async()=>{
  const base = await storefrontCatalog({});
  const next = await storefrontCatalog(env, async()=>Response.json([
    {slug:base.products[0].slug,visible:false},
    {slug:'new-model',visible:true,priceKes:50000,inStock:true,detail:{name:'Laptop',brand:'HP',specs:'RAM: 8GB',condition:'New'}}
  ]));
  assert.equal(next.products.length,base.products.length);
  assert.ok(!next.products.some(p=>p.slug===base.products[0].slug));
  assert.equal(next.products.at(-1).priceKes,50000);
  assert.equal(base.products.some(p=>p.slug==='new-model'),false);
});

test('server-rendered catalogue fields cannot inject markup or terminate JSON-LD',()=>{
  const name = '</script><img src=x onerror=alert(1)>';
  const html = renderProduct('<h1>MD_ITEM_NAME</h1><script>"MD_ITEM_SCHEMA"</script>',{
    slug:'new-model',detail:{name},priceKes:23000,inStock:true
  });
  assert.ok(!html.includes('<img'));
  assert.equal(JSON.parse(html.split('<script>')[1].split('</script>')[0]).name,name);
});
