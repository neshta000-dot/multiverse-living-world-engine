"""Reference-only memory helpers; no network or persistent storage."""
import copy

def new_memory(previous_core=None):
    return dict(schema_version=1,pending_reconstruction=True,significant_turns=0,last_checkpoint_turn=0,working={},recent=[],archive=[],facts=[],npc_memory={},world_memory=[],hidden_records=[],open_threads=[],contradictions=[],gaps=[],checkpoints=[],previous_core=copy.deepcopy(previous_core))

def record(memory, entry):
    """Append a versioned event to the recent or hidden layer without overwriting facts."""
    if not {"id","version","game_time","text","status","visibility","refs"}<=entry.keys():
        raise ValueError("Incomplete record")
    if entry["visibility"] not in ("player","hidden"):
        raise ValueError("Unknown visibility")
    if entry["status"] not in ("confirmed","observed","reported","inferred","unknown","contradicted"):
        raise ValueError("Unknown status")
    if any((r["id"],r["version"])==(entry["id"],entry["version"]) for r in records(memory)):
        raise ValueError("Duplicate record version")
    return copy.deepcopy(memory) | {("hidden_records" if entry["visibility"]=="hidden" else "recent"):copy.deepcopy(memory["hidden_records" if entry["visibility"]=="hidden" else "recent"])+[copy.deepcopy(entry)]}

def records(memory):
    return [r for k in ("recent","facts","world_memory","hidden_records","open_threads") for r in memory[k]]+[r for a in memory["archive"] for r in a["records"]]

def compact(memory, count, summary):
    """Archive a completed prefix without deleting underlying records."""
    if not 0<=count<=len(memory["recent"]):raise ValueError("Invalid archive range")
    out=copy.deepcopy(memory)
    if count:
        out["archive"].append({"summary":summary,"records":out["recent"][:count]})
        out["recent"]=out["recent"][count:]
    return out

def checkpoint_due(memory, *, significant=False, reasons=()):
    turn=memory["significant_turns"]+int(significant)
    due=list(dict.fromkeys(reasons))
    if turn-memory["last_checkpoint_turn"]>=12:due.append("12 significant turns")
    return turn,due

def complete_checkpoint(memory, *, checkpoint_id, reasons, complete=False):
    out=copy.deepcopy(memory)
    out["checkpoints"].append({"id":checkpoint_id,"turn":out["significant_turns"],"reasons":list(dict.fromkeys(reasons)),"complete":bool(complete)})
    if complete:out["last_checkpoint_turn"]=out["significant_turns"]
    return out

def initial_boot_decision(*, existing_story=False, full_files=False, source_valid=False, structure_valid=False, engine_hash="unknown", config_hash="unknown", unverified_consent=False):
    """Model-independent reference decision, not proof that an LLM executed it."""
    if not (full_files and source_valid and structure_valid):return "blocked"
    if any(x not in ("match","mismatch","unknown") for x in (engine_hash,config_hash)):return "blocked"
    if "mismatch" in (engine_hash,config_hash):return "blocked"
    if engine_hash==config_hash=="match":return "verified"
    if existing_story:return "blocked"
    return "unverified" if unverified_consent else "consent_required"
