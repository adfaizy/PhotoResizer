const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require("electron");
const path = require("path");
const fs = require("fs");

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1024,
    height: 780,
    minWidth: 720,
    minHeight: 600,
    title: "Passport Photo Resizer",
    backgroundColor: "#0f1419",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile("index.html");

  const menu = Menu.buildFromTemplate([
    {
      label: "File",
      submenu: [
        {
          label: "Open Images…",
          accelerator: "CmdOrCtrl+O",
          click: () => mainWindow.webContents.send("menu-open-files"),
        },
        { type: "separator" },
        {
          label: "Exit",
          accelerator: "Alt+F4",
          click: () => app.quit(),
        },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "About",
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "About",
              message: "Passport Photo Resizer",
              detail:
                "Resize photos to passport specifications:\n\n" +
                "• Format: JPG / JPEG\n" +
                "• File size: 10 – 25 KB\n" +
                "• Resolution: 600 × 800 px\n\n" +
                "All processing happens locally on your computer.",
            });
          },
        },
      ],
    },
  ]);

  Menu.setApplicationMenu(menu);
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle("open-files", async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: "Select Photos",
    properties: ["openFile", "multiSelections"],
    filters: [
      { name: "Images", extensions: ["jpg", "jpeg", "png", "webp", "bmp", "gif"] },
    ],
  });

  if (canceled || filePaths.length === 0) return [];

  const files = [];
  for (const filePath of filePaths) {
    const data = fs.readFileSync(filePath);
    const name = path.basename(filePath);
    files.push({ name, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) });
  }
  return files;
});

ipcMain.handle("save-file", async (_event, buffer, defaultName) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: "Save Passport Photo",
    defaultPath: defaultName,
    filters: [{ name: "JPEG Image", extensions: ["jpg", "jpeg"] }],
  });

  if (canceled || !filePath) return { success: false };

  fs.writeFileSync(filePath, Buffer.from(buffer));
  return { success: true, filePath };
});

ipcMain.handle("save-all-files", async (_event, files) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: "Save All Passport Photos To Folder",
    properties: ["openDirectory", "createDirectory"],
  });

  if (canceled || !filePaths?.[0]) return { success: false, saved: 0 };

  const folder = filePaths[0];
  let saved = 0;

  for (const file of files) {
    const dest = path.join(folder, file.name);
    fs.writeFileSync(dest, Buffer.from(file.data));
    saved++;
  }

  shell.openPath(folder);
  return { success: true, saved, folder };
});

ipcMain.handle("save-zip", async (_event, buffer, defaultName) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: "Save ZIP Archive",
    defaultPath: defaultName,
    filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
  });

  if (canceled || !filePath) return { success: false };

  fs.writeFileSync(filePath, Buffer.from(buffer));
  return { success: true, filePath };
});
