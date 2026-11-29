using System.Globalization;
using System.Text;
using BepInEx;
using ForgeCore;
using ForgeSkin.Format;
using UnityEngine;
using NVector3 = System.Numerics.Vector3;

namespace ForgeSkin.Plugin;

// Author mode (Development): the item in the hands read back as data for the trace tool (Mods/ForgeSkin/tools/inspect_trace.py),
// in BepInEx/ForgeSkin/inspect-readback/gun-<gear>-<name>.json (Inspect.DevGun): the hold the game has it in (the item and both
// hands' IK targets in the item camera's space, the hands' turns the wrist bones', both arms' joints, the finger bones' turns), every node under the item,
// the nodes of the parts a motion names by "@" and every counted mesh with its box, its matrix into the item's space and, where
// the mesh can be read, its vertices and triangles there. Nothing here changes what a motion plays.
static class InspectReadback
{
    static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

    public static string Folder => Path.Combine(SkinFolders.Root(Paths.BepInExRootPath), "inspect-readback");

    static string F(float v) => v.ToString("0.######", Inv);
    static string V(Vector3 v) => $"[{F(v.x)},{F(v.y)},{F(v.z)}]";
    static string V(NVector3 v) => $"[{F(v.X)},{F(v.Y)},{F(v.Z)}]";
    static string Q(Quaternion q) => $"[{F(q.x)},{F(q.y)},{F(q.z)},{F(q.w)}]";
    static string Q(System.Numerics.Quaternion q) => $"[{F(q.X)},{F(q.Y)},{F(q.Z)},{F(q.W)}]";
    static string S(string s) => System.Text.Json.JsonSerializer.Serialize(s);

    // The item in the hands as the game holds it, and its geometry. `special`: the nodes of the parts a motion names by "@".
    public static string Gun(string name, uint gear, string kind, Camera camera, string gripArm, string offArm, Transform gun, List<(Renderer Mesh, NVector3 Lo, NVector3 Hi)> meshes, (string Name, Transform? Node)[] special, Animator? arms)
    {
        var view = camera.transform;
        var toView = Quaternion.Inverse(view.rotation);
        // (The arms' finger bones as the game holds this item, each against its parent: the grip the trace tool draws where a motion leaves the fingers alone.)
        var fingers = arms == null ? [] : Enumerable.Range((int)HumanBodyBones.LeftThumbProximal, 30).Select(b => arms.GetBoneTransform((HumanBodyBones)b)).Where(b => b != null).Select(b => $"{S(b.name)}:{Q(b.localRotation)}");
        var text = new StringBuilder($"{{\"name\":{S(name)},\"gear\":{gear},\"kind\":{S(kind)},\"fingers\":{{{string.Join(",", fingers)}}},\"rig\":{{");
        text.Append($"\"tanHalf\":{F(MathF.Tan(camera.fieldOfView * 0.5f * MathF.PI / 180f))},\"aspect\":{F(camera.aspect)},\"near\":{F(camera.nearClipPlane)},\"gunAt\":{V(view.InverseTransformPoint(gun.position))},\"gun\":{Q(toView * gun.rotation)},");
        text.Append($"\"gripArm\":{gripArm},\"offArm\":{offArm}}},\"nodes\":[");
        var nodes = gun.GetComponentsInChildren<Transform>(true);
        var toGun = gun.worldToLocalMatrix;
        for (var i = 0; i < nodes.Length; i++)
        {
            var node = nodes[i];
            text.Append(i == 0 ? "" : ",").Append($"{{\"name\":{S(node.name)},\"parent\":{S(node.Pointer == gun.Pointer || node.parent == null ? "" : node.parent.name)},\"shown\":{(node.gameObject.activeInHierarchy ? "true" : "false")},\"at\":{V(gun.InverseTransformPoint(node.position))},\"turn\":{Q(Quaternion.Inverse(gun.rotation) * node.rotation)},\"scale\":{V(node.lossyScale)}}}");
        }
        text.Append("],\"meshes\":[");
        int read = 0, points = 0;
        for (var i = 0; i < meshes.Count; i++)
        {
            var (r, lo, hi) = meshes[i];
            var skinned = r.TryCast<SkinnedMeshRenderer>();
            var mesh = InspectParts.MeshOf(r);
            var m = toGun * r.transform.localToWorldMatrix;
            text.Append(i == 0 ? "" : ",").Append($"{{\"renderer\":{S(r.name)},\"mesh\":{S(mesh != null ? mesh.name : "")},\"under\":{S(r.transform.parent != null ? r.transform.parent.name : "")},\"skinned\":{(skinned != null ? "true" : "false")},\"lo\":{V(lo)},\"hi\":{V(hi)},");
            text.Append($"\"toGun\":[{F(m.m00)},{F(m.m01)},{F(m.m02)},{F(m.m03)},{F(m.m10)},{F(m.m11)},{F(m.m12)},{F(m.m13)},{F(m.m20)},{F(m.m21)},{F(m.m22)},{F(m.m23)}],\"readable\":{(mesh != null && mesh.isReadable ? "true" : "false")}");
            if (mesh != null && mesh.isReadable)
            {
                var (vertices, triangles) = (mesh.vertices, mesh.triangles);
                text.Append(",\"vertices\":[");
                for (var k = 0; k < vertices.Length; k++)
                {
                    var v = vertices[k];
                    float x = m.m00 * v.x + m.m01 * v.y + m.m02 * v.z + m.m03, y = m.m10 * v.x + m.m11 * v.y + m.m12 * v.z + m.m13, z = m.m20 * v.x + m.m21 * v.y + m.m22 * v.z + m.m23;
                    text.Append(k == 0 ? "" : ",").Append(F(x)).Append(',').Append(F(y)).Append(',').Append(F(z)); // (to a micrometre: the trace measures the fingers against these)
                }
                text.Append("],\"triangles\":[");
                for (var k = 0; k < triangles.Length; k++) text.Append(k == 0 ? "" : ",").Append(triangles[k]);
                text.Append(']');
                read++;
                points += vertices.Length;
            }
            text.Append('}');
        }
        text.Append("],\"special\":{").Append(string.Join(",", special.Where(s => s.Node != null).Select(s => $"{S(s.Name)}:{Enumerable.Range(0, nodes.Length).First(i => nodes[i].Pointer == s.Node!.Pointer)}"))).Append("}}");
        Directory.CreateDirectory(Folder);
        var file = Path.Combine(Folder, $"gun-{gear}-{string.Concat(name.Select(c => char.IsLetterOrDigit(c) ? c : '_'))}.json");
        File.WriteAllText(file, text.ToString());
        return $"inspect gun: {name} (gear {gear}, {kind}), {meshes.Count} meshes, {read} read with {points} vertices, written to {file}";
    }

    // One arm as InspectArm is made from it: the shoulder, elbow and wrist bones and the hand's IK target, in the camera's space.
    public static string Limb(NVector3 shoulder, NVector3 elbow, NVector3 wrist, NVector3 target, System.Numerics.Quaternion hand) =>
        $"{{\"shoulder\":{V(shoulder)},\"elbow\":{V(elbow)},\"wrist\":{V(wrist)},\"target\":{V(target)},\"hand\":{Q(hand)}}}";
}
