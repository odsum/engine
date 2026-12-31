// Case pursuit expires independently of the permanent criminal record.
// All times are game balance, not real-world procedures.
import type { World } from './core.ts';
export async function expirePoliceCases(w:World,worldId:string){
  const c=w.config;
  await w.db.query(`UPDATE police_cases pc SET status='closed',closed_at=now()
    FROM crime_records cr
    WHERE pc.world_id=$1 AND pc.status IN ('open','active') AND pc.crime_record_id=cr.id
    AND pc.opened_at<=now()-make_interval(secs=>CASE
      WHEN pc.case_type='bank_robbery' THEN $3::int
      WHEN pc.case_type IN ('burglary','aggravated_burglary','business_robbery') AND
        (SELECT count(*) FROM crime_records r WHERE r.world_id=pc.world_id AND r.primary_character_id=cr.primary_character_id
         AND r.crime_type IN ('burglary','aggravated_burglary','business_robbery')
         AND r.created_at BETWEEN cr.created_at-make_interval(secs=>$5::int) AND cr.created_at)>=2 THEN $4::int
      ELSE $2::int END)`,
      [worldId,c.policeCaseSeconds,c.policeBankCaseSeconds,c.policeRepeatCaseSeconds,c.policeRepeatWindowSeconds]);
}
