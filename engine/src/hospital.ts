import { one, emit, removeItem, type World, type Character, type Ctx, type Params } from './core.ts';
import { findItem } from './gear.ts';
import { GameError } from './errors.ts';

export function injuryReason(health:number,shot:boolean,threshold:number):'shot'|'knockout'|null{
  return shot?'shot':health<threshold?'knockout':null;
}
export async function hospitalStatus(w:World,characterId:string){
  return one(w.db,`SELECT reason,treatment_used,GREATEST(0,ceil(extract(epoch FROM release_at-clock_timestamp())))::int AS "remainingSeconds"
    FROM hospital_stays WHERE character_id=$1 AND discharged_at IS NULL`,[characterId]);
}
export async function admit(w:World,c:Character,reason:'shot'|'knockout'){
  const changed=await one(w.db,"UPDATE characters SET status='hospitalized' WHERE id=$1 AND status='active' RETURNING *",[c.id]);
  if(!changed)return null;
  const seconds=Math.min(600,Math.max(1,Math.floor(w.config.hospitalSeconds)));
  await w.db.query(`INSERT INTO hospital_stays(character_id,reason,release_at) VALUES($1,$2,clock_timestamp()+make_interval(secs=>$3::int))`,[c.id,reason,seconds]);
  await emit(w,c,'hospital.admitted',`🏥 Hospitalized after ${reason==='shot'?'a gunshot':'a knockout'} · Recovery ${seconds}s`);
  await emit(w,c,'hospital.news',`🏥 ${c.name} was taken to hospital.`, 'public');
  return {name:c.name,seconds,reason};
}
export async function dischargeDue(w:World,worldId:string,characterId?:string):Promise<Character[]>{
  const {rows}=await w.db.query(`WITH done AS (
    UPDATE hospital_stays h SET discharged_at=clock_timestamp() FROM characters c
    WHERE h.character_id=c.id AND c.world_id=$1 AND ($2::uuid IS NULL OR c.id=$2) AND h.discharged_at IS NULL AND h.release_at<=clock_timestamp()
    RETURNING h.character_id)
    UPDATE characters c SET status='active',health=max_health WHERE c.status='hospitalized' AND c.id IN(SELECT character_id FROM done) RETURNING c.*`,[worldId,characterId??null]);
  for(const c of rows)await emit(w,c,'hospital.recovered','🏥 Discharged from hospital · Health restored');
  return rows;
}
export async function status(ctx:Ctx){return {stay:await hospitalStatus(ctx,ctx.character.id)};}

export async function treat(ctx:Ctx,p:Params){
  const c=ctx.character,h=await one(ctx.db,'SELECT id,treatment_used FROM hospital_stays WHERE character_id=$1 AND discharged_at IS NULL',[c.id]);
  if(c.status!=='hospitalized'||!h)throw new GameError('NOT_IN_HOSPITAL');
  if(h.treatment_used)throw new GameError('TREATMENT_USED');
  const item=await findItem(ctx,c.world_id,p.item);
  const reduction=item.item_key==='clinic-wrap'?25:item.item_key==='medkit'?40:0;
  if(!reduction)throw new GameError('NOT_MEDICAL_ITEM');
  await removeItem(ctx,c.id,item.id,1);
  await ctx.db.query('UPDATE hospital_stays SET treatment_used=true,release_at=GREATEST(admitted_at,release_at-make_interval(secs=>$2::int)) WHERE id=$1',[h.id,reduction]);
  await dischargeDue(ctx,c.world_id,c.id);
  return {item:item.name,remainingSeconds:(await hospitalStatus(ctx,c.id))?.remainingSeconds??0};
}
