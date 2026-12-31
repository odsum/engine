import { createHash } from 'node:crypto';
import type pg from 'pg';
import { transaction, type Db } from './db.ts';
import {DEFAULTS} from './config.ts';

// Stable IDs make seeding safe to run again.
export function stableId(...parts: string[]) {
  const h = createHash('sha256').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function insert(db: Db, table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row);
  return db.query(`INSERT INTO ${table}(${keys}) VALUES (${keys.map((_, i) => `$${i + 1}`)}) ON CONFLICT DO NOTHING`,
    Object.values(row));
}

// A world can hold several cities. Items and jobs are shared; places, people and missions belong to one city.
export async function seed(pool: pg.Pool, worldSlug = 'main', requestedSlug?: string, requestedName?: string): Promise<string> {
  return transaction(pool, async(db)=>{
    const blueprint=(await db.query("SELECT payload FROM game_blueprints WHERE key='default'")).rows[0]?.payload;
    if(!blueprint)throw new Error('Missing database blueprint; run migrations first');
    const C=blueprint,citySlug=requestedSlug??C.CITY.slug,cityName=requestedName??C.CITY.name;
    const world=stableId('world',worldSlug),city=stableId(world,citySlug);
    const first=citySlug===C.CITY.slug,scope=first?world:city;
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[world]);
    const created=await insert(db,'worlds',{id:world,slug:worldSlug,name:worldSlug,config:{...DEFAULTS,...C.DEFAULTS}});
    if(created.rowCount){
      for(const i of C.ITEMS)await insert(db,'items',{id:stableId(world,'item',i.key),world_id:world,item_key:i.key,name:i.name,category:'goods',base_value_minor:i.price,metadata:i.meta,max_stack:i.meta.slot?1:999,shortcut:i.shortcut,emoji:i.emoji});
      for(const j of C.JOBS)await insert(db,'job_definitions',{id:stableId(world,'job',j.key),world_id:world,job_key:j.key,title:j.title,career_type:j.type,base_pay_minor:j.pay,min_level:j.level,emoji:j.emoji,config:{skill:j.skill,tasks:j.tasks}});
      for(const p of C.PROPERTIES)await insert(db,'property_definitions',{world_id:world,property_key:p.key,shortcut:p.id,name:p.name,district_slug:p.district,price_minor:p.price,rent_minor:p.rent,min_level:p.level,vault_slots:p.vaultSlots??4,vault_difficulty:p.vaultDifficulty??Math.min(80,25+p.level*5)});
      for(const k of C.SKILLS)await insert(db,'skill_definitions',{world_id:world,skill_key:k.key,title:k.title,academy_enabled:k.academy,sort_order:k.order});
    }
    const added=await insert(db,'cities',{id:city,world_id:world,slug:citySlug,name:cityName});
    // Provision once. Re-entering or restarting a city must not resurrect content
    // that a future operator disables/removes, re-arm an NPC or overwrite edits.
    if(!added.rowCount)return world;
    const district=(s:string)=>stableId(city,'district',s), business=(s:string)=>stableId(city,'business',s),dept=stableId(city,'police');
    const items=new Map((await db.query('SELECT id,item_key,base_value_minor FROM items WHERE world_id=$1',[world])).rows.map(i=>[i.item_key,i]));
    const jobs=new Map((await db.query('SELECT id,job_key FROM job_definitions WHERE world_id=$1 AND active',[world])).rows.map(j=>[j.job_key,j.id]));
    for(const d of C.DISTRICTS)await insert(db,'districts',{id:district(d.slug),world_id:world,city_id:city,slug:d.slug,name:d.name,security_rating:d.security,shortcut:d.shortcut,emoji:d.emoji,bail_percent:d.bailPercent});
    for(const b of C.BUSINESSES){
      await insert(db,'businesses',{id:business(b.key),world_id:world,city_id:city,district_id:district(b.district),business_key:b.key,name:b.name,business_type:b.key,emoji:b.emoji});
      for(const key of b.sells){const i=items.get(key);if(i)await insert(db,'business_inventory',{business_id:business(b.key),item_id:i.id,quantity:20,unit_price_minor:i.base_value_minor});}
    }
    const carDistrict=[...C.DISTRICTS].sort((a,b)=>stableId(city,a.slug).localeCompare(stableId(city,b.slug)))[0];
    if(carDistrict){
      await insert(db,'businesses',{id:business('dealership'),world_id:world,city_id:city,district_id:district(carDistrict.slug),business_key:'dealership',name:'Motor Row',business_type:'dealership',emoji:'🚗'});
      await db.query(`INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
        SELECT $1,id,8,base_value_minor FROM items WHERE world_id=$2 AND metadata @> '{"vehicle":true}' ON CONFLICT DO NOTHING`,[business('dealership'),world]);
    }
    if(C.DISTRICTS.some(d=>d.slug==='downtown'))await insert(db,'businesses',{id:business('gym'),world_id:world,city_id:city,district_id:district('downtown'),business_key:'gym',name:'Iron District Gym',business_type:'gym',emoji:'💪'});
    if(C.BUSINESSES.some((b:any)=>b.key==='bank'))await insert(db,'bank_locations',{id:stableId(city,'vault'),world_id:world,city_id:city,business_id:business('bank'),name:'First Vale Bank',difficulty:50,min_reward_minor:600,max_reward_minor:1500});
    await insert(db,'police_departments',{id:dept,world_id:world,city_id:city,name:'Vale PD'});
    for(const n of C.NPCS){
      const account=stableId(scope,'npc-account',n.name),character=stableId(scope,'npc',n.name);
      await insert(db,'player_accounts',{id:account,global_player_code:'NPC'+account.slice(0,8)+account.slice(-8),is_npc:true});
      await insert(db,'characters',{id:character,account_id:account,world_id:world,city_id:city,district_id:district(n.district),name:n.name,level:n.level,npc_role:n.role,npc_emoji:n.emoji,npc_art_key:n.artKey});
      if(n.job&&jobs.has(n.job))await insert(db,'employment_records',{id:stableId(character,'job'),character_id:character,job_id:jobs.get(n.job)});
      const weapon=items.get(n.weapon);
      if(weapon){await insert(db,'inventory_stacks',{character_id:character,item_id:weapon.id,quantity:1});await insert(db,'equipment_slots',{character_id:character,slot:'weapon',item_id:weapon.id});}
      if(n.role==='police')await insert(db,'police_officers',{id:stableId(character,'badge'),department_id:dept,character_id:character});
    }
    await db.query('SELECT provision_kingpin_crews($1)',[city]);
    for(const m of C.MISSIONS){
      if(m.item&&!items.has(m.item))continue;
      await insert(db,'hustle_templates',{id:stableId(scope,'mission',m.key),world_id:world,template_key:first?m.key:m.key+'@'+citySlug,title_template:m.title,
        description_template:m.item?m.boss+' needs '+m.quantity+' '+m.item:m.boss+' needs a hand',mission_type:m.item?'buy_deliver':'errand',item_id:m.item?items.get(m.item)!.id:null,
        min_quantity:m.quantity,max_quantity:m.quantity,base_reward_minor:m.reward,xp_reward:m.xp,reputation_reward:m.rep,recommended_level:m.level,time_limit_seconds:m.minutes*60,emoji:m.emoji,boss_character_id:C.NPCS.some((n:any)=>n.name===m.boss)?stableId(scope,'npc',m.boss):null,config:{boss:m.boss,to:business(m.to),heat:m.heat,...(m.skill?{skill:m.skill}:{})}});
    }
    return world;
  });
}
