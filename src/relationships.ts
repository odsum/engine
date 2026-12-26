import { one, type World } from './core.ts';

export const relationship = (score:number) => score<=-20?'enemy':score>=25?'friend':score<0?'wary':score>0?'familiar':'neutral';
export const affinityWeight = (score:number) => score>=25?0.2:score<=-20?2:score<0?1.35:1;
export type Interaction = 'talk'|'mug'|'fight'|'gig'|'crew'|'search'|'arrest'|'robbery';
const DELTA:Record<Interaction,number>={talk:3,mug:-25,fight:-30,gig:12,crew:15,search:-8,arrest:-20,robbery:-25};
// Only an NPC can own a memory; both characters must belong to the same world.
// Conversation progress is capped by a per-pair cooldown; attacks are remembered
// even when they fail. All updates happen inside the action/tick transaction.
export async function remember(w:World,npc:string,other:string,kind:Interaction){
  const delta=DELTA[kind];
  const row=await one(w.db,`INSERT INTO npc_relationships AS r
    (npc_character_id,other_character_id,affinity,encounters,hostile_encounters,last_interaction,last_talk_at)
    SELECT n.id,o.id,$3::int,1,CASE WHEN $3::int<0 THEN 1 ELSE 0 END,$4::text,
      CASE WHEN $4::text='talk' THEN now() END
    FROM characters n JOIN player_accounts a ON a.id=n.account_id AND a.is_npc
    JOIN characters o ON o.id=$2 AND o.world_id=n.world_id WHERE n.id=$1 AND n.id<>o.id
    ON CONFLICT(npc_character_id,other_character_id) DO UPDATE SET
      affinity=GREATEST(-100,LEAST(100,r.affinity+EXCLUDED.affinity)),
      encounters=r.encounters+1,hostile_encounters=r.hostile_encounters+EXCLUDED.hostile_encounters,
      last_interaction=EXCLUDED.last_interaction,last_interaction_at=now(),
      last_talk_at=COALESCE(EXCLUDED.last_talk_at,r.last_talk_at)
    WHERE $4::text<>'talk' OR r.last_talk_at IS NULL OR r.last_talk_at<=now()-make_interval(secs=>$5::int)
    RETURNING affinity,encounters,hostile_encounters`,[npc,other,delta,kind,w.config.npcTalkCooldownSeconds]);
  const value=row??await getRelationship(w,npc,other);
  return {...value,relationship:relationship(value.affinity)};
}
export async function getRelationship(w:World,npc:string,other:string){
  return await one(w.db,'SELECT affinity,encounters,hostile_encounters FROM npc_relationships WHERE npc_character_id=$1 AND other_character_id=$2',[npc,other])??{affinity:0,encounters:0,hostile_encounters:0};
}
