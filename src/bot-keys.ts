// URLs and room slugs identify the same lowercase StumbleChat room.
// Never lowercase the key itself. Trim the surrounding whitespace pasted in configuration.
export function normalizeBotRoom(value:string):string|null {
  let name=value.trim();
  if(/^https:\/\/stumblechat\.com\/room\//i.test(name)){
    try{
      const url=new URL(name);
      if(url.origin!=='https://stumblechat.com')return null;
      const match=/^\/room\/([^/]+)\/?$/.exec(url.pathname);
      if(!match)return null;
      name=decodeURIComponent(match[1]);
    }catch{return null;}
  }
  name=name.toLowerCase();
  return /^[a-z0-9_.-]{1,64}$/.test(name)?name:null;
}
export function normalizeBotKeys(input:unknown):Record<string,string>{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('BOT_ROOM_KEYS must be a JSON object of room slugs and keys');
  const keys:Record<string,string>=Object.create(null);
  for(const [raw,value] of Object.entries(input)){
    const room=normalizeBotRoom(raw);
    if(!room)throw new Error('BOT_ROOM_KEYS contains an invalid room slug');
    if(typeof value!=='string'||value.trim().length<32||/[\r\n]/.test(value.trim()))
      throw new Error('BOT_ROOM_KEYS: use a key of at least 32 characters for room '+room);
    const key=value.trim();
    if(Object.hasOwn(keys,room)&&keys[room]!==key)throw new Error('BOT_ROOM_KEYS: conflicting keys for room '+room);
    keys[room]=key;
  }
  return keys;
}
