import { rpc } from './catalog.ts';
import type { PagesEnv } from '../http/runtime.ts';

export type Role = 'owner' | 'inventory' | 'sales' | 'content';
export function emailAddress(value:unknown) {
  if (typeof value!=='string') return '';
  const email=value.trim().toLowerCase();
  return email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

export async function access(env:PagesEnv,owner:string,email:string,action:unknown,backend:typeof fetch):Promise<Role | null> {
  if (!email || typeof action!=='string') return null;
  if (email===owner) return 'owner';
  if (env.CATALOGUE_ENABLED!=='true' || env.STAFF_ENABLED!=='true' || action.length>40) return null;
  const role=await rpc(env,'staff_access',{address:email,operation:action},backend);
  if (role==='inventory' || (role==='content' && env.CONTENT_ENABLED==='true') ||
      (role==='sales' && env.QUOTATIONS_ENABLED==='true')) return role;
  return null;
}
