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
4. The generated scene is opened additively (your current scenes are preserved), the avatar is selected, and the VRChat SDK Control Panel is opened.
5. Sign in if needed, check the avatar, then choose **Build & Publish**.

## Existing projects

For an existing VCC Avatar project, close Unity and run the included PowerShell installer with `-ProjectPath "C:\\path\\to\\UnityProject"`. It adds both UniVRM 0.128.1 Git dependencies to the project's `Packages/manifest.json` and installs the exporter into `Assets/Editor`. Close Unity before running the installer, then reopen the project so Unity can resolve packages and compile scripts.

The exporter creates project assets directly. An intermediate FBX or `.unitypackage` is not required for VRChat upload.
