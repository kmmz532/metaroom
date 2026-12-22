using System;
using System.IO;
using System.Linq;
using UniGLTF;
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using VRC.SDK3.Avatars.Components;
using VRC.SDK3.Avatars.ScriptableObjects;
using VRC.SDKBase;
using VRM;
using Menu = VRC.SDK3.Avatars.ScriptableObjects.VRCExpressionsMenu;
using Control = VRC.SDK3.Avatars.ScriptableObjects.VRCExpressionsMenu.Control;

namespace MetaRoom
{
    public static class VrcExporter
    {
        [Serializable] private class Item { public string label; }
        [Serializable] private class Parameter { public string name, label; public bool toggle; public int initial; public Item[] items; }
        [Serializable] private class State { public int[] values; public bool[] active; public float[] weights; public bool initial; }
        [Serializable] private class Layer { public string[] names, nodes, shapes; public State[] states; }
        [Serializable] private class Input { public int version; public string name, vrm; public Parameter[] parameters; public Layer[] layers; }

        [MenuItem("MetaRoom/Generate VRChat Avatar Package")]
        public static void GenerateFromMenu()
        {
            var input = EditorUtility.OpenFilePanel("MetaRoom VRChat generation data", "", "json");
            if (string.IsNullOrEmpty(input)) return;
            var output = EditorUtility.SaveFilePanel("Save VRChat avatar package", "", "MetaRoom Avatar", "unitypackage");
            if (string.IsNullOrEmpty(output)) return;
            try { Generate(input, output); }
            catch (Exception error)
            {
                Debug.LogException(error);
                EditorUtility.DisplayDialog("MetaRoom", error.Message, "OK");
            }
        }

        public static void GenerateFromCommandLine()
        {
            var args = Environment.GetCommandLineArgs();
            string Argument(string flag)
            {
                int i = Array.IndexOf(args, flag);
                if (i < 0 || i + 1 >= args.Length) throw new ArgumentException("Missing " + flag);
                return args[i + 1];
            }
            Generate(Argument("-metaroomInput"), Argument("-metaroomOutput"));
        }

        private static void Generate(string inputPath, string outputPath)
        {
            var data = JsonUtility.FromJson<Input>(File.ReadAllText(inputPath));
            if (data == null || data.version != 1 || data.parameters == null || data.layers == null)
                throw new InvalidDataException("Unsupported MetaRoom avatar generation data.");
            using (var glb = new GlbBinaryParser(Convert.FromBase64String(data.vrm), "").Parse())
            using (var importer = new VRMImporterContext(new VRMData(glb)))
            {
                var loaded = importer.Load();
                var root = loaded.Root;
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Additive);
                SceneManager.MoveGameObjectToScene(root, scene);
                try
                {
                    root.name = string.IsNullOrEmpty(data.name) ? "MetaRoom Avatar" : data.name;
                    string folder = AssetDatabase.GenerateUniqueAssetPath("Assets/MetaRoomAvatar");
                    AssetDatabase.CreateFolder("Assets", Path.GetFileName(folder));
                    loaded.ShowMeshes();
                    loaded.TransferOwnership((_, asset) =>
                    {
                        if (!AssetDatabase.Contains(asset))
                            AssetDatabase.CreateAsset(asset, AssetDatabase.GenerateUniqueAssetPath(folder + "/Model.asset"));
                    });
                    var descriptor = SetupAvatar(root, data, folder);
                    EditorUtility.SetDirty(descriptor);
                    foreach (var component in root.GetComponentsInChildren<MonoBehaviour>(true))
                        if (component == loaded || component.GetType().Namespace == "VRM")
                            UnityEngine.Object.DestroyImmediate(component);
                    var prefab = PrefabUtility.SaveAsPrefabAsset(root, folder + "/Avatar.prefab");
                    UnityEngine.Object.DestroyImmediate(root);
                    PrefabUtility.InstantiatePrefab(prefab, scene);
                    string scenePath = folder + "/Avatar.unity";
                    if (!EditorSceneManager.SaveScene(scene, scenePath)) throw new IOException("Could not save the avatar scene.");
                    AssetDatabase.SaveAssets();
                    var paths = AssetDatabase.GetDependencies(scenePath, true)
                        .Where(path => path.StartsWith(folder + "/", StringComparison.Ordinal)).ToArray();
                    AssetDatabase.ExportPackage(paths, outputPath, ExportPackageOptions.Default);
                    if (!File.Exists(outputPath)) throw new IOException("The avatar package was not written.");
                    Debug.Log($"MetaRoom exported {paths.Length} assets to {outputPath}");
                }
                finally { EditorSceneManager.CloseScene(scene, true); }
            }
        }

        private static VRCAvatarDescriptor SetupAvatar(GameObject root, Input data, string folder)
        {
            var animator = root.GetComponent<Animator>();
            if (!animator || !animator.isHuman) throw new InvalidDataException("Expected a Humanoid VRM 0.x avatar.");
            var descriptor = root.AddComponent<VRCAvatarDescriptor>();
            var firstPerson = root.GetComponent<VRMFirstPerson>();
            var head = animator.GetBoneTransform(HumanBodyBones.Head);
            descriptor.ViewPosition = root.transform.InverseTransformPoint(firstPerson && firstPerson.FirstPersonBone
                ? firstPerson.FirstPersonBone.TransformPoint(firstPerson.FirstPersonOffset) : head.position);
            var face = root.GetComponentsInChildren<SkinnedMeshRenderer>(true)
                .FirstOrDefault(renderer => renderer.sharedMesh && renderer.sharedMesh.GetBlendShapeIndex("blink") >= 0);
            if (face)
            {
                descriptor.enableEyeLook = true;
                descriptor.customEyeLookSettings = new VRCAvatarDescriptor.CustomEyeLookSettings
                {
                    eyelidType = VRCAvatarDescriptor.EyelidType.Blendshapes, eyelidsSkinnedMesh = face,
                    eyelidsBlendshapes = new[] { face.sharedMesh.GetBlendShapeIndex("blink"), -1, -1 }
                };
                if (face.sharedMesh.GetBlendShapeIndex("a") >= 0)
                {
                    descriptor.lipSync = VRC_AvatarDescriptor.LipSyncStyle.JawFlapBlendShape;
                    descriptor.VisemeSkinnedMesh = face;
                    descriptor.MouthOpenBlendShapeName = "a";
                }
            }
            var fx = BuildController(root, data, folder);
            descriptor.customizeAnimationLayers = true;
            var layers = new[] {
                VRCAvatarDescriptor.AnimLayerType.Base, VRCAvatarDescriptor.AnimLayerType.Additive,
                VRCAvatarDescriptor.AnimLayerType.Gesture, VRCAvatarDescriptor.AnimLayerType.Action,
                VRCAvatarDescriptor.AnimLayerType.FX
            };
            descriptor.baseAnimationLayers = layers.Select(type => new VRCAvatarDescriptor.CustomAnimLayer
            {
                type = type, isDefault = type != VRCAvatarDescriptor.AnimLayerType.FX,
                animatorController = type == VRCAvatarDescriptor.AnimLayerType.FX ? fx : null
            }).ToArray();
            var asset = ScriptableObject.CreateInstance<VRCExpressionParameters>();
            asset.parameters = data.parameters.Select(parameter => new VRCExpressionParameters.Parameter
            {
                name = parameter.name, valueType = parameter.toggle ? VRCExpressionParameters.ValueType.Bool : VRCExpressionParameters.ValueType.Int,
                defaultValue = parameter.initial, saved = true, networkSynced = true
            }).ToArray();
            AssetDatabase.CreateAsset(asset, folder + "/Parameters.asset");
            descriptor.customExpressions = true;
            descriptor.expressionParameters = asset;
            descriptor.expressionsMenu = BuildMenus(data, folder);
            return descriptor;
        }

        private static AnimatorController BuildController(GameObject root, Input data, string folder)
        {
            var controller = AnimatorController.CreateAnimatorControllerAtPath(folder + "/FX.controller");
            foreach (var entry in data.parameters)
                controller.AddParameter(new AnimatorControllerParameter
                {
                    name = entry.name, type = entry.toggle ? AnimatorControllerParameterType.Bool : AnimatorControllerParameterType.Int,
                    defaultBool = entry.initial != 0, defaultInt = entry.initial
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
            return controller;
        }

        private static void Bind(AnimationClip clip, Transform root, Transform target, Type component, string property, float value)
        {
            var binding = EditorCurveBinding.FloatCurve(AnimationUtility.CalculateTransformPath(target, root), component, property);
            AnimationUtility.SetEditorCurve(clip, binding, AnimationCurve.Constant(0, 1f / 60, value));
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
            var root = input.parameters.Where(parameter => !parameter.toggle).Select(parameter => Link(parameter.label,
                Page(parameter.items.Select((item, index) => Toggle(item.label, parameter.name, index)).ToArray()))).ToList();
            var parts = input.parameters.Where(parameter => parameter.toggle)
                .Select(parameter => Toggle(parameter.label, parameter.name, 1)).ToArray();
            if (parts.Length > 0) root.Add(Link("Parts / パーツ", Page(parts)));
            return Page(root.ToArray());
        }
    }
}
