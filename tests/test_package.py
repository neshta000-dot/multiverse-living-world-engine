import unittest, json, hashlib, pathlib, copy, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
from migrate import migrate, migrate_corelock, migrate_memory, migrate_ui
from memory import new_memory, record, records, compact, checkpoint_due, complete_checkpoint, initial_boot_decision
import jsonschema
def read(p): return json.loads((ROOT/p).read_text(encoding="utf-8"))
class Package(unittest.TestCase):
    def test_counts(self):
        c=read("engine/default-config.json")
        self.assertEqual(len(c["modules"]),9)
        self.assertEqual(sum(len(m["parameters"]) for m in c["modules"]),160)
        self.assertEqual(sum(x.startswith("- /") for x in (ROOT/"engine/commands.md").read_text().splitlines()),48)
    def test_manifest(self):
        m=read("channels/stable.json")
        self.assertEqual(m,read("manifest.json"))
        self.assertEqual(m["channel"],"stable")
        self.assertEqual(m["version"],"1.0.4")
        for ver in ("1.0.0","1.0.1","1.0.2","1.0.3","1.0.4"):
            m=read(f"releases/v{ver}/manifest.json")
            self.assertEqual(hashlib.sha256((ROOT/m["package"]).read_bytes()).hexdigest(),m["sha256"])
        self.assertEqual((ROOT/"engine/master-prompt.md").read_bytes(),(ROOT/"releases/v1.0.4/engine.md").read_bytes())
    def test_migration(self):
        s={"engine_version":"1.0.0","schema_version":1,"story_id":"test","world":{"date":"day 147"},"player":{"name":"Test"},"scene":{},"npc":[],"timeline":[],"inventory":[{"item":"book"}],"relations":[],"pending_events":[],"canon_changes":[],"settings":{"language":"ru"},"rules":{},"dialogues":[],"deceased_npc":[],"settings_history":[]}
        before=copy.deepcopy(s)
        new=migrate(s)
        self.assertEqual(s,before)
        self.assertEqual(new["schema_version"],2)
        self.assertEqual(new["engine_version"],"1.0.1")
        self.assertFalse(new["update"]["consent"])
        for k,v in s.items():
            if k not in ("engine_version","schema_version"): self.assertEqual(new[k],v)
    def test_incomplete(self):
        with self.assertRaises(ValueError): migrate({"engine_version":"1.0.0","schema_version":1})
    def test_corelock(self):
        c=read("engine/default-config.json"); m=read("manifest.json")
        self.assertTrue(c["core_lock"]["enabled"])
        self.assertEqual(c["core_lock"]["protected_modules"],list(range(1,10)))
        self.assertEqual(m["config_sha256"],hashlib.sha256((ROOT/m["config"]).read_bytes()).hexdigest())
        self.assertEqual(m["update_type"],"PATCH")
        self.assertTrue(m["automatic_update_allowed"])
    def test_corelock_migration(self):
        s={k:[] for k in ("npc","timeline","inventory","relations","pending_events","canon_changes","dialogues","deceased_npc","settings_history")}
        s.update(engine_version="1.0.1",schema_version=2,story_id="test",world={"date":147},player={"name":"test"},scene={},rules={"override":"invincible"},settings={"language":"ru","core_lock":False,"custom":"keep"},update={"channel":"stable","mode":"auto","source":None,"consent":True,"last_check":None})
        before=copy.deepcopy(s)
        with self.assertRaises(ValueError):migrate_corelock(s,confirmed=True)
        with self.assertRaises(ValueError):migrate_corelock(s,backup_confirmed=True)
        result=migrate_corelock(s,confirmed=True,backup_confirmed=True)
        self.assertEqual(s,before)
        self.assertEqual(result["schema_version"],3)
        self.assertTrue(result["core"]["locked"])
        self.assertEqual(result["player_settings"],{"language":"ru"})
        for key,val in s.items():
            if key not in ("schema_version","engine_version"):self.assertEqual(result[key],val)
        s["update"]["source"]="https://example.test/stable.json"
        with self.assertRaises(ValueError):migrate_corelock(s,confirmed=True,backup_confirmed=True)
    def test_memory_migration_preserves_all_old_data(self):
        s={k:[] for k in ("npc","timeline","inventory","relations","pending_events","canon_changes","dialogues","deceased_npc","settings_history")}
        s.update(engine_version="1.0.1",schema_version=2,story_id="test",world={"date":147},player={"name":"test"},scene={},rules={"old":"fact"},settings={"language":"ru"},update={"channel":"stable","mode":"auto","source":None,"consent":True,"last_check":None})
        prev=migrate_corelock(s,confirmed=True,backup_confirmed=True)
        prev["hidden_events"]=[{"id":"hidden","content":"secret"}]
        prev["npc"]=[{"name":"Alicia","known":"saved brother"}]
        prev["timeline"]=[{"time":"day 12","event":"promise"}]
        prev["dialogues"]=[{"text":"I will help you"}]
        prev["pending_events"]=[{"id":"promise","status":"open"}]
        before=copy.deepcopy(prev)
        for args in (dict(consent=False,backup_confirmed=True,integrity_verified=True),dict(consent=True,backup_confirmed=False,integrity_verified=True),dict(consent=True,backup_confirmed=True,integrity_verified=False)):
            with self.assertRaises(ValueError):migrate_memory(prev,**args)
        new=migrate_memory(prev,consent=True,backup_confirmed=True,integrity_verified=True)
        self.assertEqual(prev,before)
        for k,v in before.items():
            if k not in ("engine_version","schema_version","core"):self.assertEqual(new[k],v)
        self.assertEqual(new["memory"]["previous_core"],prev["core"])
        self.assertTrue(new["memory"]["pending_reconstruction"])
        self.assertEqual(new["memory"]["facts"],[])
        self.assertEqual(new["memory"]["recent"],[])
        self.assertTrue(new["core"]["locked"])
        jsonschema.validate(new,read("schemas/save.schema.json"))
    def test_archive_no_record_loss(self):
        m=new_memory()
        for i in range(14):
            m=record(m,{"id":f"E{i:04}","version":1,"game_time":None,"text":f"event {i}","status":"confirmed","visibility":"player","refs":[]})
        old=copy.deepcopy(m)
        result=compact(m,10,"summary")
        self.assertEqual(m,old)
        self.assertEqual(sorted(records(result),key=lambda x:x["id"]),sorted(records(old),key=lambda x:x["id"]))
        self.assertEqual(len(result["recent"]),4)
        jsonschema.validate(result,read("schemas/memory.schema.json"))
    def test_checkpoint_interval_and_fullness(self):
        m=new_memory();m["significant_turns"]=11
        self.assertEqual(checkpoint_due(m,significant=False),(11,[]))
        turn,why=checkpoint_due(m,significant=True,reasons=["battle"])
        self.assertEqual(turn,12);self.assertEqual(len(why),2)
        m["significant_turns"]=turn
        self.assertEqual(complete_checkpoint(m,checkpoint_id="C1",reasons=why)["last_checkpoint_turn"],0)
        self.assertEqual(complete_checkpoint(m,checkpoint_id="C2",reasons=why,complete=True)["last_checkpoint_turn"],12)
    def test_first_boot_matrix(self):
        valid=dict(full_files=True,source_valid=True,structure_valid=True)
        self.assertEqual(initial_boot_decision(**valid,engine_hash="match",config_hash="match"),"verified")
        self.assertEqual(initial_boot_decision(**valid),"consent_required")
        self.assertEqual(initial_boot_decision(**valid,unverified_consent=True),"unverified")
        self.assertEqual(initial_boot_decision(**valid,existing_story=True,unverified_consent=True),"blocked")
        for k in ("engine_hash","config_hash"):
            self.assertEqual(initial_boot_decision(**valid,**{k:"mismatch"},unverified_consent=True),"blocked")
        self.assertEqual(initial_boot_decision(full_files=False,source_valid=True,structure_valid=True,unverified_consent=True),"blocked")
    def test_schemas(self):
        jsonschema.validate(read("manifest.json"),read("schemas/manifest.schema.json"))
        jsonschema.validate(read("engine/default-config.json"),read("schemas/config.schema.json"))
        for name in ("manifest","config","save","memory"):jsonschema.Draft202012Validator.check_schema(read(f"schemas/{name}.schema.json"))
    def test_presentation_brand(self):
        config=read("engine/default-config.json")
        self.assertEqual(config["presentation"]["display_name"],"MULTIVERSE LIVING WORLD")
        self.assertTrue(config["presentation"]["hide_release_titles"])
        self.assertEqual(config["engine_id"],"multiverse-living-world-engine")
        self.assertTrue((ROOT/"engine/master-prompt.md").read_text().startswith("# MULTIVERSE LIVING WORLD V1.0.4"))
    def test_ui_standard(self):
        ui=read("ui/templates.json")
        self.assertEqual(ui,read("engine/default-config.json")["presentation"]["system_ui"])
        self.assertEqual(list(ui["main_routes"]),list("1234567"))
        self.assertEqual(len(ui["reincarnation_sections"]),8)
        master=(ROOT/"engine/master-prompt.md").read_text()
        for template in ui["templates"].values():self.assertIn(template,master)
        self.assertEqual(ui["format"],"graphical_first_text_fallback")
        self.assertEqual(ui["fallback_format"],"fenced_plain_text")
        rows=ui["graphical_main"]["items"]
        self.assertEqual([x["route"] for x in rows],["/new","catalog","/continue","/saves","/settings","/admin","/help"])
        self.assertEqual(rows[2]["disabled_when"],"no_active_story")
        self.assertEqual(rows[3]["title"],"Архив")
        self.assertEqual(rows[5]["title"],"Администратор мультивселенной")
        self.assertEqual([x["empty"] for x in ui["graphical_main"]["state"]],["Не выбран","Не создан","Не запущено"])
        for row in rows:self.assertIn(row["title"],master)
    def test_ui_migration_preserves_memory(self):
        s={k:[] for k in ("npc","timeline","inventory","relations","pending_events","canon_changes","dialogues","deceased_npc","settings_history")}
        s.update(engine_version="1.0.1",schema_version=2,story_id="test",world={"date":147},player={"name":"test"},scene={},rules={},settings={"language":"ru"},update={"channel":"stable","mode":"auto","source":None,"consent":True,"last_check":None})
        s=migrate_corelock(s,confirmed=True,backup_confirmed=True)
        s=migrate_memory(s,consent=True,backup_confirmed=True,integrity_verified=True)
        s["memory"]["open_threads"]=[{"id":"T1","version":1,"game_time":None,"text":"promise","status":"confirmed","visibility":"player","refs":[]}]
        before=copy.deepcopy(s)
        with self.assertRaises(ValueError):migrate_ui(s,consent=True,backup_confirmed=True)
        new=migrate_ui(s,consent=True,backup_confirmed=True,integrity_verified=True)
        self.assertEqual(s,before)
        self.assertEqual(new["schema_version"],4)
        for k,v in before.items():
            if k not in ("engine_version","core","memory"):self.assertEqual(new[k],v)
        for k,v in before["memory"].items():self.assertEqual(new["memory"][k],v)
        self.assertEqual(new["memory"]["core_history"],[before["core"]])
if __name__=="__main__": unittest.main()
