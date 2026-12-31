// Authenticated adapters exchange the canonical wire syntax. The leading
// punctuation is a client setting, not a game rule. Template copy uses [[verb]].
export const WIRE_PREFIX = '?';
export const validPrefix = (prefix:unknown):prefix is string => typeof prefix==='string' && /^[!?$#%~^.:;@+_-]{1,3}$/.test(prefix);
export const wireCommand = (command:string)=>WIRE_PREFIX+command;
export function renderCommandText(text:string,prefix= WIRE_PREFIX){
  const p=validPrefix(prefix)?prefix:WIRE_PREFIX;
  return String(text).replace(/\[\[([a-z]+)\]\]/gi,(_,verb)=>p+verb);
}
// Re-render canonical output from the engine at a non-DAYZVIEW adapter boundary.
export function displayCommandText(text:string,prefix= WIRE_PREFIX){
  const p=validPrefix(prefix)?prefix:WIRE_PREFIX;
  return String(text).replace(/(^|[\s([·→:])\?([a-z]+)(?=$|[^a-z0-9_])/gi,(_,boundary,verb)=>boundary+p+verb);
}
