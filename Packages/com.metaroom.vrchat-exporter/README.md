# Metaroom VRChat Exporter

This package generates VRChat-ready avatar assets directly inside a VCC Avatar project.

## Recommended first-time setup

1. Extract the Metaroom Unity setup ZIP.
2. Double-click `Install-MetaroomVccTemplate.bat`.
3. Restart VRChat Creator Companion and create a project using **Metaroom Avatar Project**.
4. Open it in Unity 2022.3.22f1. The VCC template includes the exporter and declares UniVRM 0.128.1 as project-level Git dependencies; VCC manages the VRChat Avatars SDK. Git for Windows must be installed and available on PATH.

## Generate and upload

1. Choose **MetaRoom → Generate VRChat Avatar**.
2. Select the `.metaroom-vrc.json` file from the extracted ZIP.
3. The exporter creates the avatar prefab and scene under `Assets/Metaroom/Avatars/<AvatarName>`.
4. If you have unsaved scenes, Unity asks you to save them first. The generated scene is then opened additively (your current scenes are preserved), the avatar is selected, and the VRChat SDK Control Panel is opened.
5. Choose **MetaRoom → Generate PC + Quest Avatars** and select the PC JSON once. The matching Quest JSON is found automatically; both prefabs and scenes are generated with a shared pairing key.
6. Select the avatar and run **MetaRoom → Upload Selected Avatar (Current Platform)**. The exporter uses the VRChat SDK public Build & Upload API after an explicit confirmation. For a new avatar, select a square thumbnail image; the reserved Blueprint ID is stored in the project.
7. Upload the PC avatar with the Windows build target, switch Unity to Android, then run the same command on the Quest avatar. Both versions reuse the same Blueprint ID.

## Existing projects

For an existing VCC Avatar project, close Unity and run `Install-MetaroomVccTemplate.bat` with `-ProjectPath "C:/path/to/UnityProject"`. It adds both UniVRM 0.128.1 Git dependencies to the project's `Packages/manifest.json` and installs the exporter into `Assets/Editor`. Close Unity before running the installer, then reopen the project so Unity can resolve packages and compile scripts.

The exporter creates project assets directly. An intermediate FBX or `.unitypackage` is not required for VRChat upload. Android Build Support must be installed for Quest uploads. The SDK Control Panel must be signed in.
