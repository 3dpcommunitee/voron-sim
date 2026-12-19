import sys, json, re, time
import numpy as np
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool
from OCP.TDataStd import TDataStd_Name
from OCP.TopLoc import TopLoc_Location
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_SOLID, TopAbs_REVERSED
from OCP.TopoDS import TopoDS
from OCP.BRep import BRep_Tool
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib

src, out = sys.argv[1], sys.argv[2]
SKIP = re.compile(sys.argv[3]) if len(sys.argv) > 3 else None
# KEEP (env, regex): mesh only the leaves whose name (without the ':n' copy numbers) matches
# (for big assemblies with many options)
KEEP = re.compile(__import__('os').environ['KEEP']) if __import__('os').environ.get('KEEP') else None
t = time.time()
doc = TDocStd_Document(TCollection_ExtendedString("XmlOcaf"))
r = STEPCAFControl_Reader(); r.SetNameMode(True); r.SetColorMode(True)
r.ReadFile(src); r.Transfer(doc)
st = XCAFDoc_DocumentTool.ShapeTool_s(doc.Main())
print("load", time.time() - t, flush=True)

def name(lab):
    a = TDataStd_Name()
    if lab.FindAttribute(TDataStd_Name.GetID_s(), a):
        return a.Get().ToExtString()
    return ""

from OCP.XCAFPrs import XCAFPrs_DocumentExplorer, XCAFPrs_DocumentExplorerFlags_OnlyLeafNodes, XCAFPrs_DocumentExplorerFlags_NoStyle
leaves = []
ex0 = XCAFPrs_DocumentExplorer(doc, XCAFPrs_DocumentExplorerFlags_OnlyLeafNodes | XCAFPrs_DocumentExplorerFlags_NoStyle)
while ex0.More():
    d = ex0.CurrentDepth()
    parts = []
    for k in range(d + 1):
        nd = ex0.Current(k)
        parts.append(name(nd.Label) or name(nd.RefLabel))
    nd = ex0.Current()
    shp = st.GetShape_s(nd.RefLabel).Located(nd.Location)
    leaves.append(("/".join(parts), shp))
    ex0.Next()
print("leaves", len(leaves), flush=True)
info, res = [], {}
tag = 0
for nm, shp in leaves:
    tag += 1
    bb = Bnd_Box(); BRepBndLib.Add_s(shp, bb)
    if bb.IsVoid():
        continue
    mn_, mx_ = bb.CornerMin(), bb.CornerMax(); b = [mn_.X(), mn_.Y(), mn_.Z(), mx_.X(), mx_.Y(), mx_.Z()]
    keep = not (SKIP and SKIP.search(nm)) and not (KEEP and not KEEP.search(re.sub(r':\d+', '', nm)))
    info.append({"tag": tag, "name": nm, "bb": b, "keep": keep})
    if not keep:
        continue
    BRepMesh_IncrementalMesh(shp, float(__import__("os").environ.get("DEFL","0.08")), False, float(__import__("os").environ.get("ANG","0.35")), True)
    pts, tris, base = [], [], 0
    ex = TopExp_Explorer(shp, TopAbs_FACE)
    while ex.More():
        f = TopoDS.Face(ex.Current()); ex.Next()
        l = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(f, l)
        if tri is None:
            continue
        tr = l.Transformation()
        n = tri.NbNodes()
        p = np.empty((n, 3))
        for i in range(1, n + 1):
            q = tri.Node(i).Transformed(tr); p[i - 1] = (q.X(), q.Y(), q.Z())
        m = tri.NbTriangles()
        ff = np.empty((m, 3), dtype=np.int64)
        rev = f.Orientation() == TopAbs_REVERSED
        for i in range(1, m + 1):
            a, b2, c = tri.Triangle(i).Get()
            ff[i - 1] = (a - 1, c - 1, b2 - 1) if rev else (a - 1, b2 - 1, c - 1)
        pts.append(p); tris.append(ff + base); base += n
    if tris:
        res["v%d" % tag] = np.concatenate(pts); res["f%d" % tag] = np.concatenate(tris)
json.dump(info, open(out + ".json", "w"), indent=0)
np.savez_compressed(out + ".npz", **res)
print("done", time.time() - t, len(res) // 2, flush=True)
