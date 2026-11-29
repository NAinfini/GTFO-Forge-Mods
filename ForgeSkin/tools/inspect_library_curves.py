"""Offline fitting of contact and authored hand curves on one time axis."""
import numpy as np


def temporal_curve(values, fps, seconds, *, pin=True):
    """Evaluate a symmetric Gaussian fit of the entire track, with fixed hold endpoints."""
    values=np.asarray(values,dtype=float)
    radius=max(1,round(fps*seconds*3))
    offsets=np.arange(-radius,radius+1)
    weights=np.exp(-.5*(offsets/(fps*seconds))**2)
    weights/=weights.sum()
    flat=values.reshape(len(values),-1)
    padded=np.pad(flat,((radius,radius),(0,0)),mode="edge")
    fitted=np.column_stack([np.convolve(a,weights,mode="valid") for a in padded.T])
    if pin:
        phase=np.minimum(np.arange(len(flat)),np.arange(len(flat))[::-1])
        u=np.clip(phase/(fps*max(.13,seconds)),0,1)[:,None]
        fitted=flat+(u**3*(10-15*u+6*u*u))*(fitted-flat)
    return fitted.reshape(values.shape)


def angular_curve(values,fps,seconds):
    q=np.asarray(values,dtype=float).copy()
    for i in range(1,len(q)):
        if q[i-1]@q[i]<0:
            q[i]*=-1
    q=temporal_curve(q,fps,seconds)
    return q/np.linalg.norm(q,axis=1,keepdims=True)


def finger_curve(keys,fps,seconds):
    # One continuous envelope for finger participation, with held values where a digit
    # is carried by the game. Blend weights dissolve to stock at the native endpoints.
    shaped=[i for i,k in enumerate(keys) if k.get("fingers")]
    if not shaped:
        return
    fields=set().union(*(keys[i]["fingers"] for i in shaped))-{"weight"}
    times=np.arange(len(keys))
    for field in sorted(fields):
        known=[i for i in shaped if field in keys[i]["fingers"]]
        values=np.asarray([keys[i]["fingers"][field] for i in known],dtype=float)
        flat=values.reshape(len(known),-1)
        track=np.column_stack([np.interp(times,known,v) for v in flat.T])
        track=temporal_curve(track,fps,seconds).reshape((len(times),)+values.shape[1:])
        for i,k in enumerate(keys[1:-1],1):
            k.setdefault("fingers",{})[field]=track[i].tolist()
    share=[keys[i].get("fingers",{}).get("weight",1.) if i in shaped else 0. for i in times]
    fit=temporal_curve(share,fps,seconds)
    for i,k in enumerate(keys[1:-1],1):
        k["fingers"]["weight"]=float(fit[i])


def fit_hands(clip,seconds,components=("pos","rot","elbow","fingers")):
    for side in ("grip","off"):
        keys=clip[side]
        if any(k.get("in","hold")!="hold" for k in keys):
            raise ValueError("fit a single held coordinate system per hand")
        if "fingers" in components:
            finger_curve(keys,60,seconds)
        for field in ("pos","rot","elbow"):
            if field not in components:
                continue
            identity=[0.,0.,0.,1.] if field=="rot" else [0.,0.,0.]
            samples=[k.get(field,identity) for k in keys]
            curve=angular_curve(samples,60,seconds) if field=="rot" else temporal_curve(samples,60,seconds)
            for i,k in enumerate(keys[1:-1],1):
                k[field]=curve[i].tolist()
    return clip


def fit_view(clip,seconds):
    for name,field in (("placementXY","xy"),("itemFovScale","scale")):
        keys=clip.get(name,[])
        if keys:
            fit=temporal_curve([k[field] for k in keys],60,seconds)
            for i,k in enumerate(keys[1:-1],1):
                k[field]=fit[i].tolist()
    return clip



def visible_guides(clip, guides):
    """Apply one continuous correction per visually reviewed contact phase."""
    for guide in guides:
        hand=guide["hand"]
        start,end,fade=guide["start"],guide["end"],guide["fade"]
        if fade<=0 or end<start:
            raise ValueError("visible contact phase needs a positive fade")
        field=guide.get("field","pos")
        for key in clip[hand][1:-1]:
            u=min(1.,max(0.,min((key["t"]-start+fade)/fade,(end+fade-key["t"])/fade)))
            weight=u**3*(10-15*u+6*u*u)
            if not weight:
                continue
            if field=="pos":
                key[field]=(np.asarray(key.get(field,[0.,0.,0.]))+weight*np.asarray(guide["delta"])).tolist()
            else:
                fingers=key.get("fingers",{})
                if field in fingers or field in ("spread","oppose") and "thumb" in fingers:
                    fingers[field]=np.clip(np.asarray(fingers.get(field,0.))+weight*np.asarray(guide["delta"]),0,1).tolist()
    return clip
