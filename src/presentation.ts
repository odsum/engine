// Optional presentation hints for clients. No paths, URLs, tokens or hidden game state.
import type { Result } from './engine.ts';
import { BUSINESSES, DISTRICTS, ITEMS, JOBS, MISSIONS, NPCS } from './content.ts';

type Kind = 'district' | 'item' | 'business' | 'npc' | 'job' | 'mission';
type Ref = { kind: Kind; key: string };
export type Visual = { district?: { slug: string; name: string }; primary?: Ref; subjects?: Ref[];
  goods?: { key: string; name: string; shop: string; shopKey?: string; price: number; stock: number }[] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const find = (kind: Kind, value: unknown): Ref | undefined => {
  if (typeof value !== 'string') return;
  const v = value.trim().toLowerCase();
  const list = { district: DISTRICTS, item: ITEMS, business: BUSINESSES, npc: NPCS, job: JOBS, mission: MISSIONS }[kind] as any[];
  const row = list.find(e => [e.key, e.slug, e.name, e.title].some(x => typeof x === 'string' && x.toLowerCase() === v));
  return row ? { kind, key: kind === 'npc' ? slug(row.name) : row.key ?? row.slug } : undefined;
};
export function presentation(r: Result): Visual | undefined {
  if (!r.success) return;
  const d = r.data ?? {};
  const v: Visual = {};
  if (r.action === 'city.look' || r.action === 'city.travel' || (r.action==='police.patrol'&&d.arrested)) {
    if (typeof d.districtSlug === 'string' && typeof d.district === 'string') v.district = { slug: d.districtSlug, name: d.district };
    v.primary = find('district', d.districtSlug ?? d.district);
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
    v.subjects = (d.missions ?? []).map((m: any) => find('mission', m.title) ?? find('npc', m.boss)).filter(Boolean);
  } else {
    const action = r.action.split('.')[0];
    if (['shop', 'item', 'gear', 'stash', 'street', 'grow'].includes(action)) v.primary = find('item', d.key ?? d.item);
    if (action === 'job') v.primary = find('job', d.title);
    if (action === 'crime' || action === 'police') v.primary = find('npc', d.target ?? d.suspect) ?? find('item', d.item ?? d.loot);
    if (action === 'heist') v.primary = find('business', d.bank);
    if (action === 'bank') v.primary = find('business', 'bank');
  }
  return v.district || v.primary || v.subjects || v.goods ? v : undefined;
}
