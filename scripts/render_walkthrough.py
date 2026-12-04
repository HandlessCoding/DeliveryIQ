"""Build a silent illustrated walkthrough from the verified, published aggregates."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
DARK="#122932"; PALE="#e9f4f0"; MUTED="#425e66"; TEAL="#086957"; GOLD="#a1492a"
FONTS=Path("/usr/share/fonts/truetype/dejavu")

def font(n,bold=False):
    return ImageFont.truetype(str(FONTS/("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")),n)

def page(kicker,title,sub):
    im=Image.new("RGB",(1280,720),DARK)
    dm=ImageDraw.Draw(im)
    dm.rounded_rectangle((50,54,1230,653),radius=30,fill=PALE)
    dm.text((92,92),kicker,font=font(23,True),fill=TEAL)
    dm.text((92,140),title,font=font(48,True),fill=DARK)
    dm.text((92,210),sub,font=font(24),fill=MUTED)
    dm.text((52,674),"DELIVERYIQ  /  OLIST HISTORICAL REPLAY  /  ILLUSTRATED WALKTHROUGH",font=font(17,True),fill="#bce3d4")
    return im,dm

def card(draw,xy,title,value,sub,flag=False):
    x,y=xy
    draw.rounded_rectangle((x,y,x+520,y+160),radius=17,fill="#ffffff",outline="#c3d7d4",width=2)
    draw.text((x+21,y+19),title,font=font(22,True),fill=MUTED)
    draw.text((x+20,y+47),value,font=font(40,True),fill=GOLD if flag else TEAL)
    draw.text((x+22,y+109),sub,font=font(20),fill=MUTED)

def caption(draw,lines):
    draw.rounded_rectangle((91,518,1188,612),radius=15,fill="#d9eee5")
    for n,line in enumerate(lines):
        draw.text((112,535+n*29),line,font=font(22),fill=DARK)

def main():
    raw=(ROOT/"ops-site/dist/ops-data.js").read_text()
    d=json.loads(raw.split("=",1)[1].strip().removesuffix(";"))
    lookup=lambda iso:next(r for r in d["daily"][iso] if r[0]=="RJ")
    a,b=lookup("2018-03-06"),lookup("2018-03-07")
    relative,fixed=[d["evaluation"][k]["holdout"] for k in ("relative","fixed")]
    scenes=[]
    im,dm=page("01  /  THE OPERATIONS QUESTION","What got worse today?",
               "A daily historical replay, not another end-of-month dashboard.")
    card(dm,(92,287),"SOURCE DATA",f'{d["source_rows"]:,} orders',"Olist marketplace, Brazil")
    card(dm,(664,287),"DECISION","One investigation","Prioritize excess overdue orders")
    caption(dm,["The replay only uses deliveries or handoffs timestamped before its daily cutoff.",
                "Orders due in the last seven days are the operating cohort."])
    scenes.append((im,9))
    im,dm=page("02  /  ADVANCE THE REPLAY","Rio crosses the alert rule",
               "Move one day forward and the queue changes with the known facts.")
    card(dm,(92,287),"MAR 6 2018  ·  NO FLAG",f"{a[2]} / {a[1]} overdue","Below the 12-excess-order gate")
    card(dm,(664,287),"MAR 7 2018  ·  NEW ALERT",f"{b[2]} / {b[1]} overdue",f"{b[6]:.1f} above the state's reference",True)
    caption(dm,["At end of day March 7, the baseline implied about 42 overdue orders.",
                "Rio had 61. The gap made it worth investigating."])
    scenes.append((im,10))
    im,dm=page("03  /  INSPECT THE EVIDENCE","Start after handoff",
               "The stage split directs the next question. It does not prove the cause.")
    card(dm,(92,287),"NO HANDOFF RECORDED",f"{b[3]} orders","Before observed handoff")
    card(dm,(664,287),"HANDOFF ALREADY RECORDED",f"{b[4]} orders","Overdue after handoff")
    caption(dm,["Ask for route and scan records and delivery attempts before blaming a carrier.",
                "Cancellation event timestamps are not available in the Olist source."])
    scenes.append((im,10))
    im,dm=page("04  /  HOLDOUT COMPARISON","Same detections, less noise",
               "Both rules found 12 of 18 seeded disruptions in the held-out replay.")
    card(dm,(92,287),"FIXED RATE THRESHOLD",f'{fixed["historical_notifications"]} notifications',"Jan–Aug 2018 historical workload")
    card(dm,(664,287),"ADAPTIVE STATE BASELINE",f'{relative["historical_notifications"]} notifications',"Same holdout and cooldown")
    caption(dm,["Seeded disruptions are synthetic. Historical notifications are workload,",
                "not verified false positives or proof of real-world detection performance."])
    scenes.append((im,10))
    im,dm=page("05  /  VERIFY THE NUMBERS","The last good snapshot survived",
               "The pipeline rejected a duplicate input instead of changing the dashboard.")
    prior=d["refresh"][1]
    card(dm,(92,287),"REPEAT RUNS",f"{prior[1]:,} rows","Identical published-row fingerprints")
    card(dm,(664,287),"DUPLICATE IMPORT","Rejected","Prior snapshot remained visible",True)
    caption(dm,["Next validation: independently labeled route and carrier event records.",
                "Try it yourself: advance the replay date, then open Data checks."])
    scenes.append((im,9))
    out=ROOT.parent/"DeliveryIQ-v2-walkthrough.mp4"
    with TemporaryDirectory() as t:
        root=Path(t); lines=[]
        for i,(im,seconds) in enumerate(scenes):
            path=root/f"{i}.png";im.save(path)
            lines.extend([f"file '{path}'",f"duration {seconds}"])
        lines.append(f"file '{path}'")
        manifest=root/"concat.txt";manifest.write_text("\n".join(lines)+"\n")
        subprocess.run(["ffmpeg","-loglevel","error","-y","-f","concat","-safe","0","-i",str(manifest),
                        "-vf","fps=24","-c:v","libx264","-pix_fmt","yuv420p","-movflags","+faststart",
                        "-t",str(sum(s for _,s in scenes)),str(out)],check=True)

if __name__=="__main__":
    main()
