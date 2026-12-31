import {ambition,crewSql,recoveringSql} from "../ambitions.ts";
import { remember } from '../relationships.ts';
import { renderCommandText } from '../command-text.ts';
import { all, findHere, type Ctx, type Params } from '../core.ts';
import { GameError } from '../errors.ts';
import { publicEventText } from '../relay-policy.ts';

export async function talk(ctx:Ctx,p:Params) {
  const target=await findHere(ctx,p.target);
  if(!target.is_npc)throw new GameError('NPC_ONLY');
  const memory=await remember(ctx,target.id,ctx.character.id,'talk');
  const npc={role:target.npc_role};
  const [state]=await all(ctx.db,`SELECT ${crewSql} AS crew,${recoveringSql} AS recovering,j.job_key
    FROM characters c LEFT JOIN employment_records e ON e.character_id=c.id AND e.status='active'
    LEFT JOIN job_definitions j ON j.id=e.job_id WHERE c.id=$1`,[target.id]);
  const goal=ambition({...target,...state});
  const offers=await all(ctx.db,`SELECT DISTINCT ON (t.id) m.code,t.title_template AS title,m.reward_minor AS reward
    FROM hustle_missions m JOIN hustle_templates t ON t.id=m.template_id
    WHERE m.city_id=$1 AND m.status='available' AND m.expires_at>now() AND t.recommended_level<=$2 AND (t.boss_character_id=$4 OR (t.boss_character_id IS NULL AND t.config->>'boss'=$3))
    ORDER BY t.id,m.code LIMIT 3`,[ctx.character.city_id,ctx.character.level,target.name,target.id]);
  const invitation=(await all(ctx.db,`SELECT o.name FROM organizations o JOIN organization_members m ON m.organization_id=o.id
    WHERE o.founder_character_id=$1 AND o.status='active' AND m.character_id=$2 AND m.status='invited' LIMIT 1`,[target.id,ctx.character.id]))[0];
  const hint=invitation?'I want you in '+invitation.name+'. [[crew]] join '+invitation.name:offers.length?'I have some gigs for you.': npc?.role==='police'?'Keep it clean. Police players can use [[cases]] and [[patrol]].':
    npc?.role==='kingpin'?'Respect and loyalty earn a place in my crew. Check [[hustle]] for my offers.':npc?.role==='criminal'?(memory.relationship==='friend'?"Your wallet is safe from me.":'Bank your cash. A full wallet draws attention.'):npc?.role==='worker'?'Try [[jobs]] and [[work]] to build a career.':'Check [[hustle]] for work around the city.';
  const greeting=memory.relationship==='enemy'?'I remember what you did. Keep your distance. ':memory.relationship==='friend'?'Good to see you, friend. ':memory.relationship==='wary'?'I have not forgotten our last encounter. ':'';
  return {name:target.name,ambition:goal,hint:renderCommandText(greeting+hint+" · Goal: "+goal),offers,...memory};
}
export async function news(ctx:Ctx) {
  const rows=await all(ctx.db,`SELECT event_type,payload->>'text' AS text FROM game_events
    WHERE world_id=$1 AND city_id=$2 AND visibility='public'
      AND NULLIF(trim(payload->>'text'),'') IS NOT NULL AND created_at>now()-interval '48 hours' ORDER BY id DESC LIMIT 5`,[ctx.character.world_id,ctx.character.city_id]);
  return {headlines:rows.map(r=>publicEventText(r.event_type,r.text))};
}
