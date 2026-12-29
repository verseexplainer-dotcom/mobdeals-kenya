const local = value => value ? new Date(Date.parse(value)-new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,16) : '';
export function contentTools({ $, api, open, field, fields, values, element, button, run, compress, media }) {
  const action = (text,task) => button(text,()=>run(task));
  async function list(slug, offset=0) {
    const { rows } = await api('contentList',{slug,offset});
    open(slug ? 'Revision history' : 'Website content','',null);
    fields.append(slug ? action('All content',()=>list()) : button('+ New content',()=>edit()));
    if (!rows.length) fields.append(element('p','No entries on this page.'));
    const latest = slug ? (await api('contentList',{slug})).rows[0].revision : null;
    for (const row of rows) {
      const card=element('div');card.className='wide records';
      card.append(element('strong',row.block.title),element('p',[row.audience,row.status,'v'+row.revision,new Date(row.savedAt).toLocaleString('en-KE')].join(' · ')),
        button(slug ? 'Restore as draft' : 'Edit',()=>edit(slug ? {...row,status:'draft',revision:latest,endsAt:null} : row)));
      if (!slug) card.append(action('History',()=>list(row.slug)));
      fields.append(card);
    }
    if (offset) fields.append(action('Previous',()=>list(slug,offset-20)));
    if (rows.length===20) fields.append(action('Next',()=>list(slug,offset+20)));
  }
  function edit(row={}) {
    const b=row.block || {};
    let image=b.image || '';
    open('Website content','Save revision',async()=>{
      const v=values();
      const doc={ ...v,image,revision:row.revision || 0,priority:Number(v.priority),
        startsAt:v.startsAt ? new Date(v.startsAt).toISOString() : null,endsAt:v.endsAt ? new Date(v.endsAt).toISOString() : null };
      if (doc.status!=='draft' && !confirm('Save as '+doc.status+' for '+doc.audience+'?')) return;
      await api('contentSave',{doc});
      await list();
    });
    field('kind','Content type',b.kind || 'banner',['banner','promotion','article','page','faq','testimonial']);
    field('audience','Website',row.audience || 'shop',['shop','marketing','both']);
    field('slug','Unique slug',row.slug,'text',true).readOnly=Boolean(row.slug);
    field('priority','Display order · lowest first',b.priority ?? 10,'number',true).max=999;
    field('title','Heading',b.title,'text',true).maxLength=140;
    field('status','Publication',row.status || 'draft',['draft','scheduled','published','archived']);
    field('startsAt','Scheduled start · local time',local(row.startsAt),'datetime-local');
    field('endsAt','Optional end · local time',local(row.endsAt),'datetime-local');
    field('body','Plain text · 700 characters or 16,000 for pages and articles',b.body,'textarea',true);
    field('cta','Link label',b.cta);
    field('link','Shop path',b.link).placeholder='/shop';
    field('seoTitle','Page SEO title',b.seoTitle);
    field('description','Meta description',b.description);
    const file=field('cover','Public image','','file');
    file.accept='image/png,image/jpeg,image/webp';
    const preview=element('div');preview.className='wide content-preview';
    const draw=()=>{
      const v=values();
      preview.replaceChildren(element('h3','Preview'),element('h2',v.title),element('p',v.body),element('strong',v.cta));
      if (image) { const photo=new Image();photo.alt='';photo.src=media()+image;preview.prepend(photo); }
    };
    file.onchange=()=>run(async()=>{
      if(file.files[0]) { image=(await api('upload',{image:await compress(file.files[0])})).path;draw(); }
    });
    fields.append(button('Remove image',()=>{image='';file.value='';draw();}),preview);
    fields.oninput=draw;draw();
  }
  $('content').onclick=()=>run(()=>list());
}
