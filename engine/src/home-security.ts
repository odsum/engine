// Game-only security packages. Deed-owned alarms are permanent until sale;
// a paid NPC police detail expires automatically, even while a player is offline.
import type { Config } from './config.ts';
const nonnegative=(n:number)=>Math.max(0,Math.floor(n));
export function securityStatus(deed:{alarm_installed?:boolean;patrol_until?:Date|string|null;observed_at?:Date|string},config:Config,now=Date.now()){
  const until=deed.patrol_until?new Date(deed.patrol_until):null;
  const observed=deed.observed_at?+new Date(deed.observed_at):now;
  const remainingSeconds=until?Math.max(0,Math.ceil((+until-observed)/1000)):0;
  return {alarm:deed.alarm_installed===true,patrolActive:remainingSeconds>0,patrolUntil:until?.toISOString()??null,
    remainingSeconds,alarmCost:nonnegative(config.homeAlarmCost),patrolCost:nonnegative(config.homePatrolCost),
    patrolSeconds:Math.max(60,nonnegative(config.homePatrolSeconds))};
}
export function securityModifiers(alarm:boolean,patrol:boolean,config:Config){
  const bounded=(n:number)=>Math.max(0,Math.min(50,n))/100;
  return {reduceWin:(alarm?bounded(config.homeAlarmWinPenaltyPercent):0)+(patrol?bounded(config.homePatrolWinPenaltyPercent):0),
    increaseCatch:(alarm?bounded(config.homeAlarmCatchBonusPercent):0)+(patrol?bounded(config.homePatrolCatchBonusPercent):0)};
}
