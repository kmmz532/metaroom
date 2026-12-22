# Metaroom VRChat Exporter

This package generates VRChat-ready avatar assets directly inside a VCC Avatar project.

## Recommended first-time setup

1. Extract the Metaroom Unity setup ZIP.
2. Run `Install-MetaroomVccTemplate.ps1` with PowerShell.
3. Restart VRChat Creator Companion and create a project using **Metaroom Avatar Project**.
4. Open it in Unity 2022.3.22f1. The VCC template includes the exporter and declares UniVRM 0.128.1 as project-level Git dependencies; VCC manages the VRChat Avatars SDK.

## Generate and upload

1. Choose **MetaRoom → Generate VRChat Avatar**.
2. Select the `.metaroom-vrc.json` file from the extracted ZIP.
3. The exporter creates the avatar prefab and scene under `Assets/Metaroom/Avatars/<AvatarName>`.
4. The generated scene is opened, the avatar is selected, and the VRChat SDK Control Panel is opened.
5. Sign in if needed, check the avatar, then choose **Build & Publish**.

## Existing projects

The UPM package manifest intentionally has no Git dependencies because Unity does not support Git dependencies between packages. In an existing project, add these two UniVRM 0.128.1 URLs to the project's `Packages/manifest.json` before adding this package from disk:

- `https://github.com/vrm-c/UniVRM.git?path=/Assets/UniGLTF#v0.128.1`
- `https://github.com/vrm-c/UniVRM.git?path=/Assets/VRM#v0.128.1`

The exporter creates project assets directly. An intermediate FBX or `.unitypackage` is not required for VRChat upload.
