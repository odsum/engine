// Read-only city operator snapshot. This is not a player profile or an audit-log endpoint.
// No balances, inventory, HP, private events or command history. Only explicitly public rankings include XP.
import type pg from 'pg';
import { transaction } from './db.ts';
import { standings, electionBoard } from './handlers/power.ts';
import { publicEventText } from './relay-policy.ts';

type Options = { worldId:string; cityId:string; provider:string; active:Set<string>; operators:Set<string> };
export async function dashboardSnapshot(pool:pg.Pool, o:Options) {
  return transaction(pool, async db => {
    const city=(await db.query(
      'SELECT COALESCE(c.display_alias,c.name) AS name,c.status,w.status AS world_status FROM cities c JOIN worlds w ON w.id=c.world_id WHERE c.id=$1 AND c.world_id=$2',
      [o.cityId,o.worldId])).rows[0];
    if(!city)throw new Error('city unavailable');
    const people=(await db.query(`SELECT COALESCE(c.session_nick,c.name) AS name,c.npc_role,a.is_npc,c.account_id,d.slug AS district_slug,d.name AS district,
      CASE WHEN a.is_npc THEN c.status END AS npc_status,
      CASE WHEN a.is_npc THEN (SELECT j.title FROM employment_records e JOIN job_definitions j ON j.id=e.job_id
        WHERE e.character_id=c.id AND e.status='active' ORDER BY e.id LIMIT 1) END AS npc_job,
      CASE WHEN a.is_npc THEN c.level END AS npc_level,
      CASE WHEN a.is_npc THEN (SELECT o.name FROM organization_members m JOIN organizations o ON o.id=m.organization_id WHERE m.character_id=c.id AND m.status='active' AND o.status='active' LIMIT 1) END AS npc_crew,
      CASE WHEN a.is_npc THEN (SELECT count(*)::int FROM property_deeds WHERE character_id=c.id) END AS npc_properties,
      CASE WHEN a.is_npc THEN (SELECT count(*)::int FROM equipment_slots WHERE character_id=c.id) END AS npc_equipped,
      CASE WHEN a.is_npc THEN (SELECT last_action FROM npc_economy_state WHERE character_id=c.id) END AS npc_activity,
      p.username
      FROM characters c JOIN player_accounts a ON a.id=c.account_id LEFT JOIN districts d ON d.id=c.district_id
      LEFT JOIN LATERAL (SELECT provider_user_id AS username FROM platform_identities
        WHERE account_id=c.account_id AND provider=$3 ORDER BY id LIMIT 1) p ON true
      WHERE c.world_id=$1 AND c.city_id=$2 AND c.status<>'deleted' ORDER BY c.name`,
      [o.worldId,o.cityId,o.provider])).rows;
    const districts=(await db.query('SELECT slug,name,security_rating,economic_rating FROM districts WHERE world_id=$1 AND city_id=$2 ORDER BY name',
      [o.worldId,o.cityId])).rows.map(d=>({slug:d.slug,name:d.name,security:d.security_rating,economy:d.economic_rating,players:0,npcs:0}));
    const byDistrict=new Map(districts.map(d=>[d.slug,d]));
    const players:{name:string;active:boolean}[]=[],npcs:{name:string;district:string;role:string|null;status:string;level:number|null;crew:string|null;goal:string;properties:number;equipped:number;activity:string|null}[]=[];
    for(const p of people){
      const d=byDistrict.get(p.district_slug);
      if(p.is_npc){
        const role=p.npc_role??'resident';
        const goal=role==='kingpin'?'Lead the syndicate and recruit allies':role==='criminal'?(p.npc_crew?'Build crew influence':'Save toward founding a crew'):role==='police'?'Patrol and resolve cases':role==='boss'?'Build local influence':'Build career experience';
        npcs.push({name:p.name,district:p.district??'Unknown',role:p.npc_job??role,status:p.npc_status,level:p.npc_level??null,crew:p.npc_crew??null,goal,properties:Number(p.npc_properties??0),equipped:Number(p.npc_equipped??0),activity:p.npc_activity??null});
        if(d)d.npcs++;
      }else if(!o.operators.has(p.username)){
        // Platform usernames are internal to checking presence; only public character names are returned.
        players.push({name:p.name,active:o.active.has(p.username)});
        if(d)d.players++;
      }
    }
    const counts=(await db.query(`SELECT
      (SELECT count(*) FROM businesses WHERE world_id=$1 AND city_id=$2 AND status='open') AS businesses,
      (SELECT count(*) FROM hustle_missions WHERE world_id=$1 AND city_id=$2 AND status='available') AS missions_available,
      (SELECT count(*) FROM hustle_missions WHERE world_id=$1 AND city_id=$2 AND status IN ('accepted','in_progress')) AS missions_active,
      (SELECT count(*) FROM game_events WHERE world_id=$1 AND city_id=$2 AND visibility='public' AND created_at>=now()-interval '1 hour') AS public_events
      `,[o.worldId,o.cityId])).rows[0];
    const publicNews=(await db.query(`SELECT event_type AS type,payload->>'text' AS text,created_at AS at
      FROM game_events WHERE world_id=$1 AND city_id=$2 AND visibility='public' AND jsonb_typeof(payload->'text')='string'
      ORDER BY id DESC LIMIT 12`,[o.worldId,o.cityId])).rows;
    const excluded=people.filter(p=>!p.is_npc&&o.operators.has(p.username)).map(p=>p.account_id).filter(Boolean);
    const power=await standings({db},o.worldId,o.cityId,excluded);
    const election=await electionBoard({db},o.cityId,excluded);
    return {
      power,election,
      city:{name:city.name,status:city.status,worldStatus:city.world_status},
      stats:{players:players.length,activePlayers:players.filter(p=>p.active).length,npcs:npcs.length,
        businesses:Number(counts.businesses),availableMissions:Number(counts.missions_available),activeMissions:Number(counts.missions_active),
        publicEventsLastHour:Number(counts.public_events)},
      districts,players:players.slice(0,250),npcs:npcs.slice(0,250),
      publicNews:publicNews.map(e=>({type:e.type,text:publicEventText(e.type,e.text),at:e.at})),
      updatedAt:new Date().toISOString()
    };
  });
}
