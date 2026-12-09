"""Read-only aggregate report for V1 session telemetry. No raw credentials/events."""
import argparse,json,sqlite3
from pathlib import Path
from collections import defaultdict
parser=argparse.ArgumentParser()
parser.add_argument("db",type=Path)
args=parser.parse_args()
groups=defaultdict(lambda:{"sessions":0,"seconds":0,"kills":0,"deaths":0,"assists":0,"kills_humans":0,"kills_bots":0,"damage_to_humans":0,"damage_to_bots":0,"damage_from_humans":0,"damage_from_bots":0,"completed_life_ticks":0,"completed_lives":0,"casts":[0]*17,"hit_casts":[0]*17})
with sqlite3.connect(args.db.resolve().as_uri()+"?mode=ro",uri=True) as conn:
    for cls,private,k,d,a,seconds,raw in conn.execute("SELECT class_id,private_room,kills,deaths,assists,max(0,ended_at-started_at),balance_json FROM game_sessions WHERE class_id BETWEEN 1 AND 4"):
        g=groups[(cls,private)];g["sessions"]+=1;g["seconds"]+=seconds;g["kills"]+=k;g["deaths"]+=d;g["assists"]+=a
        m=json.loads(raw)
        for field in ("kills_humans","kills_bots","damage_to_humans","damage_to_bots","damage_from_humans","damage_from_bots","completed_life_ticks","completed_lives"):g[field]+=m.get(field,0)
        for field in ("casts","hit_casts"):
            for i,value in enumerate(m.get(field,[])[:17]):g[field][i]+=value
for (cls,private),g in sorted(groups.items()):
    g["class_id"]=cls;g["mode"]="private" if private else "public"
    g["kills_per_minute"]=round(g["kills"]*60/g["seconds"],3) if g["seconds"] else None
    g["mean_completed_life_seconds"]=round(g["completed_life_ticks"]/30/g["completed_lives"],2) if g["completed_lives"] else None
    g["hit_rate_by_skill"]={str(i):round(g["hit_casts"][i]/g["casts"][i],3) for i in range(1,17) if i not in (11,14,15) and g["casts"][i]}
    print(json.dumps(g,ensure_ascii=False))
if not groups:print("No V1 telemetry; do not infer balance from missing data.")
