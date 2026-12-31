# Property, trade and wealth

[← Wiki home](Home.md)

## Money

Your wallet funds everyday purchases and is exposed to the fictional street encounters. Bank funds are separate; deposit or withdraw credits. Player cash gifts and bank transfers move existing money between accounts. The ledger records transfers atomically.

## Property and your home

Buy property locally using your bank balance, or take a mortgage. Each deed represents a unit, not the entire building. Rental income accumulates up to the configured cap; mortgage debt is paid from eligible rent before the owner receives the balance. Values vary with the virtual market. Resale returns the calculated equity and eligible outstanding rent.

- $properties lists the portfolio and live prices.
- $property buy 1 or $property mortgage 1 acquires a unit.
- $home 1 selects an owned unit as your base, without moving stored gear or cash.
- $home go travels to that district; $home status opens the dashboard.
- $vault deposit 50 / $vault withdraw 50 moves cash.
- $vault store 32 stores an unequipped luxury item, weapon or armour while you are in an owned property district. Storage starts there and overflows to another available vault. $vault take 32 retrieves the item when you are in that vault’s district and have space. $equip 32 equips directly from any owned vault, subject to normal gear restrictions.
- $home alarm installs a permanent virtual alarm; $home police hires a time-limited police detail.

### Storage across your portfolio

Each property has its own configurable physical vault capacity: Harbour Storage Unit (Docks) **3**, Market Loft (Little Italy) **4**, Foundry Workshop **6**, Civic Office Suite (Downtown) **8**. Capacities combine across the portfolio, but each vault stays independent. Existing items above a reduced capacity are retained; new storage is blocked until room is freed. Owners can see every vault and its usage in the Home panel. Stolen equipment fills carried slots first, then the home vault, then other owned vaults in acquisition order. If no property has room, further item loot is refused and the victim retains it. Cash theft is unaffected.

Swapped or unequipped luxury goes back into a functioning worn purse, handbag, clutch or messenger bag if it has room; otherwise it returns to a property vault. The engine refuses a voluntary action that cannot store the displaced item without losing it. A broken or stolen carrier does not delete its contents; if vault storage is exhausted, retained overflow must be cleared before further acquisition. Property sales require the selected vault to be emptied.

Home raids may affect stored cash and equipment at the targeted property. A raid by player name prefers the target’s property in your current district, falling back to their home base. Carried items may be at risk in mugs. Offline burglary has stronger criminal penalties. A real-money payment is never needed.

## Street Market and pawn

The Street Market is located Downtown. Browse $market, list an unequipped carried or vault item with $sell 32 250, and cancel with $market cancel 9. A listing reserves the actual item until purchase or cancellation. Buyer funds are transferred to the seller. Quick-buy chooses the lowest-priced eligible listing, using a random seller on ties. Condition and upgrade metadata transfer with the used item.

Pawn at a supported shop, Diamond Pawn or Street Market with $pawn 32. Pawned used goods enter market stock; unlike private sales, the price paid by the eventual buyer goes to the shop. Check stock, balance, location and item eligibility in-game. Listing codes are reused, so always refer to the current list.
