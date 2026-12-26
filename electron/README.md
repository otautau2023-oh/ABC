# Building the Windows `.exe` (Otautau Hotel POS)

This folder contains the Electron desktop wrapper so you can package the app as a Windows `.exe` installer and portable executable on a Windows PC with **Node.js 22+**.

## 1. Export the Project
Push/sync this project to GitHub (or download the ZIP) and open the folder in Command Prompt or PowerShell on Windows.

## 2. Install Dependencies & Build Web App
```powershell
npm install
npm run build
```

## 3. Install Electron Build Tools (local only)
```powershell
npm install --save-dev electron electron-builder
```

## 4. Configure Your Secrets (Optional)
Before launching the `.exe` locally, set environment variables if you want fixed credentials or live EFTPOS NZ integration:
- `APP_ACCESS_USERNAME` — app lock username
- `APP_ACCESS_PASSWORD` — app lock password
- `MENU_EDITOR_PASSCODE` — menu editor passcode
- `OTAUTAU_APP_URL` — *(optional)* if set to your live deployed HTTPS URL, the `.exe` connects straight to your cloud app instead of starting a local server.

## 5. Build the Windows `.exe`
```powershell
npx electron-builder --win --config electron-builder.yml
```

Your installer and portable executable will be generated inside the `release/` folder:
- `release/Otautau Hotel POS Setup *.exe` (installer with desktop shortcut)
- `release/Otautau Hotel POS *.exe` (portable single `.exe`)
