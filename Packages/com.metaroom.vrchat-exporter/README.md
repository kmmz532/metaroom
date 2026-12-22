# Metaroom VRChat Exporter

This package generates VRChat-ready avatar assets directly inside an existing VCC Avatar project.

## Requirements

- Unity 2022.3.22f1
- VRChat Creator Companion Avatar project with VRChat Avatars SDK 3.10.7
- UniVRM 0.128.1 (installed automatically as a package dependency)

## Install

1. Extract the Metaroom Unity setup ZIP.
2. Open the VCC Avatar project in Unity.
3. Open **Window → Package Manager → + → Add package from disk...**.
4. Select the package's `UnityPackage/package.json`. UniVRM dependencies are resolved automatically.

No manual C# copying or FBX Exporter installation is required.

## Generate and upload

1. Choose **MetaRoom → Generate VRChat Avatar**.
2. Select the `.metaroom-vrc.json` file from the extracted ZIP.
3. The exporter creates the avatar prefab and scene under `Assets/Metaroom/Avatars/<AvatarName>`.
4. The generated scene is opened, the avatar is selected, and the VRChat SDK Control Panel is opened.
5. Sign in if needed, check the avatar, then choose **Build & Publish**.

The exporter prepares the avatar directly in the VCC project. An intermediate FBX or `.unitypackage` is not required for VRChat upload.
