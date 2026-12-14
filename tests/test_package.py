import unittest, json, hashlib, pathlib, copy, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
from migrate import migrate, migrate_corelock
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
        self.assertEqual(m["version"],"1.0.2")
        for ver in ("1.0.0","1.0.1","1.0.2"):
            m=read(f"releases/v{ver}/manifest.json")
            self.assertEqual(hashlib.sha256((ROOT/m["package"]).read_bytes()).hexdigest(),m["sha256"])
        self.assertEqual((ROOT/"engine/master-prompt.md").read_bytes(),(ROOT/"releases/v1.0.2/engine.md").read_bytes())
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
        self.assertEqual(m["update_type"],"MAJOR")
        self.assertFalse(m["automatic_update_allowed"])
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
if __name__=="__main__": unittest.main()
