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
