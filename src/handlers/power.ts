// City-scoped, opt-in competition. No purchases, wagering, streaks or random rewards.
import { all, one, emit, grantXp, between, type Ctx, type World } from '../core.ts';
import { learn, skillProgress } from '../skills.ts';
import { GameError } from '../errors.ts';

export const CHALLENGE_XP = 45;
export const THEMES = [
  {key:'festival',title:'Block party',task:'Help put on a neighbourhood festival',skill:'creative'},
  {key:'market',title:'Market day',task:'Help local businesses with a community market',skill:'commerce'},
  {key:'tech',title:'Digital city',task:'Help with the city technology showcase',skill:'technology'},
  {key:'food',title:'Food fair',task:'Help the neighbourhood food fair',skill:'hospitality'},
  {key:'dispatch',title:'City delivery drive',task:'Help coordinate local deliveries',skill:'logistics'},
  {key:'forum',title:'Town hall',task:'Help organize the civic forum',skill:'civic'},
  {key:'safety',title:'Community safety day',task:'Help with the city safety event',skill:'policing'},
  {key:'clinic',title:'Community care day',task:'Help with the community outreach event',skill:'healthcare'},
] as const;
export const rankTitle=(level:number)=>level>=20?'City Legend':level>=10?'Power Player':level>=5?'Established':level>=2?'Rising Star':'Newcomer';
const eligible = "a.status='active' AND NOT a.is_npc AND c.status IN ('active','jailed')";
export async function standings(w:Pick<World,'db'>,worldId:string,cityId:string,excludedAccounts:string[]=[]){
  const top=await all(w.db,`SELECT COALESCE(c.session_nick,c.name) AS name,c.level,c.experience AS xp,
    (SELECT j.title FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=c.id AND e.status='active') AS job
    FROM characters c JOIN player_accounts a ON a.id=c.account_id
    WHERE c.world_id=$1 AND c.city_id=$2 AND ${eligible} AND c.experience>0 AND NOT(c.account_id=ANY($3::uuid[]))
    ORDER BY c.experience DESC,lower(c.name),c.id LIMIT 5`,[worldId,cityId,excludedAccounts]);
  const leaders=await all(w.db,`SELECT DISTINCT ON (s.skill_key) s.skill_key,COALESCE(c.session_nick,c.name) AS name,s.xp,d.title
    FROM character_skills s JOIN characters c ON c.id=s.character_id JOIN player_accounts a ON a.id=c.account_id JOIN skill_definitions d ON d.world_id=c.world_id AND d.skill_key=s.skill_key
    WHERE c.world_id=$1 AND c.city_id=$2 AND ${eligible} AND s.xp>0 AND NOT(c.account_id=ANY($3::uuid[]))
    ORDER BY s.skill_key,s.xp DESC,c.experience DESC,lower(c.name),c.id`,[worldId,cityId,excludedAccounts]);
  return {top:top.map((p,i)=>({name:p.name,level:p.level,xp:p.xp,job:p.job,rank:top.findIndex(r=>r.xp===p.xp)+1,title:p.xp===top[0].xp?'City Boss':rankTitle(p.level)})),
    leaders:leaders.map(p=>({name:p.name,skill:skillProgress(p.skill_key,p.xp,p.title)}))};
}
export async function ranks(ctx:Ctx){return standings(ctx,ctx.character.world_id,ctx.character.city_id,ctx.excludedAccounts);}
export async function career(ctx:Ctx){
  const job=await one(ctx.db,`SELECT j.job_key AS key,j.title FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active'`,[ctx.character.id]);
  const records=await all(ctx.db,'SELECT s.skill_key,s.xp,d.title FROM character_skills s JOIN skill_definitions d ON d.world_id=$2 AND d.skill_key=s.skill_key WHERE s.character_id=$1 AND s.xp>0 ORDER BY s.xp DESC,s.skill_key LIMIT 5',[ctx.character.id,ctx.character.world_id]);
  const position=await one(ctx.db,`SELECT count(*)+1 AS rank FROM characters c JOIN player_accounts a ON a.id=c.account_id
    WHERE c.world_id=$1 AND c.city_id=$2 AND ${eligible} AND c.experience>$3 AND NOT(c.account_id=ANY($4::uuid[]))`,
    [ctx.character.world_id,ctx.character.city_id,ctx.character.experience,ctx.excludedAccounts??[]]);
  return {job:job?.title??null,level:ctx.character.level,xp:ctx.character.experience,rank:ctx.character.experience>0?position.rank:null,
    title:rankTitle(ctx.character.level),skills:records.map(r=>skillProgress(r.skill_key,r.xp,r.title))};
}
// Current window uses the DB clock. No countdown pressure: a new fixed-reward
// opportunity is available every half hour and missed windows never cost anything.
const windowSQL="date_bin('30 minutes',now(),TIMESTAMPTZ '2000-01-01 00:00:00+00')";
async function current(w:World,cityId:string){
  return one(w.db,`SELECT id,theme,window_start FROM city_challenges WHERE city_id=$1 AND window_start=${windowSQL}`,[cityId]);
}
async function ensure(w:World,cityId:string){
  const old=await current(w,cityId);if(old)return old;
  const theme=THEMES[between(w.rng,0,THEMES.length-1)];
  return one(w.db,`INSERT INTO city_challenges(city_id,window_start,theme) VALUES ($1,${windowSQL},$2)
    ON CONFLICT(city_id,window_start) DO UPDATE SET theme=city_challenges.theme RETURNING id,theme,window_start`,[cityId,theme.key]);
}
function themeOf(key:string){return THEMES.find(t=>t.key===key)??THEMES[0];}
export async function rotateChallenges(w:World,worldId:string,activeCityIds?:string[]){
  const cities=await all(w.db,`SELECT id FROM cities WHERE world_id=$1 AND status='active'
    AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY id`,[worldId,activeCityIds??null]);
  for(const c of cities)await ensure(w,c.id);
}
export async function event(ctx:Ctx){
  const row=await current(ctx,ctx.character.city_id);
  if(!row)return {available:false};
  const done=await one(ctx.db,'SELECT 1 FROM city_challenge_claims WHERE window_start=$1 AND character_id=$2',[row.window_start,ctx.character.id]);
  return {available:true,...themeOf(row.theme),xp:CHALLENGE_XP,claimed:!!done};
}
export async function challenge(ctx:Ctx){
  const c=ctx.character, row=await ensure(ctx,c.city_id),theme=themeOf(row.theme);
  // One reward per character per shared city window, including retries/concurrent commands.
  const claim=await ctx.db.query('INSERT INTO city_challenge_claims(challenge_id,character_id,window_start) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[row.id,c.id,row.window_start]);
  if(!claim.rowCount)throw new GameError('CHALLENGE_DONE');
  const job=await one(ctx.db,`SELECT j.config FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active'`,[c.id]);
  const key=job?(job.config?.skill??'service'):theme.skill;
  const skill=await learn(ctx,key,key===theme.skill?18:12);
  const xp=await grantXp(ctx,c.id,CHALLENGE_XP,1);
  await emit(ctx,c,'city.challenge.completed',`🏅 ${c.name} contributed to ${theme.title}`,'public');
  return {title:theme.title,task:theme.task,xp:CHALLENGE_XP,skill,...xp};
}

// One ballot per established player per weekly round, even across rooms.
// Elected Mayor is a social title only. A tied or zero-vote round elects nobody.
const roundSQL="date_bin('7 days',now(),TIMESTAMPTZ '2000-01-03 00:00:00+00')";
export function electedMayor(rows:{name:string;votes:number}[]){
  return rows[0]?.votes>0 && rows[0].votes>(rows[1]?.votes??0)?rows[0].name:null;
}
export async function electionBoard(w:Pick<World,'db'>,city:string,excludedAccounts:string[]=[]){
  const rows=await all(w.db,`SELECT c.name,count(v.voter_id) AS votes FROM city_election_candidates n
    JOIN characters c ON c.id=n.character_id
    LEFT JOIN city_election_votes v ON v.city_id=n.city_id AND v.round_start=n.round_start AND v.candidate_id=n.character_id
    WHERE n.city_id=$1 AND n.round_start=${roundSQL}-interval '7 days'
    GROUP BY c.id,c.name ORDER BY votes DESC,lower(c.name),c.id LIMIT 2`,[city]);
  const candidates=await all(w.db,`SELECT c.name FROM city_election_candidates n JOIN characters c ON c.id=n.character_id JOIN player_accounts a ON a.id=c.account_id
    WHERE n.city_id=$1 AND n.round_start=${roundSQL} AND c.city_id=$1 AND c.status='active' AND a.status='active' AND NOT a.is_npc AND NOT(c.account_id=ANY($2::uuid[]))
    ORDER BY lower(c.name),c.id LIMIT 50`,[city,excludedAccounts]);
  return {mayor:electedMayor(rows),candidates:candidates.map(c=>c.name)};
}
export const election=(ctx:Ctx)=>electionBoard(ctx,ctx.character.city_id,ctx.excludedAccounts);
export async function campaign(ctx:Ctx){
  const c=ctx.character;
  if(c.level<2)throw new GameError('LEVEL_TOO_LOW',{required:2});
  const job=await one(ctx.db,`SELECT 1 FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active' AND j.job_key='politician'`,[c.id]);
  if(!job)throw new GameError('COUNCILLORS_ONLY');
  const r=await ctx.db.query(`INSERT INTO city_election_candidates(city_id,round_start,character_id) VALUES ($1,${roundSQL},$2) ON CONFLICT DO NOTHING`,[c.city_id,c.id]);
  if(!r.rowCount)throw new GameError('ALREADY_CAMPAIGNING');
  await emit(ctx,c,'city.election.campaign',`🗳️ ${c.name} joined the city election`,'public');
  return {name:c.name};
}
export async function vote(ctx:Ctx,p:Record<string,unknown>){
  const c=ctx.character;
  if(c.level<2)throw new GameError('LEVEL_TOO_LOW',{required:2});
  const candidate=await one(ctx.db,`SELECT n.character_id,c.name FROM city_election_candidates n JOIN characters c ON c.id=n.character_id
    JOIN player_accounts a ON a.id=c.account_id
    WHERE n.city_id=$1 AND n.round_start=${roundSQL} AND c.city_id=$1 AND c.status='active' AND a.status='active' AND NOT a.is_npc AND lower(c.name)=lower($2) AND NOT(c.account_id=ANY($3::uuid[]))`,[c.city_id,p.candidate,ctx.excludedAccounts??[]]);
  if(!candidate)throw new GameError('CANDIDATE_NOT_FOUND');
  if(candidate.character_id===c.id)throw new GameError('SELF_VOTE');
  const r=await ctx.db.query(`INSERT INTO city_election_votes(city_id,round_start,voter_id,candidate_id) VALUES ($1,${roundSQL},$2,$3) ON CONFLICT DO NOTHING`,[c.city_id,c.id,candidate.character_id]);
  if(!r.rowCount)throw new GameError('ALREADY_VOTED');
  return {candidate:candidate.name};
}
