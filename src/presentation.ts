// Optional presentation hints for clients. No paths, URLs, tokens or hidden game state.
import type { Result } from './engine.ts';
import {EMPTY_CATALOG,type Catalog} from './catalog.ts';

type Kind = 'district' | 'item' | 'business' | 'npc' | 'job' | 'mission';
type Ref = { kind: Kind; key: string };
export type Visual = { district?: { slug: string; name: string }; primary?: Ref; subjects?: Ref[];
  people?: {name:string;username?:string; npc:boolean;self?:boolean; job?:string;level?:number;role?:string;artKey?:string;relationship?:string}[];
  missions?: {code:number;title:string;boss:string;reward:number;xp:number;status:string;here:boolean;bossSlug?:string;dropSlug?:string;dropAt?:string;item?:string;quantity:number}[];
  nearbyGigs?: {name:string;slug:string;count:number}[];
  goods?: { key: string; name: string; shop: string; shopKey?: string; price: number; stock: number }[] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const findRef = ({BUSINESSES,DISTRICTS,ITEMS,JOBS,MISSIONS,NPCS}:Catalog,kind: Kind, value: unknown): Ref | undefined => {
  if (typeof value !== 'string') return;
  const v = value.trim().toLowerCase();
  const list = { district: DISTRICTS, item: ITEMS, business: BUSINESSES, npc: NPCS, job: JOBS, mission: MISSIONS }[kind] as any[];
  const row = list.find(e => [e.key, e.slug, e.name, e.title].some(x => typeof x === 'string' && x.toLowerCase() === v));
  return row ? { kind, key: kind === 'npc' ? (row.artKey??slug(row.name)) : row.key ?? row.slug } : undefined;
};
export function presentation(r: Result,catalog:Catalog=EMPTY_CATALOG): Visual | undefined {
  if (!r.success) return;
  const find=(kind:Kind,value:unknown)=>findRef(catalog,kind,value);
  const d = r.data ?? {};
  const v: Visual = {};
  if (r.action === 'city.look' || r.action === 'city.travel' || r.action==='estate.travel' || (r.action==='police.patrol'&&d.arrested)) {
    if (typeof d.districtSlug === 'string' && typeof d.district === 'string') v.district = { slug: d.districtSlug, name: d.district };
    v.primary = find('district', d.districtSlug ?? d.district);
    if(r.action==='city.look')v.people=(d.people??[]).map((p:any)=>({name:p.name,...(p.username?{username:p.username}:{}),npc:p.is_npc===true,...(p.self?{self:true}:{}),...(p.npc_home===true?{hasHome:true}:{}),job:p.title??undefined,...(typeof p.level==='number'?{level:p.level}:{}),...(p.npc_role?{role:p.npc_role}:{}),...(p.npc_art_key?{artKey:p.npc_art_key}:{}),...(p.ambition?{ambition:p.ambition}:{}),...(p.relationship?{relationship:p.relationship}:{})}));
  } else if (r.action === 'city.map') {
    const here = (d.districts ?? []).find((x: any) => x.here);
    if (here) { v.district = { slug: here.slug, name: here.name }; v.primary = find('district', here.slug); }
  } else if (r.action === 'npc.talk') {
    v.primary=find('npc',d.name);
  } else if (r.action === 'shop.list') {
    // This is the exact inventory already shown in the visible reply, including live price and stock.
    v.goods = (d.goods ?? []).map((g: any) => ({ key: g.key, name: g.name, shop: g.shop, shopKey: g.shopKey, price: Number(g.price), stock: Number(g.stock) }));
    v.subjects = (d.goods ?? []).map((g: any) => find('item', g.key)).filter(Boolean);
  } else if (['inventory.list', 'gear.list', 'stash.list'].includes(r.action)) {
    v.subjects = (d.items ?? []).map((i: any) => find('item', i.key ?? i.name)).filter(Boolean);
  } else if (r.action === 'job.list') {
    v.subjects = (d.jobs ?? []).map((j: any) => find('job', j.key)).filter(Boolean);
  } else if (r.action === 'hustle.list') {
    if(typeof d.districtSlug==='string'&&typeof d.district==='string')v.district={slug:d.districtSlug,name:d.district};
    v.missions=(d.missions??[]).map((m:any)=>({code:Number(m.code),title:m.title,boss:m.boss,reward:Number(m.reward),xp:Number(m.xp),status:m.status,here:m.here===true,bossSlug:m.bossSlug??undefined,dropSlug:m.dropSlug??undefined,dropAt:m.dropAt??undefined,item:m.item??undefined,quantity:Number(m.quantity)}));
    v.nearbyGigs=(d.nearby??[]).map((g:any)=>({name:g.name,slug:g.slug,count:Number(g.count)}));
    v.subjects = (d.missions ?? []).map((m: any) => find('mission', m.title) ?? find('npc', m.boss)).filter(Boolean);
  } else {
    const action = r.action.split('.')[0];
    if (['shop', 'item', 'gear', 'stash', 'street', 'grow'].includes(action)) v.primary = find('item', d.key ?? d.item);
    if (action === 'job') v.primary = find('job', d.title);
    if (action === 'crime' || action === 'police') v.primary = find('npc', d.target ?? d.suspect) ?? find('item', d.valuable ?? d.item ?? d.loot);
    if (action === 'heist') v.primary = find('item',d.loot)??find('business', d.business??d.bank)??find('district',d.district);
    if(action==='estate') v.primary=find('item',d.key??d.item)??find('district',d.home?.district??d.district);
    if(action==='market')v.primary=find('business','street-market');
    if (action === 'bank') v.primary = find('business', 'bank');
  }
  return v.district || v.primary || v.subjects || v.goods || v.people || v.missions || v.nearbyGigs ? v : undefined;
}
