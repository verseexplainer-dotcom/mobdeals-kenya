import {test} from 'node:test';
import assert from 'node:assert/strict';
import {contentPayload} from '../../server/inventory/content.ts';
import {onRequestGet} from '../../functions/api/content.ts';

const doc={ slug:'test',revision:0,kind:'promotion',audience:'both',status:'published',priority:1,
  image:'',cta:'Shop',link:'/shop',title:'Title',body:'Details',seoTitle:'',description:'' };
test('content validation rejects off-site links, malformed schedules and unsupported content',()=>{
  assert.equal(contentPayload(doc).block.title,'Title');
  for (const patch of [{link:'//example.org'},{link:'javascript:alert(1)'},{cta:''},{status:'scheduled'},
    {body:'x'.repeat(701)},{kind:'script'},{audience:'staff'},{image:'../photo.webp'}]) assert.throws(()=>contentPayload({...doc,...patch}));
});
test('public CMS read is opt-in and validates its target',async()=>{
  const get=site=>onRequestGet({request:new Request('https://shop.mobdeals.co.ke/api/content?site='+site),env:{},data:{}});
  assert.equal((await get('marketing')).status,204);
  assert.equal((await get('staff')).status,400);
});
