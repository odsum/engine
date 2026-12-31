// Read-only, city-scoped catalogue. Public definitions only, never private state,
// credentials, account IDs, player inventories, hidden cases or world settings.
import type pg from 'pg';
export type Catalog = {
  CITY?:{slug:string;name:string;emoji?:string};
  DISTRICTS:any[]; ITEMS:any[]; BUSINESSES:any[]; JOBS:any[]; MISSIONS:any[]; NPCS:any[]; PROPERTIES:any[]; SKILLS?:any[];
};
export const EMPTY_CATALOG:Catalog={DISTRICTS:[],ITEMS:[],BUSINESSES:[],JOBS:[],MISSIONS:[],NPCS:[],PROPERTIES:[]};
// A single statement gives a consistent catalogue snapshot, scoped by both IDs.
export async function loadCatalog(db:pg.Pool|pg.PoolClient,worldId:string,cityId:string):Promise<Catalog>{
  const {rows}=await db.query(`SELECT jsonb_build_object(
    'CITY',jsonb_build_object('slug',c.slug,'name',COALESCE(c.display_alias,c.name)),
    'DISTRICTS',COALESCE((SELECT jsonb_agg(jsonb_build_object('slug',d.slug,'name',d.name,'shortcut',d.shortcut,'emoji',d.emoji,'security',d.security_rating,'bailPercent',COALESCE(d.bail_percent,100)) ORDER BY d.shortcut NULLS LAST,d.slug) FROM districts d WHERE d.city_id=c.id AND d.world_id=c.world_id),'[]'::jsonb),
    'ITEMS',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',i.item_key,'name',i.name,'price',i.base_value_minor,'shortcut',i.shortcut,'emoji',i.emoji,'meta',i.metadata) ORDER BY i.shortcut NULLS LAST,i.item_key) FROM items i WHERE i.world_id=c.world_id),'[]'::jsonb),
    'BUSINESSES',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',b.business_key,'name',b.name,'district',d.slug,'emoji',b.emoji,'sells',COALESCE((SELECT jsonb_agg(i.item_key ORDER BY i.item_key) FROM business_inventory bi JOIN items i ON i.id=bi.item_id AND i.world_id=c.world_id WHERE bi.business_id=b.id),'[]'::jsonb)) ORDER BY b.business_key) FROM businesses b JOIN districts d ON d.id=b.district_id WHERE b.city_id=c.id AND b.world_id=c.world_id AND b.status='open'),'[]'::jsonb),
    'JOBS',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',j.job_key,'title',j.title,'emoji',j.emoji,'type',j.career_type,'pay',j.base_pay_minor,'level',j.min_level,'skill',j.config->>'skill') ORDER BY j.min_level,j.job_key) FROM job_definitions j WHERE j.world_id=c.world_id AND j.active),'[]'::jsonb),
    'MISSIONS',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',split_part(t.template_key,'@',1),'title',t.title_template,'emoji',t.emoji,'boss',COALESCE(n.name,t.config->>'boss'),'item',i.item_key,'quantity',t.min_quantity,'reward',t.base_reward_minor,'xp',t.xp_reward,'level',t.recommended_level,'to',b.business_key) ORDER BY t.template_key) FROM hustle_templates t JOIN businesses b ON b.id::text=t.config->>'to' AND b.city_id=c.id AND b.world_id=c.world_id LEFT JOIN characters n ON n.id=t.boss_character_id AND n.world_id=c.world_id AND n.city_id=c.id LEFT JOIN items i ON i.id=t.item_id WHERE t.world_id=c.world_id AND t.active),'[]'::jsonb),
    'NPCS',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',n.name,'role',COALESCE(n.npc_role,'resident'),'artKey',n.npc_art_key,'emoji',n.npc_emoji,'district',d.slug,'level',n.level) ORDER BY n.name) FROM characters n JOIN player_accounts a ON a.id=n.account_id AND a.is_npc AND a.status='active' LEFT JOIN districts d ON d.id=n.district_id WHERE n.world_id=c.world_id AND n.city_id=c.id AND n.status<>'deleted'),'[]'::jsonb),
    'PROPERTIES',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.shortcut,'key',p.property_key,'name',p.name,'district',p.district_slug,'price',p.price_minor,'rent',p.rent_minor,'level',p.min_level,'vaultSlots',p.vault_slots,'active',p.active AND d.id IS NOT NULL) ORDER BY p.shortcut) FROM property_definitions p LEFT JOIN districts d ON d.city_id=c.id AND d.slug=p.district_slug WHERE p.world_id=c.world_id),'[]'::jsonb),
    'SKILLS',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',s.skill_key,'title',s.title,'academy',s.academy_enabled) ORDER BY s.sort_order,s.skill_key) FROM skill_definitions s WHERE s.world_id=c.world_id),'[]'::jsonb)
  ) AS catalog FROM cities c WHERE c.world_id=$1 AND c.id=$2`,[worldId,cityId]);
  if(!rows[0])throw new Error('Catalogue city unavailable');
  return rows[0].catalog;
}
