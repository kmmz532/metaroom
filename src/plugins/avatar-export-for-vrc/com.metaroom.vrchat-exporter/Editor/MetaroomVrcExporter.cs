using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using UniGLTF;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using VRC.SDK3.Avatars.Components;
using VRC.SDK3.Avatars.ScriptableObjects;
using VRC.SDK3.Dynamics.PhysBone.Components;
using VRC.Dynamics;
using VRC.SDKBase;
using VRC.SDKBase.Validation.Performance;
using VRC.SDKBase.Validation.Performance.Stats;
using VRC.Core;
using VRC.SDK3A.Editor;
using VRC.SDKBase.Editor;
using VRC.SDKBase.Editor.Api;
using VRM;
using Menu = VRC.SDK3.Avatars.ScriptableObjects.VRCExpressionsMenu;
using Control = VRC.SDK3.Avatars.ScriptableObjects.VRCExpressionsMenu.Control;

namespace MetaRoom
{
    public static class VrcExporter
    {
        [Serializable] private class Item { public string id, label; public int value; }
        [Serializable] private class Parameter { public string name, label; public bool toggle; public int initial; public Item[] items; }
        [Serializable] private class State { public int[] values; public bool[] active; public float[] weights; public bool initial; }
        [Serializable] private class Layer { public string[] names, nodes, shapes; public State[] states; }
        [Serializable] private class ColorParameter { public string name, label, color; public int index; public string[] materials; }
        [Serializable] private class MaterialZone { public string id, color; public int index; }
        [Serializable] private class MaterialMask { public string name, mask; public int materialIndex; public MaterialZone[] zones; }
        [Serializable] private class PhysBone
        {
            public string root;
            public float pull, momentum, stiffness, gravity, gravityFalloff, radius, maxAngle;
            public int[] colliders; public float[] endpoint; public bool touchable;
        }
        [Serializable] private class PhysBoneCollider
        {
            public string node; public float[] position, axis; public float radius, height;
        }
        [Serializable] private class Input
        {
            public int version; public string name, vrm, avatarLinkId; public bool quest;
            public Parameter[] parameters; public Layer[] layers;
            public ColorParameter[] colors; public MaterialMask[] materials;
            public PhysBone[] physBones; public PhysBoneCollider[] physBoneColliders;
            // Optional version-2 metadata consumed by the face FX builder.
            public FacePlan facePlan; public GesturePlan gesturePlan; public FaceControl[] faceControls;
            // MetaRoom emotes: local bone rotations (glTF axes) per frame.
            public string[] emoteBones; public Emote[] emotes;
        }
        [Serializable] private class Emote { public string id, label; public float duration; public float[] rotations, hipPositions; }
        [Serializable] private class FacePlan { public Expression[] expressions; }
        [Serializable] private class GesturePlan { public GestureMapping[] mappings; }
        [Serializable] private class Expression
        {
            public string id, name, preset; public bool custom; public int bindCount, materialValueCount;
            // A looping expression made of other expressions and blend shapes over time.
            public float duration; public ExpressionCurve[] curves;
        }
        // A menu control of one part of the face, combined with the others.
        [Serializable] private class FaceControl { public string name, label, group, expression; public bool toggle, steps; }
        [Serializable] private class ExpressionCurve { public string expression, shape; public float[] values; }
        [Serializable] private class GestureMapping { public string id; public int gesture; }

        [MenuItem("MetaRoom/Generate VRChat Avatar")]
        public static void GenerateFromMenu()
        {
            var input = EditorUtility.OpenFilePanel("Select Metaroom VRChat generation data", "", "json");
            if (string.IsNullOrEmpty(input)) return;
            try { ShowGenerated(Generate(input)); }
            catch (Exception error)
            {
                Debug.LogException(error);
                EditorUtility.DisplayDialog("Metaroom VRChat Export", error.Message, "OK");
            }
        }

        [MenuItem("MetaRoom/Generate PC + Quest Avatars")]
        public static void GeneratePairedFromMenu()
        {
            var pcInput = EditorUtility.OpenFilePanel("Select the PC Metaroom VRChat data", "", "json");
            if (string.IsNullOrEmpty(pcInput)) return;
            const string suffix = ".metaroom-vrc.json";
            var fileName = Path.GetFileName(pcInput);
            if (!fileName.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) ||
                fileName.EndsWith("-quest" + suffix, StringComparison.OrdinalIgnoreCase))
            {
                EditorUtility.DisplayDialog("Metaroom VRChat Export",
                    "Choose the PC .metaroom-vrc.json file from the paired PC + Quest ZIP.", "OK");
                return;
            }
            var questInput = Path.Combine(Path.GetDirectoryName(pcInput),
                fileName.Substring(0, fileName.Length - suffix.Length) + "-quest" + suffix);
            if (!File.Exists(questInput))
            {
                EditorUtility.DisplayDialog("Metaroom VRChat Export",
                    "The matching Quest JSON was not found next to the PC JSON. Extract the complete PC + Quest ZIP first.", "OK");
                return;
            }
            try
            {
                ShowGenerated(Generate(pcInput), Generate(questInput));
            }
            catch (Exception error)
            {
                Debug.LogException(error);
                EditorUtility.DisplayDialog("Metaroom VRChat Export", error.Message, "OK");
            }
        }

        [MenuItem("MetaRoom/Open VRChat SDK Builder")]
        public static void OpenVrchatSdkBuilder()
        {
            if (!EditorApplication.ExecuteMenuItem("VRChat SDK/Show Control Panel"))
                EditorUtility.DisplayDialog("Metaroom VRChat Export",
                    "Could not open the VRChat SDK Control Panel. Open it from the VRChat SDK menu.", "OK");
        }

        public static void GenerateFromCommandLine()
        {
            var args = Environment.GetCommandLineArgs();
            int index = Array.IndexOf(args, "-metaroomInput");
            if (index < 0 || index + 1 >= args.Length)
                throw new ArgumentException("Missing -metaroomInput");
            Generate(args[index + 1]);
        }

        [MenuItem("MetaRoom/Upload Selected Avatar (Current Platform)")]
        public static async void UploadSelectedAvatar()
        {
            var selected = Selection.activeGameObject;
            var descriptor = selected ? selected.GetComponentInParent<VRCAvatarDescriptor>() : null;
            if (!descriptor)
            {
                EditorUtility.DisplayDialog("Metaroom VRChat Upload",
                    "Select the generated avatar root or one of its children first.", "OK");
                return;
            }
            if (EditorUtility.IsPersistent(descriptor))
            {
                EditorUtility.DisplayDialog("Metaroom VRChat Upload",
                    "Drag the avatar prefab from the Project window into a scene, then select it there.", "OK");
                return;
            }

            var root = descriptor.gameObject;
            var platform = EditorUserBuildSettings.activeBuildTarget == BuildTarget.Android
                ? "Quest / Android" : "PC / " + EditorUserBuildSettings.activeBuildTarget;
            if (!EditorUtility.DisplayDialog("Metaroom VRChat Upload",
                "Build and upload '" + root.name + "' for " + platform + "?\n\n" +
                "The paired PC / Quest version will use the same Blueprint ID.",
                "Build & Upload", "Cancel")) return;
            try
            {
                if (!SaveScenesBeforeExport()) return;
            }
            catch (Exception error)
            {
                Debug.LogException(error);
                EditorUtility.DisplayDialog("Metaroom VRChat Upload", error.Message, "OK");
                return;
            }

            if (!VRCSdkControlPanel.TryGetBuilder<IVRCSdkAvatarBuilderApi>(out var builder))
            {
                EditorApplication.ExecuteMenuItem("VRChat SDK/Show Control Panel");
                EditorUtility.DisplayDialog("Metaroom VRChat Upload",
                    "Open the VRChat SDK Control Panel, sign in, then run this command again.", "OK");
                return;
            }

            PipelineManager pipeline = null;
            string linkId = null;
            try
            {
                pipeline = root.GetComponent<PipelineManager>();
                if (!pipeline) pipeline = root.AddComponent<PipelineManager>();
                linkId = ReadAvatarLinkId(root);
                var linkedBlueprintId = LoadLinkedBlueprintId(linkId);
                if (!string.IsNullOrEmpty(linkedBlueprintId))
                {
                    if (!string.IsNullOrEmpty(pipeline.blueprintId) && pipeline.blueprintId != linkedBlueprintId)
                        throw new InvalidOperationException(
                            "This avatar's Pipeline Manager Blueprint ID differs from its Metaroom PC/Quest link record. Upload stopped to prevent creating a duplicate avatar.");
                    pipeline.blueprintId = linkedBlueprintId;
                }

                VRCAvatar avatar;
                string thumbnailPath = null;
                if (string.IsNullOrEmpty(pipeline.blueprintId))
                {
                    thumbnailPath = EditorUtility.OpenFilePanel(
                        "Choose a square VRChat avatar thumbnail (required for the first upload)", "", "png,jpg,jpeg");
                    if (string.IsNullOrEmpty(thumbnailPath)) return;
                    // BuildAndUpload reserves a new Blueprint ID itself on current SDK versions.
                    // Keep the metadata object ID-less so the SDK owns the complete create/upload flow.
                    avatar = new VRCAvatar
                    {
                        Name = root.name,
                        Description = "",
                        Tags = new List<string>(),
                        ReleaseStatus = "private"
                    };
                }
                else
                {
                    avatar = await VRCApi.GetAvatar(pipeline.blueprintId, forceRefresh: true,
                        cancellationToken: CancellationToken.None);
                    if (string.IsNullOrEmpty(avatar.ID))
                        throw new InvalidOperationException("The linked VRChat avatar could not be found.");
                    if (APIUser.CurrentUser == null || avatar.AuthorId != APIUser.CurrentUser.id)
                        throw new InvalidOperationException("The signed-in VRChat account does not own this avatar.");
                }

                await builder.BuildAndUpload(root, avatar, thumbnailPath, CancellationToken.None);
                if (string.IsNullOrEmpty(pipeline.blueprintId))
                    throw new InvalidOperationException("VRChat SDK completed the upload without assigning a Blueprint ID to the avatar.");
                EditorUtility.SetDirty(pipeline);
                if (!string.IsNullOrEmpty(linkId)) SaveLinkedBlueprintId(linkId, pipeline.blueprintId);
                PersistPipelineManager(root, pipeline);
                AssetDatabase.SaveAssets();
                EditorUtility.DisplayDialog("Metaroom VRChat Upload",
                    "Upload completed for " + platform + ".\n\nBlueprint ID: " + pipeline.blueprintId +
                    "\n\nSwitch the Unity build target to Android and repeat this command for Quest, or switch back to Windows for PC.",
                    "OK");
            }
            catch (Exception error)
            {
                if (pipeline && !string.IsNullOrEmpty(pipeline.blueprintId))
                {
                    try
                    {
                        if (!string.IsNullOrEmpty(linkId)) SaveLinkedBlueprintId(linkId, pipeline.blueprintId);
                        PersistPipelineManager(root, pipeline);
                        AssetDatabase.SaveAssets();
                    }
                    catch (Exception persistenceError)
                    {
                        Debug.LogException(persistenceError);
                    }
                }
                Debug.LogException(error);
                EditorUtility.DisplayDialog("Metaroom VRChat Upload", error.Message, "OK");
            }
        }

        [Serializable] private class AvatarLinkInfo { public string avatarLinkId; }
        [Serializable] private class BlueprintLinkInfo { public string blueprintId; }

        private static string GetBlueprintLinkPath(string linkId)
        {
            return "Assets/Metaroom/AvatarLinks/" + SafeAssetName(linkId) + ".json";
        }

        private static string LoadLinkedBlueprintId(string linkId)
        {
            if (string.IsNullOrWhiteSpace(linkId)) return null;
            var path = Path.GetFullPath(GetBlueprintLinkPath(linkId));
            if (!File.Exists(path)) return null;
            var record = JsonUtility.FromJson<BlueprintLinkInfo>(File.ReadAllText(path));
            return record != null ? record.blueprintId : null;
        }

        private static void SaveLinkedBlueprintId(string linkId, string blueprintId)
        {
            if (string.IsNullOrWhiteSpace(linkId) || string.IsNullOrWhiteSpace(blueprintId)) return;
            const string folder = "Assets/Metaroom/AvatarLinks";
            EnsureAssetFolder(folder);
            File.WriteAllText(Path.GetFullPath(GetBlueprintLinkPath(linkId)),
                JsonUtility.ToJson(new BlueprintLinkInfo { blueprintId = blueprintId }, true));
            AssetDatabase.ImportAsset(GetBlueprintLinkPath(linkId));
        }

        private static string ReadAvatarLinkId(GameObject root)
        {
            var prefabPath = PrefabUtility.GetPrefabAssetPathOfNearestInstanceRoot(root);
            if (string.IsNullOrEmpty(prefabPath)) return null;
            var path = Path.GetFullPath(Path.GetDirectoryName(prefabPath).Replace('\\', '/') + "/AvatarLink.json");
            if (!File.Exists(path)) return null;
            var record = JsonUtility.FromJson<AvatarLinkInfo>(File.ReadAllText(path));
            return record != null ? record.avatarLinkId : null;
        }

        private static void WriteAvatarLinkInfo(string folder, string linkId)
        {
            if (string.IsNullOrWhiteSpace(linkId)) return;
            var path = folder + "/AvatarLink.json";
            File.WriteAllText(Path.GetFullPath(path),
                JsonUtility.ToJson(new AvatarLinkInfo { avatarLinkId = linkId }, true));
            AssetDatabase.ImportAsset(path);
        }

        private static void PersistPipelineManager(GameObject root, PipelineManager pipeline)
        {
            var prefabPath = PrefabUtility.GetPrefabAssetPathOfNearestInstanceRoot(root);
            if (!string.IsNullOrEmpty(prefabPath))
            {
                var prefabRoot = PrefabUtility.LoadPrefabContents(prefabPath);
                try
                {
                    var prefabPipeline = prefabRoot.GetComponent<PipelineManager>();
                    if (!prefabPipeline) prefabPipeline = prefabRoot.AddComponent<PipelineManager>();
                    prefabPipeline.blueprintId = pipeline.blueprintId;
                    PrefabUtility.SaveAsPrefabAsset(prefabRoot, prefabPath);
                }
                finally
                {
                    PrefabUtility.UnloadPrefabContents(prefabRoot);
                }
            }
            EditorSceneManager.MarkSceneDirty(root.scene);
            EditorSceneManager.SaveScene(root.scene);
        }

        private static void EnsureAssetFolder(string path)
        {
            var parts = path.Split('/');
            string current = parts[0];
            for (int i = 1; i < parts.Length; i++)
            {
                string next = current + "/" + parts[i];
                if (!AssetDatabase.IsValidFolder(next))
                    AssetDatabase.CreateFolder(current, parts[i]);
                current = next;
            }
        }

        private static string SafeAssetName(string value)
        {
            if (string.IsNullOrWhiteSpace(value)) return "Avatar";
            foreach (char invalid in new[] { '<', '>', ':', '"', '/', '\\', '|', '?', '*' })
                value = value.Replace(invalid, '_');
            value = value.Trim().Trim('.');
            return string.IsNullOrEmpty(value) ? "Avatar" : value;
        }

        private static bool SaveScenesBeforeExport()
        {
            var activeScene = SceneManager.GetActiveScene();
            if (activeScene.IsValid() && string.IsNullOrEmpty(activeScene.path))
            {
                // An untitled scene needs an explicit Save As dialog; Unity's
                // modified-scenes prompt does not reliably offer one for it.
                var path = EditorUtility.SaveFilePanelInProject(
                    "Save current scene before VRChat export",
                    SafeAssetName(activeScene.name),
                    "unity",
                    "Save the current scene so the exporter can create its avatar scene additively.");
                if (string.IsNullOrEmpty(path)) return false;
                if (!EditorSceneManager.SaveScene(activeScene, path))
                    throw new IOException("Could not save the current Unity scene.");
            }

            // Preserve any other open scenes with unsaved changes as well.
            return EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo();
        }

        private static void ShowGenerated(params string[] paths)
        {
            var prefabs = paths.Select(path => AssetDatabase.LoadAssetAtPath<GameObject>(path)).ToArray();
            EditorUtility.FocusProjectWindow();
            Selection.objects = prefabs;
            EditorGUIUtility.PingObject(prefabs[0]);
            EditorUtility.DisplayDialog("Metaroom VRChat Export",
                "Avatar prefab saved to Assets:\n" + string.Join("\n", paths) + "\n\n" +
                "Next: drag the prefab from the Project window into a scene, then select it and use " +
                "MetaRoom → Upload Selected Avatar (Current Platform).", "OK");
        }

        [MenuItem("MetaRoom/Update Selected Avatar")]
        public static void UpdateFromMenu()
        {
            const string title = "Metaroom Avatar Update";
            try
            {
                var selected = Selection.activeGameObject;
                var prefabPath = !selected ? null : EditorUtility.IsPersistent(selected)
                    ? AssetDatabase.GetAssetPath(selected)
                    : PrefabUtility.GetPrefabAssetPathOfNearestInstanceRoot(selected);
                if (string.IsNullOrEmpty(prefabPath) || !prefabPath.StartsWith(AvatarFolder + "/", StringComparison.Ordinal))
                {
                    EditorUtility.DisplayDialog(title, "Select a generated avatar in the scene, or its prefab in " + AvatarFolder + ".", "OK");
                    return;
                }
                var input = EditorUtility.OpenFilePanel("Select the new data for " + Path.GetFileNameWithoutExtension(prefabPath), "", "json");
                if (string.IsNullOrEmpty(input) || !SaveScenesBeforeExport()) return;
                var kept = UpdateAvatar(input, prefabPath);
                EditorUtility.DisplayDialog(title, "Updated " + prefabPath + ".\n\nMaterials kept as they were: " +
                    (kept.Length == 0 ? "none" : string.Join(", ", kept)) + ".", "OK");
            }
            catch (Exception error)
            {
                Debug.LogException(error);
                EditorUtility.DisplayDialog(title, error.Message, "OK");
            }
        }

        // Replaces the generated files of an avatar but keeps their GUIDs, so scenes keep their
        // instance together with the components and settings added there. Materials that use
        // another shader, such as lilToon, stay as they are. Returns their names.
        private static string[] UpdateAvatar(string inputPath, string prefabPath)
        {
            if (EditorSettings.serializationMode != SerializationMode.ForceText)
                throw new InvalidOperationException("Set Project Settings > Editor > Asset Serialization to Force Text first.");
            var folder = Path.GetDirectoryName(prefabPath).Replace('\\', '/');
            var quest = JsonUtility.FromJson<Input>(File.ReadAllText(inputPath)).quest;
            if (File.Exists(folder + "/QuestAudit.txt") != quest)
                throw new InvalidDataException(quest ? "The selected avatar is the PC version, but the data is for Quest."
                    : "The selected avatar is the Quest version, but the data is for PC.");
            var old = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
            // Only the prefab itself is replaced; additions to the scene instance are kept by Unity.
            var added = old.GetComponentsInChildren<Component>(true).Where(component => !component ||
                !(component is Transform || component is Animator || component is SkinnedMeshRenderer || component is PipelineManager ||
                  component is VRCAvatarDescriptor || component is VRCPhysBone || component is VRCPhysBoneCollider))
                .Select(component => component ? component.GetType().Name : "missing script").Distinct().ToArray();
            if (added.Length > 0)
                throw new InvalidOperationException("The prefab itself has added components, which an update would remove: " +
                    string.Join(", ", added) + ". Add them to the avatar in the scene instead.");
            var blueprintId = old.GetComponent<PipelineManager>()?.blueprintId;

            var created = Generate(inputPath);
            var source = Path.GetDirectoryName(created).Replace('\\', '/');
            try
            {
                var kept = new List<string>();
                var guids = new Dictionary<string, string>();
                var files = Directory.GetFiles(source).Select(Path.GetFileName)
                    .Where(name => !name.EndsWith(".meta", StringComparison.Ordinal) && name != "AvatarLink.json" &&
                        name != Path.GetFileName(created)).ToArray();
                foreach (var name in files)
                {
                    if (!File.Exists(folder + "/" + name)) continue;
                    guids[AssetDatabase.AssetPathToGUID(source + "/" + name)] = AssetDatabase.AssetPathToGUID(folder + "/" + name);
                    if (!name.EndsWith(".mat", StringComparison.Ordinal)) continue;
                    var shader = AssetDatabase.LoadAssetAtPath<Material>(folder + "/" + name)?.shader;
                    if (shader && !IsGeneratedShader(shader.name)) kept.Add(Path.GetFileNameWithoutExtension(name));
                }
                string Relink(string text) => System.Text.RegularExpressions.Regex.Replace(text, "guid: ([0-9a-f]{32})",
                    match => guids.TryGetValue(match.Groups[1].Value, out var guid) ? "guid: " + guid : match.Value);
                foreach (var name in files)
                {
                    if (kept.Contains(Path.GetFileNameWithoutExtension(name)) && name.EndsWith(".mat", StringComparison.Ordinal)) continue;
                    var target = folder + "/" + name;
                    var text = new[] { ".mat", ".asset", ".controller" }.Contains(Path.GetExtension(name));
                    if (text) File.WriteAllText(target, Relink(File.ReadAllText(source + "/" + name)));
                    else File.Copy(source + "/" + name, target, true);
                    // A new file takes its GUID along; the generated folder is deleted below.
                    if (guids.ContainsValue(AssetDatabase.AssetPathToGUID(target))) continue;
                    var meta = File.ReadAllText(source + "/" + name + ".meta");
                    var guid = Guid.NewGuid().ToString("N");
                    guids[AssetDatabase.AssetPathToGUID(source + "/" + name)] = guid;
                    File.WriteAllText(target + ".meta", meta.Replace(AssetDatabase.AssetPathToGUID(source + "/" + name), guid));
                }
                // References to new files are only known after the first pass.
                foreach (var path in files.Where(name => new[] { ".mat", ".asset", ".controller" }.Contains(Path.GetExtension(name)))
                    .Select(name => folder + "/" + name))
                {
                    var text = File.ReadAllText(path);
                    var linked = Relink(text);
                    if (linked != text) File.WriteAllText(path, linked);
                }
                File.WriteAllText(created, Relink(File.ReadAllText(created)));
                AssetDatabase.Refresh(ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);

                var root = PrefabUtility.LoadPrefabContents(created);
                try
                {
                    root.name = old.name;
                    if (!string.IsNullOrEmpty(blueprintId)) root.GetComponent<PipelineManager>().blueprintId = blueprintId;
                    // Unity matches the objects by name, so references from scenes stay valid.
                    if (!PrefabUtility.SaveAsPrefabAsset(root, prefabPath)) throw new IOException("Could not save the avatar prefab.");
                }
                finally { PrefabUtility.UnloadPrefabContents(root); }
                AssetDatabase.SaveAssets();
                return kept.ToArray();
            }
            finally { AssetDatabase.DeleteAsset(source); }
        }

        private static bool IsGeneratedShader(string name) => name.StartsWith("MetaRoom/", StringComparison.Ordinal) ||
            name.StartsWith("VRChat/Mobile/", StringComparison.Ordinal) || name == "VRM/MToon";

        // Returns the path of the generated prefab. Open scenes are left as they are.
        private static string Generate(string inputPath)
        {
            var data = JsonUtility.FromJson<Input>(File.ReadAllText(inputPath));
            if (data == null || (data.version != 1 && data.version != 2) || data.parameters == null || data.layers == null ||
                (data.version == 2 && (data.colors == null || data.materials == null)))
                throw new InvalidDataException("Unsupported Metaroom avatar generation data.");

            using (var glb = new GlbBinaryParser(Convert.FromBase64String(data.vrm), "").Parse())
            using (var importer = new VRMImporterContext(new VRMData(glb)))
            {
                var loaded = importer.Load();
                var root = loaded.Root;
                // Work outside the open scenes.
                var scene = EditorSceneManager.NewPreviewScene();
                string rootName = SafeAssetName(data.name);
                try
                {
                    SceneManager.MoveGameObjectToScene(root, scene);
                    root.name = rootName;
                    const string baseFolder = AvatarFolder;
                    EnsureAssetFolder(baseFolder);
                    string folder = AssetDatabase.GenerateUniqueAssetPath(baseFolder + "/" + rootName);
                    AssetDatabase.CreateFolder(baseFolder, Path.GetFileName(folder));

                    loaded.ShowMeshes();
                    loaded.TransferOwnership((_, asset) =>
                    {
                        if (AssetDatabase.Contains(asset)) return;
                        // CreateAsset renames the object to its file name. Keep the VRM name:
                        // zone materials and expression bindings are looked up by it. The
                        // .mat extension keeps a texture of the same name from taking it.
                        var assetName = string.IsNullOrWhiteSpace(asset.name) ? "Model" : SafeAssetName(asset.name);
                        AssetDatabase.CreateAsset(asset, AssetDatabase.GenerateUniqueAssetPath(
                            folder + "/" + assetName + (asset is Material ? ".mat" : ".asset")));
                    });

                    CompressTextures(root, folder);
                    var descriptor = SetupAvatar(root, data, folder);
                    var pipelineManager = root.GetComponent<PipelineManager>();
                    if (!pipelineManager) pipelineManager = root.AddComponent<PipelineManager>();
                    var linkedBlueprintId = LoadLinkedBlueprintId(data.avatarLinkId);
                    if (!string.IsNullOrEmpty(linkedBlueprintId)) pipelineManager.blueprintId = linkedBlueprintId;
                    WriteAvatarLinkInfo(folder, data.avatarLinkId);
                    WriteAudit(root, folder, data.quest);
                    EditorUtility.SetDirty(descriptor);
                    foreach (var component in root.GetComponentsInChildren<MonoBehaviour>(true))
                        if (component == loaded || component.GetType().Namespace == "VRM")
                            UnityEngine.Object.DestroyImmediate(component);

                    string prefabPath = folder + "/" + rootName + ".prefab";
                    var prefab = PrefabUtility.SaveAsPrefabAsset(root, prefabPath);
                    if (!prefab) throw new IOException("Could not save the generated avatar prefab.");
                    AssetDatabase.SaveAssets();
                    AssetDatabase.Refresh();
                    Debug.Log("Metaroom generated the VRChat avatar at " + prefabPath + ".");
                    return prefabPath;
                }
                finally
                {
                    if (root) UnityEngine.Object.DestroyImmediate(root);
                    EditorSceneManager.ClosePreviewScene(scene);
                }
            }
        }

        // Between the irises, on the surface of the face. The eye bones themselves are inside the head.
        private static Vector3 ViewPosition(GameObject root, Transform head, params Transform[] eyes)
        {
            var bounds = new Bounds();
            var found = false;
            foreach (var renderer in root.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            {
                var mesh = renderer.sharedMesh;
                var bones = eyes.Where(eye => eye).Select(eye => Array.IndexOf(renderer.bones, eye)).Where(index => index >= 0).ToArray();
                if (!mesh || bones.Length == 0) continue;
                var weights = mesh.boneWeights;
                var vertices = mesh.vertices;
                var bindposes = mesh.bindposes;
                for (var i = 0; i < weights.Length; i++)
                {
                    var bone = weights[i].boneIndex0;
                    if (weights[i].weight0 < 0.5f || !bones.Contains(bone)) continue;
                    var point = root.transform.InverseTransformPoint(
                        renderer.bones[bone].TransformPoint(bindposes[bone].MultiplyPoint3x4(vertices[i])));
                    if (found) bounds.Encapsulate(point);
                    else bounds = new Bounds(point, Vector3.zero);
                    found = true;
                }
            }
            return found ? new Vector3(bounds.center.x, bounds.center.y, bounds.max.z)
                : root.transform.InverseTransformPoint(head.position);
        }

        private static VRCAvatarDescriptor SetupAvatar(GameObject root, Input data, string folder)
        {
            var animator = root.GetComponent<Animator>();
            if (!animator || !animator.isHuman) throw new InvalidDataException("Expected a Humanoid VRM 0.x avatar.");
            var descriptor = root.AddComponent<VRCAvatarDescriptor>();
            // Face functions may live on different meshes. Never assume the
            // first eyelid mesh also contains the mouth or every eye channel.
            var eyelidRenderers = FindBlendShapeRenderers(root, "blink", "blink_l", "blink_r");
            var questEyelidRenderer = FindBlendShapeRenderers(root, "blink").FirstOrDefault();
            var mouthRenderer = FindBlendShapeRenderers(root, "a").FirstOrDefault();
            var leftEye = animator.GetBoneTransform(HumanBodyBones.LeftEye);
            var rightEye = animator.GetBoneTransform(HumanBodyBones.RightEye);
            descriptor.ViewPosition = ViewPosition(root, animator.GetBoneTransform(HumanBodyBones.Head), leftEye, rightEye);
            if (leftEye && rightEye)
            {
                descriptor.enableEyeLook = true;
                // Simulated eye movement needs both eye bones. A partial
                // Humanoid eye rig is not a valid Eye Look configuration.
                var leftStraight = leftEye.localRotation;
                var rightStraight = rightEye.localRotation;
                VRCAvatarDescriptor.CustomEyeLookSettings.EyeRotations EyeRotation(
                    Quaternion left, Quaternion right) =>
                    new VRCAvatarDescriptor.CustomEyeLookSettings.EyeRotations
                    {
                        linked = false,
                        left = left,
                        right = right
                    };
                VRCAvatarDescriptor.CustomEyeLookSettings.EyeRotations Offset(float pitch, float yaw) =>
                    EyeRotation(
                        leftStraight * Quaternion.Euler(pitch, yaw, 0),
                        rightStraight * Quaternion.Euler(pitch, yaw, 0));
                var blinkIndex = questEyelidRenderer
                    ? questEyelidRenderer.sharedMesh.GetBlendShapeIndex("blink") : -1;
                var useNativeEyelids = !data.quest && eyelidRenderers.Length > 0;
                descriptor.customEyeLookSettings = new VRCAvatarDescriptor.CustomEyeLookSettings
                {
                    leftEye = leftEye, rightEye = rightEye,
                    eyesLookingStraight = EyeRotation(leftStraight, rightStraight),
                    // The eye bones sit 15 cm behind the irises, so a few degrees already move them
                    // to the edge of the eye. Larger angles hide them behind the lids.
                    eyesLookingUp = Offset(-1, 0), eyesLookingDown = Offset(1, 0),
                    eyesLookingLeft = Offset(0, -2), eyesLookingRight = Offset(0, 2),
                    // Slightly towards Calm and Confident: fewer jumps, longer looks.
                    eyeMovement = new VRCAvatarDescriptor.CustomEyeLookSettings.EyeMovements
                    {
                        excitement = 0.25f, confidence = 0.75f
                    },
                    eyeGazeMode = VRCAvatarDescriptor.CustomEyeLookSettings.EyeGazeMode.BoneRotation,
                    eyelidType = useNativeEyelids ? VRCAvatarDescriptor.EyelidType.FaceTracking :
                        (blinkIndex >= 0 ? VRCAvatarDescriptor.EyelidType.Blendshapes : VRCAvatarDescriptor.EyelidType.None),
                    eyelidsSkinnedMesh = !useNativeEyelids && blinkIndex >= 0 ? questEyelidRenderer : null,
                    eyelidsBlendshapes = !useNativeEyelids && blinkIndex >= 0
                        ? new[] { blinkIndex, -1, -1 } : new int[0]
                };
                if (useNativeEyelids) SetupNativeFaceTracking(descriptor, eyelidRenderers);
                if (data.quest && eyelidRenderers.Length > 0 && blinkIndex < 0)
                    Debug.LogWarning("Quest eyelids need a shared 'blink' BlendShape; separate blink_l/blink_r shapes cannot be assigned to the single legacy eyelid slot.");
            }
            else
            {
                Debug.LogWarning("VRChat Eye Look was disabled because both Humanoid LeftEye and RightEye bones are required.");
            }

            // Lip Sync is independent of eyelids and can be assigned to a
            // different renderer when the avatar separates its face meshes.
            if (mouthRenderer && mouthRenderer.sharedMesh.GetBlendShapeIndex("a") >= 0)
            {
                descriptor.lipSync = VRC_AvatarDescriptor.LipSyncStyle.JawFlapBlendShape;
                descriptor.VisemeSkinnedMesh = mouthRenderer;
                descriptor.MouthOpenBlendShapeName = "a";
            }
            if (data.quest) SetupQuestMaterials(root, folder);
            else
            {
                if (data.materials != null) SetupZoneMaterials(root, data, folder);
                SetupMToonMaterials(root, folder);
            }
            SetupPhysBones(root, data);
            var fx = BuildController(root, data, folder, root.GetComponent<VRMBlendShapeProxy>());
            // Without MetaRoom emotes the avatar keeps VRChat's default Action layer.
            var action = data.emotes != null && data.emotes.Length > 0 ? BuildActionController(root, data, folder) : null;
            descriptor.customizeAnimationLayers = true;
            var layers = new[] {
                VRCAvatarDescriptor.AnimLayerType.Base, VRCAvatarDescriptor.AnimLayerType.Additive,
                VRCAvatarDescriptor.AnimLayerType.Gesture, VRCAvatarDescriptor.AnimLayerType.Action,
                VRCAvatarDescriptor.AnimLayerType.FX
            };
            descriptor.baseAnimationLayers = layers.Select(type => new VRCAvatarDescriptor.CustomAnimLayer
            {
                type = type,
                animatorController = type == VRCAvatarDescriptor.AnimLayerType.FX ? fx
                    : type == VRCAvatarDescriptor.AnimLayerType.Action ? action : null
            }).Select(layer =>
            {
                layer.isDefault = !layer.animatorController;
                return layer;
            }).ToArray();
            var asset = ScriptableObject.CreateInstance<VRCExpressionParameters>();
            asset.parameters = data.parameters.Select(parameter => new VRCExpressionParameters.Parameter
            {
                name = parameter.name, valueType = parameter.toggle ? VRCExpressionParameters.ValueType.Bool : VRCExpressionParameters.ValueType.Int,
                // An emote in progress must not restart after changing worlds.
                defaultValue = parameter.initial, saved = parameter.name != EmoteParameter, networkSynced = true
            }).Concat((data.faceControls ?? new FaceControl[0]).Select(control => new VRCExpressionParameters.Parameter
            {
                name = control.name, defaultValue = 0, saved = true, networkSynced = true,
                valueType = control.toggle ? VRCExpressionParameters.ValueType.Bool : VRCExpressionParameters.ValueType.Float
            })).Concat((data.colors ?? new ColorParameter[0]).Select(color => new VRCExpressionParameters.Parameter
            {
                name = color.name, valueType = VRCExpressionParameters.ValueType.Float,
                defaultValue = 0, saved = true, networkSynced = true
            })).ToArray();
            AssetDatabase.CreateAsset(asset, folder + "/Parameters.asset");
            descriptor.customExpressions = true;
            descriptor.expressionParameters = asset;
            descriptor.expressionsMenu = BuildMenus(data, folder);
            return descriptor;
        }


        private static SkinnedMeshRenderer[] FindBlendShapeRenderers(GameObject root, params string[] names)
        {
            return root.GetComponentsInChildren<SkinnedMeshRenderer>(true)
                .Where(renderer => renderer.sharedMesh &&
                    names.Any(name => renderer.sharedMesh.GetBlendShapeIndex(name) >= 0))
                .ToArray();
        }

        private static bool HasBlendShape(IEnumerable<SkinnedMeshRenderer> renderers, string name)
        {
            return renderers.Any(renderer => renderer && renderer.sharedMesh &&
                renderer.sharedMesh.GetBlendShapeIndex(name) >= 0);
        }

        // Use VRChat's native Face Tracking pipeline for automatic eyelids.
        // This deliberately maps only the two basic EyeClosed keys: the avatar
        // does not contain a complete Unified Expressions face, so advertising
        // full hardware tracking (Use All Tracking Keys) would be misleading.
        // Eye gaze remains the descriptor's bone-rotation mode and speech keeps
        // the existing Jaw Flap BlendShape mode.
        private static void SetupNativeFaceTracking(VRCAvatarDescriptor descriptor, SkinnedMeshRenderer[] eyelidRenderers)
        {
            if (!descriptor || eyelidRenderers == null || eyelidRenderers.Length == 0) return;

            var sharedBlink = HasBlendShape(eyelidRenderers, "blink") ? "blink" : null;
            var rightBlink = HasBlendShape(eyelidRenderers, "blink_r") ? "blink_r" : sharedBlink;
            var leftBlink = HasBlendShape(eyelidRenderers, "blink_l") ? "blink_l" : sharedBlink;
            if (rightBlink == null && leftBlink == null) return;

            var keyCount = (int)VRCAvatarDescriptor.FaceTrackingKey.Max;
            var names = Enumerable.Repeat(string.Empty, keyCount).ToArray();
            var multipliers = Enumerable.Repeat(1f, keyCount).ToArray();
            if (rightBlink != null)
                names[(int)VRCAvatarDescriptor.FaceTrackingKey.EyeClosedRight] = rightBlink;
            if (leftBlink != null)
                names[(int)VRCAvatarDescriptor.FaceTrackingKey.EyeClosedLeft] = leftBlink;

            var visemeCount = (int)VRC_AvatarDescriptor.Viseme.Count;
            descriptor.enableFaceTracking = true;
            descriptor.useAllTrackingKeys = false;
            descriptor.faceTrackingMeshes = eyelidRenderers.Distinct().ToList();
            descriptor.faceTrackingBlendshapesSetList =
                new List<VRCAvatarDescriptor.FaceTrackingBlendshapesSet>
                {
                    new VRCAvatarDescriptor.FaceTrackingBlendshapesSet
                    {
                        setName = "MetaRoom Eyelids",
                        setWeight = 1f,
                        faceTrackingBlendshapeNames = names,
                        faceTrackingBlendshapeMultipliers = multipliers,
                        visemeBlendshapeNames = Enumerable.Repeat(string.Empty, visemeCount).ToArray(),
                        visemeBlendshapeMultipliers = Enumerable.Repeat(1f, visemeCount).ToArray()
                    }
                };
        }

        // VRM spring bones converted by model-parts.js: one PhysBone per
        // spring group (Advanced integration, so momentum and stiffness both
        // apply), with each collider group merged into a sphere or capsule.
        // Only hair also reacts to hands; grabbing/posing
        // are off, matching VRM, which has neither. The VRM components
        // themselves are removed after SetupAvatar returns.
        private static void SetupPhysBones(GameObject root, Input data)
        {
            if (data.physBones == null || data.physBones.Length == 0) return;
            var transforms = root.GetComponentsInChildren<Transform>(true).ToLookup(transform => transform.name);
            Transform Find(string name)
            {
                if (transforms[name].Count() != 1)
                    throw new InvalidDataException("Expected one avatar node named " + name);
                return transforms[name].Single();
            }
            var colliders = (data.physBoneColliders ?? new PhysBoneCollider[0]).Select(entry =>
            {
                var collider = Find(entry.node).gameObject.AddComponent<VRCPhysBoneCollider>();
                collider.shapeType = entry.height > 0
                    ? VRCPhysBoneColliderBase.ShapeType.Capsule : VRCPhysBoneColliderBase.ShapeType.Sphere;
                if (entry.height > 0)
                {
                    collider.height = entry.height;
                    collider.rotation = Quaternion.FromToRotation(Vector3.up,
                        new Vector3(entry.axis[0], entry.axis[1], entry.axis[2]));
                }
                collider.radius = entry.radius;
                collider.position = entry.position != null && entry.position.Length == 3
                    ? new Vector3(entry.position[0], entry.position[1], entry.position[2])
                    : Vector3.zero;
                collider.globalCollision = VRCPhysBoneBase.AdvancedBool.False;
                return (VRCPhysBoneColliderBase)collider;
            }).ToArray();
            var animator = root.GetComponent<Animator>();
            var humanBones = new HashSet<Transform>(Enumerable.Range(0, (int)HumanBodyBones.LastBone)
                .Select(index => animator.GetBoneTransform((HumanBodyBones)index)).Where(bone => bone));
            foreach (var entry in data.physBones)
            {
                var bone = Find(entry.root);
                // A PhysBone also simulates its root bone, so a body bone here would shake the whole avatar.
                if (humanBones.Contains(bone))
                    throw new InvalidDataException("A PhysBone must not start at a Humanoid bone: " + entry.root);
                var physBone = bone.gameObject.AddComponent<VRCPhysBone>();
                physBone.rootTransform = bone;
                physBone.integrationType = VRCPhysBoneBase.IntegrationType.Advanced;
                physBone.pull = entry.pull;
                physBone.spring = entry.momentum;
                physBone.stiffness = entry.stiffness;
                physBone.gravity = entry.gravity;
                physBone.gravityFalloff = entry.gravityFalloff;
                // Walking would otherwise drag the hair far behind. Turning and nodding still move it.
                physBone.immobileType = VRCPhysBoneBase.ImmobileType.World;
                physBone.immobile = 0.8f;
                physBone.radius = entry.radius;
                if (entry.maxAngle > 0)
                {
                    physBone.limitType = VRCPhysBoneBase.LimitType.Angle;
                    physBone.maxAngleX = entry.maxAngle;
                }
                // The listed colliders always apply. True adds global ones, such as every player's hands.
                physBone.allowCollision = entry.touchable ? VRCPhysBoneBase.AdvancedBool.True : VRCPhysBoneBase.AdvancedBool.False;
                physBone.allowGrabbing = VRCPhysBoneBase.AdvancedBool.False;
                physBone.allowPosing = VRCPhysBoneBase.AdvancedBool.False;
                physBone.colliders = (entry.colliders ?? new int[0]).Select(index =>
                {
                    if (index < 0 || index >= colliders.Length)
                        throw new InvalidDataException("PhysBone collider index out of range: " + index);
                    return colliders[index];
                }).ToList();
                if (entry.endpoint != null && entry.endpoint.Length == 3)
                    // Node translations are glTF (right-handed); UniVRM flips Z.
                    physBone.endpointPosition = new Vector3(entry.endpoint[0], entry.endpoint[1], -entry.endpoint[2]);
            }
        }

        private static AnimatorController BuildController(GameObject root, Input data, string folder, VRMBlendShapeProxy blendShapeProxy)
        {
            var controller = AnimatorController.CreateAnimatorControllerAtPath(folder + "/FX.controller");
            // The default Action layer plays emotes, not this controller.
            foreach (var entry in data.parameters.Where(parameter => parameter.name != EmoteParameter))
                controller.AddParameter(new AnimatorControllerParameter
                {
                    name = entry.name, type = entry.toggle ? AnimatorControllerParameterType.Bool : AnimatorControllerParameterType.Int,
                    defaultBool = entry.initial != 0, defaultInt = entry.initial
                });
            foreach (var color in data.colors ?? new ColorParameter[0])
                controller.AddParameter(new AnimatorControllerParameter
                {
                    name = color.name, type = AnimatorControllerParameterType.Float, defaultFloat = 0
                });
            var parameters = data.parameters.ToDictionary(parameter => parameter.name);
            var transforms = root.GetComponentsInChildren<Transform>(true).ToLookup(transform => transform.name);
            var renderers = root.GetComponentsInChildren<SkinnedMeshRenderer>(true);
            controller.RemoveLayer(0);
            foreach (var layer in data.layers)
            {
                var machine = new AnimatorStateMachine { name = "Appearance " + controller.layers.Length };
                AssetDatabase.AddObjectToAsset(machine, controller);
                controller.AddLayer(new AnimatorControllerLayer { name = machine.name, defaultWeight = 1, stateMachine = machine });
                var nodes = layer.nodes.Select(name =>
                {
                    if (transforms[name].Count() != 1) throw new InvalidDataException("Expected one avatar node named " + name);
                    return transforms[name].Single();
                }).ToArray();
                var targets = layer.shapes.Select(name => renderers.Where(renderer =>
                    renderer.sharedMesh && renderer.sharedMesh.GetBlendShapeIndex(name) >= 0).ToArray()).ToArray();
                foreach (var entry in layer.states)
                {
                    var clip = new AnimationClip { name = string.Join("-", entry.values) };
                    for (var i = 0; i < nodes.Length; i++)
                    {
                        Bind(clip, root.transform, nodes[i], typeof(GameObject), "m_IsActive", entry.active[i] ? 1 : 0);
                        if (entry.initial) nodes[i].gameObject.SetActive(entry.active[i]);
                    }
                    for (var i = 0; i < targets.Length; i++)
                    {
                        var name = layer.shapes[i];
                        if (targets[i].Length == 0) throw new InvalidDataException("Avatar shape is missing: " + name);
                        foreach (var renderer in targets[i])
                        {
                            Bind(clip, root.transform, renderer.transform, typeof(SkinnedMeshRenderer), "blendShape." + name, entry.weights[i] * 100);
                            if (entry.initial) renderer.SetBlendShapeWeight(renderer.sharedMesh.GetBlendShapeIndex(name), entry.weights[i] * 100);
                        }
                    }
                    AssetDatabase.AddObjectToAsset(clip, controller);
                    var state = machine.AddState(clip.name);
                    state.motion = clip;
                    state.writeDefaultValues = false;
                    if (entry.initial) machine.defaultState = state;
                    var transition = machine.AddAnyStateTransition(state);
                    transition.hasExitTime = false;
                    transition.duration = 0;
                    transition.canTransitionToSelf = false;
                    for (var i = 0; i < layer.names.Length; i++)
                    {
                        var name = layer.names[i];
                        var value = entry.values[i];
                        var mode = parameters[name].toggle
                            ? (value == 0 ? AnimatorConditionMode.IfNot : AnimatorConditionMode.If)
                            : AnimatorConditionMode.Equals;
                        transition.AddCondition(mode, value, name);
                    }
                }
            }
            // Face expressions share one FX layer. Manual selection is one
            // synced Int parameter; GestureLeft/Right are built-in read-only
            // inputs and are never added to Expression Parameters.
            if (data.facePlan != null)
                AddFaceLayer(controller, root, data, blendShapeProxy);
            // Quest keeps the parameter list identical to PC (VRChat syncs
            // cross-platform parameters by position), but its mobile shader
            // has baked colours, so nothing animates the colour parameters.
            if (!data.quest)
                foreach (var color in data.colors ?? new ColorParameter[0])
                    AddColorLayer(controller, root, color);
            if (controller.layers.Length == 0)
            {
                var machine = new AnimatorStateMachine { name = "Quest" };
                AssetDatabase.AddObjectToAsset(machine, controller);
                controller.AddLayer(new AnimatorControllerLayer { name = machine.name, defaultWeight = 1, stateMachine = machine });
            }
            return controller;
        }


        private const string AvatarFolder = "Assets/Metaroom/Avatars";
        private const string ManualFaceParameter = "MetaRoom/Face/Manual";
        private const string EmoteParameter = "VRCEmote";

        private sealed class FaceMaterialBinding
        {
            public Renderer renderer;
            public int materialIndex;
            public string propertyName;
            public ShaderUtil.ShaderPropertyType propertyType;
            public bool textureTransform;
            public Vector4 baseValue;
        }

        private static void AddFaceLayer(AnimatorController controller, GameObject root, Input data,
            VRMBlendShapeProxy proxy)
        {
            // The menu and the hand gestures can be exported independently.
            var manual = data.parameters.FirstOrDefault(parameter => parameter.name == ManualFaceParameter);
            var manualItems = manual?.items ?? new Item[0];
            var controls = data.faceControls ?? new FaceControl[0];
            // The menu values are the positions in manualItems, so the other expressions follow them.
            var items = manualItems.Concat((data.gesturePlan?.mappings ?? new GestureMapping[0]).Select(mapping => mapping.id)
                .Concat(controls.Select(control => control.expression)).Distinct()
                .Where(id => manualItems.All(item => item.id != id)).Select(id => new Item { id = id })).ToArray();
            if (items.Length == 0) return;
            if (!proxy || proxy.BlendShapeAvatar == null)
                throw new InvalidDataException("VRM BlendShapeAvatar is missing; cannot build face expressions.");

            var clips = proxy.BlendShapeAvatar.Clips.Where(clip => clip != null).ToArray();
            BlendShapeClip FindClip(Expression expression) => expression.custom
                ? clips.FirstOrDefault(clip => clip.Preset == BlendShapePreset.Unknown &&
                    string.Equals(clip.BlendShapeName, expression.name, StringComparison.Ordinal))
                : clips.FirstOrDefault(clip => string.Equals(clip.Preset.ToString(), expression.preset,
                    StringComparison.OrdinalIgnoreCase));
            // JsonUtility never leaves the array null.
            bool IsAnimated(Expression expression) => expression.curves != null && expression.curves.Length > 0;
            var expressions = items.Select((item, index) =>
            {
                var expression = (data.facePlan.expressions ?? new Expression[0])
                    .FirstOrDefault(entry => entry.id == item.id);
                if (expression == null)
                    throw new InvalidDataException("Face expression metadata is missing: " + item.id);
                var clip = FindClip(expression);
                if (clip == null && !IsAnimated(expression))
                    throw new InvalidDataException("VRM face expression clip is missing: " + expression.name);
                return (expression, clip, value: index + 1);
            }).ToArray();

            var renderers = root.GetComponentsInChildren<SkinnedMeshRenderer>(true)
                .Where(renderer => renderer.sharedMesh)
                .GroupBy(renderer => AnimationUtility.CalculateTransformPath(renderer.transform, root.transform))
                .ToDictionary(group => group.Key, group => group.ToArray());
            var shapeBindings = new Dictionary<string, (SkinnedMeshRenderer renderer, string shape)>();
            foreach (var entry in expressions)
                foreach (var binding in entry.clip?.Values ?? new BlendShapeBinding[0])
                {
                    if (!renderers.TryGetValue(binding.RelativePath ?? "", out var targets) || targets.Length != 1)
                        throw new InvalidDataException("VRM face binding renderer path is missing or ambiguous: " + binding.RelativePath);
                    var renderer = targets[0];
                    if (binding.Index < 0 || binding.Index >= renderer.sharedMesh.blendShapeCount)
                        throw new InvalidDataException("VRM face blendshape index is out of range: " + binding.Index);
                    var shape = renderer.sharedMesh.GetBlendShapeName(binding.Index);
                    // Speech, eyelids and eye direction stay on their own
                    // VRChat channels and must not be reset by expressions.
                    if (new[] { "a", "i", "u", "e", "o", "blink", "blink_l", "blink_r",
                        "lookup", "lookdown", "lookleft", "lookright" }.Contains(shape.ToLowerInvariant()))
                        continue;
                    shapeBindings[binding.RelativePath + "\0" + binding.Index] = (renderer, shape);
                }

            // Expression id -> animated shapes: (binding key, weight at full strength, values over time).
            var animatedShapes = new Dictionary<string, List<(string key, float weight, float[] values)>>();
            foreach (var expression in expressions.Select(entry => entry.expression).Where(IsAnimated))
            {
                var shapes = animatedShapes[expression.id] = new List<(string, float, float[])>();
                foreach (var curve in expression.curves)
                {
                    if (!string.IsNullOrEmpty(curve.shape))
                    {
                        foreach (var pair in renderers)
                        {
                            var index = pair.Value[0].sharedMesh.GetBlendShapeIndex(curve.shape);
                            if (index < 0) continue;
                            shapeBindings[pair.Key + "\0" + index] = (pair.Value[0], curve.shape);
                            shapes.Add((pair.Key + "\0" + index, 100, curve.values));
                        }
                        continue;
                    }
                    var part = (data.facePlan.expressions ?? new Expression[0]).FirstOrDefault(entry => entry.id == curve.expression);
                    var clip = part == null ? null : FindClip(part);
                    if (clip == null) throw new InvalidDataException("VRM face expression clip is missing: " + curve.expression);
                    foreach (var binding in clip.Values ?? new BlendShapeBinding[0])
                    {
                        var key = (binding.RelativePath ?? "") + "\0" + binding.Index;
                        if (!renderers.TryGetValue(binding.RelativePath ?? "", out var targets) || targets.Length != 1)
                            throw new InvalidDataException("VRM face binding renderer path is missing or ambiguous: " + binding.RelativePath);
                        shapeBindings[key] = (targets[0], targets[0].sharedMesh.GetBlendShapeName(binding.Index));
                        shapes.Add((key, binding.Weight, curve.values));
                    }
                }
            }

            // VRM MaterialValueBindings identify materials by name. Texture
            // transform bindings are split into _ST_S (scale.x / offset.x)
            // and _ST_T (scale.y / offset.y) by UniVRM; merge both halves
            // back into Unity's texture-property scale/offset animation paths.
            var allRenderers = root.GetComponentsInChildren<Renderer>(true);
            var materialBindings = new Dictionary<string, FaceMaterialBinding>();
            var materialValuesByExpression = new Dictionary<string, Dictionary<string, Vector4>>();
            foreach (var entry in expressions)
            {
                var expressionValues = new Dictionary<string, Vector4>();
                foreach (var binding in entry.clip?.MaterialValues ?? new MaterialValueBinding[0])
                {
                    var isTextureScale = binding.ValueName.EndsWith("_ST_S", StringComparison.Ordinal);
                    var isTextureOffset = binding.ValueName.EndsWith("_ST_T", StringComparison.Ordinal);
                    var propertyName = isTextureScale || isTextureOffset
                        ? binding.ValueName.Substring(0, binding.ValueName.Length - 2)
                        : binding.ValueName;
                    var animationPropertyName = propertyName;
                    var foundMaterial = false;
                    var foundProperty = false;
                    foreach (var renderer in allRenderers)
                    {
                        var materials = renderer.sharedMaterials;
                        for (var materialIndex = 0; materialIndex < materials.Length; materialIndex++)
                        {
                            var material = materials[materialIndex];
                            if (!material || !string.Equals(material.name, binding.MaterialName, StringComparison.Ordinal))
                                continue;
                            foundMaterial = true;
                            var propertyType = ShaderUtil.ShaderPropertyType.Vector;
                            if (isTextureScale || isTextureOffset)
                            {
                                animationPropertyName = propertyName.Substring(0, propertyName.Length - 3);
                                if (!material.HasProperty(animationPropertyName)) continue;
                            }
                            else
                            {
                                if (!material.HasProperty(propertyName)) continue;
                                var propertyIndex = -1;
                                for (var i = 0; i < ShaderUtil.GetPropertyCount(material.shader); i++)
                                    if (string.Equals(ShaderUtil.GetPropertyName(material.shader, i), propertyName,
                                        StringComparison.Ordinal))
                                    {
                                        propertyIndex = i;
                                        break;
                                    }
                                if (propertyIndex < 0) continue;
                                propertyType = ShaderUtil.GetPropertyType(material.shader, propertyIndex);
                                if (propertyType != ShaderUtil.ShaderPropertyType.Color &&
                                    propertyType != ShaderUtil.ShaderPropertyType.Vector &&
                                    propertyType != ShaderUtil.ShaderPropertyType.Float &&
                                    propertyType != ShaderUtil.ShaderPropertyType.Range)
                                {
                                    throw new NotSupportedException("VRM expression material property is not supported by the exporter: " +
                                        binding.MaterialName + "." + binding.ValueName + " (" + propertyType + ").");
                                }
                            }
                            foundProperty = true;
                            var path = AnimationUtility.CalculateTransformPath(renderer.transform, root.transform);
                            var key = path + "\0" + materialIndex + "\0" + animationPropertyName;
                            if (materialBindings.TryGetValue(key, out var existing))
                            {
                                if ((existing.baseValue - binding.BaseValue).sqrMagnitude > 0.000001f)
                                    throw new InvalidDataException("VRM expressions disagree on the base value for material property: " +
                                        binding.MaterialName + "." + binding.ValueName);
                            }
                            else
                            {
                                materialBindings.Add(key, new FaceMaterialBinding
                                {
                                    renderer = renderer, materialIndex = materialIndex,
                                    propertyName = animationPropertyName, propertyType = propertyType,
                                    textureTransform = isTextureScale || isTextureOffset,
                                    baseValue = binding.BaseValue
                                });
                            }

                            if (isTextureScale || isTextureOffset)
                            {
                                var value = expressionValues.TryGetValue(key, out var current)
                                    ? current : binding.BaseValue;
                                var offset = binding.TargetValue - binding.BaseValue;
                                if (isTextureScale)
                                {
                                    value.x += offset.x;
                                    value.z += offset.z;
                                }
                                else
                                {
                                    value.y += offset.y;
                                    value.w += offset.w;
                                }
                                expressionValues[key] = value;
                            }
                            else expressionValues[key] = binding.TargetValue;
                        }
                    }
                    if (!foundMaterial)
                        throw new InvalidDataException("VRM face material binding material is missing: " + binding.MaterialName);
                    if (!foundProperty)
                        throw new InvalidDataException("VRM expression material property could not be animated: " +
                            binding.MaterialName + "." + binding.ValueName);
                }
                materialValuesByExpression[entry.expression.id] = expressionValues;
            }

            var machine = new AnimatorStateMachine { name = "Face Expressions" };
            AssetDatabase.AddObjectToAsset(machine, controller);
            controller.AddLayer(new AnimatorControllerLayer
            {
                name = machine.name, defaultWeight = 1, stateMachine = machine
            });
            AnimationClip MakeClip(string name, BlendShapeClip selected, Expression animated = null)
            {
                var animation = new AnimationClip { name = name };
                foreach (var pair in shapeBindings)
                {
                    var target = pair.Value;
                    BindCurve(animation, root.transform, target.renderer.transform,
                        typeof(SkinnedMeshRenderer), "blendShape." + target.shape,
                        AnimationCurve.Constant(0, 1, 0));
                }
                if (selected != null)
                    foreach (var binding in selected.Values ?? new BlendShapeBinding[0])
                    {
                        var key = (binding.RelativePath ?? "") + "\0" + binding.Index;
                        if (!shapeBindings.TryGetValue(key, out var target)) continue;
                        BindCurve(animation, root.transform, target.renderer.transform,
                            typeof(SkinnedMeshRenderer), "blendShape." + target.shape,
                            AnimationCurve.Constant(0, 1, binding.Weight));
                    }
                if (animated != null)
                {
                    foreach (var (key, weight, values) in animatedShapes[animated.id])
                    {
                        var target = shapeBindings[key];
                        var curve = values.Length == 1 ? AnimationCurve.Constant(0, animated.duration, values[0] * weight)
                            : new AnimationCurve(values.Select((value, i) =>
                                new Keyframe(animated.duration * i / (values.Length - 1), value * weight)).ToArray());
                        for (var i = 0; i < curve.length; i++)
                        {
                            AnimationUtility.SetKeyLeftTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
                            AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
                        }
                        BindCurve(animation, root.transform, target.renderer.transform,
                            typeof(SkinnedMeshRenderer), "blendShape." + target.shape, curve);
                    }
                    var settings = AnimationUtility.GetAnimationClipSettings(animation);
                    settings.loopTime = true;
                    AnimationUtility.SetAnimationClipSettings(animation, settings);
                }
                var selectedValues = selected == null ? null : expressions
                    .First(entry => ReferenceEquals(entry.clip, selected)).expression.id;
                materialValuesByExpression.TryGetValue(selectedValues ?? "", out var selectedMaterialValues);
                foreach (var pair in materialBindings)
                {
                    var target = pair.Value;
                    var value = selectedMaterialValues != null && selectedMaterialValues.TryGetValue(pair.Key, out var targetValue)
                        ? targetValue : target.baseValue;
                    BindMaterialValue(animation, root.transform, target.renderer, target.materialIndex,
                        target.propertyName, target.propertyType, value, target.textureTransform);
                }
                // Validate the actual Unity AnimationClip curves at export time,
                // including Renderer path, indexed material slot and texture transforms.
                ValidateMaterialAnimationBindings(animation, root.transform, materialBindings.Values);
                AssetDatabase.AddObjectToAsset(animation, controller);
                return animation;
            }

            var neutral = machine.AddState("Neutral");
            neutral.motion = MakeClip("Face Neutral", null);
            neutral.writeDefaultValues = false;
            machine.defaultState = neutral;
            var states = new Dictionary<string, AnimatorState>();
            foreach (var (expression, clip, _) in expressions)
            {
                var state = machine.AddState(expression.id);
                state.motion = MakeClip(expression.name, clip, IsAnimated(expression) ? expression : null);
                state.writeDefaultValues = false;
                states.Add(expression.id, state);
            }

            void AddTransition(AnimatorState target, params (string name, int value)[] conditions)
            {
                var transition = machine.AddAnyStateTransition(target);
                transition.hasExitTime = false;
                transition.duration = 0;
                transition.canTransitionToSelf = false;
                foreach (var (name, value) in conditions)
                    if (name != ManualFaceParameter || manual != null)
                        transition.AddCondition(AnimatorConditionMode.Equals, value, name);
            }

            if (manual != null)
                foreach (var (expression, _, value) in expressions.Take(manualItems.Length))
                    AddTransition(states[expression.id], (ManualFaceParameter, value));

            var gestureMappings = (data.gesturePlan?.mappings ?? new GestureMapping[0])
                .Select(mapping => (mapping, expression: expressions.FirstOrDefault(entry =>
                    entry.expression.id == mapping.id)))
                .Where(entry => entry.expression.expression != null).ToArray();
            if (gestureMappings.Length > 0)
            {
                foreach (var parameter in new[] { "GestureLeft", "GestureRight" })
                    controller.AddParameter(new AnimatorControllerParameter
                    {
                        name = parameter, type = AnimatorControllerParameterType.Int, defaultInt = 0
                    });
                var mappedValues = new HashSet<int>(gestureMappings.Select(entry => entry.mapping.gesture));
                foreach (var entry in gestureMappings)
                {
                    AddTransition(states[entry.expression.expression.id],
                        (ManualFaceParameter, 0), ("GestureRight", entry.mapping.gesture));
                    foreach (var rightValue in Enumerable.Range(0, 8).Where(value => !mappedValues.Contains(value)))
                        AddTransition(states[entry.expression.expression.id],
                            (ManualFaceParameter, 0), ("GestureLeft", entry.mapping.gesture), ("GestureRight", rightValue));
                }
                foreach (var leftValue in Enumerable.Range(0, 8).Where(value => !mappedValues.Contains(value)))
                    foreach (var rightValue in Enumerable.Range(0, 8).Where(value => !mappedValues.Contains(value)))
                        AddTransition(neutral, (ManualFaceParameter, 0),
                            ("GestureLeft", leftValue), ("GestureRight", rightValue));
            }
            else
            {
                AddTransition(neutral, (ManualFaceParameter, 0));
            }

            // One layer per part of the face. While a control is off its layer writes nothing,
            // so the shared layer above sets the shape; otherwise the control wins.
            var idle = new AnimationClip { name = "Face Control Off" };
            if (controls.Length > 0) AssetDatabase.AddObjectToAsset(idle, controller);
            foreach (var control in controls)
            {
                controller.AddParameter(new AnimatorControllerParameter
                {
                    name = control.name,
                    type = control.toggle ? AnimatorControllerParameterType.Bool : AnimatorControllerParameterType.Float
                });
                var layer = new AnimatorStateMachine { name = control.name.Replace('/', ' ') };
                AssetDatabase.AddObjectToAsset(layer, controller);
                controller.AddLayer(new AnimatorControllerLayer { name = layer.name, defaultWeight = 1, stateMachine = layer });
                var clip = new AnimationClip { name = layer.name };
                var targets = (expressions.First(entry => entry.expression.id == control.expression).clip.Values ?? new BlendShapeBinding[0])
                    .Select(binding => (binding.Weight, found: shapeBindings.TryGetValue((binding.RelativePath ?? "") + "\0" + binding.Index, out var target), target))
                    .Where(entry => entry.found).ToArray();
                // "blush", "blush 2", "blush 3" are thin layers of the same picture, opened one after another.
                int Level(string shape) => int.TryParse(shape.Substring(shape.LastIndexOf(' ') + 1), out var level) ? level : 1;
                var levels = control.steps ? targets.Select(entry => Level(entry.target.shape)).DefaultIfEmpty(1).Max() : 1;
                foreach (var (weight, _, target) in targets)
                {
                    var curve = AnimationCurve.Linear(0, control.toggle ? weight : 0, 1, weight);
                    if (control.steps)
                    {
                        var start = (Level(target.shape) - 1f) / levels;
                        curve = start == 0 ? AnimationCurve.Constant(0, 1, weight)
                            : new AnimationCurve(new Keyframe(0, 0), new Keyframe(start, weight), new Keyframe(1, weight));
                        for (var i = 0; i < curve.length; i++) AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Constant);
                    }
                    BindCurve(clip, root.transform, target.renderer.transform, typeof(SkinnedMeshRenderer), "blendShape." + target.shape, curve);
                }
                AssetDatabase.AddObjectToAsset(clip, controller);
                var off = layer.AddState("Off");
                off.motion = idle;
                var on = layer.AddState("On");
                on.motion = clip;
                on.writeDefaultValues = off.writeDefaultValues = false;
                if (!control.toggle)
                {
                    // The radial menu value is the position in the clip.
                    on.timeParameterActive = true;
                    on.timeParameter = control.name;
                }
                layer.defaultState = off;
                void Switch(AnimatorState from, AnimatorState to, bool active)
                {
                    var transition = from.AddTransition(to);
                    transition.hasExitTime = false;
                    transition.duration = 0;
                    if (control.toggle) transition.AddCondition(active ? AnimatorConditionMode.If : AnimatorConditionMode.IfNot, 0, control.name);
                    else transition.AddCondition(active ? AnimatorConditionMode.Greater : AnimatorConditionMode.Less, 0.01f, control.name);
                }
                Switch(off, on, true);
                Switch(on, off, false);
            }
        }

        private const string DefaultActionController =
            "Packages/com.vrchat.avatars/Samples/AV3 Demo Assets/Animation/Controllers/vrc_AvatarV3ActionLayer.controller";

        // MetaRoom emotes join a copy of VRChat's default Action controller, so
        // VRChat's own emotes, the AFK pose and the seated emotes keep working.
        // The added states reuse its blending and tracking states.
        private static AnimatorController BuildActionController(GameObject root, Input data, string folder)
        {
            var path = folder + "/Action.controller";
            if (!AssetDatabase.CopyAsset(DefaultActionController, path))
                throw new IOException("The default Action controller was not found in the VRChat Avatars SDK: " + DefaultActionController);
            var controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(path);
            var machine = controller.layers[0].stateMachine;
            AnimatorState Find(string name) => machine.states.Select(entry => entry.state).FirstOrDefault(state => state.name == name)
                ?? throw new InvalidDataException("The default Action controller has no state named " + name);
            var prepare = Find("Prepare Standing");
            var blendOut = Find("BlendOut Stand");
            AnimatorStateTransition Connect(AnimatorState from, AnimatorState to, float duration, AnimatorConditionMode mode, int value)
            {
                var transition = from.AddTransition(to);
                transition.hasExitTime = false;
                transition.hasFixedDuration = true;
                transition.duration = duration;
                transition.AddCondition(mode, value, EmoteParameter);
                return transition;
            }
            var items = data.parameters.Single(parameter => parameter.name == EmoteParameter).items.ToDictionary(item => item.id);
            var first = data.emotes.Min(emote => items[emote.id].value);
            // The default controller sends only 1-8 to the standing emotes.
            Connect(Find("WaitForActionOrAFK"), prepare, 0, AnimatorConditionMode.Greater, first - 1);
            foreach (var emote in data.emotes)
            {
                var clip = BuildEmoteClip(root, data.emoteBones, emote);
                AssetDatabase.AddObjectToAsset(clip, controller);
                var state = machine.AddState("MetaRoom " + emote.id);
                state.motion = clip;
                state.writeDefaultValues = false;
                var value = items[emote.id].value;
                Connect(prepare, state, 0.25f, AnimatorConditionMode.Equals, value);
                Connect(state, blendOut, 0.25f, AnimatorConditionMode.NotEqual, value);
            }
            EditorUtility.SetDirty(controller);
            return controller;
        }

        // Poses the avatar's own bones for each frame and reads the pose back as
        // Humanoid muscles, which is what VRChat's Action layer can play.
        private static AnimationClip BuildEmoteClip(GameObject root, string[] bones, Emote emote)
        {
            var transforms = root.GetComponentsInChildren<Transform>(true);
            var targets = bones.Select(name => transforms.Single(transform => transform.name == name)).ToArray();
            var hips = root.GetComponent<Animator>().GetBoneTransform(HumanBodyBones.Hips);
            var restRotations = targets.Select(target => target.localRotation).ToArray();
            var restHips = hips.localPosition;
            var frames = emote.hipPositions.Length / 3;
            if (frames < 2 || emote.rotations.Length != frames * bones.Length * 4)
                throw new InvalidDataException("Invalid emote data: " + emote.id);
            var body = Enumerable.Range(0, 7).Select(_ => new Keyframe[frames]).ToArray();
            var muscles = Enumerable.Range(0, HumanTrait.MuscleCount).Select(_ => new Keyframe[frames]).ToArray();
            var pose = new HumanPose();
            var previous = Quaternion.identity;
            using (var handler = new HumanPoseHandler(root.GetComponent<Animator>().avatar, root.transform))
            {
                for (var frame = 0; frame < frames; frame++)
                {
                    // glTF is right-handed; UniVRM flips Z on import.
                    var h = frame * 3;
                    hips.localPosition = new Vector3(emote.hipPositions[h], emote.hipPositions[h + 1], -emote.hipPositions[h + 2]);
                    for (var i = 0; i < targets.Length; i++)
                    {
                        var r = (frame * targets.Length + i) * 4;
                        targets[i].localRotation = new Quaternion(-emote.rotations[r], -emote.rotations[r + 1],
                            emote.rotations[r + 2], emote.rotations[r + 3]).normalized;
                    }
                    handler.GetHumanPose(ref pose);
                    var q = pose.bodyRotation;
                    if (frame > 0 && Quaternion.Dot(previous, q) < 0) q = new Quaternion(-q.x, -q.y, -q.z, -q.w);
                    previous = q;
                    var time = emote.duration * frame / (frames - 1);
                    var values = new[] { pose.bodyPosition.x, pose.bodyPosition.y, pose.bodyPosition.z, q.x, q.y, q.z, q.w };
                    for (var i = 0; i < body.Length; i++) body[i][frame] = new Keyframe(time, values[i]);
                    for (var i = 0; i < muscles.Length; i++) muscles[i][frame] = new Keyframe(time, pose.muscles[i]);
                }
            }
            for (var i = 0; i < targets.Length; i++) targets[i].localRotation = restRotations[i];
            hips.localPosition = restHips;

            var clip = new AnimationClip { name = "MetaRoom " + emote.id, frameRate = 30 };
            void Curve(string property, Keyframe[] keys)
            {
                // Linear keys: the frames are dense, and overshoot would break the loop seam.
                var curve = new AnimationCurve(keys);
                for (var i = 0; i < keys.Length; i++)
                {
                    AnimationUtility.SetKeyLeftTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
                    AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
                }
                AnimationUtility.SetEditorCurve(clip, EditorCurveBinding.FloatCurve("", typeof(Animator), property), curve);
            }
            var names = new[] { "RootT.x", "RootT.y", "RootT.z", "RootQ.x", "RootQ.y", "RootQ.z", "RootQ.w" };
            for (var i = 0; i < names.Length; i++) Curve(names[i], body[i]);
            for (var i = 0; i < muscles.Length; i++)
            {
                // Gaze and speech stay on their own VRChat channels.
                var muscle = HumanTrait.MuscleName[i];
                if (muscle.Contains(" Eye ") || muscle.StartsWith("Jaw ")) continue;
                Curve(MuscleProperty(muscle), muscles[i]);
            }
            var settings = AnimationUtility.GetAnimationClipSettings(clip);
            settings.loopTime = true;
            // Keep the motion in the pose: a VRChat avatar's root cannot be moved by an animation.
            settings.loopBlendOrientation = settings.loopBlendPositionY = settings.loopBlendPositionXZ = true;
            settings.keepOriginalOrientation = settings.keepOriginalPositionY = settings.keepOriginalPositionXZ = true;
            AnimationUtility.SetAnimationClipSettings(clip, settings);
            return clip;
        }

        // Finger muscles are animated as "LeftHand.Index.1 Stretched", not by their HumanTrait name.
        private static string MuscleProperty(string muscle)
        {
            var words = muscle.Split(new[] { ' ' }, 3);
            return words.Length == 3 && new[] { "Thumb", "Index", "Middle", "Ring", "Little" }.Contains(words[1])
                ? words[0] + "Hand." + words[1] + "." + words[2]
                : muscle;
        }

        // One FX layer per colour zone. The radial menu parameter is the
        // state's motion time, so turning it rotates the zone colour's hue
        // away from the initial colour (parameter 0) and back at 1.
        // Saturation/value rise away from 0 so pale zones still change.
        private static void AddColorLayer(AnimatorController controller, GameObject root, ColorParameter color)
        {
            var machine = new AnimatorStateMachine { name = "Color " + color.label };
            AssetDatabase.AddObjectToAsset(machine, controller);
            controller.AddLayer(new AnimatorControllerLayer { name = machine.name, defaultWeight = 1, stateMachine = machine });
            var clip = new AnimationClip { name = color.name };
            if (!ColorUtility.TryParseHtmlString(color.color, out var initial))
                throw new InvalidDataException("Invalid zone colour: " + color.color);
            Color.RGBToHSV(initial, out var hue, out var saturation, out var value);
            const int steps = 12;
            var channels = new[] { new float[steps + 1], new float[steps + 1], new float[steps + 1] };
            for (var i = 0; i <= steps; i++)
            {
                var t = (float)i / steps;
                var distance = Math.Min(t, 1 - t);
                var rgb = Color.HSVToRGB((hue + t) % 1,
                    Math.Max(saturation, Math.Min(0.65f, saturation + distance * 4)),
                    Math.Max(value, Math.Min(0.85f, value + distance * 2)));
                channels[0][i] = rgb.r; channels[1][i] = rgb.g; channels[2][i] = rgb.b;
            }
            var targets = root.GetComponentsInChildren<Renderer>(true)
                .Where(renderer => renderer.sharedMaterials.Any(material => material &&
                    color.materials.Any(name => material.name == name)))
                .ToArray();
            if (targets.Length == 0)
                throw new InvalidDataException("No renderer uses the materials of colour zone " + color.label);
            foreach (var renderer in targets)
                for (var channel = 0; channel < 3; channel++)
                {
                    var keys = new Keyframe[steps + 1];
                    for (var i = 0; i <= steps; i++)
                    {
                        var before = channels[channel][Math.Max(0, i - 1)];
                        var after = channels[channel][Math.Min(steps, i + 1)];
                        var slope = (after - before) * steps / (i == 0 || i == steps ? 1 : 2);
                        keys[i] = new Keyframe((float)i / steps, channels[channel][i], slope, slope);
                    }
                    BindCurve(clip, root.transform, renderer.transform, renderer.GetType(),
                        "material._ZoneColor" + color.index + "." + "rgb"[channel], new AnimationCurve(keys));
                }
            AssetDatabase.AddObjectToAsset(clip, controller);
            var state = machine.AddState(clip.name);
            state.motion = clip;
            state.writeDefaultValues = false;
            state.timeParameterActive = true;
            state.timeParameter = color.name;
            machine.defaultState = state;
        }

        private static void ValidateMaterialAnimationBindings(AnimationClip clip, Transform root,
            IEnumerable<FaceMaterialBinding> bindings)
        {
            var curves = AnimationUtility.GetCurveBindings(clip);
            foreach (var target in bindings)
            {
                var path = AnimationUtility.CalculateTransformPath(target.renderer.transform, root);
                var prefix = target.materialIndex == 0 ? "material." : "[" + target.materialIndex + "].";
                var expected = prefix + target.propertyName;
                var matches = curves.Where(binding => binding.path == path &&
                    binding.type == typeof(Renderer) &&
                    binding.propertyName.StartsWith(expected, StringComparison.Ordinal)).ToArray();
                if (matches.Length == 0)
                    throw new InvalidDataException("Generated AnimationClip is missing a material curve: " +
                        path + " / " + expected);
                if (matches.Any(binding => AnimationUtility.GetEditorCurve(clip, binding) == null))
                    throw new InvalidDataException("Generated AnimationClip contains an unreadable material curve: " +
                        path + " / " + expected);
            }
        }

        private static void BindMaterialValue(AnimationClip clip, Transform root, Renderer renderer,
            int materialIndex, string propertyName, ShaderUtil.ShaderPropertyType propertyType, Vector4 value,
            bool textureTransform = false)
        {
            var prefix = materialIndex == 0 ? "material." : "[" + materialIndex + "].";
            // Material animation bindings belong to Renderer, regardless of
            // whether the concrete component is MeshRenderer or SkinnedMeshRenderer.
            void Channel(string suffix, float channel) =>
                BindCurve(clip, root, renderer.transform, typeof(Renderer), prefix + propertyName + suffix,
                    AnimationCurve.Constant(0, 1, channel));
            if (textureTransform)
            {
                // Unity animates texture transforms through the texture property path,
                // not the serialized <texture>_ST vector property name.
                Channel(".scale.x", value.x); Channel(".scale.y", value.y);
                Channel(".offset.x", value.z); Channel(".offset.y", value.w);
            }
            else if (propertyType == ShaderUtil.ShaderPropertyType.Color)
            {
                Channel(".r", value.x); Channel(".g", value.y);
                Channel(".b", value.z); Channel(".a", value.w);
            }
            else if (propertyType == ShaderUtil.ShaderPropertyType.Vector)
            {
                Channel(".x", value.x); Channel(".y", value.y);
                Channel(".z", value.z); Channel(".w", value.w);
            }
            else Channel("", value.x);
        }

        private static void BindCurve(AnimationClip clip, Transform root, Transform target, Type component, string property, AnimationCurve curve)
        {
            var binding = EditorCurveBinding.FloatCurve(AnimationUtility.CalculateTransformPath(target, root), component, property);
            AnimationUtility.SetEditorCurve(clip, binding, curve);
        }

        private static void Bind(AnimationClip clip, Transform root, Transform target, Type component, string property, float value)
        {
            var binding = EditorCurveBinding.FloatCurve(AnimationUtility.CalculateTransformPath(target, root), component, property);
            AnimationUtility.SetEditorCurve(clip, binding, AnimationCurve.Constant(0, 1f / 60, value));
        }


        private static void WriteAudit(GameObject root, string folder, bool mobile)
        {
            var renderers = root.GetComponentsInChildren<SkinnedMeshRenderer>(true)
                .Where(renderer => renderer && renderer.sharedMesh).ToArray();
            long triangles = renderers.Sum(renderer => Enumerable.Range(0, renderer.sharedMesh.subMeshCount)
                .Sum(index => (long)renderer.sharedMesh.GetIndexCount(index) / 3));
            var bones = renderers.SelectMany(renderer => renderer.bones)
                .Where(bone => bone).Distinct().Count();
            var physBones = root.GetComponentsInChildren<VRCPhysBone>(true).Length;
            var colliders = root.GetComponentsInChildren<VRCPhysBoneCollider>(true).Length;
            // The SDK's own calculator decides the rank shown in VRChat.
            var stats = new AvatarPerformanceStats(mobile);
            AvatarPerformance.CalculatePerformanceStats(root.name, root, stats, mobile);
            var overall = stats.GetPerformanceRatingForCategory(AvatarPerformanceCategory.Overall);
            var warnings = new List<string>();
            // Mobile clients hide avatars below Medium by default.
            var target = mobile ? PerformanceRating.Medium : PerformanceRating.Good;
            if (overall > target)
                foreach (AvatarPerformanceCategory category in Enum.GetValues(typeof(AvatarPerformanceCategory)))
                {
                    if (category == AvatarPerformanceCategory.None || category == AvatarPerformanceCategory.Overall ||
                        category == AvatarPerformanceCategory.AvatarPerformanceCategoryCount) continue;
                    var rating = stats.GetPerformanceRatingForCategory(category);
                    if (rating > target) warnings.Add(category + " is " + rating + ".");
                }

            var report = new StringBuilder();
            report.AppendLine(mobile ? "MetaRoom Quest avatar audit" : "MetaRoom PC avatar audit");
            report.AppendLine("SDK performance rank: " + overall);
            report.AppendLine("Triangles: " + triangles);
            report.AppendLine("Skinned Mesh Renderers: " + renderers.Length);
            report.AppendLine("Distinct skinned bones: " + bones);
            report.AppendLine("PhysBone components: " + physBones);
            report.AppendLine("PhysBone colliders: " + colliders);
            report.AppendLine("Affected PhysBone transforms: " + stats.physBone?.transformCount);
            report.AppendLine("PhysBone collision checks: " + stats.physBone?.collisionCheckCount);
            report.AppendLine("Material slots: " + stats.materialCount);
            report.AppendLine("Texture memory (MB): " + stats.textureMegabytes);
            report.AppendLine();
            report.AppendLine(warnings.Count == 0 ? "All categories are " + target + " or better." :
                "Warnings:\n- " + string.Join("\n- ", warnings));
            var path = folder + (mobile ? "/QuestAudit.txt" : "/PerformanceAudit.txt");
            File.WriteAllText(Path.Combine(Application.dataPath, path.Substring("Assets/".Length)), report.ToString());
            AssetDatabase.ImportAsset(path);
            foreach (var warning in warnings) Debug.LogWarning("MetaRoom audit: " + warning);
            Debug.Log("MetaRoom audit:\n" + report);
        }

        // UniVRM creates uncompressed textures without mipmaps. Import them as
        // PNG files instead, so Unity compresses them for each platform.
        private static void CompressTextures(GameObject root, string folder)
        {
            var replaced = new Dictionary<Texture, Texture2D>();
            foreach (var material in root.GetComponentsInChildren<Renderer>(true)
                .SelectMany(renderer => renderer.sharedMaterials).Where(material => material).Distinct())
                foreach (var property in material.GetTexturePropertyNames())
                {
                    if (!(material.GetTexture(property) is Texture2D texture) || !texture.isReadable) continue;
                    if (!replaced.TryGetValue(texture, out var imported))
                    {
                        var path = AssetDatabase.GenerateUniqueAssetPath(folder + "/" + SafeAssetName(texture.name) + ".png");
                        File.WriteAllBytes(Path.Combine(Application.dataPath, path.Substring("Assets/".Length)), texture.EncodeToPNG());
                        AssetDatabase.ImportAsset(path);
                        var importer = (TextureImporter)AssetImporter.GetAtPath(path);
                        importer.sRGBTexture = UnityEngine.Experimental.Rendering.GraphicsFormatUtility.IsSRGBFormat(texture.graphicsFormat);
                        importer.maxTextureSize = 2048;
                        // Block compression needs power-of-two sizes for mipmaps.
                        importer.npotScale = TextureImporterNPOTScale.ToLarger;
                        importer.streamingMipmaps = true;
                        importer.wrapMode = texture.wrapMode;
                        // Layers of a very transparent picture add up the compression errors.
                        importer.textureCompression = texture.name == "Face Effects"
                            ? TextureImporterCompression.Uncompressed : TextureImporterCompression.CompressedHQ;
                        importer.SetPlatformTextureSettings(new TextureImporterPlatformSettings
                        {
                            name = "Android", overridden = true, maxTextureSize = 2048, format = TextureImporterFormat.ASTC_4x4
                        });
                        importer.SaveAndReimport();
                        imported = replaced[texture] = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
                    }
                    material.SetTexture(property, imported);
                    EditorUtility.SetDirty(material);
                }
            foreach (var texture in replaced.Keys)
            {
                var path = AssetDatabase.GetAssetPath(texture);
                if (path.StartsWith(folder + "/", StringComparison.Ordinal)) AssetDatabase.DeleteAsset(path);
            }
        }

        // Quest (Android) avatars may only use the VRChat/Mobile shaders
        // shipped with the SDK. Hair and clothes are double-sided, which
        // Toon Standard supports and Toon Lit does not. The only mobile
        // shaders with transparency are the particle ones, so lenses and
        // blush use Alpha Blended (unlit).
        private static void SetupQuestMaterials(GameObject root, string folder)
        {
            var toon = Shader.Find("VRChat/Mobile/Toon Standard");
            var blended = Shader.Find("VRChat/Mobile/Particles/Alpha Blended");
            var ramp = Resources.Load<Texture2D>("VRChat/ShadowRampRealisticSoft");
            if (!toon || !blended || !ramp)
                throw new InvalidDataException(
                    "VRChat mobile shaders are missing. Install the VRChat Avatars SDK (VRChat/Mobile/Toon Standard, VRChat/Mobile/Particles/Alpha Blended).");
            foreach (var renderer in root.GetComponentsInChildren<Renderer>(true))
            {
                var materials = renderer.sharedMaterials
                    .Where(material => material && !material.name.EndsWith(" (Outline)")).ToArray();
                foreach (var material in materials)
                {
                    var mainTex = material.HasProperty("_MainTex") ? material.GetTexture("_MainTex") : null;
                    var color = material.HasProperty("_Color") ? material.GetColor("_Color") : Color.white;
                    var cull = material.HasProperty("_CullMode") ? material.GetFloat("_CullMode") : 2;
                    var blend = material.HasProperty("_BlendMode") ? material.GetFloat("_BlendMode")
                        : material.renderQueue >= 3000 ? 2 : material.renderQueue >= 2450 ? 1 : 0;
                    var queue = material.renderQueue;
                    material.shader = blend >= 2 ? blended : toon;
                    material.renderQueue = queue;
                    if (material.HasProperty("_MainTex")) material.SetTexture("_MainTex", mainTex);
                    if (material.HasProperty("_Color")) material.SetColor("_Color", color);
                    if (blend < 2)
                    {
                        material.SetFloat("_Culling", cull);
                        material.SetTexture("_Ramp", ramp);
                        // Keep shaded areas close to the painted colour.
                        material.SetFloat("_ShadowBoost", 0.5f);
                        material.SetFloat("_ShadowAlbedo", 0.5f);
                        material.SetFloat("_RimIntensity", 0);
                    }
                    EditorUtility.SetDirty(material);
                }
                renderer.sharedMaterials = materials;
            }
        }

        // Expected on every PC export, so this is one message and not a warning per material.
        private static void LogMToonConversion(ICollection<string> materials)
        {
            if (materials.Count == 0) return;
            Debug.Log("Metaroom converted MToon materials to MetaRoom/ZoneColor so that their colours can be changed: " +
                string.Join(", ", materials) + ". Shading can differ slightly from MToon.");
        }

        // Colour zones share material textures, so per-zone colour needs the
        // mask in the shader: each zone is repainted from its initial colour
        // (_ZoneBase<index>) to its _ZoneColor<index> material colour.
        // Without the colour menu there are no entries and MToon stays.
        private static void SetupZoneMaterials(GameObject root, Input data, string folder)
        {
            var shaders = new Dictionary<string, Shader>();
            var converted = new List<string>();
            foreach (var entry in data.materials)
            {
                // Resolve by the original VRM material slot, not its display name:
                // UniVRM may rename imported materials to "Model N".
                var importedMaterials = root.GetComponentsInChildren<Renderer>(true)
                    .SelectMany(renderer => renderer.sharedMaterials)
                    .Where(material => material).Distinct().ToArray();
                var generatedName = "Model " + entry.materialIndex;
                var targets = importedMaterials.Where(material =>
                    material.name == entry.name || material.name == generatedName).ToArray();
                if (targets.Length == 0)
                {
                    var importedNames = string.Join(", ", importedMaterials
                        .Select(material => material.name).Distinct().OrderBy(name => name).ToArray());
                    throw new InvalidDataException(
                        "Avatar material is missing: " + entry.name +
                        " (VRM material index " + entry.materialIndex +
                        ", expected imported name '" + generatedName + "'). " +
                        "Materials imported from the VRM: " +
                        (string.IsNullOrEmpty(importedNames) ? "(none)" : importedNames));
                }
                var maskPath = folder + "/Mask-" + entry.name + ".png";
                File.WriteAllBytes(Path.Combine(Application.dataPath, maskPath.Substring("Assets/".Length)),
                    Convert.FromBase64String(entry.mask));
                AssetDatabase.ImportAsset(maskPath);
                var importer = (TextureImporter)AssetImporter.GetAtPath(maskPath);
                importer.sRGBTexture = false;
                importer.mipmapEnabled = false;
                importer.filterMode = FilterMode.Point;
                importer.wrapMode = TextureWrapMode.Clamp;
                importer.npotScale = TextureImporterNPOTScale.None;
                importer.SaveAndReimport();
                var mask = AssetDatabase.LoadAssetAtPath<Texture2D>(maskPath);
                foreach (var material in targets)
                {
                    var blend = material.HasProperty("_BlendMode") ? material.GetFloat("_BlendMode")
                        : material.renderQueue >= 3000 ? 2 : material.renderQueue >= 2450 ? 1 : 0;
                    var variant = blend >= 2 ? "Transparent" : blend >= 1 ? "Cutout" : "Opaque";
                    if (!shaders.TryGetValue(variant, out var shader))
                        shaders[variant] = shader = WriteZoneShader(folder, variant);
                    var mainTex = material.HasProperty("_MainTex") ? material.GetTexture("_MainTex") : null;
                    var mainTexScale = material.HasProperty("_MainTex") ? material.GetTextureScale("_MainTex") : Vector2.one;
                    var mainTexOffset = material.HasProperty("_MainTex") ? material.GetTextureOffset("_MainTex") : Vector2.zero;
                    var baseColor = material.HasProperty("_Color") ? material.GetColor("_Color") : Color.white;
                    var bumpMap = material.HasProperty("_BumpMap") ? material.GetTexture("_BumpMap") : null;
                    var bumpScale = material.HasProperty("_BumpScale") ? material.GetFloat("_BumpScale") : 1f;
                    var emissionMap = material.HasProperty("_EmissionMap") ? material.GetTexture("_EmissionMap") : null;
                    var emissionColor = material.HasProperty("_EmissionColor") ? material.GetColor("_EmissionColor") : Color.black;
                    var shadeTexture = material.HasProperty("_ShadeTexture") ? material.GetTexture("_ShadeTexture") : null;
                    var shadeColor = material.HasProperty("_ShadeColor") ? material.GetColor("_ShadeColor") : Color.white;
                    var rimTexture = material.HasProperty("_RimTexture") ? material.GetTexture("_RimTexture") : null;
                    var sphereAdd = material.HasProperty("_SphereAdd") ? material.GetTexture("_SphereAdd") : null;
                    var uvAnimMask = material.HasProperty("_UvAnimMaskTexture")
                        ? material.GetTexture("_UvAnimMaskTexture") : null;
                    if (!uvAnimMask) uvAnimMask = Texture2D.whiteTexture;
                    var uvAnimScrollX = material.HasProperty("_UvAnimScrollX") ? material.GetFloat("_UvAnimScrollX") : 0f;
                    var uvAnimScrollY = material.HasProperty("_UvAnimScrollY") ? material.GetFloat("_UvAnimScrollY") : 0f;
                    var uvAnimRotation = material.HasProperty("_UvAnimRotation") ? material.GetFloat("_UvAnimRotation") : 0f;
                    var rimColor = material.HasProperty("_RimColor") ? material.GetColor("_RimColor") : Color.black;
                    var rimFresnelPower = material.HasProperty("_RimFresnelPower") ? material.GetFloat("_RimFresnelPower") : 1f;
                    var rimLift = material.HasProperty("_RimLift") ? material.GetFloat("_RimLift") : 0f;
                    var rimLightingMix = material.HasProperty("_RimLightingMix") ? material.GetFloat("_RimLightingMix") : 0f;
                    var cutoff = material.HasProperty("_Cutoff") ? material.GetFloat("_Cutoff") : 0.5f;
                    var cull = material.HasProperty("_CullMode") ? material.GetFloat("_CullMode") : 2;
                    var queue = material.renderQueue;
                    if (material.shader && material.shader.name.IndexOf("MToon", StringComparison.OrdinalIgnoreCase) >= 0)
                        converted.Add(material.name);
                    material.shader = shader;
                    material.renderQueue = queue;
                    material.SetTexture("_MainTex", mainTex);
                    material.SetTextureScale("_MainTex", mainTexScale);
                    material.SetTextureOffset("_MainTex", mainTexOffset);
                    material.SetTexture("_MaskTex", mask);
                    material.SetColor("_Color", baseColor);
                    material.SetTexture("_BumpMap", bumpMap);
                    material.SetFloat("_BumpScale", bumpScale);
                    material.SetTexture("_EmissionMap", emissionMap);
                    material.SetColor("_EmissionColor", emissionColor);
                    material.SetTexture("_ShadeTexture", shadeTexture);
                    material.SetColor("_ShadeColor", shadeColor);
                    material.SetTexture("_RimTexture", rimTexture);
                    material.SetTexture("_SphereAdd", sphereAdd);
                    material.SetTexture("_UvAnimMaskTexture", uvAnimMask);
                    material.SetFloat("_UvAnimScrollX", uvAnimScrollX);
                    material.SetFloat("_UvAnimScrollY", uvAnimScrollY);
                    material.SetFloat("_UvAnimRotation", uvAnimRotation);
                    material.SetColor("_RimColor", rimColor);
                    material.SetFloat("_RimFresnelPower", rimFresnelPower);
                    material.SetFloat("_RimLift", rimLift);
                    material.SetFloat("_RimLightingMix", rimLightingMix);
                    material.SetFloat("_Cutoff", cutoff);
                    material.SetFloat("_CullMode", cull);
                    material.SetColor("_ZoneColor0", Color.white);
                    foreach (var zone in entry.zones)
                    {
                        if (!ColorUtility.TryParseHtmlString(zone.color, out var zoneColor))
                            throw new InvalidDataException("Invalid zone colour: " + zone.color);
                        material.SetColor("_ZoneBase" + zone.index, zoneColor);
                        material.SetColor("_ZoneColor" + zone.index, zoneColor);
                    }
                    EditorUtility.SetDirty(material);
                }
            }
            LogMToonConversion(converted);
        }

        // "Hide" blend shapes fold a part into the body and shorten its normals. A skirt around
        // both legs would still show between the knees, so MToon has to skip those triangles.
        // Scaling the avatar shortens every normal, so they are compared with the tangents.
        // This is UniVRM's own MToon (MIT) with that single change.
        private static void SetupMToonMaterials(GameObject root, string folder)
        {
            var materials = root.GetComponentsInChildren<Renderer>(true).SelectMany(renderer => renderer.sharedMaterials)
                .Where(material => material && material.shader.name == "VRM/MToon").Distinct().ToArray();
            if (materials.Length == 0) return;
            var shader = WriteMToonShader(Path.GetDirectoryName(AssetDatabase.GetAssetPath(materials[0].shader)), folder);
            foreach (var material in materials)
            {
                var queue = material.renderQueue;
                material.shader = shader;
                material.renderQueue = queue;
                EditorUtility.SetDirty(material);
            }
        }

        private static Shader WriteMToonShader(string source, string folder)
        {
            string Replace(string text, string from, string to)
            {
                if (!text.Contains(from)) throw new InvalidDataException("Unsupported UniVRM MToon shader. Install UniVRM 0.128.1.");
                return text.Replace(from, to);
            }
            void Write(string name, string text)
            {
                File.WriteAllText(Path.GetFullPath(folder + "/" + name), text);
                AssetDatabase.ImportAsset(folder + "/" + name);
            }
            string Read(string name) => File.ReadAllText(Path.GetFullPath(source + "/" + name)).Replace("\r\n", "\n");
            // MToon normalizes the normals first, so mark the hidden vertices before that.
            const string normalize = "v.normal = normalize(v.normal);";
            const string mark = "v.normal = dot(v.normal, v.normal) < 0.25 * dot(v.tangent.xyz, v.tangent.xyz) ? 0 : normalize(v.normal);";
            Write("MToonCore.cginc", Replace(Read("MToonCore.cginc"), "o.pos = projectedVertex;",
                "o.pos = dot(v.normal, v.normal) < 0.25 ? 0 : projectedVertex;"));
            Write("MToonSM3.cginc", Replace(Read("MToonSM3.cginc"), normalize, mark));
            Write("MToonSM4.cginc", Replace(Read("MToonSM4.cginc"), normalize, mark));
            var main = Replace(Read("MToon.shader"), "Shader \"VRM/MToon\"", "Shader \"MetaRoom/MToon\"");
            main = Replace(main, "#pragma vertex vertShadowCaster", "#pragma vertex vert");
            main = Replace(main, "#pragma fragment fragShadowCaster", "#pragma fragment frag");
            main = Replace(main, "#include \"UnityStandardShadow.cginc\"", @"#include ""UnityCG.cginc""
            sampler2D _MainTex; float4 _MainTex_ST; fixed4 _Color; half _Cutoff;
            struct v2f { V2F_SHADOW_CASTER; float2 uv : TEXCOORD1; };
            v2f vert(appdata_full v)
            {
                v2f o;
                TRANSFER_SHADOW_CASTER_NORMALOFFSET(o)
                if (dot(v.normal, v.normal) < 0.25 * dot(v.tangent.xyz, v.tangent.xyz)) o.pos = 0;
                o.uv = TRANSFORM_TEX(v.texcoord, _MainTex);
                return o;
            }
            float4 frag(v2f i) : SV_Target
            {
                #if defined(_ALPHATEST_ON)
                    clip(tex2D(_MainTex, i.uv).a * _Color.a - _Cutoff);
                #elif defined(_ALPHABLEND_ON)
                    clip(tex2D(_MainTex, i.uv).a * _Color.a - 0.5);
                #endif
                SHADOW_CASTER_FRAGMENT(i)
            }");
            Write("MToon.shader", main);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(folder + "/MToon.shader");
            if (!shader || ShaderUtil.ShaderHasError(shader)) throw new InvalidDataException("The MToon shader does not compile.");
            return shader;
        }

        private static Shader WriteZoneShader(string folder, string variant)
        {
            var properties = new StringBuilder();
            var uniforms = new StringBuilder();
            var zoneColors = new StringBuilder();
            var zoneBases = new StringBuilder();
            for (var i = 0; i <= 32; i++)
            {
                properties.AppendLine($"        _ZoneColor{i} (\"Zone {i}\", Color) = (1,1,1,1)");
                properties.AppendLine($"        _ZoneBase{i} (\"Zone {i} Initial\", Color) = (1,1,1,1)");
                uniforms.AppendLine($"        half4 _ZoneColor{i}, _ZoneBase{i};");
                if (i > 0) zoneColors.AppendLine($"            if (index == {i}) return _ZoneColor{i};");
                if (i > 0) zoneBases.AppendLine($"            if (index == {i}) return _ZoneBase{i};");
            }
            var pragma = variant == "Transparent" ? "surface surf Toon alpha:fade"
                : variant == "Cutout" ? "surface surf Toon alphatest:_Cutoff" : "surface surf Toon";
            var tags = variant == "Transparent" ? "\"RenderType\"=\"Transparent\" \"Queue\"=\"Transparent\""
                : variant == "Cutout" ? "\"RenderType\"=\"TransparentCutout\"" : "\"RenderType\"=\"Opaque\"";
            // alphatest:_Cutoff declares the uniform itself.
            var cutoff = variant == "Cutout" ? "" : "        float _Cutoff;\n";
            var text = $@"Shader ""MetaRoom/ZoneColor{variant}""
{{
    Properties
    {{
        _MainTex (""Texture"", 2D) = ""white"" {{}}
        _MaskTex (""Zone Mask"", 2D) = ""black"" {{}}
        _Color (""Color"", Color) = (1,1,1,1)
        _BumpMap (""Normal Map"", 2D) = ""bump"" {{}}
        _BumpScale (""Normal Scale"", Float) = 1
        _EmissionMap (""Emission Map"", 2D) = ""black"" {{}}
        _EmissionColor (""Emission Color"", Color) = (0,0,0,1)
        _ShadeTexture (""Shade Texture"", 2D) = ""white"" {{}}
        _ShadeColor (""Shade Color"", Color) = (1,1,1,1)
        _RimTexture (""Rim Texture"", 2D) = ""white"" {{}}
        _SphereAdd (""Sphere Add / MatCap"", 2D) = ""black"" {{}}
        _UvAnimMaskTexture (""UV Animation Mask"", 2D) = ""white"" {{}}
        _UvAnimScrollX (""UV Animation Scroll X"", Float) = 0
        _UvAnimScrollY (""UV Animation Scroll Y"", Float) = 0
        _UvAnimRotation (""UV Animation Rotation"", Float) = 0
        _RimColor (""Rim Color"", Color) = (0,0,0,1)
        _RimFresnelPower (""Rim Fresnel Power"", Float) = 1
        _RimLift (""Rim Lift"", Float) = 0
        _RimLightingMix (""Rim Lighting Mix"", Range(0,1)) = 0
        _Cutoff (""Alpha Cutoff"", Range(0,1)) = 0.5
        [Enum(Off,0,Front,1,Back,2)] _CullMode (""Cull Mode"", Float) = 2
{properties}    }}
    SubShader
    {{
        Tags {{ {tags} }}
        Cull [_CullMode]
        CGPROGRAM
        #pragma {pragma} fullforwardshadows vertex:vert addshadow
        #pragma target 3.0
        sampler2D _MainTex;
        sampler2D _MaskTex;
        sampler2D _BumpMap;
        sampler2D _EmissionMap;
        sampler2D _ShadeTexture;
        sampler2D _RimTexture;
        sampler2D _SphereAdd;
        sampler2D _UvAnimMaskTexture;
        float _UvAnimScrollX;
        float _UvAnimScrollY;
        float _UvAnimRotation;
        fixed4 _Color;
        fixed4 _EmissionColor;
        fixed4 _ShadeColor;
        fixed4 _RimColor;
        half _RimFresnelPower;
        half _RimLift;
        half _RimLightingMix;
        half _BumpScale;
{cutoff}{uniforms}        struct Input {{ float2 uv_MainTex; float2 uv_BumpMap; float2 uv_EmissionMap; float2 uv_ShadeTexture; float2 uv_RimTexture; float3 viewDir; float3 worldNormal; INTERNAL_DATA }};
        // ""Hide"" blend shapes shorten the normals of the parts they hide.
        // Scaling the avatar shortens every normal, so compare with the tangent, which scales as well.
        // Drop those triangles entirely.
        void vert(inout appdata_full v)
        {{
            if (dot(v.normal, v.normal) < 0.25 * dot(v.tangent.xyz, v.tangent.xyz)) v.vertex.xyz = 0;
        }}
        struct SurfaceOutputToon
        {{
            fixed3 Albedo;
            fixed3 Normal;
            fixed3 Emission;
            half Alpha;
            fixed3 Shade;
        }};
        float2 AnimateMToonUv(float2 uv, float mask)
        {{
            // MToon stores rotation speed in turns per second.
            const float TwoPi = 6.28318530718;
            float angle = _UvAnimRotation * TwoPi * _Time.y * mask;
            float sine = sin(angle);
            float cosine = cos(angle);
            float2 centered = uv - 0.5;
            float2 rotated = float2(
                centered.x * cosine + centered.y * sine,
                -centered.x * sine + centered.y * cosine);
            return rotated + 0.5 + float2(_UvAnimScrollX, _UvAnimScrollY) * _Time.y * mask;
        }}
        half4 ZoneColor(float value)
        {{
            int index = (int)round(value * 255.0);
{zoneColors}            return half4(1,1,1,1);
        }}
        half4 ZoneBase(float value)
        {{
            int index = (int)round(value * 255.0);
{zoneBases}            return half4(1,1,1,1);
        }}
        half3 ToSrgb(half3 color)
        {{
            #ifdef UNITY_COLORSPACE_GAMMA
                return color;
            #else
                return LinearToGammaSpace(color);
            #endif
        }}
        // The same repainting as recolorPixels in MetaRoom (appearance-model.js), which works on
        // sRGB values. The picture is unchanged while the target is the initial colour.
        half3 Repaint(half3 source, half3 from, half3 to)
        {{
            source = ToSrgb(source);
            half3 weights = half3(0.299, 0.587, 0.114);
            half3 change = abs(from - to);
            half keep = saturate(1.0 - max(change.r, max(change.g, change.b)) * 255.0 / 96.0);
            half shade = dot(source, weights) / max(1.0 / 255.0, dot(from, weights));
            half lighten = saturate((shade - 1.0) * 0.5);
            half3 before = shade <= 1.0 ? from * shade : lerp(from, 1.0, lighten);
            half3 after = shade <= 1.0 ? to * shade : lerp(to, 1.0, lighten);
            half3 result = saturate(after + (source - before) * keep);
            #ifdef UNITY_COLORSPACE_GAMMA
                return result;
            #else
                return GammaToLinearSpace(result);
            #endif
        }}
        // Paired with LightingToon_GI below, so it must take the UnityGI form.
        half4 LightingToon(SurfaceOutputToon s, half3 viewDir, UnityGI gi)
        {{
            half toon = smoothstep(0.0, 0.1, dot(s.Normal, gi.light.dir));
            #ifdef UNITY_PASS_FORWARDBASE
                // Received shadows use the shade colour, like the unlit side. LightingToon_GI
                // keeps them in the specular term, which this shader does not use otherwise.
                toon *= gi.indirect.specular.r;
            #endif
            half3 light = gi.light.color;
            #ifdef UNITY_LIGHT_FUNCTION_APPLY_INDIRECT
                light += gi.indirect.diffuse;
            #endif
            half4 c;
            // As in MToon, the shade colour replaces the lit colour.
            c.rgb = lerp(s.Shade, s.Albedo, toon) * min(light, 1.0);
            c.a = s.Alpha;
            return c;
        }}
        void LightingToon_GI(SurfaceOutputToon s, UnityGIInput data, inout UnityGI gi)
        {{
            #ifdef UNITY_PASS_FORWARDBASE
                half shadow = data.atten;
                data.atten = 1.0;
                gi = UnityGlobalIllumination(data, 1.0, s.Normal);
                gi.indirect.specular = shadow;
            #else
                gi = UnityGlobalIllumination(data, 1.0, s.Normal);
            #endif
        }}
        void surf(Input IN, inout SurfaceOutputToon o)
        {{
            half uvAnimationMask = tex2D(_UvAnimMaskTexture, IN.uv_MainTex).b;
            float2 mainUv = AnimateMToonUv(IN.uv_MainTex, uvAnimationMask);
            float2 bumpUv = AnimateMToonUv(IN.uv_BumpMap, uvAnimationMask);
            float2 emissionUv = AnimateMToonUv(IN.uv_EmissionMap, uvAnimationMask);
            float2 shadeUv = AnimateMToonUv(IN.uv_ShadeTexture, uvAnimationMask);
            float2 rimUv = AnimateMToonUv(IN.uv_RimTexture, uvAnimationMask);
            fixed4 main = tex2D(_MainTex, mainUv);
            fixed4 mask = tex2D(_MaskTex, IN.uv_MainTex);
            half3 from = lerp(ToSrgb(ZoneBase(mask.r).rgb), ToSrgb(ZoneBase(mask.g).rgb), mask.b);
            half3 to = lerp(ToSrgb(ZoneColor(mask.r).rgb), ToSrgb(ZoneColor(mask.g).rgb), mask.b);
            o.Albedo = Repaint(main.rgb, from, to) * _Color.rgb;
            o.Normal = UnpackScaleNormal(tex2D(_BumpMap, bumpUv), _BumpScale);
            o.Emission = tex2D(_EmissionMap, emissionUv).rgb * _EmissionColor.rgb;
            // The same as shadePixels in MetaRoom: a separate shade picture keeps its ratio to the main one.
            o.Shade = Repaint(main.rgb, from, to) * (tex2D(_ShadeTexture, shadeUv).rgb + 0.001) / (main.rgb + 0.001) * _ShadeColor.rgb;
            half fresnel = pow(saturate(1.0 - dot(normalize(o.Normal), normalize(IN.viewDir)) + _RimLift),
                max(0.01, _RimFresnelPower));
            float3 worldNormal = WorldNormalVector(IN, o.Normal);
            half lighting = smoothstep(0.0, 0.1, dot(normalize(worldNormal), normalize(_WorldSpaceLightPos0.xyz)));
            half rimLight = lerp(1.0, lighting, saturate(_RimLightingMix));
            o.Emission += tex2D(_RimTexture, rimUv).rgb * _RimColor.rgb * fresnel * rimLight;
            half3 worldNormalForMatcap = normalize(WorldNormalVector(IN, o.Normal));
            half3 viewNormalForMatcap = normalize(mul((float3x3)UNITY_MATRIX_V, worldNormalForMatcap));
            half2 matcapUv = viewNormalForMatcap.xy * 0.5 + 0.5;
            o.Emission += tex2D(_SphereAdd, matcapUv).rgb;
            o.Alpha = main.a * _Color.a;
        }}
        ENDCG
    }}
    FallBack ""Diffuse""
}}
";
            var path = folder + "/ZoneColor" + variant + ".shader";
            File.WriteAllText(Path.Combine(Application.dataPath, path.Substring("Assets/".Length)), text);
            AssetDatabase.ImportAsset(path);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (!shader) throw new InvalidDataException("Could not create the zone colour shader.");
            // A broken shader still loads and shows as magenta in VRChat. Variants compile
            // lazily, so compile every pass before asking for errors.
            var probe = new Material(shader);
            for (var pass = 0; pass < probe.passCount; pass++) ShaderUtil.CompilePass(probe, pass, true);
            UnityEngine.Object.DestroyImmediate(probe);
            if (ShaderUtil.ShaderHasError(shader))
                throw new InvalidDataException("The zone colour shader does not compile: " + string.Join("; ",
                    ShaderUtil.GetShaderMessages(shader).Select(message => message.message + " (line " + message.line + ")").Distinct().ToArray()));
            return shader;
        }

        private static Menu BuildMenus(Input input, string folder)
        {
            Control Link(string label, Menu target) => new Control { name = label, type = Control.ControlType.SubMenu, subMenu = target };
            Control Toggle(string label, string parameter, int value) => new Control
            {
                name = label, type = Control.ControlType.Toggle, value = value,
                parameter = new Control.Parameter { name = parameter }
            };
            Menu Page(Control[] controls)
            {
                var asset = ScriptableObject.CreateInstance<Menu>();
                asset.controls = (controls.Length <= 8 ? controls :
                    controls.Take(7).Append(Link("…", Page(controls.Skip(7).ToArray())))).ToList();
                AssetDatabase.CreateAsset(asset, AssetDatabase.GenerateUniqueAssetPath(folder + "/Expressions.asset"));
                return asset;
            }
            Control Radial(string label, string parameter) => new Control
            {
                // A puppet drives its sub-parameter; "parameter" would only be set while the puppet is open.
                name = label, type = Control.ControlType.RadialPuppet,
                subParameters = new[] { new Control.Parameter { name = parameter } }
            };
            var faceGroups = (input.faceControls ?? new FaceControl[0]).GroupBy(control => control.group).Select(group =>
                Link(group.Key, Page(group.Select(control => control.toggle
                    ? Toggle(control.label, control.name, 1) : Radial(control.label, control.name)).ToArray()))).ToArray();
            Menu FaceParts(string name, Menu page) => name != ManualFaceParameter || faceGroups.Length == 0 ? page
                : Page(new[] { Link("全体 / Whole face", page) }.Concat(faceGroups).ToArray());
            var root = input.parameters.Where(parameter => !parameter.toggle).Select(parameter => Link(parameter.label,
                FaceParts(parameter.name, Page(parameter.items.Select((item, index) => Toggle(item.label, parameter.name,
                    // 0 means "none" for expressions and emotes.
                    parameter.name == EmoteParameter ? item.value : parameter.name == ManualFaceParameter ? index + 1 : index)).ToArray())))).ToList();
            var parts = input.parameters.Where(parameter => parameter.toggle)
                .Select(parameter => Toggle(parameter.label, parameter.name, 1)).ToArray();
            if (parts.Length > 0) root.Add(Link("Parts / パーツ", Page(parts)));
            var colors = (input.quest || input.colors == null ? new ColorParameter[0] : input.colors)
                .Select(color => Radial(color.label, color.name)).ToArray();
            if (colors.Length > 0) root.Add(Link("Colors / 色", Page(colors)));
            return Page(root.ToArray());
        }
    }
}
