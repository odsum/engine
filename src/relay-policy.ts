import { renderCommandText } from './command-text.ts';
// Explicit room-safe allowlist. Unknown/new actions and failed results default to PM.
// Keep detailed inventory, finances, health, XP, personal missions and crew/police information private.
import { parse } from './commands.ts';
import type { Reply } from './chat.ts';

const PUBLIC = new Set([
  'power.ranks','power.election','power.campaign','city.news','city.map','city.look','city.travel','shop.list','job.list','job.apply','job.quit',
  'street.prices','hustle.accept',
]);

export function canUsePublicTransport(text:string):boolean {
  // Bare hustle can create an account; existing character's board stays private.
  if(/^\?hustle$/i.test(text)||/^\?join(?:\s|$)/i.test(text))return true;
  try{return PUBLIC.has(parse(text).command.name);}catch{return false;}
}

// Relay response only, never directly forward the general engine result to room chat.
// Strip visual metadata as well: native chat needs only a text reply + explicit audience.
export function relayReply(reply:Reply,city:string,publicOnly:boolean):Reply {
  if(!reply)return null;
  if(reply.ok&&reply.action==='player.join'){
    return {text: renderCommandText('Welcome to '+city+'! Try [[look]], [[jobs]] or [[hustle]].'),private:false,action:reply.action,ok:true};
  }
  if(reply.ok&&PUBLIC.has(reply.action)){
    return {text:reply.text,private:false,action:reply.action,ok:true};
  }
  if(publicOnly){
    const joined=reply.ok&&reply.action==='hustle.list';
    return {text:renderCommandText(joined?'Your character is ready. Personal missions require PMs. Try [[look]] or [[jobs]].':'Unable to complete that command. Try [[help]] or ask the host about PMs.'),
      private:false,action:'relay.public_notice',ok:joined};
  }
  return {text:reply.text,private:true,action:reply.action,ok:reply.ok};
}

// Historical public arrest notices included the suspect's seized bag contents and fine.
// Old and future public feeds must not disclose that portion.
export function publicEventText(type:string,text:string):string {
  return type==='police.arrest.completed'&&typeof text==='string'?text.split(', fined ')[0]:text;
}
