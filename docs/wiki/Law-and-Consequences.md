# Law, hospital and city security

[← Wiki home](Home.md)

The game uses virtual statistics and randomized outcomes. These are not real-world criminal procedures.

## Wanted levels and cases

Offences add heat and can create a case. Wanted heat decays over time; cases expire independently, while criminal records remain. In the milestone defaults, ordinary active cases expire after five minutes; bank robberies and repeated burglary/business raids receive a fifteen-minute window. NPC police station primarily in Downtown with one roaming officer per city cycle. NPC patrol intervention requires an open case, an eligible suspect and a police officer in the same district. Immediate caught-in-the-act outcomes remain possible.

Player police can review cases, investigate, search and arrest subject to game rules and evidence. Jail or court outcomes are authoritative on the server. If you are jailed, check $court or $me; use $bail when the game allows it. Previous convictions raise future sentence length within the configured cap. More serious cases may require a court hearing before a fine or bail is available.

## Hospital

Fights may cause virtual injury or hospitalization. The standard recovery interval is 100 seconds; the server determines eligibility based on health and combat outcome. Check $hospital, or use an eligible medical item with $treat 4 once to shorten recovery. Hospitalized characters cannot perform ordinary movement or combat until released.

## Security

District security affects robbery and business raid odds. Downtown is high security, Little Italy moderate, and the Docks and Foundry lower. Home security is distinct: alarms and hired police details reduce raid success and increase the chance of an arrest. Bosses and kingpins may establish persistent business protection. A hostile raid records a feud, and crew retaliation is limited by active-player grace, encounter cooldowns, the same-district rule and a cap on attempts. The boss may confront a repeat raider directly when the crew's attempts have run their course.

## Loot and storage

Street robberies can take cash and one eligible equipped combat item on the first successful mug. A subsequent successful mug within the exposure window (30 minutes by default, after the item cooldown) can take a carried reserve or luxury, never funds in the victim’s bank or items in their vaults. The robber’s available bag slots are filled first, then owned property vaults. When storage is full, gear remains with the victim. A property raid can affect only the targeted property’s vault, and each property has separate storage and security. See [Property and trade](Property-and-Trade.md) for capacities and travel rules.
