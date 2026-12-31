import { renderCommandText, displayCommandText, WIRE_PREFIX } from './command-text.ts';
import type { Result } from './engine.ts';
import {EMPTY_CATALOG,type Catalog} from './catalog.ts';
export const toJson = (r: Result) => JSON.stringify(r);
function renderers({BUSINESSES,DISTRICTS,ITEMS,JOBS,MISSIONS,NPCS}:Catalog){

const findEmoji = (list: any[], fields: string[], value: string) => {
  const normalized = String(value).trim().toLowerCase();
  return list.find((entry) => fields.some((field) => String(entry[field] ?? '').toLowerCase() === normalized))?.emoji;
};
const itemEmoji = (value: string) => findEmoji(ITEMS, ['key', 'name'], value);
const districtEmoji = (value: string) => findEmoji(DISTRICTS, ['slug', 'name'], value);
const businessEmoji = (value: string) => findEmoji(BUSINESSES, ['key', 'name'], value);
const jobEmoji = (value: string) => findEmoji(JOBS, ['key', 'title'], value);
const missionEmoji = (value: string) => findEmoji(MISSIONS, ['key', 'title'], value);
const npcEmoji = (value: string) => findEmoji(NPCS, ['name'], value);
const districtCode=(key:string)=>DISTRICTS.find(x=>[x.slug,x.name].includes(key))?.shortcut??key;
const itemCode=(key:string)=>ITEMS.find(x=>[x.key,x.name].includes(key))?.shortcut??key;
const withEmoji = (emoji: string | undefined, word: string) => emoji ? `${emoji} ${word}` : word;
const withListEmojis = (values: string[], emojiFor: (value: string) => string | undefined) =>
  values.map((value) => withEmoji(emojiFor(value), value)).join(', ');

const up = (d: any) => (d.levelledUp ? `\n⬆️ You reached level ${d.level}` : '');
const skillLine=(s:any)=>s.name+' Lv '+s.level+' · '+s.xp+' XP'+(s.nextAt===null?' · Max level':' / '+s.nextAt+' next');
const rows = (title: string, list: any[], line: (x: any) => string, empty: string) =>
  list.length ? [title, ...list.map(line)].join('\n') : empty;

const streetProgress=(d:any)=>d.xp?' · ✨ +'+d.xp+' XP\n'+skillLine(d.skill)+up(d):'';
const jailLine=(j:any)=>j.courtPhase==='pending'?`⚖️ Court hearing: ${j.hearingSeconds}s · Bail unavailable`:`🔒 Jail: ${j.remainingSeconds}s left · Bail ${j.bailCost}${j.priorOffences?' · Repeat offence':''}`;

const homeText=(d:any)=>[d.home?`🏠 ${d.home.name} · ${d.home.districtName}${d.home.here?' · Home district':' · [[home]] go'} · Vault ${d.home.vault} · Debt ${d.home.mortgage}`:'🏠 No base yet. [[properties]]',
  ...(d.home?.security?[`🛡️ Alarm: ${d.home.security.alarm?'Installed':'Off · [[home]] alarm ('+d.home.security.alarmCost+' bank)'} · Police: ${d.home.security.patrolActive?Math.ceil(d.home.security.remainingSeconds/60)+' min left':'Off · [[home]] police ('+d.home.security.patrolCost+' bank)'}`]:[]),
  ...(d.home?['🔐 [[vault]] deposit <amount> · [[vault]] withdraw <amount>','💎 [[vault]] store <item> · [[vault]] take <item>',...(d.vaults??[{name:d.home.name,items:d.home.valuables??[]}]).flatMap((v:any)=>[v.name+(v.capacity?' · '+v.used+'/'+v.capacity+' slots':''),...v.items.map((i:any)=>'#'+(i.code??i.key)+' '+i.name+' · '+i.condition+'%')])]:[]),`🎒 Bag: ${d.bag.length} kinds · [[bag]]`,`🛡️ Gear: ${d.gear.items.filter((i:any)=>i.equipped).length} equipped · [[gear]]`,
  ...d.incidents.map((i:any)=>`🚨 ${i.property}: ${i.outcome} · Vault loss ${i.loss}${i.lostItem?' + '+i.lostItem:''}${i.sleeping?' · Sleeping':''}${i.alarm?' · Alarm':''}${i.patrol?' · Police detail':''}`)].join('\n');
const raidText=(d:any)=>[`🚨 ${d.kind==='vehicle'?'Vehicle heist':d.kind==='home'?'Home raid':'Business raid'} · ${d.target} · ${d.status.toUpperCase()}`,d.defended?'⚔️ Owner resisted':d.kind==='home'?'Owner away / no battle':'Security response',d.sleeping?'🌙 Sleeping-home offence · aggravated sentence':null,d.status==='success'?(d.vaultOpened===false?'🔒 Vault stayed locked · Nothing taken':`💵 Take ${d.total}${d.loot?' · '+d.loot+(d.lootStorage?' → '+(d.lootStorage==='Bag'?'Bag':'Property vault'):''):''}`):null,d.arrested?'🚔 Arrested · [[court]]':'🚔 Police case opened'].filter(Boolean).join('\n');

const OK: Record<string, (d: any) => string> = {
  'help.get': () => '🎮 Quick start: [[jobs]] → [[apply]] dj → [[work]].\n[[hustle]] → [[go]] <district> if needed → [[gig]] <id> · [[look]] → [[talk]] <name> · [[news]].\n[[skills]] · [[academy]] · [[properties]] · [[home]] status · [[me]] · [[bank]] · [[help]] full\n🏆 [[ranks]] · [[career]] · [[event]] → [[challenge]]',
  'help.full': (d) => `📖 Commands\n${d.commands.join('\n')}`,
  'profile.get': (d) => `👤 ${d.name}${d.status === 'jailed' ? ' (🔒 in jail)' : d.status==='hospitalized'?' (🏥 hospital)':''}\n⭐ Level ${d.level} · ${d.experience}/${d.nextLevelAt} XP · ❤️ ${d.health}${d.maxHealth?"/"+d.maxHealth:""}\n🤝 Rep ${d.reputation} · 🚨 ${d.wanted ? '⭐'.repeat(d.wanted) : 'clean'}\n💼 ${d.job ?? 'no job'} · 🏴 ${d.crew ?? 'no crew'}\n💵 Wallet ${d.wallet} · 🏦 Bank ${d.bank}${d.jail?'\n'+jailLine(d.jail):''}${d.hospital?`\n🏥 Hospital: ${d.hospital.remainingSeconds}s left`:''}`,
  'inventory.list': (d) => rows('🎒 Inventory', d.items, (i) => `${withEmoji(itemEmoji(i.key ?? i.name), i.name)} (#${i.code??itemCode(i.key??i.name)}) ×${i.quantity}${i.saleCode?' · ON SALE #'+i.saleCode+' · '+i.salePrice+' each'+(i.saleQuantity?' · '+i.saleQuantity+' reserved':''):''}`, '🎒 Your inventory is empty'),
  'city.map': (d) => rows(`🗺️ ${d.city}`, d.districts, (x) => `${x.here ? '📍' : '▫️'} ${withEmoji(districtEmoji(x.slug ?? x.name), x.name)} (${x.slug}) #${districtCode(x.slug)} · [[go]] ${districtCode(x.slug)}: ${withListEmojis(String(x.places).split(', ').filter(Boolean), businessEmoji)}`, ''),
  'city.look': (d) => `📍 ${withEmoji(districtEmoji(d.district), d.district)}\n🏪 ${d.places.length ? withListEmojis(d.places, businessEmoji) : 'nothing'}\n👥 ${d.people.length ? d.people.map((p: any) => `${withEmoji(npcEmoji(p.name), p.name)}${p.title ? ` (${p.title})` : ''}`).join(', ') : 'nobody'}`,
  'power.ranks': (d) => ['🏆 City power rankings (XP)',...d.top.map((p:any)=>'#'+p.rank+' '+p.name+' · '+p.title+' · Lv '+p.level+' · '+p.xp+' XP'+(p.job?' · '+p.job:'')),...(d.top.length?[]:['No ranked players yet. Earn XP to enter the board.']), '⭐ Career champions',...d.leaders.map((p:any)=>p.skill.name+': '+p.name+' · '+p.skill.xp+' skill XP')].join('\n'),
  'power.career': (d) => ['👑 '+d.title+' · Lv '+d.level+' · '+d.xp+' XP',d.rank?'City rank #'+d.rank:'Earn XP to enter the rankings',d.job??'No current job',...d.skills.map(skillLine),'[[ranks]] · [[jobs]] · [[event]]'].join('\n'),
  'power.event': (d) => !d.available?'🏙️ City event is being prepared. Try again shortly.': '🏙️ '+d.title+' · '+d.task+'\n✨ '+d.xp+' XP · '+(d.claimed?'You already completed an opportunity this window':'[[challenge]] to participate'),
  'power.election': (d) => ['🗳️ City election · weekly rounds (Monday UTC)','Mayor: '+(d.mayor??'Vacant'),'Candidates: '+(d.candidates.length?'':'None yet'),...d.candidates.map((n:string)=>'• '+n+' · [[vote]] '+n),'Councillors: [[campaign]] · Level 2 players: vote once'].join('\n'),
  'power.campaign': (d) => '🗳️ '+d.name+' is on the ballot. See [[election]] for candidates.',
  'power.vote': (d) => '🗳️ Your private ballot for '+d.candidate+' has been recorded.',
  'power.challenge': (d) => '🏅 '+d.title+' — '+d.task+' · ✨ +'+d.xp+' XP\n'+skillLine(d.skill)+up(d),
  'city.news': (d) => rows('📰 City news',d.headlines,(x)=>x,'📰 Quiet in the city.'),
  'npc.talk': (d) => [`💬 ${d.name}: ${d.hint}${d.relationship?' · '+d.relationship:''}`,...d.offers.map((o:any)=>`#${o.code} ${o.title} · 💵 ${o.reward} · [[gig]] ${o.code}`)].join('\n'),
  'city.travel': (d) => `🚶 You arrived at ${withEmoji(districtEmoji(d.district), d.district)}`,
  'shop.list': (d) => rows('🛒 For sale here', d.goods, (g) => `${withEmoji(itemEmoji(g.key ?? g.name), g.name)} (${g.key}) #${itemCode(g.key)} · [[buy]] ${itemCode(g.key)} · 💵 ${g.price} · ${g.stock} left · ${withEmoji(businessEmoji(g.shop), g.shop)}`, '🛒 No shop here. Try [[map]]'),
  'shop.buy': (d) => `🛍️ Bought ${d.quantity}× ${withEmoji(itemEmoji(d.item), d.item)} for ${d.cost}${d.stored?' · Home vault':''}`,
  'market.list': (d) => ['🛍️ Street Market · Downtown',d.here?'Browse used goods · [[sell]] <item> <price>':'Travel: [[go]] downtown',...d.listings.slice(((d.page??1)-1)*12,(d.page??1)*12).map((i:any)=>'#'+i.code+' '+i.name+' ×'+(i.quantity??1)+' · '+i.condition+'% · '+i.price+' · '+i.seller+(i.upgrade?' · '+i.upgrade:'')+(i.mine?' · [[market]] cancel ':' · [[market]] buy ')+i.code),...(d.listings.length?[]:['No items for sale']),...(d.listings.length>12?['Page '+(d.page??1)+'/'+Math.ceil(d.listings.length/12)+' · [[market]] <page>']:[]),'🔧 [[repair]] <item> · [[upgrade]] grip <weapon>'].join('\n'),
  'market.sell': (d) => '🛍️ Listed #'+d.code+' '+d.item+' ×'+(d.quantity??1)+' · '+d.price+' each · [[market]] cancel '+d.code,
  'market.buy': (d) => '🛍️ Bought '+d.item+' from '+d.seller+' for '+d.price+(d.stored?' · Home vault':''),
  'market.take': (d) => '🛍️ Bought '+d.item+' from '+d.seller+' for '+d.price+(d.stored?' · Home vault':''),
  'market.cancel': (d) => '✅ Removed listing #'+d.code,
  'trade.gift': (d) => '🎁 Sent '+d.amount+' cash to '+d.target,
  'trade.transfer': (d) => '🏦 Transferred '+d.amount+' to '+d.target,
  'trade.item': (d) => '🎁 Gave '+d.item+' to '+d.target,
  'shop.sell': (d) => `💵 Sold ${d.quantity}× ${withEmoji(itemEmoji(d.item), d.item)} for ${d.paid}${d.pawn?' · Street Market #'+d.code:''}`,
  'item.use': (d) => `Used ${withEmoji(itemEmoji(d.item), d.item)} · ❤️ ${d.health}${d.energy?' · +'+d.energy.gained+' HP · boost fades over '+d.energy.seconds+'s':''}`,
  'bank.balance': (d) => `💵 Wallet ${d.wallet} · 🏦 Bank ${d.bank}`,
  'bank.deposit': (d) => `🏦 Deposited ${d.amount}\n💵 Wallet ${d.wallet} · 🏦 Bank ${d.bank}`,
  'bank.withdraw': (d) => `🏧 Withdrew ${d.amount}\n💵 Wallet ${d.wallet} · 🏦 Bank ${d.bank}`,
  'gear.list': (d) => `${rows('🗡️ Equipment', d.items, (i) => `${i.equipped ? '✅' : '▫️'} ${withEmoji(itemEmoji(i.name), i.name)} · ${i.condition}%${i.upgrade ? ` · ${i.upgrade}` : ''} · ${i.slot} · #${itemCode(i.key??i.name)}${i.rarity?' · '+i.rarity:''}${i.kit?' · '+i.kit:''}`, '🗡️ You own no equipment')}\n🪪 Licence: ${d.licence ? 'yes' : 'no'}${typeof d.attack==='number'?`\n⚔️ Attack ${d.attack} · 🛡️ Defence ${d.defence}${d.trainingBonus?' · Training +'+d.trainingBonus:''}${d.kits?.length?' · Active kits: '+d.kits.join(', '):''}${d.payBonus?' · +'+d.payBonus+'% gear pay':''}`:''}`,
  'gear.equip': (d) => `✅ Equipped ${withEmoji(itemEmoji(d.item), d.item)}${d.swapped?' · '+d.swapped+(d.stored?' stored in home vault':' returned to inventory'):''}`,
  'gear.unequip': (d) => `▫️ Cleared your ${d.slot} slot · ${d.stored?'Stored in home vault':'Returned to inventory'}`,
  'gear.repair': (d) => `🔧 Repaired ${withEmoji(itemEmoji(d.item), d.item)} for ${d.cost}`,
  'gear.upgrade': (d) => `⚙️ ${withEmoji(itemEmoji(d.item), d.item)} got ${d.upgrade} for ${d.cost}`,
  'gear.licence': (d) => `🪪 Licence issued for ${d.cost}`,
  'street.prices': (d) => rows('📈 Street prices (yours first)', d.prices, (x) => `${x.district}: ${withEmoji(itemEmoji(x.item), x.item)} 💵 ${x.price} · wants ${x.demand}`, '📈 No market yet'),
  'street.deal': (d) => `🤝 Sold ${d.quantity}× ${withEmoji(itemEmoji(d.item), d.item)} for ${d.total}${d.bonus?' · +'+d.bonus+'% skill bonus':''}${d.skill?'\n'+skillLine(d.skill):''}${up(d)}`,
  'skills.list': (d) => rows('⭐ Career skills',d.skills,skillLine,'No skills'),
  'training.list': (d) => [`🎓 City Academy · ${d.district??"Downtown"} · ${d.cost} per session · +${d.gain} skill XP`,d.here?'Choose a workshop:':((d.travelCode??(d.district===undefined?districtCode('downtown'):null))?'[[go]] '+(d.travelCode??districtCode('downtown'))+' to attend workshops':'Check [[map]] for the academy'),...d.courses.map((s:any)=>`${skillLine(s)} · ${s.nextAt===null?'Certified':`[[train]] ${s.key}`}`)].join('\n'),
  'training.train': (d) => `🎓 Workshop complete · +${d.gain} skill XP · ${d.cost} paid\n${skillLine(d.skill)}${d.skill.nextAt===null?' · Certified!':''}`,
  'estate.list': (d) => [`🏙️ Property portfolio · ${d.rentPerHour}/hour · ${d.pending} ready`,...d.properties.map((p:any)=>`#${p.id} ${p.name} · ${p.districtName} · ${p.owned?`Owned · ${p.rent}/h · ${p.pending} rent ready · Market ${p.marketValue} · Resale ${p.resale} · Debt ${p.mortgage} · Equity ${p.equity}${p.home?' · 🏠 Home':''} · [[home]] ${p.id} · [[property]] sell ${p.id}`:`${p.price} bank · Lv ${p.level} · ${p.rent}/h · Down ${p.down} · [[property]] buy ${p.id} · [[property]] mortgage ${p.id}`}`),`[[property]] collect · Rent stores ${d.cap} hours maximum`].join('\n'),
  'estate.buy': (d) => `🏠 Purchased ${d.name} · ${d.cost} from bank · ${d.rent}/hour rent${d.home?' · Home base set':''}\n[[home]] ${d.id} · [[home]] go`,
  'estate.finance': (d) => `🏠 Mortgage approved · ${d.name} · Down ${d.cost} · Debt ${d.mortgage} · Rent ${d.rent}/h\n[[home]] ${d.id} · [[property]] collect`,
  'estate.pay': (d) => `🏠 Loan payment ${d.paid} · Debt remaining ${d.mortgage} · ${d.name}`,
  'estate.collect': (d) => d.total||d.debtPaid?`🏠 Rent collected · +${d.total} to bank${d.debtPaid?' · '+d.debtPaid+' loan repaid':''}`:'🏠 No rent ready yet. Check [[properties]].',
  'estate.sell': (d) => `🏠 Sold ${d.name} · ${d.price>=0?'+':''}${d.price} to bank${d.rent?' · '+d.rent+' rent collected':''}${d.debtPaid?' · '+d.debtPaid+' loan settled':''}${d.vaultReturned?' · Vault returned '+d.vaultReturned:''}`,
  'vehicle.list': d=>['🚗 Motor Row · '+(d.shop?.name??'Closed'),...d.catalog.map((v:any)=>'#'+v.code+' '+v.name+' · '+v.price+' credits · LV '+v.level), 'Your garage:',...d.owned.map((v:any)=>'#'+v.code+' '+v.name+' · '+v.property),'[[car]] buy <model> · [[car]] sell <garage #>'].join('\n'),
  'vehicle.buy':d=>'🚗 '+d.name+' parked at home · garage #'+d.code+' · '+d.cost+' credits',
  'vehicle.sell':d=>'🚗 Sold '+d.name+' · bank +'+d.total,
  'vehicle.park':d=>'🚗 Car #'+d.code+' moved to your home',
  'training.gym':d=>'💪 Gym session · '+skillLine(d.skill),
  'estate.home': homeText,
  'estate.select': homeText,
  'estate.security': homeText,
  'estate.alarm': (d) => `🛡️ Alarm installed · ${d.name} · ${d.cost} from bank
[[home]] security`,
  'estate.patrol': (d) => `🚔 Police detail hired · ${d.name} · ${Math.ceil(d.security.remainingSeconds/60)} min · ${d.cost} from bank
[[home]] security`,
  'estate.travel': (d) => `🏠 Home · ${d.name} · You arrived at ${d.district}\n[[home]] status · [[vault]]`,
  'estate.deposit': (d) => `🔐 Vault secured · +${d.amount} · Balance ${d.vault}`,
  'estate.store': (d) => `🔐 Stored ${d.item} at ${d.name}`,
  'estate.take': (d) => `🎒 Retrieved ${d.item} from ${d.name}`,
  'estate.withdraw': (d) => `🔐 Vault withdrawal · −${d.amount} · Balance ${d.vault}`,
  'heist.target': raidText,'heist.house': raidText,'heist.business': raidText,
  'hospital.status': (d) => d.stay?`🏥 Hospital: ${d.stay.remainingSeconds}s left · ${d.stay.reason==='shot'?'Gunshot':'Knockout'}${d.stay.treatment_used?' · Treatment already used':` · [[treat]] ${itemCode('clinic-wrap')} or [[treat]] ${itemCode('medkit')} once`}`:'🏥 Not hospitalized.',
  'hospital.treat': (d) => `🏥 Used ${d.item} · ${d.remainingSeconds?d.remainingSeconds+'s recovery left':'Recovered and discharged'}`,
  'police.court': (d) => d.jail?jailLine(d.jail)+(d.jail.courtPhase==='pending'?' · Hearing is automatic':' · [[bail]] to leave early'):['⚖️ No active jail or court record.',...(d.rates?['Bail per '+d.block+'s of sentence:',...d.rates.map((r:any)=>r.slug+': '+r.rate)]:[])].join('\n'),
  'grow.list': (d) => [`🌱 Grow plots ${d.plots.length}/${d.capacity} · ${skillLine(d.skill)}`,...(d.enabled?[]:['Production disabled']),...d.plots.map((p:any)=>`#${p.code} ${p.wait?'⏳ '+p.wait+'s':'✅ Ready'} · ${p.city} / ${p.district} · ${p.yield_units}× Kush${p.here?' · here':''}`),...(d.enabled&&!d.plots.length?['At the dealer shop: [[grow]] start 1']:[]), d.enabled?'[[harvest]] <plot> · [[grow]] abandon <plot>':'[[grow]] abandon <plot>'].join('\n'),
  'grow.start': (d) => `🌱 Started ${d.plots.map((id:number)=>'#'+id).join(', ')} · seeds cost ${d.cost} · Ready in ${d.seconds}s. [[harvest]] ${d.plots[0]}`,
  'grow.plant': (d) => `🌱 Started ${d.quantity} plot(s): ${d.plots.map((id:number)=>'#'+id).join(', ')} · Ready in ${d.seconds}s · ${d.used}/${d.capacity} slots. [[grow]]`,
  'grow.harvest': (d) => `🌿 Harvested ${d.quantity}× ${d.item} from #${d.plot} · +${d.xp} skill XP\n${skillLine(d.skill)} · [[deal]] greenleaf ${d.quantity}`,
  'grow.abandon': (d) => `🗑️ Discarded plot #${d.plot}`,
  'stash.list': (d) => rows('📦 Stash', d.items, (i) => `${withEmoji(itemEmoji(i.name), i.name)} (#${i.code??itemCode(i.key??i.name)}) ×${i.quantity}${i.saleCode?' · ON SALE #'+i.saleCode+' · '+i.salePrice+' each'+(i.saleQuantity?' · '+i.saleQuantity+' reserved':''):''}`, '📦 Your stash is empty'),
  'stash.put': (d) => `📦 Stashed ${d.quantity}× ${withEmoji(itemEmoji(d.item), d.item)}`,
  'stash.take': (d) => `🎒 Took ${d.quantity}× ${withEmoji(itemEmoji(d.item), d.item)}`,
  'police.search': (d) => d.seized.length ? `👮 Seized from ${d.suspect}: ${d.seized.join(', ')}` : `👮 ${d.suspect} was clean`,
  'job.list': (d) => rows('💼 Jobs ([[apply]] <key>)', d.jobs, (j) => `${j.key}: ${withEmoji(jobEmoji(j.key ?? j.title), j.title)} · 💵 ${j.pay} · level ${j.level} · ${j.skill}`, 'No jobs'),
  'job.apply': (d) => `🎉 You are now a ${withEmoji(jobEmoji(d.title), d.title)}. Use ${d.career==='dealer'?'[[grow]], [[skills]] or [[deal]]':'[[work]]'}`,
  'job.quit': (d) => `👋 You quit as ${withEmoji(jobEmoji(d.title), d.title)}`,
  'job.work': (d) => `💼 Shift done${d.task?' — '+d.task:''} · 💵 +${d.pay} · ✨ +${d.xp} XP${d.skill?'\n'+skillLine(d.skill)+(d.bonus?' · +'+d.bonus+'% pay':''):''}${up(d)}`,
  'hustle.list': (d) => [
    '💼 Gigs · '+(d.district??'Your district'),
    ...(d.missions.length?d.missions.map((m:any)=>`#${m.code} ${withEmoji(missionEmoji(m.title), m.title)} (${withEmoji(npcEmoji(m.boss), m.boss)}): ${m.item?`${m.quantity}× ${withEmoji(itemEmoji(m.item), m.item)}`:'Quick gig'} · 💵 ${m.reward} · ✨ ${m.xp} XP${m.status==='available'?'':` · ⏳ yours${m.dropAt?' · Deliver to '+m.dropAt:''}`} · ${m.status!=='available'?(m.dropSlug&&m.dropSlug!==d.districtSlug?`[[go]] ${m.dropSlug}`:`[[deliver]] ${m.code}`):m.here!==false?`[[gig]] ${m.code}`:`[[go]] ${m.bossSlug??m.dropSlug}`}`):['No eligible gigs here right now.']),
    ...(d.nearby??[]).map((x:any)=>`📍 ${x.name} · ${x.count} gig${x.count===1?'':'s'} · [[go]] ${x.slug}`),
    'Travel to a contact, then [[hustle]] or [[gig]] <id>. Quick gigs buy supplies automatically.'
  ].join('\n'),
  'hustle.quick': (d) => `🎉 Gig #${d.code} complete · 💵 +${d.net} net (${d.cost} supply cost) · ✨ +${d.xp} XP${d.skill?'\n'+skillLine(d.skill):''}${up(d)}`,
  'hustle.accept': (d) => `✅ Hustle #${d.code} accepted · ⏳ ${d.minutes} min`,
  'hustle.complete': (d) => `🎉 Hustle #${d.code} complete\n💵 +${d.reward} · ✨ +${d.xp} XP${d.skill?'\n'+skillLine(d.skill):''}${up(d)}`,
  'crime.fight': (d) => (d.won ? `🥊 You beat ${d.target} (-${d.damage} ❤️)${streetProgress(d)}` : `🤕 ${d.target} won. You lost ${d.damage} ❤️`)+(d.hospital?` · 🏥 ${d.hospital.name} hospitalized (${d.hospital.seconds}s)`:''),
  'crime.mug': (d) => d.won ? `🔪 You got ${withEmoji(itemEmoji(d.loot), d.loot)} from ${d.target}${d.valuable?' · '+d.valuable+(d.lootStorage?' → '+(d.lootStorage==='Bag'?'Bag':'Property vault'):''):''}${streetProgress(d)}` : `🏃 ${d.target} got away`,
  'crime.steal': (d) => d.won ? `🤏 You pocketed ${withEmoji(itemEmoji(d.item), d.item)} from ${d.shop}${streetProgress(d)}` : `👀 Caught trying to take ${withEmoji(itemEmoji(d.item), d.item)}!`,
  'heist.plan': (d) => `🤫 Job planned at ${d.bank}. Others: [[heist]] join, then you: [[heist]] go`,
  'heist.join': (d) => `🤝 You are in. Crew of ${d.crew}`,
  'heist.go': (d) => `🏦 ${d.status.replaceAll('_', ' ').toUpperCase()} · take ${d.total} · crew: ${d.crew.join(', ')}`,
  'police.bail': (d) => d.expired?'🔓 Your sentence is served. No bail charged.':`🔓 Bail paid: ${d.cost}`,
  'police.cases': (d) => rows('🗂️ Open cases', d.cases, (k) => `#${k.code} ${k.type} · ${k.suspect} · 🔎 ${k.suspicion}% · ${k.lastSeen} · [[patrol]] ${k.code}`, '🗂️ No open cases'),
  'police.investigate': (d) => `🔎 Case #${d.code}: ${d.suspect} is at ${d.suspicion}%${d.canArrest ? ' · 🚔 [[arrest]] '+d.suspect : ''}`,
  'police.patrol': (d) => d.arrested?`🚔 Arrested ${d.suspect} · bounty ${d.bounty} · ${d.district}${up(d)}`:`🔎 Case #${d.code}: ${d.suspicion}% · [[patrol]] ${d.code} again after cooldown`,
  'police.arrest': (d) => `🚔 Arrested ${d.suspect} · ${d.hearing?'court hearing in '+d.hearingSeconds+'s':d.seconds+'s jail'} · bounty ${d.bounty}${up(d)}`,
  'crew.create': (d) => `🏴 Crew ${d.name} founded`,
  'crew.invite': (d) => `✉️ Invited ${d.player} to ${d.crew}. [[crew]] join ${d.crew}`,
  'crew.join': (d) => `🤝 Welcome to ${d.name}`,
  'crew.leave': (d) => `👋 You left ${d.name}`,
  'crew.kick': (d) => `🥾 Removed ${d.player}`,
  'crew.info': (d) => `🏴 ${d.name} · 💰 ${d.funds}\n${d.members.map((m: any) => `${m.role === 'leader' ? '👑' : '▫️'} ${m.name}`).join('\n')}`,
  'crew.donate': (d) => `💰 Donated ${d.amount} to ${d.name}`,
  'crew.withdraw': (d) => `💸 Took ${d.amount} from ${d.name}`,
};

return OK;
}

const ERRORS: Record<string, string> = {
  COUNCILLORS_ONLY: '🏛️ Become a City Councillor first: [[apply]] politician', ALREADY_CAMPAIGNING: '🗳️ You are already on this ballot.',
  CANDIDATE_NOT_FOUND: '🗳️ No eligible candidate by that name. See [[election]]', SELF_VOTE: '🗳️ Vote for another candidate.', ALREADY_VOTED: '🗳️ You already voted this round.',
  CHALLENGE_DONE: '🏅 You already completed this city opportunity. Other jobs and gigs are still available.',
  INVALID_COMMAND: '❓ Unknown command. Try [[help]]', INVALID_ARGUMENT: '⚠️ Check your command arguments. Try [[help]]',
  UNAUTHORIZED: '🔒 Please sign in', FORBIDDEN: '⛔ You are not allowed to do that', IN_JAIL: '🔒 You are in jail. [[bail]] or wait',
  MARKET_WRONG_DISTRICT:'📍 Visit Street Market in Downtown: [[go]] downtown', MARKET_FULL:'🛍️ Market is full', LISTING_NOT_FOUND:'Listing is no longer available', ITEM_ON_SALE:'Item is on sale. [[market]] cancel its listing first', UNEQUIP_FIRST:'Unequip the item first', AMBIGUOUS_TARGET:'Multiple matches. Use @username', CHARACTER_NOT_FOUND: '👤 No character yet. [[join]]', INSUFFICIENT_FUNDS: '💸 Not enough money',
  INSUFFICIENT_ITEMS: '📦 You do not have enough items', MISSION_NOT_FOUND: '🔍 Mission not found',
  MISSION_UNAVAILABLE: '🚫 Mission not available', MISSION_EXPIRED: '⌛ Mission expired',
  GIG_TOO_EXPENSIVE: '💸 Supplies cost more than the reward. Try another gig.', MISSION_LIMIT_REACHED: '🧳 Finish your current mission first', LEVEL_TOO_LOW: '📉 Your level is too low',
  GIG_CONTACT_UNAVAILABLE: '🚫 This contact is unavailable. Try [[hustle]] for other gigs.',
  WRONG_DESTINATION: '📍 You are not at the delivery location', COOLDOWN_ACTIVE: '⏱️ Not yet, wait a bit',
  ALREADY_COMPLETED: '☑️ Already completed', REQUEST_ID_REUSED: '🔁 Duplicate request ID', RATE_LIMITED: '🐢 Slow down',
  UNKNOWN_PLACE: '🗺️ No such place. Try [[map]]', ALREADY_THERE: '📍 You are already there', ITEM_NOT_FOUND: '🔍 Not sold here',
  OUT_OF_STOCK: '📭 Out of stock', NOT_USABLE: '🤷 You cannot use that', INVENTORY_FULL: '🎒 You cannot carry more',
  JOB_NOT_FOUND: '🔍 No such job. Try [[jobs]]', ALREADY_EMPLOYED: '💼 You already have that job. [[work]]', NOT_EMPLOYED: '💼 You have no job. Try [[jobs]]',
  NPC_ONLY: '💬 That is a player, not an NPC.', TARGET_NOT_HERE: '👀 They are not here. Try [[look]]', TOO_HURT: '🩹 Someone is too hurt to fight',
  OFFICERS_CANNOT: '👮 Police cannot do that. [[quit]] first', NOTHING_TO_STEAL: '🤷 Nothing to steal here',
  CASE_NOT_FOUND: '🔍 No such open case', NOT_ENOUGH_EVIDENCE: '🔎 Not enough evidence. [[investigate]] first', NOT_JAILED: '🙂 You are not in jail',
  NO_BANK_HERE: '🏦 There is no bank here (try downtown)', HEIST_IN_PROGRESS: '🤫 A job is already being planned',
  NO_HEIST: '🤷 No job planned. [[heist]] plan', ALREADY_JOINED: '☑️ You are already in', CREW_FULL: '🚫 The crew is full',
  NOT_IN_CREW: '🏴 You are not in a crew', ALREADY_IN_CREW: '🏴 Already in a crew', NAME_TAKEN: '🏷️ That name is taken',
  NOT_EQUIPMENT: '🗡️ That is not something you can equip', UNKNOWN_UPGRADE: '⚙️ Upgrades: grip, reinforced, lining',
  GARAGE_NOT_EMPTY:'Move or sell parked cars first', NO_DEALERSHIP:'Visit Motor Row dealership first', ACADEMY_WRONG_DISTRICT:'Visit the Downtown gym',
  ALREADY_UPGRADED: '⚙️ Already upgraded', ALREADY_OWNED: '☑️ You already own one', NO_STATION_HERE: '🏛️ Visit the station downtown',
  WANTED: '🚨 Not while you are wanted', SUBSTANCES_OFF: '🚫 Substances are off in this city', DEALERS_ONLY: '🕶️ Dealers only. [[apply]] dealer',
  PLOT_LIMIT: '🌱 No free grow slots. Check [[grow]]', PLOT_NOT_FOUND: '🔍 Grow plot not found', GROW_NOT_READY: '⏳ Plot is not ready',
  WRONG_GROW_LOCATION: '📍 Return to the plot’s district and city', NO_GROW_HERE: '🌱 Visit the dealer shop in industrial',
  NO_BUYERS: '🤷 Not enough buyers here. Try [[prices]]', NOT_SELLABLE: '🚫 Shops will not buy that. Dealers use [[deal]]',
  NO_STASH_HERE: '📦 Your stash is in The Back Room (industrial)', EFFECT_ACTIVE: '🫠 Wait for the last one to wear off',
  TOO_GROGGY: '😵 Too groggy for that right now', HAS_CONTRABAND: '🚫 Get rid of illegal goods first',
  USE_DEAL: '🕶️ Dealers earn with [[deal]] or [[grow]]', NO_GROUNDS: '⚖️ No grounds to search them',
  PLAYER_NOT_FOUND: '🔍 No such player', NO_INVITE: '✉️ No invite from that crew', INTERNAL_ERROR: '🛠️ Something went wrong',
  NO_ACADEMY_HERE:'🎓 Workshops are downtown. [[go]] 1', UNKNOWN_COURSE:'🎓 Unknown workshop. [[academy]]',SKILL_MASTERED:'🎓 Already certified in this skill',
  HOME_PATROL_ACTIVE:'🚔 A police detail is already active. [[home]] security',HOME_ALARM_INSTALLED:'🛡️ Alarm already installed. [[home]] security',
  VAULT_FULL:'All eligible property vaults are full. Sell or retrieve an item, or buy another property.',VAULT_NOT_EMPTY:'Sell or move stored items before selling your property',CARRIER_FULL:'Equip a carrier bag or purse to carry one spare valuable. Equip directly from the vault instead.',LUXURY_BAG_FULL:'Your bag holds one luxury item without a home. Sell it or buy a property.',COMBAT_BAG_FULL:'Carry one weapon and one defence item; equip a working carrier for one reserve of each.',VAULT_ITEM_NOT_FOUND:'That item is not in your vault',ALREADY_HEALTHY:'Health is already full',NOT_VALUABLE:'Only luxury, weapons and armour can be stored in property vaults',GEAR_BROKEN:'Repair broken gear before equipping it',PAWN_WRONG_DISTRICT:'Visit a shop trading this item, Diamond Pawn in the Docks or Street Market Downtown',NO_HOME:'🏠 Choose an owned base. [[properties]]',HOME_NOT_HERE:'🏠 Visit the property district first: [[go]] <district>',NO_MORTGAGE:'🏠 This deed has no remaining mortgage',RAID_TARGET_NOT_FOUND:'🚨 No eligible target. [[look]] or [[heist]] business <name>',RAID_INVALID_TARGET:'🚨 That target cannot be raided',RAID_PROTECTED:'🛡️ This target is protected or recently raided. Try later.',USE_BANK_HEIST:'🏦 Bank jobs use [[heist]] plan, then [[heist]] go',
  UNKNOWN_PROPERTY:'🏠 Unknown property. [[properties]]',PROPERTY_OWNED:'🏠 You already own a unit of this type in this city',PROPERTY_NOT_OWNED:'🏠 You do not own that property here',
  NOT_IN_HOSPITAL:'🏥 You are not hospitalized',TREATMENT_USED:'🏥 Treatment already used during this stay',NOT_MEDICAL_ITEM:'🏥 Use a medical treatment item',
};

export function toText(r: Result, prefix = WIRE_PREFIX,catalog:Catalog=EMPTY_CATALOG): string {
  if (r.success) return renderCommandText(displayCommandText(renderers(catalog)[r.action](r.data),prefix),prefix);
  if(r.error.code==='NO_ACADEMY_HERE'&&r.error.details.district)return renderCommandText('🎓 Workshops are in '+r.error.details.district+(r.error.details.travelCode?'. [[go]] '+r.error.details.travelCode:''),prefix);
  if(r.error.code==='GIG_WRONG_DISTRICT'){
    const {boss,district,slug}=r.error.details;
    return renderCommandText(`📍 Meet ${boss} in ${district}. [[go]] ${slug} then try your gig again.`,prefix);
  }
  if(r.error.code==='AWAITING_COURT'||r.error.code==='IN_JAIL'&&r.error.details.courtPhase==='pending')return renderCommandText(`⚖️ Awaiting court · ${r.error.details.hearingSeconds??r.error.details.remainingSeconds}s until hearing · Bail unavailable. [[court]]`,prefix);
  if(r.error.code==='IN_HOSPITAL')return renderCommandText(`🏥 Recovering in hospital · ${r.error.details.remainingSeconds}s left. [[hospital]]`,prefix);
  if(r.error.code==='IN_JAIL'&&typeof r.error.details.remainingSeconds==='number')return renderCommandText(`🔒 You are in jail · ${r.error.details.remainingSeconds}s left · Bail ${r.error.details.bailCost}. [[bail]] or wait`,prefix);
  if(r.error.code==='RAID_WRONG_DISTRICT')return renderCommandText('📍 Target is in '+String(r.error.details.district)+' · [[go]] '+String(r.error.details.travel),prefix);
  if(['INVALID_COMMAND','INVALID_ARGUMENT'].includes(r.error.code)&&Array.isArray(r.error.details.usage)){
    return displayCommandText((r.error.code==='INVALID_COMMAND'?'❓ Unknown command. Try:':'⚠️ Usage:')+'\n'+r.error.details.usage.join('\n'),prefix);
  }
  const wait = r.error.details.retryAfterSeconds;
  return renderCommandText(ERRORS[r.error.code] ?? ERRORS.INTERNAL_ERROR,prefix) + (wait ? ` (${wait}s)` : '');
}
