import copy

def migrate(save):
    if save.get("engine_version") != "1.0.0" or save.get("schema_version") != 1:
        raise ValueError("Unsupported source")
    required = {"story_id","world","player","scene","npc","timeline","inventory","relations","pending_events","canon_changes","settings","rules","dialogues","deceased_npc","settings_history"}
    if not required <= save.keys():
        raise ValueError("Incomplete snapshot")
    if "update" in save:
        raise ValueError("Reserved update fields require review")
    out = copy.deepcopy(save)
    out.update(engine_version="1.0.1",schema_version=2,update={"channel":"stable","mode":"auto","source":None,"consent":False,"last_check":None})
    return out

from pathlib import Path
import json, hashlib

def migrate_corelock(save, *, confirmed=False, backup_confirmed=False):
    if not confirmed or not backup_confirmed:
        raise ValueError("Explicit confirmation and full backup required")
    if save.get("engine_version") != "1.0.1" or save.get("schema_version") != 2:
        raise ValueError("Unsupported source")
    required={"story_id","world","player","scene","npc","timeline","inventory","relations","pending_events","canon_changes","settings","rules","dialogues","deceased_npc","settings_history","update"}
    if not required <= save.keys() or not isinstance(save["settings"],dict) or not isinstance(save["rules"],dict):
        raise ValueError("Incomplete snapshot")
    if {"core","player_settings"} & save.keys():
        raise ValueError("Reserved fields require review")
    if save["update"].get("channel") != "stable" or save["update"].get("source") not in (None,"https://raw.githubusercontent.com/neshta000-dot/multiverse-living-world-engine/main/channels/stable.json"):
        raise ValueError("Update source conflict requires review")
    root=Path(__file__).resolve().parents[1]
    conf_path=root/"releases/v1.0.2/config.json"
    manifest=json.loads((root/"releases/v1.0.2/manifest.json").read_text(encoding="utf8"))
    digest=hashlib.sha256(conf_path.read_bytes()).hexdigest()
    if digest!=manifest["config_sha256"]:raise ValueError("Configuration integrity failure")
    config=json.loads(conf_path.read_text(encoding="utf8"))
    allowed=config["core_lock"]["player_setting_keys"]
    out=copy.deepcopy(save)
    out.update(engine_version="1.0.2",schema_version=3,core={"version":"1.0.2","config_sha256":digest,"locked":True},player_settings={k:copy.deepcopy(v) for k,v in save["settings"].items() if k in allowed})
    return out

def migrate_memory(save, *, consent=False, backup_confirmed=False, integrity_verified=False):
    if not (consent and backup_confirmed and integrity_verified):
        raise ValueError("Consent, full backup and verified package/config required")
    if save.get("engine_version")!="1.0.2" or save.get("schema_version")!=3:
        raise ValueError("Unsupported source")
    required={"story_id","world","player","scene","npc","timeline","inventory","relations","pending_events","canon_changes","settings","rules","dialogues","deceased_npc","settings_history","update","core","player_settings"}
    if not required<=save.keys() or "memory" in save:raise ValueError("Incomplete or conflicting snapshot")
    root=Path(__file__).resolve().parents[1]
    try:
        import jsonschema
        jsonschema.validate(save,json.loads((root/"schemas/save.schema.json").read_text(encoding="utf8")))
    except ImportError:
        raise ValueError("Schema validation unavailable")
    except jsonschema.ValidationError as exc:
        raise ValueError("Invalid source snapshot") from exc
    source=save["update"].get("source")
    if source not in (None,"https://raw.githubusercontent.com/neshta000-dot/multiverse-living-world-engine/main/channels/stable.json"):raise ValueError("Update source conflict")
    manifest=json.loads((root/"releases/v1.0.3/manifest.json").read_text(encoding="utf8"))
    for p,h in ((manifest["package"],manifest["sha256"]),(manifest["config"],manifest["config_sha256"])):
        if hashlib.sha256((root/p).read_bytes()).hexdigest()!=h:raise ValueError("Release integrity mismatch")
    from memory import new_memory
    out=copy.deepcopy(save)
    out.update(engine_version="1.0.3",schema_version=4,core={"version":"1.0.3","config_sha256":manifest["config_sha256"],"locked":True},memory=new_memory(save["core"]))
    jsonschema.validate(out,json.loads((root/"schemas/save.schema.json").read_text(encoding="utf8")))
    return out

def migrate_ui(save, *, consent=False, backup_confirmed=False, integrity_verified=False):
    if not (consent and backup_confirmed and integrity_verified):
        raise ValueError("Consent, backup and verified release required")
    if save.get("engine_version")!="1.0.3" or save.get("schema_version")!=4:
        raise ValueError("Unsupported source")
    root=Path(__file__).resolve().parents[1]
    import jsonschema
    schema=json.loads((root/"schemas/save.schema.json").read_text(encoding="utf8"))
    try: jsonschema.validate(save,schema)
    except jsonschema.ValidationError as exc:raise ValueError("Invalid source snapshot") from exc
    if save["update"].get("source") not in (None,"https://raw.githubusercontent.com/neshta000-dot/multiverse-living-world-engine/main/channels/stable.json"):raise ValueError("Source conflict")
    manifest=json.loads((root/"releases/v1.0.4/manifest.json").read_text(encoding="utf8"))
    for p,h in ((manifest["package"],manifest["sha256"]),(manifest["config"],manifest["config_sha256"])):
        if hashlib.sha256((root/p).read_bytes()).hexdigest()!=h:raise ValueError("Release integrity issue")
    out=copy.deepcopy(save)
    hist=out["memory"].setdefault("core_history",[])
    if not isinstance(hist,list):raise ValueError("Invalid core history")
    hist.append(copy.deepcopy(save["core"]))
    out["engine_version"]="1.0.4"
    out["core"]={"version":"1.0.4","config_sha256":manifest["config_sha256"],"locked":True}
    jsonschema.validate(out,schema)
    return out
