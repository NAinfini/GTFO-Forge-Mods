"""Expose only projected, unoccluded flesh-to-solid intersection boundaries."""
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import inspect_library_contact as contact
from inspect_library_screen import pixels, SIZE

MIN_SEAM_PX = 3.
RAY_TOLERANCE = .00025


def topology(data, hands):
    if "_contact_edges" not in data:
        setup={}
        for side,(skin,labels,keep) in contact.vertices_by_hand(data,hands).items():
            tris=np.asarray(skin[-1])
            edges=np.unique(np.sort(tris[:,((0,1),(1,2),(2,0))].reshape(-1,2),axis=1),axis=0)
            setup[side]=(skin[0],labels,keep,edges)
        data["_contact_edges"]=setup
    return data["_contact_edges"]


def scene_depth(data, row, hands, near):
    verts=[data["gun_verts"](row)[:,(0,2,1)]]
    polys=list(data["faces"])
    count=len(verts[0])
    for skin in data["arm_skins"]:
        v=hands.get(skin[0])
        if v is None:
            v=data["arm_verts"](skin,row["bones"])[:,(0,2,1)]
        polys.extend([tuple(count+i for i in tri) for tri in skin[-1]])
        verts.append(v)
        count+=len(v)
    depth=BVHTree.FromPolygons(np.concatenate(verts).tolist(),polys,all_triangles=True)
    def exposed(p):
        direction=Vector(p)
        distance=direction.length
        direction/=distance
        start=near/direction.z
        _,_,_,hit=depth.ray_cast(direction*start,direction,distance-start+RAY_TOLERANCE)
        return hit is None or hit+start>=distance-RAY_TOLERANCE
    return exposed


def visible_contacts(data, row, near=.05):
    """Sample where hand edges enter closed objects and depth-test those seams in the item camera."""
    hands=contact.posed_hand_meshes(data,row)
    top=topology(data,hands)
    solids=contact.surfaces(data,row,hands)
    exposed=None
    by_site={}
    for region,(name,labels,keep,edges) in top.items():
        v=hands[name]
        world_lo,world_hi=v.min(axis=0),v.max(axis=0)
        for mesh,part,tree,inv,lo,hi,target,target_lo,target_hi in solids[region]:
            if np.any(world_hi<target_lo) or np.any(world_lo>target_hi):
                continue
            local=v@inv[:3,:3].T+inv[:3,3]
            candidates=np.flatnonzero(keep & np.all((local>lo)&(local<hi),axis=1))
            if not len(candidates):
                continue
            inside=np.zeros(len(v),dtype=bool)
            for i in candidates:
                inside[i]=data["inside"](tree,Vector(local[i]))
            boundary=edges[inside[edges[:,0]]!=inside[edges[:,1]]]
            if not len(boundary):
                continue
            mat=np.linalg.inv(inv)
            for i,j in boundary:
                if inside[i]:i,j=j,i
                across=Vector(local[j]-local[i])
                length=across.length
                if length<1e-8:
                    continue
                hit,_,_,_=tree.ray_cast(Vector(local[i]),across/length,length+.00001)
                if hit is None:
                    continue
                world=np.asarray(hit)@mat[:3,:3].T+mat[:3,3]
                if world[2]<=near:
                    continue
                uv=pixels(world,row["viewTanHalf"])
                if np.any(uv<0) or np.any(uv>=SIZE):
                    continue
                if exposed is None:
                    exposed=scene_depth(data,row,hands,near)
                if not exposed(world):
                    continue
                key=(region,str(labels[j]),part,mesh,target)
                rec=by_site.setdefault(key,{"points":[],"mm":0.})
                rec["points"].append(uv)
                _,_,_,gap=tree.find_nearest(Vector(local[j]))
                rec["mm"]=max(rec["mm"],1000*gap)
    output=[]
    for (region,bone,part,mesh,target),rec in by_site.items():
        pts=np.asarray(rec["points"])
        span=float(np.linalg.norm(np.ptp(pts,axis=0)))
        if span>=MIN_SEAM_PX:
            p=pts.mean(axis=0)
            output.append({"region":region,"bone":bone,"part":part,"mesh":mesh,"target":target,
                           "xy":p.tolist(),"spanPx":span,"points":pts.tolist(),"mm":rec["mm"]})
    return output

