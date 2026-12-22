# Metaroom VRChat Exporter (Unity package)

This package installs the Metaroom Editor exporter menu and command-line entry point.

## Requirements

- Unity 2022.3.22f1
- VRChat Avatars SDK 3.10.7
- UniVRM 0.x (tested target: 0.128.1)

The VRChat SDK and UniVRM are intentionally not bundled. Install them in the VCC Avatar project first. Unity FBX Exporter 5.1.1 is installed automatically as a package dependency.

## Install

1. Extract the Complete ZIP.
2. In Unity, open **Window → Package Manager**.
3. Click **+ → Add package from disk...**.
4. Select this package's `package.json`.
5. Select **MetaRoom → Generate VRChat Avatar Package**.

No manual copying into `Assets/Editor` is required.

## Generate

Choose the `.metaroom-vrc.json` file from the ZIP and an output path for the generated `.unitypackage`. The exporter creates an Avatar scene and prefab in the Unity project.

The ZIP contains generation data and the installer package; it does not contain a prebuilt Unity scene or final `.unitypackage`. Those require Unity Editor, VRChat SDK and UniVRM to generate.
