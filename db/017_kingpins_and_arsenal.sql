BEGIN;
ALTER TABLE characters DROP CONSTRAINT IF EXISTS characters_npc_role_check;
ALTER TABLE characters ADD CONSTRAINT characters_npc_role_check CHECK(npc_role IN ('boss','police','criminal','worker','resident','kingpin'));
CREATE TEMP TABLE new_city_content(payload jsonb) ON COMMIT DROP;
INSERT INTO new_city_content VALUES ($expansion$
{
  "ITEMS": [
    {
      "shortcut": 26,
      "key": "brass-regent",
      "name": "Brass Regent",
      "emoji": "🔫",
      "price": 550,
      "meta": {
        "slot": "weapon",
        "attack": 9,
        "level": 3,
        "firearm": true,
        "licence": true
      }
    },
    {
      "shortcut": 27,
      "key": "midnight-compact",
      "name": "Midnight Compact",
      "emoji": "🔫",
      "price": 850,
      "meta": {
        "slot": "weapon",
        "attack": 11,
        "level": 5,
        "firearm": true,
        "licence": true
      }
    },
    {
      "shortcut": 28,
      "key": "iron-sentinel",
      "name": "Iron Sentinel",
      "emoji": "🔫",
      "price": 1180,
      "meta": {
        "slot": "weapon",
        "attack": 12,
        "level": 6,
        "firearm": true,
        "licence": true
      }
    },
    {
      "shortcut": 29,
      "key": "nightwatch-carbine",
      "name": "Nightwatch Carbine",
      "emoji": "🔫",
      "price": 2100,
      "meta": {
        "slot": "weapon",
        "attack": 15,
        "level": 8,
        "firearm": true,
        "illegal": true
      }
    }
  ],
  "NPCS": [
    {
      "name": "Celeste \"The Ledger\"",
      "emoji": "📊",
      "role": "boss",
      "district": "downtown",
      "level": 8,
      "job": "entrepreneur",
      "artKey": "celeste-the-ledger"
    },
    {
      "name": "Elias Park",
      "emoji": "📰",
      "role": "worker",
      "district": "market",
      "level": 3,
      "job": "reporter",
      "artKey": "elias-park"
    },
    {
      "name": "Captain Vega",
      "emoji": "👮",
      "role": "police",
      "district": "industrial",
      "level": 6,
      "job": "police",
      "weapon": "baton",
      "artKey": "captain-vega"
    },
    {
      "name": "Rico \"Lucky\"",
      "emoji": "🎲",
      "role": "criminal",
      "district": "docks",
      "level": 4,
      "weapon": "brass-regent",
      "artKey": "rico-lucky"
    },
    {
      "name": "Dante \"The Crown\" Moretti",
      "emoji": "♛",
      "role": "kingpin",
      "district": "market",
      "level": 22,
      "weapon": "iron-sentinel",
      "artKey": "dante-the-crown-moretti",
      "crew": "The Crown Syndicate"
    },
    {
      "name": "Rafael \"El Rey\" Varela",
      "emoji": "👑",
      "role": "kingpin",
      "district": "docks",
      "level": 25,
      "weapon": "nightwatch-carbine",
      "artKey": "rafael-el-rey-varela",
      "crew": "Reyes International"
    }
  ],
  "MISSIONS": [
    {
      "key": "crown_audience",
      "title": "The Crown’s Audience",
      "emoji": "♛",
      "boss": "Dante \"The Crown\" Moretti",
      "item": null,
      "quantity": 1,
      "to": "grocery",
      "reward": 220,
      "xp": 115,
      "rep": 4,
      "level": 5,
      "minutes": 15,
      "heat": 0,
      "skill": "communication"
    },
    {
      "key": "rey_accord",
      "title": "El Rey’s Accord",
      "emoji": "👑",
      "boss": "Rafael \"El Rey\" Varela",
      "item": null,
      "quantity": 1,
      "to": "garage",
      "reward": 300,
      "xp": 150,
      "rep": 5,
      "level": 7,
      "minutes": 15,
      "heat": 0,
      "skill": "communication"
    }
  ]
}
$expansion$::jsonb);
-- Append only missing catalogue keys, never rewrite a live world's custom values.
DO $$
DECLARE part text; added jsonb;
BEGIN
  FOREACH part IN ARRAY ARRAY['ITEMS','NPCS','MISSIONS'] LOOP
    SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) INTO added
      FROM new_city_content n, jsonb_array_elements(n.payload->part) x
      WHERE NOT EXISTS(SELECT 1 FROM game_blueprints b, jsonb_array_elements(b.payload->part) e
        WHERE b.key='default' AND COALESCE(e->>'key',e->>'name')=COALESCE(x->>'key',x->>'name'));
    UPDATE game_blueprints SET payload=jsonb_set(payload,ARRAY[part],(payload->part)||added) WHERE key='default';
  END LOOP;
  UPDATE game_blueprints b SET payload=jsonb_set(payload,'{BUSINESSES}',(
    SELECT jsonb_agg(CASE WHEN e->>'key'='armory' THEN jsonb_set(e,'{sells}',(e->'sells')||(
      SELECT COALESCE(jsonb_agg(x->>'key'),'[]'::jsonb) FROM new_city_content n,jsonb_array_elements(n.payload->'ITEMS') x
      WHERE NOT (e->'sells' ? (x->>'key')))) ELSE e END ORDER BY ord)
    FROM jsonb_array_elements(b.payload->'BUSINESSES') WITH ORDINALITY AS t(e,ord))) WHERE key='default';
END $$;

-- Exactly the same deterministic UUID scheme used by seed.ts.
CREATE OR REPLACE FUNCTION pg_temp.h26_id(VARIADIC parts text[]) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
 SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid
 FROM (SELECT encode(digest(array_to_string(parts,'|'),'sha256'),'hex') h) s
$$;
-- Use the default shortcut unless a customized world already owns it.
INSERT INTO items(id,world_id,item_key,name,category,base_value_minor,metadata,max_stack,shortcut,emoji)
 SELECT pg_temp.h26_id(w.id::text,'item',x->>'key'),w.id,x->>'key',x->>'name','goods',(x->>'price')::int,x->'meta',1,
 CASE WHEN EXISTS(SELECT 1 FROM items i WHERE i.world_id=w.id AND i.shortcut=(x->>'shortcut')::int) THEN NULL ELSE (x->>'shortcut')::int END,x->>'emoji'
 FROM worlds w,new_city_content n,jsonb_array_elements(n.payload->'ITEMS') x ON CONFLICT DO NOTHING;
INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
 SELECT b.id,i.id,20,i.base_value_minor FROM businesses b JOIN items i ON i.world_id=b.world_id
 JOIN new_city_content n ON true JOIN LATERAL jsonb_array_elements(n.payload->'ITEMS') x ON x->>'key'=i.item_key
 WHERE b.business_key='armory' ON CONFLICT DO NOTHING;

DO $$
DECLARE cityrow record; n jsonb; m jsonb; scope text; acct uuid; cid uuid; district uuid; job uuid; weapon uuid; business uuid; contact uuid;
BEGIN
 FOR cityrow IN SELECT c.*, (c.slug=b.payload->'CITY'->>'slug') AS is_default FROM cities c CROSS JOIN game_blueprints b WHERE b.key='default' LOOP
  scope:=CASE WHEN cityrow.is_default THEN cityrow.world_id::text ELSE cityrow.id::text END;
  FOR n IN SELECT x FROM new_city_content c,jsonb_array_elements(c.payload->'NPCS') x LOOP
   SELECT id INTO district FROM districts WHERE city_id=cityrow.id AND slug=n->>'district';
   IF district IS NULL THEN CONTINUE; END IF;
   acct:=pg_temp.h26_id(scope,'npc-account',n->>'name');cid:=pg_temp.h26_id(scope,'npc',n->>'name');
   IF EXISTS(SELECT 1 FROM characters WHERE id=cid) THEN CONTINUE; END IF;
   INSERT INTO player_accounts(id,global_player_code,is_npc) VALUES(acct,'NPC'||left(acct::text,8)||right(acct::text,8),true) ON CONFLICT DO NOTHING;
   INSERT INTO characters(id,account_id,world_id,city_id,district_id,name,level,npc_role,npc_emoji,npc_art_key)
    VALUES(cid,acct,cityrow.world_id,cityrow.id,district,n->>'name',(n->>'level')::int,n->>'role',n->>'emoji',n->>'artKey') ON CONFLICT DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM characters WHERE id=cid) THEN CONTINUE; END IF;
   SELECT id INTO job FROM job_definitions WHERE world_id=cityrow.world_id AND job_key=n->>'job' AND active;
   IF job IS NOT NULL THEN INSERT INTO employment_records(id,character_id,job_id) VALUES(pg_temp.h26_id(cid::text,'job'),cid,job) ON CONFLICT DO NOTHING; END IF;
   SELECT id INTO weapon FROM items WHERE world_id=cityrow.world_id AND item_key=n->>'weapon';
   IF weapon IS NOT NULL THEN
    INSERT INTO inventory_stacks(character_id,item_id,quantity) VALUES(cid,weapon,1) ON CONFLICT DO NOTHING;
    INSERT INTO equipment_slots(character_id,slot,item_id) VALUES(cid,'weapon',weapon) ON CONFLICT DO NOTHING;
   END IF;
   IF n->>'role'='police' THEN
    INSERT INTO police_officers(id,department_id,character_id)
     SELECT pg_temp.h26_id(cid::text,'badge'),p.id,cid FROM police_departments p WHERE p.city_id=cityrow.id ORDER BY p.id LIMIT 1 ON CONFLICT DO NOTHING;
   END IF;
  END LOOP;
  FOR m IN SELECT x FROM new_city_content c,jsonb_array_elements(c.payload->'MISSIONS') x LOOP
   SELECT id INTO business FROM businesses WHERE city_id=cityrow.id AND business_key=m->>'to';
   SELECT c.id INTO contact FROM characters c JOIN player_accounts a ON a.id=c.account_id AND a.is_npc WHERE c.city_id=cityrow.id AND c.name=m->>'boss' LIMIT 1;
   IF business IS NULL OR contact IS NULL THEN CONTINUE; END IF;
   INSERT INTO hustle_templates(id,world_id,template_key,title_template,description_template,mission_type,min_quantity,max_quantity,base_reward_minor,xp_reward,reputation_reward,recommended_level,time_limit_seconds,emoji,boss_character_id,config)
    VALUES(pg_temp.h26_id(scope,'mission',m->>'key'),cityrow.world_id,(m->>'key')||CASE WHEN cityrow.is_default THEN '' ELSE '@'||cityrow.slug END,m->>'title',(m->>'boss')||' needs a hand','errand',1,1,(m->>'reward')::int,(m->>'xp')::int,(m->>'rep')::int,(m->>'level')::int,(m->>'minutes')::int*60,m->>'emoji',contact,jsonb_build_object('boss',m->>'boss','to',business,'heat',(m->>'heat')::int,'skill',m->>'skill'))
    ON CONFLICT DO NOTHING;
  END LOOP;
 END LOOP;
END $$;

-- Called once when a city is created; existing cities receive the two crews now.
-- Names and roles come from the editable blueprint, not hard-coded engine logic.
CREATE OR REPLACE FUNCTION provision_kingpin_crews(p_city uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n record; org uuid; crew_name text;
BEGIN
 FOR n IN SELECT c.id,c.world_id,c.city_id,x->>'crew' AS crew
   FROM characters c JOIN player_accounts a ON a.id=c.account_id AND a.is_npc
   CROSS JOIN game_blueprints b CROSS JOIN LATERAL jsonb_array_elements(b.payload->'NPCS') x
   WHERE b.key='default' AND c.city_id=p_city AND c.npc_role='kingpin' AND x->>'artKey'=c.npc_art_key AND coalesce(x->>'crew','')<>'' LOOP
  IF EXISTS(SELECT 1 FROM organizations WHERE founder_character_id=n.id) OR EXISTS(SELECT 1 FROM organization_members WHERE character_id=n.id AND status IN ('active','invited')) THEN CONTINUE; END IF;
  crew_name:=n.crew;
  IF EXISTS(SELECT 1 FROM organizations WHERE world_id=n.world_id AND lower(name)=lower(crew_name)) THEN crew_name:=left(n.crew,23)||' '||left(n.city_id::text,6); END IF;
  INSERT INTO organizations(world_id,city_id,name,organization_type,founder_character_id)
   VALUES(n.world_id,n.city_id,crew_name,'gang',n.id) ON CONFLICT DO NOTHING RETURNING id INTO org;
  IF org IS NULL THEN CONTINUE; END IF;
  INSERT INTO organization_roles(organization_id,role_key,permissions) VALUES(org,'leader','{invite,kick,withdraw}'),(org,'member','{}');
  INSERT INTO organization_members(organization_id,character_id,role_id)
   SELECT org,n.id,id FROM organization_roles WHERE organization_id=org AND role_key='leader';
 END LOOP;
 INSERT INTO npc_relationships(npc_character_id,other_character_id,affinity,last_interaction)
  SELECT a.id,b.id,-60,'rival' FROM characters a JOIN characters b ON a.city_id=b.city_id AND b.id<>a.id
  JOIN player_accounts aa ON aa.id=a.account_id AND aa.is_npc JOIN player_accounts bb ON bb.id=b.account_id AND bb.is_npc
  WHERE a.city_id=p_city AND a.npc_role='kingpin' AND b.npc_role='kingpin' ON CONFLICT DO NOTHING;
END $$;
SELECT provision_kingpin_crews(id) FROM cities;
COMMIT;
