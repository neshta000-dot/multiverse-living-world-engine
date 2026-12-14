import unittest, json, hashlib, pathlib, copy, sys
ROOT=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"tools"))
from migrate import migrate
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
        self.assertEqual(m["version"],"1.0.1")
        for ver in ("1.0.0","1.0.1"):
            m=read(f"releases/v{ver}/manifest.json")
            self.assertEqual(hashlib.sha256((ROOT/m["package"]).read_bytes()).hexdigest(),m["sha256"])
        self.assertEqual((ROOT/"engine/master-prompt.md").read_bytes(),(ROOT/"releases/v1.0.1/engine.md").read_bytes())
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
if __name__=="__main__": unittest.main()
