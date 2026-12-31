import { renderCommandText } from './command-text.ts';
import { parse } from './commands.ts';
import type { Reply } from './chat.ts';

// Only explicit public gameplay responses reach the room. Personal balances,
// inventory, ballots, stats and private organization/police details stay in PM.
const PUBLIC = new Set([
  'power.ranks','power.election','power.campaign','power.event','power.challenge',
  'city.news','city.map','city.look','city.travel','npc.talk','shop.list','shop.buy','shop.sell','market.list','market.sell','market.buy','market.take','market.cancel',
  'job.list','job.apply','job.quit','job.work','street.prices','street.deal',
  'hustle.list','hustle.accept','hustle.complete','hustle.quick',
  'crime.fight','crime.mug','crime.steal','heist.plan','heist.join','heist.go','heist.house','heist.business','heist.target',
  'police.arrest','police.bail','crew.create','crew.invite','crew.join','crew.leave','crew.kick',
]);
export const onboardingText = renderCommandText('👋 Welcome! Enter the city with [[join]] or [[hustle]]. Then try [[jobs]].');

export function canUsePublicTransport(text:string):boolean {
  if(/^\?join(?:\s|$)/i.test(text))return true;
  try{return PUBLIC.has(parse(text).command.name);}catch{return false;}
}

export function relayReply(reply:Reply,city:string,publicOnly:boolean):Reply {
  if(!reply)return null;
  const welcome=!publicOnly&&reply.welcome?{welcome:reply.welcome+'\nDAYZVIEW: https://github.com/odsum/dayzview/releases'}:{};
  if(reply.action==='player.join'){
    // Join validation and onboarding contain no account or wallet data.
    return {text:reply.ok?renderCommandText('Welcome to '+city+'! Try [[look]], [[jobs]] or [[hustle]].'):reply.text,private:false,action:reply.action,ok:reply.ok,...welcome};
  }
  if(PUBLIC.has(reply.action)){
    let text=reply.ok||['GIG_WRONG_DISTRICT','RAID_WRONG_DISTRICT','RAID_PROTECTED','RAID_TARGET_NOT_FOUND','USE_BANK_HEIST','UNKNOWN_PLACE','ALREADY_THERE','COOLDOWN_ACTIVE','MISSION_EXPIRED','MISSION_UNAVAILABLE','TARGET_NOT_HERE','INVALID_ARGUMENT','JOB_NOT_FOUND','ITEM_NOT_FOUND','ITEM_ON_SALE','MARKET_WRONG_DISTRICT','PAWN_WRONG_DISTRICT','MARKET_FULL','LISTING_NOT_FOUND','UNEQUIP_FIRST','AMBIGUOUS_TARGET'].includes(reply.errorCode??'')?reply.text:renderCommandText('⚠️ Could not complete that action. Check [[help]] and try again.');
    // The offer board is public, but ongoing personal deliveries aren't.
    if(reply.ok&&reply.action==='hustle.list')text=text.split('\n').filter(line=>!line.includes('⏳ yours')).join('\n');
    // No disclosure of bail costs or the outcome of a private investigation.
    if(reply.ok&&reply.action==='power.event')text=text.replace('You already completed an opportunity this window',renderCommandText('[[challenge]] to participate'));
    if(reply.ok&&reply.action==='police.bail')text='🔓 Released from jail.';
    return {text,private:false,action:reply.action,ok:reply.ok,...welcome};
  }
  if(publicOnly)return {text:renderCommandText('Personal replies require PMs. Ask the host to enable them.'),private:false,action:'relay.public_notice',ok:false};
  return {text:reply.text,private:true,action:reply.action,ok:reply.ok,...welcome};
}

// Historical public arrest notices included the suspect's seized bag contents and fine.
export function publicEventText(type:string,text:string):string {
  return type==='police.arrest.completed'&&typeof text==='string'?text.split(', fined ')[0]:text;
}
