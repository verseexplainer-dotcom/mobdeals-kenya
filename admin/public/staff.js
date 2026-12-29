export function staffTools({ $, api, fields, open, field, element, button, run, values }) {
  const action=(text,task)=>button(text,()=>run(task));
  function change(row) {
    open(row ? 'Change access' : 'Add staff','Save access',async()=>{
      const {email,permission}=values();
      if (!confirm('Set '+email+' to '+permission+'? This applies to their next admin request.')) return;
      await api('staffChange',{email,permission,revision:row?.revision ?? 0});
      await list();
    });
    field('email','Verified work email',row?.email,'email',true).readOnly=Boolean(row);
    field('permission','Permission',row?.permission ?? 'content',row ? ['content','sales','inventory','revoked'] : ['content','sales','inventory']);
    fields.append(element('p','Content can publish promotions. Inventory can manage products, stock and costs. Sales can access customer details, quotations and enabled order tools. Only the owner can manage access and read financial reports.'));
  }
  async function list(activity=false,offset=0) {
    const {rows}=await api(activity?'activity':'staffList',{offset});
    open(activity?'Activity log':'Staff access','',null);
    if (!activity) fields.append(button('+ Add staff',()=>change()));
    fields.append(action(activity?'Staff access':'Activity log',()=>list(!activity)));
    if (!rows.length) fields.append(element('p','No entries yet.'));
    for (const row of rows) {
      const card=element('div');card.className='wide records';
      if (activity) card.append(element('strong',row.change+' · '+row.target),
        element('p',[new Date(row.moment).toLocaleString('en-KE'),row.actor || 'Legacy edit','v'+row.revision].join(' · ')));
      else card.append(element('strong',row.email),element('p',row.permission),button('Change access',()=>change(row)));
      fields.append(card);
    }
    if (offset) fields.append(action('Previous',()=>list(activity,offset-30)));
    if (rows.length===30) fields.append(action('Next',()=>list(activity,offset+30)));
  }
  $('staff').onclick=()=>run(()=>list());
}
